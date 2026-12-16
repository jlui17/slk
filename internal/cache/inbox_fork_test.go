package cache

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

// inboxDB is a cache with a channel and a direct message in T1, a
// channel in T2, and messages in each.
func inboxDB(t *testing.T) *DB {
	t.Helper()
	db := setupDBWithWorkspace(t)
	t.Cleanup(func() { db.Close() })
	if err := db.UpsertWorkspace(Workspace{ID: "T2", Name: "Other"}); err != nil {
		t.Fatal(err)
	}
	for _, ch := range []Channel{
		{ID: "C1", WorkspaceID: "T1", Name: "kiosk", Type: "channel"},
		{ID: "D1", WorkspaceID: "T1", Name: "Rowan", Type: "dm"},
		{ID: "C9", WorkspaceID: "T2", Name: "elsewhere", Type: "channel"},
	} {
		if err := db.UpsertChannel(ch); err != nil {
			t.Fatal(err)
		}
	}
	for _, m := range []Message{
		{TS: "1700000000.000100", ChannelID: "C1", WorkspaceID: "T1", UserID: "U2", Text: "can you look at the labels?"},
		{TS: "1700000000.000200", ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "on it", ThreadTS: "1700000000.000100"},
		{TS: "1700000000.000300", ChannelID: "D1", WorkspaceID: "T1", UserID: "U2", Text: "lunch?"},
		{TS: "1700000000.000400", ChannelID: "C9", WorkspaceID: "T2", UserID: "U1", Text: "elsewhere"},
		{TS: "1690000000.000100", ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "long ago"},
		{TS: "1700000000.000500", ChannelID: "C1", WorkspaceID: "T1", UserID: "U2", Text: "gone", IsDeleted: true},
	} {
		if err := db.UpsertMessage(m); err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func inboxTS(ms []core.InboxMessage) string {
	var out []string
	for _, m := range ms {
		out = append(out, fmt.Sprintf("%s/%s/%s %s %s %q", m.ChannelID, m.ThreadTS, m.TS, m.ChannelType, m.UserID, m.Text))
	}
	return strings.Join(out, "; ")
}

// The asks are the counted messages of the workspace in the window, with
// their author and text when the cache has them, and without a deleted
// message or another workspace's.
func TestInboxAsks(t *testing.T) {
	db := inboxDB(t)
	for _, c := range [][2]string{{"C1", "1700000000.000100"}, {"D1", "1700000000.000300"}, {"C9", "1700000000.000400"}, {"C1", "1690000000.000100"}, {"C1", "1700000000.000500"}, {"C1", "1700000000.000600"}} {
		if err := db.CountChannelMention(c[0], c[1]); err != nil {
			t.Fatal(err)
		}
	}
	got, err := db.InboxAsks("T1", "1700000000")
	if err != nil {
		t.Fatal(err)
	}
	want := `C1//1700000000.000100 channel U2 "can you look at the labels?"; D1//1700000000.000300 dm U2 "lunch?"; C1//1700000000.000600 channel  ""`
	if s := inboxTS(got); s != want {
		t.Errorf("asks\n got %s\nwant %s", s, want)
	}
}

// What the reader wrote is theirs in the workspace and the window; what
// they reacted to is found by their id in the reaction's users.
func TestInboxWrittenAndReacted(t *testing.T) {
	db := inboxDB(t)
	got, err := db.InboxWritten("T1", "U1", "1700000000")
	if err != nil {
		t.Fatal(err)
	}
	if s, want := inboxTS(got), `C1/1700000000.000100/1700000000.000200  U1 ""`; s != want {
		t.Errorf("written\n got %s\nwant %s", s, want)
	}
	for _, r := range []struct {
		ts, ch, emoji string
		users         []string
	}{
		{"1700000000.000100", "C1", "eyes", []string{"U2", "U1"}},
		{"1700000000.000100", "C1", "tada", []string{"U1"}},
		{"1700000000.000300", "D1", "wave", []string{"U11"}},
		{"1690000000.000100", "C1", "eyes", []string{"U1"}},
	} {
		if err := db.UpsertReaction(r.ts, r.ch, r.emoji, r.users, len(r.users)); err != nil {
			t.Fatal(err)
		}
	}
	got, err = db.InboxReacted("U1", "1700000000")
	if err != nil {
		t.Fatal(err)
	}
	if s, want := inboxTS(got), `C1//1700000000.000100   ""`; s != want {
		t.Errorf("reacted\n got %s\nwant %s", s, want)
	}
}

// The newest message of a conversation is its newest one outside a
// thread that is not deleted.
func TestInboxNewest(t *testing.T) {
	db := inboxDB(t)
	got, err := db.InboxNewest([]string{"C1", "D1", "C7"})
	if err != nil {
		t.Fatal(err)
	}
	want := `C1//1700000000.000100  U2 "can you look at the labels?"; D1//1700000000.000300  U2 "lunch?"`
	if s := inboxTS(got); s != want {
		t.Errorf("newest\n got %s\nwant %s", s, want)
	}
}

// A row marked done is kept per workspace, conversation and thread; a
// second mark replaces the first.
func TestInboxDone(t *testing.T) {
	db := inboxDB(t)
	for _, d := range [][4]string{{"T1", "C1", "", "1.0"}, {"T1", "C1", "5.0", "6.0"}, {"T2", "C9", "", "2.0"}, {"T1", "C1", "", "3.0"}} {
		if err := db.MarkInboxDone(d[0], d[1], d[2], d[3]); err != nil {
			t.Fatal(err)
		}
	}
	got, err := db.InboxDone("T1")
	if err != nil {
		t.Fatal(err)
	}
	var s []string
	for _, d := range got {
		if d.DoneAt == 0 {
			t.Errorf("%+v has no time", d)
		}
		s = append(s, d.ChannelID+"/"+d.ThreadTS+" "+d.AskTS)
	}
	if strings.Join(s, "; ") != "C1/ 3.0; C1/5.0 6.0" {
		t.Errorf("done %v", s)
	}
}

// A mark older than inboxDoneKeep goes when the next is made; a younger
// one stays.
func TestMarkInboxDone_ForgetsOldMarks(t *testing.T) {
	db := inboxDB(t)
	now := time.Now().Unix()
	for _, m := range []struct {
		channel string
		at      int64
	}{{"C1", now - inboxDoneKeep - 60}, {"D1", now - inboxDoneKeep + 3600}} {
		if _, err := db.conn.Exec(`INSERT INTO inbox_done (workspace_id, channel_id, thread_ts, ask_ts, done_at) VALUES ('T1', ?, '', '1.0', ?)`, m.channel, m.at); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.MarkInboxDone("T1", "C1", "5.0", "6.0"); err != nil {
		t.Fatal(err)
	}
	got, err := db.InboxDone("T1")
	if err != nil {
		t.Fatal(err)
	}
	var s []string
	for _, d := range got {
		s = append(s, d.ChannelID+"/"+d.ThreadTS)
	}
	if strings.Join(s, "; ") != "C1/5.0; D1/" {
		t.Errorf("marks %v", s)
	}
}

// BenchmarkInboxQueries is the four queries the Inbox runs after a new
// message, on a busy cache: 200 channels, 30 days of messages (60,000,
// 2,000 of them in the last day), 255 counted asks in the window,
// 3,000 reactions, and 40 unread conversations to find the newest
// message of.
func BenchmarkInboxQueries(b *testing.B) {
	db, err := New(":memory:")
	if err != nil {
		b.Fatal(err)
	}
	defer db.Close()
	if err := db.UpsertWorkspace(Workspace{ID: "T1", Name: "Test"}); err != nil {
		b.Fatal(err)
	}
	const now = 1700000000
	var channels, unread []string
	for c := range 200 {
		id := fmt.Sprintf("C%03d", c)
		channels = append(channels, id)
		if c%5 == 0 {
			unread = append(unread, id)
		}
		if err := db.UpsertChannel(Channel{ID: id, WorkspaceID: "T1", Name: "channel-" + id, Type: "channel"}); err != nil {
			b.Fatal(err)
		}
	}
	var msgs []Message
	for i := range 60000 {
		ts := fmt.Sprintf("%d.%06d", now-30*86400+i*43, i)
		m := Message{TS: ts, ChannelID: channels[i%200], WorkspaceID: "T1", UserID: fmt.Sprintf("U%d", i%30), Text: "an update on the labels"}
		if i%7 == 0 && i >= 200 {
			m.ThreadTS = msgs[i-200].TS // a reply in the same channel
		}
		msgs = append(msgs, m)
	}
	if err := db.UpsertMessages(msgs); err != nil {
		b.Fatal(err)
	}
	recent := msgs[len(msgs)-2000:]
	for i, m := range recent {
		if i%6 == 0 && i/6 < 300 {
			if err := db.CountChannelMention(m.ChannelID, m.TS); err != nil {
				b.Fatal(err)
			}
		}
	}
	for i, m := range msgs[len(msgs)-3000:] {
		users := []string{"U1", "U2"}
		if i%10 == 0 {
			users = append(users, "U9")
		}
		if err := db.UpsertReaction(m.TS, m.ChannelID, "eyes", users, len(users)); err != nil {
			b.Fatal(err)
		}
	}
	since := fmt.Sprint(now - 86400)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		asks, err1 := db.InboxAsks("T1", since)
		wrote, err2 := db.InboxWritten("T1", "U9", since)
		reacted, err3 := db.InboxReacted("U9", since)
		newest, err4 := db.InboxNewest(unread)
		if err := errors.Join(err1, err2, err3, err4); err != nil {
			b.Fatal(err)
		}
		if len(asks) == 0 || len(wrote) == 0 || len(reacted) == 0 || len(newest) != len(unread) {
			b.Fatalf("asks %d, wrote %d, reacted %d, newest %d", len(asks), len(wrote), len(reacted), len(newest))
		}
	}
}
