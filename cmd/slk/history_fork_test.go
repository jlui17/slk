package main

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/gammons/slk/internal/usernames"
)

// TestFetchThreadReplies_ThreadLongerThanOnePageInOrder is the regression
// for a 1735-reply thread whose open panel ended two weeks back, with
// today's replies out of sight. For a thread longer than one page, Slack
// sends the newest page first and then pages back in time, each page in
// ascending order and each led by the parent (seen live: page 1 held the
// parent and the newest 1000 replies, page 2 the parent and the oldest
// 740). Joined in arrival order, the panel showed the newest replies, the
// parent again, then the oldest, so its bottom row sat two weeks back.
func TestFetchThreadReplies_ThreadLongerThanOnePageInOrder(t *testing.T) {
	db := newTestDB(t)
	const parent = "1700000000.000100"
	reply := func(ts string) string {
		return `{"type":"message","user":"U2","ts":"` + ts + `","thread_ts":"` + parent + `","text":"r"}`
	}
	parentJSON := `{"type":"message","user":"U1","ts":"` + parent + `","thread_ts":"` + parent + `","text":"p","reply_count":4}`

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.FormValue("cursor") == "" { // newest page first
			_, _ = w.Write([]byte(`{"ok":true,"has_more":true,"response_metadata":{"next_cursor":"older"},"messages":[` +
				parentJSON + `,` + reply("1700000003.000100") + `,` + reply("1700000004.000100") + `]}`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true,"has_more":false,"messages":[` +
			parentJSON + `,` + reply("1700000001.000100") + `,` + reply("1700000002.000100") + `]}`))
	}))
	defer srv.Close()

	replies := fetchThreadReplies(newTestClient(t, srv), "C1", parent, db, usernames.NewStore(), "15:04", nil, nil)

	var got []string
	for _, r := range replies {
		got = append(got, r.TS)
	}
	want := []string{"1700000001.000100", "1700000002.000100", "1700000003.000100", "1700000004.000100"}
	if !slices.Equal(got, want) {
		t.Errorf("thread panel replies = %v, want %v", got, want)
	}
}

// A thread fetch Slack answers with thread_not_found says the thread is
// gone (its first message was deleted), which closes the open thread
// (ui.ThreadRepliesLoadedMsg.Gone). A fetch that failed any other way
// says nothing about the thread, and neither does one that worked.
func TestThreadGone_OnlyWhenSlackSaysSo(t *testing.T) {
	const parent = "1700000000.000100"
	for _, c := range []struct {
		name string
		body string
		gone bool
	}{
		{"Slack has no such thread", `{"ok":false,"error":"thread_not_found"}`, true},
		{"Slack has no such conversation", `{"ok":false,"error":"channel_not_found"}`, false},
		{"Slack refused for another reason", `{"ok":false,"error":"internal_error"}`, false},
		{"the thread is there", `{"ok":true,"has_more":false,"messages":[{"type":"message","user":"U1","ts":"` + parent + `","text":"p"}]}`, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(c.body))
			}))
			defer srv.Close()
			replies, err := fetchThreadRepliesErr(newTestClient(t, srv), "C1", parent, newTestDB(t), usernames.NewStore(), "15:04", nil, nil)
			if got := threadGone(err); got != c.gone {
				t.Errorf("gone %v, want %v (replies %v, err %v)", got, c.gone, replies, err)
			}
			if c.gone && replies != nil {
				t.Errorf("a thread that is gone came with replies %v", replies)
			}
		})
	}
}
