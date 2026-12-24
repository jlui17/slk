package slackclient

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/slack-go/slack"
)

// slowConvAPI serves users.conversations the way a big or busy
// workspace does: the first request is answered with a 429, then
// the pages arrive one channel each, every page taking delay.
type slowConvAPI struct {
	mockSlackAPI
	retryAfter time.Duration
	pages      int
	delay      time.Duration
	calls      int
}

func (m *slowConvAPI) GetConversationsForUserContext(ctx context.Context, params *slack.GetConversationsForUserParameters) ([]slack.Channel, string, error) {
	m.calls++
	if m.calls == 1 && m.retryAfter > 0 {
		return nil, "", &slack.RateLimitedError{RetryAfter: m.retryAfter}
	}
	select {
	case <-ctx.Done():
		return nil, "", ctx.Err()
	case <-time.After(m.delay):
	}
	page := len(params.Cursor) + 1 // cursor grows one byte per page
	next := ""
	if page < m.pages {
		next = params.Cursor + "x"
	}
	return []slack.Channel{{GroupConversation: slack.GroupConversation{Conversation: slack.Conversation{ID: fmt.Sprintf("C%d", page)}}}}, next, nil
}

// The boot path's users.conversations walk: a 429 sleep and four
// pages that together take longer than the page bound, while no single
// page does. Under one deadline over the whole walk (what connect.go
// did before), this returned context deadline exceeded and boot fell
// back to userBoot's subset of conversations.
func TestGetChannels_PageTimeoutBoundsPagesNotTheWalk(t *testing.T) {
	c := &Client{api: &slowConvAPI{retryAfter: 150 * time.Millisecond, pages: 4, delay: 60 * time.Millisecond}}
	c.SetPageTimeout(100 * time.Millisecond)
	channels, err := c.GetChannels(context.Background())
	if err != nil || len(channels) != 4 {
		t.Fatalf("GetChannels = %d channels, err %v; want all 4 pages", len(channels), err)
	}
}

// A page that never answers still fails at the page bound, so a wedged
// server cannot hang the boot.
func TestGetChannels_HungPageFailsAtPageTimeout(t *testing.T) {
	c := &Client{api: &slowConvAPI{pages: 2, delay: time.Hour}}
	c.SetPageTimeout(50 * time.Millisecond)
	start := time.Now()
	_, err := c.GetChannels(context.Background())
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want context deadline exceeded", err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("hung page took %s to fail, want about the 50ms bound", took)
	}
}

// The walk's second page is written on the kept-alive connection its
// first page was answered on, and the server closes that connection
// without answering: what the client of a server (or a proxy) that
// closes an idle connection sees when its request crosses the close.
// The page is asked again on a new connection and the walk ends whole;
// it used to fail with EOF, and boot fell back to userBoot's subset of
// conversations.
func TestGetChannels_PageOnAConnectionTheServerClosedIsAskedAgain(t *testing.T) {
	var mu sync.Mutex
	var asked []string
	page := func(id, next string) string {
		return fmt.Sprintf(`{"ok":true,"channels":[{"id":%q}],"response_metadata":{"next_cursor":%q}}`, id, next)
	}
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cursor := r.PostFormValue("cursor")
		if _, sent := r.Header["Idempotency-Key"]; sent {
			t.Errorf("the request for page %q carries an Idempotency-Key header, which Slack's client never sends", cursor)
		}
		mu.Lock()
		asked = append(asked, cursor)
		closes := cursor == "page-2" && len(asked) == 2
		mu.Unlock()
		if closes {
			conn, _, err := w.(http.Hijacker).Hijack()
			if err != nil {
				t.Errorf("hijack: %v", err)
				return
			}
			conn.Close()
			return
		}
		if cursor == "" {
			fmt.Fprint(w, page("C1", "page-2"))
			return
		}
		fmt.Fprint(w, page("C2", ""))
	}))
	defer srv.Close()
	addr := srv.Listener.Addr().String()
	c := NewTestClient("xoxc-test", "d-test", WithInnerTransport(&http.Transport{
		DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, network, addr)
		},
		//nolint:gosec // dialing a local httptest server with a self-signed cert
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
	}))

	channels, err := c.GetChannels(context.Background())
	if err != nil || len(channels) != 2 {
		t.Fatalf("GetChannels = %d channels, err %v; want both pages", len(channels), err)
	}
	mu.Lock()
	defer mu.Unlock()
	if want := []string{"", "page-2", "page-2"}; !slices.Equal(asked, want) {
		t.Errorf("pages asked = %q, want %q: the second once on the closed connection and once more", asked, want)
	}
}
