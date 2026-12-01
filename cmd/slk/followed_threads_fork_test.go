package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/notify"
	"github.com/gammons/slk/internal/service"
	"github.com/slack-go/slack"
)

// TestOnMessage_ThreadReply_FollowedThreadWithoutRow: with
// on_thread_reply on, a reply in a thread the user follows notifies
// although thread_subscriptions has no row for it (the fork has no boot
// sweep), because Slack's subscribed flag on the thread root says so; a
// reply in a thread the user does not follow does not. A row Slack's
// events wrote answers without asking, and a reply that would not
// notify in a followed thread either (the user's own, in a muted
// channel, during DND) asks Slack nothing. Every message has its own ts because notifyOnce is
// process-wide, keyed by (channel, ts).
func TestOnMessage_ThreadReply_FollowedThreadWithoutRow(t *testing.T) {
	const (
		followed   = "400.000"
		unfollowed = "500.000"
		tombstoned = "600.000"
	)
	cases := []struct {
		name      string
		user      string
		ts        string
		threadTS  string
		muted     bool
		dnd       bool
		want      bool
		wantAsked []string
	}{
		{"reply in a followed thread with no row", "U1", "400.001", followed, false, false, true, []string{followed}},
		{"reply in an unfollowed thread with no row", "U1", "500.001", unfollowed, false, false, false, []string{unfollowed}},
		{"reply in a thread the table says was unfollowed", "U1", "600.001", tombstoned, false, false, false, nil},
		{"own reply", "USELF", "400.002", followed, false, false, false, nil},
		{"reply in a muted channel", "U1", "400.003", followed, true, false, false, nil},
		{"reply during DND", "U1", "400.004", followed, false, true, false, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db := newTestDB(t)
			if err := db.UpsertThreadSubscription("T1", "C1", tombstoned, "", false); err != nil {
				t.Fatalf("UpsertThreadSubscription: %v", err)
			}
			out := filepath.Join(t.TempDir(), "notified")
			t.Setenv("SLK_TEST_NOTIFY_OUT", out)

			var asked []string
			h := &rtmEventHandler{
				db:              db,
				workspaceID:     "T1",
				currentUserID:   "USELF",
				userNames:       newUserNameStore(nil),
				channelTypes:    map[string]string{"C1": "channel"},
				channelNames:    map[string]string{"C1": "general"},
				isActive:        func() bool { return false },
				activeChannelID: func() string { return "C9" },
				wsCtx:           &WorkspaceContext{},
				notifier:        notify.New(true, `printf '%s\n' "$SLK_BODY" >> "$SLK_TEST_NOTIFY_OUT"`),
				notifyCfg:       config.Notifications{Enabled: true, OnThreadReply: true},
				followedThreads: followedThreadLookup{root: func(_ context.Context, channelID, threadTS string) (*slack.Message, error) {
					asked = append(asked, threadTS)
					return &slack.Message{Msg: slack.Msg{
						Channel: channelID, Timestamp: threadTS, ThreadTimestamp: threadTS,
						Subscribed: threadTS == followed, LastRead: "1.000",
					}}, nil
				}},
			}

			if tc.muted {
				h.wsCtx.MuteStore = service.NewMuteStore()
				h.wsCtx.MuteStore.ApplyPrefChange("muted_channels", "C1")
			}
			if tc.dnd {
				h.wsCtx.selfStatus.SetDND(true, time.Time{})
			}

			h.OnMessage("C1", tc.user, tc.ts, "hello", tc.threadTS, "", false, false, nil, slack.Blocks{}, nil, "", "")

			patience := time.Duration(0)
			if tc.want {
				patience = 5 * time.Second
			}
			body := notifiedOutput(out, "hello", patience)
			if got := strings.Contains(body, "hello"); got != tc.want {
				t.Errorf("notified = %v, want %v; output: %q", got, tc.want, body)
			}
			if strings.Join(asked, ",") != strings.Join(tc.wantAsked, ",") {
				t.Errorf("asked Slack about %v, want %v", asked, tc.wantAsked)
			}
		})
	}
}

// A busy thread costs one lookup: the answer is kept for the session,
// and a followed thread's row answers from then on.
func TestInFollowedThread_AsksOncePerThread(t *testing.T) {
	db := newTestDB(t)
	asked := 0
	h := &rtmEventHandler{db: db, workspaceID: "T1", currentUserID: "USELF",
		followedThreads: followedThreadLookup{root: func(_ context.Context, channelID, threadTS string) (*slack.Message, error) {
			asked++
			return &slack.Message{Msg: slack.Msg{
				Channel: channelID, Timestamp: threadTS, ThreadTimestamp: threadTS,
				Subscribed: threadTS == "400.000", LastRead: "400.000",
			}}, nil
		}}}
	for range 3 {
		if !h.inFollowedThread("C1", "400.000") {
			t.Fatal("followed thread read as not followed")
		}
		if h.inFollowedThread("C1", "500.000") {
			t.Fatal("unfollowed thread read as followed")
		}
	}
	if asked != 2 {
		t.Errorf("asked Slack %d times, want 2 (once per thread)", asked)
	}
	if active, known, _ := db.ThreadSubscriptionState("T1", "C1", "400.000"); !known || !active {
		t.Errorf("followed thread's row: active=%v known=%v, want an active row", active, known)
	}
	if _, known, _ := db.ThreadSubscriptionState("T1", "C1", "500.000"); known {
		t.Error("an unfollowed thread got a row")
	}
}

// The lookup runs on the workspace's WebSocket event goroutine, and the
// API client has no timeout of its own. A conversations.replies that
// never answers must cost one eventFetchTimeout, not the workspace's
// event loop: OnMessage returns, the reply does not notify, the failure
// is not remembered, and the next reply in the thread asks again and
// notifies when Slack answers.
func TestOnMessage_ThreadReply_HungLookupDoesNotStallTheEventLoop(t *testing.T) {
	setEventFetchTimeout(t, 200*time.Millisecond)
	var calls atomic.Int32
	release := make(chan struct{})
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/conversations.replies" {
			_, _ = w.Write([]byte(`{"ok":false,"error":"unexpected"}`))
			return
		}
		if calls.Add(1) == 1 {
			select {
			case <-release:
			case <-r.Context().Done():
			}
			return
		}
		_, _ = w.Write([]byte(`{"ok":true,"messages":[{"type":"message","ts":"700.000","thread_ts":"700.000","user":"U1","text":"root","subscribed":true,"last_read":"700.000"}]}`))
	}))
	t.Cleanup(srv.Close)
	t.Cleanup(func() { close(release) })

	db := newTestDB(t)
	out := filepath.Join(t.TempDir(), "notified")
	t.Setenv("SLK_TEST_NOTIFY_OUT", out)
	h := &rtmEventHandler{
		db:              db,
		workspaceID:     "T1",
		currentUserID:   "USELF",
		userNames:       newUserNameStore(nil),
		channelTypes:    map[string]string{"C1": "channel"},
		channelNames:    map[string]string{"C1": "general"},
		isActive:        func() bool { return false },
		activeChannelID: func() string { return "C9" },
		wsCtx:           &WorkspaceContext{},
		notifier:        notify.New(true, `printf '%s\n' "$SLK_BODY" >> "$SLK_TEST_NOTIFY_OUT"`),
		notifyCfg:       config.Notifications{Enabled: true, OnThreadReply: true},
		followedThreads: newFollowedThreadLookup(newTestClient(t, srv)),
	}

	onMessage := func(ts, text string) {
		t.Helper()
		done := make(chan struct{})
		go func() {
			defer close(done)
			h.OnMessage("C1", "U1", ts, text, "700.000", "", false, false, nil, slack.Blocks{}, nil, "", "")
		}()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatalf("OnMessage(%s) still blocked 5s in, on a lookup capped at %s", ts, eventFetchTimeout)
		}
	}

	onMessage("700.001", "first reply")
	if body := notifiedOutput(out, "first reply", 0); strings.Contains(body, "first reply") {
		t.Errorf("a reply notified although its thread lookup failed: %q", body)
	}
	if _, ok := h.followedThreads.answers["C1/700.000"]; ok {
		t.Error("the failed lookup was remembered; the next reply would not ask again")
	}

	onMessage("700.002", "second reply")
	if body := notifiedOutput(out, "second reply", 5*time.Second); !strings.Contains(body, "second reply") {
		t.Errorf("the next reply in the followed thread did not notify: %q", body)
	}
	if n := calls.Load(); n != 2 {
		t.Errorf("conversations.replies called %d times, want 2 (the failure is not remembered)", n)
	}
}

// setEventFetchTimeout shortens eventFetchTimeout for one test.
func setEventFetchTimeout(t *testing.T, d time.Duration) {
	t.Helper()
	old := eventFetchTimeout
	eventFetchTimeout = d
	t.Cleanup(func() { eventFetchTimeout = old })
}
