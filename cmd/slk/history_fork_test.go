package main

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/usernames"
)

// TestFetchChannelMessages_KeptWhileAnotherSlkWrites is the regression
// for a conversation that came back to its newest message alone, under
// the "new" line, with the history it had shown gone: the history was
// fetched while another writer held the cache, none of it was kept, and
// the conversation was stamped read from Slack all the same, so its next
// opening drew the cache. What a fetch shows is what the cache then
// holds. The slk here is not the one that made the cache file, as in
// TestUpsertMessages_WaitsForAnotherWriter (internal/cache).
func TestFetchChannelMessages_KeptWhileAnotherSlkWrites(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	first, err := cache.New(path)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}
	defer first.Close()
	if err := first.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "T"}); err != nil {
		t.Fatal(err)
	}
	if err := first.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	db, err := cache.New(path)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}
	defer db.Close()

	raw, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	writer, err := raw.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()

	// The other writer takes the cache as Slack answers and keeps it
	// while the fetch writes what Slack sent.
	written := make(chan error, 1)
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := writer.ExecContext(context.Background(), `BEGIN IMMEDIATE`); err != nil {
			t.Errorf("the other writer's begin: %v", err)
		}
		time.AfterFunc(100*time.Millisecond, func() {
			_, err := writer.ExecContext(context.Background(), `COMMIT`)
			written <- err
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true,"messages":[
			{"type":"message","user":"U1","ts":"1700000003.000100","text":"three"},
			{"type":"message","user":"U1","ts":"1700000002.000100","text":"two"},
			{"type":"message","user":"U1","ts":"1700000001.000100","text":"one"}]}`))
	}))
	defer srv.Close()

	names := newUserNameStore(map[string]string{"U1": "Alice"})
	shown := fetchChannelMessages(newTestClient(t, srv), "C1", db, names, "15:04", nil, nil)
	if err := <-written; err != nil {
		t.Fatalf("the other writer's commit: %v", err)
	}
	kept := loadCachedMessages(db, "U0SELF", "C1", names, "15:04", nil)
	if len(shown) != 3 || len(kept) != len(shown) {
		t.Errorf("the fetch showed %d messages and the cache kept %d, want 3 and 3", len(shown), len(kept))
	}
}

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

// cacheFile is a cache in a file of its own with workspace T1 and
// channel C1 in it, and the file's path, so a test can also reach the
// file as another process does.
func cacheFile(t *testing.T) (*cache.DB, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := cache.New(path)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	if err := db.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "T"}); err != nil {
		t.Fatal(err)
	}
	if err := db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	return db, path
}

// cacheFileCount reads one number from the cache file at path, as
// another process does.
func cacheFileCount(t *testing.T, path, query string, n *int) error {
	t.Helper()
	raw, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	return raw.QueryRow(query).Scan(n)
}

// refuseMessageWrites makes the cache file at path refuse every new
// message row, as a write that fails does.
func refuseMessageWrites(t *testing.T, path string) {
	t.Helper()
	raw, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	if _, err := raw.Exec(`
		CREATE TRIGGER refuse_messages BEFORE INSERT ON messages
		BEGIN SELECT RAISE(ABORT, 'refused by the test'); END`); err != nil {
		t.Fatal(err)
	}
}

// A fetch whose messages the cache did not keep still returns them, to
// be drawn, and marks the channel neither synced nor whole up to its
// newest message, so its next opening asks Slack again. Stamped synced
// with nothing kept, the next opening within the fresh window, in this
// slk or another on the cache, drew "No messages yet" and asked Slack
// nothing. Every fetch that writes messages holds to it: a
// conversation's history, an older page, the messages around a link and
// a thread's replies. With the messages kept, each marks the channel
// whole up to the newest.
func TestFetches_MarkTheChannelOnlyWhenTheMessagesWereKept(t *testing.T) {
	const parent, newest = "1700000001.000100", "1700000002.000100"
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true,"has_more":false,"messages":[
			{"type":"message","user":"U1","ts":"` + parent + `","thread_ts":"` + parent + `","reply_count":1,"text":"The kiosk screens arrive on Thursday."},
			{"type":"message","user":"U2","ts":"` + newest + `","thread_ts":"` + parent + `","text":"I can be there from nine."}]}`))
	}))
	defer srv.Close()
	names := newUserNameStore(map[string]string{"U1": "ben", "U2": "cleo"})

	for _, c := range []struct {
		how   string
		fetch func(db *cache.DB) int
		want  int
	}{
		{"a conversation's history", func(db *cache.DB) int {
			return len(fetchChannelMessages(newTestClient(t, srv), "C1", db, names, "15:04", nil, nil))
		}, 2},
		{"an older page", func(db *cache.DB) int {
			return len(fetchOlderMessages(newTestClient(t, srv), "C1", "1700000009.000000", db, names, "15:04", nil))
		}, 2},
		// It asks for the page before the link and the page after,
		// and the fake Slack answers both alike.
		{"the messages around a link", func(db *cache.DB) int {
			return len(fetchMessagesAround(newTestClient(t, srv), "C1", parent, db, names, "15:04", nil))
		}, 4},
		// The fetch returns the replies without the thread's first message.
		{"a thread's replies", func(db *cache.DB) int {
			return len(fetchThreadReplies(newTestClient(t, srv), "C1", parent, db, names, "15:04", nil, nil))
		}, 1},
	} {
		t.Run(c.how, func(t *testing.T) {
			keeping, _ := cacheFile(t)
			c.fetch(keeping)
			if got := keeping.GetChannelLatestSyncedTS("C1"); got != newest {
				t.Errorf("latest_synced_ts = %q with the fetched messages kept, want %s", got, newest)
			}

			db, path := cacheFile(t)
			refuseMessageWrites(t, path)
			if got := c.fetch(db); got != c.want {
				t.Errorf("the fetch returned %d messages, want the %d Slack sent", got, c.want)
			}
			var kept int
			if err := cacheFileCount(t, path, `SELECT COUNT(*) FROM messages`, &kept); err != nil || kept != 0 {
				t.Fatalf("the cache kept %d messages (%v); the test means it to refuse them", kept, err)
			}
			if got := db.GetChannelSyncedAt("C1"); got != 0 {
				t.Errorf("synced_at = %d with none of the fetched messages in the cache, want 0: the next opening draws No messages yet and asks Slack nothing", got)
			}
			if got := db.GetChannelLatestSyncedTS("C1"); got != "" {
				t.Errorf("latest_synced_ts = %q with none of the fetched messages in the cache, want none", got)
			}
		})
	}
}
