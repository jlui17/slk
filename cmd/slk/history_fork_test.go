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
