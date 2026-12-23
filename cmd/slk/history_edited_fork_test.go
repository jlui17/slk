package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/usernames"
	"github.com/slack-go/slack"
)

// Slack stamps an edited message with `edited: {user, ts}` wherever it
// sends the message: in conversations.history and conversations.replies
// as in a message_changed event. The "(edited)" mark follows that
// object however the message was loaded, as it does in the Slack app.

const (
	editedParentTS = "1700000000.000100"
	editedTS       = "1700000001.000100"
	plainTS        = "1700000002.000100"
)

// editedHistoryServer answers a history request with three channel
// messages and a replies request with a thread of three; in both the
// second was edited before slk ever saw it and the others were not.
func editedHistoryServer(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		msg := func(user, ts, text, more string) string {
			return `{"type":"message","user":"` + user + `","ts":"` + ts + `","text":"` + text + `"` + more + `}`
		}
		const edited = `,"edited":{"user":"U2","ts":"1700000005.000000"}`
		if strings.HasSuffix(r.URL.Path, "conversations.replies") {
			const thread = `,"thread_ts":"` + editedParentTS + `"`
			_, _ = w.Write([]byte(`{"ok":true,"messages":[` + msg("U1", editedParentTS, "first", thread) + `,` +
				msg("U2", editedTS, "second, reworded", thread+edited) + `,` + msg("U2", plainTS, "third", thread) + `]}`))
			return
		}
		// conversations.history answers newest first.
		_, _ = w.Write([]byte(`{"ok":true,"messages":[` + msg("U2", plainTS, "third", "") + `,` +
			msg("U2", editedTS, "second, reworded", edited) + `,` + msg("U1", editedParentTS, "first", "") + `]}`))
	}))
	t.Cleanup(srv.Close)
	return srv
}

// wantEditedMarks fails unless, of the messages loaded, the edited one
// is marked and no other is.
func wantEditedMarks(t *testing.T, how string, items []messages.MessageItem) {
	t.Helper()
	seen := false
	for _, m := range items {
		if m.TS == editedTS {
			seen = true
		}
		if want := m.TS == editedTS; m.IsEdited != want {
			t.Errorf("%s: message %s (%q) IsEdited = %v, want %v", how, m.TS, m.Text, m.IsEdited, want)
		}
	}
	if !seen {
		t.Errorf("%s: the edited message was not loaded (%d messages)", how, len(items))
	}
}

func TestEditedMark_OnMessagesEditedBeforeTheyWereLoaded(t *testing.T) {
	names := usernames.NewStore()
	loads := []struct {
		how  string
		load func(db *cache.DB) []messages.MessageItem
	}{
		{"channel history", func(db *cache.DB) []messages.MessageItem {
			return fetchChannelMessages(newTestClient(t, editedHistoryServer(t)), "C1", db, names, "15:04", nil, nil)
		}},
		{"older history", func(db *cache.DB) []messages.MessageItem {
			return fetchOlderMessages(newTestClient(t, editedHistoryServer(t)), "C1", "1700000009.000000", db, names, "15:04", nil)
		}},
		{"messages around a link", func(db *cache.DB) []messages.MessageItem {
			return fetchMessagesAround(newTestClient(t, editedHistoryServer(t)), "C1", editedTS, db, names, "15:04", nil)
		}},
		{"thread replies", func(db *cache.DB) []messages.MessageItem {
			replies, err := fetchThreadRepliesErr(newTestClient(t, editedHistoryServer(t)), "C1", editedParentTS, db, names, "15:04", nil, nil)
			if err != nil {
				t.Fatalf("fetchThreadRepliesErr: %v", err)
			}
			return replies
		}},
	}
	for _, l := range loads {
		t.Run(l.how, func(t *testing.T) {
			db := newTestDB(t)
			if err := db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
				t.Fatal(err)
			}
			wantEditedMarks(t, l.how, l.load(db))

			// What the fetch cached is what a restart, or a second slk
			// on the same cache, draws before any fetch of its own.
			cached := loadCachedMessages(db, "USELF", "C1", names, "15:04", nil)
			if l.how == "thread replies" {
				cached = loadCachedThreadReplies(db, "USELF", "C1", editedParentTS, names, "15:04", nil)
			}
			wantEditedMarks(t, l.how+", read back from the cache", cached)
		})
	}
}

// An edit that arrives while slk runs is drawn from the event; the cache
// row has to say so too, or the mark is gone after a restart and never
// shows in a second slk on the same cache.
func TestEditedMark_LiveEditIsMarkedWhenReadBackFromTheCache(t *testing.T) {
	h, db := echoCacheApp(t)
	cachedEdited := func() bool {
		t.Helper()
		for _, m := range loadCachedMessages(db, "USELF", echoChannel, newUserNameStore(nil), "3:04 PM", nil) {
			if m.TS == echoParentTS {
				return m.IsEdited
			}
		}
		t.Fatal("the message is gone from the cached channel feed")
		return false
	}
	if cachedEdited() {
		t.Fatal("a message nobody edited reads back from the cache as edited")
	}

	// A link preview landing is a change nobody edited.
	h.OnMessage(echoChannel, "U1", echoParentTS, "parent", echoParentTS, "", true, false, nil, slack.Blocks{}, unfurl, "", "")
	if cachedEdited() {
		t.Error("after a link preview landed, the message reads back from the cache as edited")
	}

	h.OnMessage(echoChannel, "U1", echoParentTS, "parent, reworded", echoParentTS, "", true, true, nil, slack.Blocks{}, nil, "", "")
	if !cachedEdited() {
		t.Error("after an edit event, the message reads back from the cache with no edited mark")
	}
}
