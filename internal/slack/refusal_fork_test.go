package slackclient

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/slackbody"
)

// Every call whose refusal the client writes with Slack's body gives an
// error from which slackbody takes Slack's code alone, and nothing of
// the body: the page says such an error to a reader (slackSaid in
// internal/ui), and the body can hold what Slack echoed back.
func TestARefusalGivesSlacksCodeWithoutItsBody(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":false,"error":"kiosk_closed","echoed":"what he typed (in brackets) \"quoted\""}`))
	}))
	defer srv.Close()
	c := NewClient("xoxc-test", "d-cookie")
	pointClientAtTestServer(t, c, srv)
	ctx := context.Background()
	for name, call := range map[string]func() error{
		"blocks.actions":               func() error { return c.BlockAction(ctx, refreshRequest()) },
		"chat.attachmentAction":        func() error { return c.AttachmentAction(ctx, AttachmentActionRequest{}) },
		"conversations.mark":           func() error { return c.markChannel(ctx, "C1", "1.0") },
		"subscriptions.thread.mark":    func() error { return c.markThread(ctx, "C1", "1.0", "2.0", true) },
		"stars.remove":                 func() error { return c.StarsRemove(ctx, "C1") },
		"apps.actions.list":            func() error { _, err := c.ListAppActions(ctx); return err },
		"views.close":                  func() error { return c.CloseView(ctx, "V1", "V1", "token") },
		"conversations.info":           func() error { _, err := c.GetAppHomeTab(ctx, "D1"); return err },
		"apps.home.dispatchOpenEvent":  func() error { return c.DispatchAppHomeOpened(ctx, "D1", "T1") },
		"activity.feed":                func() error { _, err := c.GetActivityFeed(ctx, 10, "", false); return err },
		"subscriptions.thread.getView": func() error { _, err := c.GetThreadsView(ctx, ""); return err },
		"views.get":                    func() error { _, err := c.GetViewRaw(ctx, "V1"); return err },
	} {
		err := call()
		if err == nil {
			t.Errorf("%s: no error for Slack's refusal", name)
			continue
		}
		last := err
		for inner := errors.Unwrap(last); inner != nil; inner = errors.Unwrap(last) {
			last = inner
		}
		if got := slackbody.Code(last.Error()); got != "kiosk_closed" {
			t.Errorf("%s: Slack's code is %q, want kiosk_closed (the error: %v)", name, got, err)
		}
		if got := slackbody.Strip(err.Error()); strings.Contains(got, "echoed") || strings.Contains(got, "body=") {
			t.Errorf("%s: the body stays in %q", name, got)
		}
	}
}
