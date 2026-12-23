package cache

import (
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// TestUpsertMessages_MatchesIndividualUpserts pins UpsertMessages to
// N-times-UpsertMessage semantics. The two share upsertMessageSQL; this
// pins what the batch adds around it (one statement per row, in one
// transaction). Covers both the insert branch and the on-conflict
// update branch (including created_at surviving the update).
func TestUpsertMessages_MatchesIndividualUpserts(t *testing.T) {
	individual := setupDBWithWorkspace(t)
	defer individual.Close()
	batched := setupDBWithWorkspace(t)
	defer batched.Close()

	seed := Message{TS: "1.000000", ChannelID: "C1", WorkspaceID: "T1",
		UserID: "U1", Text: "original", CreatedAt: 100}
	for _, db := range []*DB{individual, batched} {
		if err := db.UpsertMessage(seed); err != nil {
			t.Fatalf("seeding: %v", err)
		}
	}

	msgs := []Message{
		// Conflict with the seed: every updatable column changed, plus
		// a created_at the update must NOT take.
		{TS: "1.000000", ChannelID: "C1", WorkspaceID: "T1", UserID: "U2",
			Text: "edited", ThreadTS: "1.000000", ReplyCount: 3,
			EditedAt: "2.000000", IsDeleted: true, RawJSON: `{"a":1}`,
			CreatedAt: 999, Subtype: "thread_broadcast"},
		{TS: "2.000000", ChannelID: "C1", WorkspaceID: "T1", UserID: "U1",
			Text: "plain", CreatedAt: 200},
		{TS: "3.000000", ChannelID: "C1", WorkspaceID: "T1", UserID: "U3",
			Text: "reply", ThreadTS: "2.000000", CreatedAt: 300, RawJSON: `{"b":2}`},
	}

	for _, m := range msgs {
		if err := individual.UpsertMessage(m); err != nil {
			t.Fatalf("UpsertMessage: %v", err)
		}
	}
	if err := batched.UpsertMessages(msgs); err != nil {
		t.Fatalf("UpsertMessages: %v", err)
	}

	const all = `
		SELECT ts, channel_id, workspace_id, user_id, text, thread_ts, reply_count, edited_at, is_deleted, raw_json, created_at, subtype
		FROM messages ORDER BY ts`
	want, err := individual.queryMessages(all)
	if err != nil {
		t.Fatalf("reading individual rows: %v", err)
	}
	got, err := batched.queryMessages(all)
	if err != nil {
		t.Fatalf("reading batched rows: %v", err)
	}
	if len(want) != 3 {
		t.Fatalf("individual rows = %d, want 3", len(want))
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("batched rows differ from individual upserts:\ngot:  %+v\nwant: %+v", got, want)
	}
	if want[0].CreatedAt != 100 {
		t.Errorf("conflict update overwrote created_at: got %d, want 100", want[0].CreatedAt)
	}
}

func TestUpsertMessages_EmptyBatchIsNoOp(t *testing.T) {
	db := setupDBWithWorkspace(t)
	defer db.Close()
	if err := db.UpsertMessages(nil); err != nil {
		t.Fatalf("UpsertMessages(nil): %v", err)
	}
}

// TestUpsertMessages_WaitsForAnotherWriter is the regression for a
// conversation that came back holding only its newest message: its
// history was fetched while another connection was writing, and the
// batch lost every row at once, with no wait and no error. The batch's
// handle is opened on a file that exists, as every slk's after the
// first is, so its connection has not used the search index yet (the
// handle that makes the file has: it made the index).
func TestUpsertMessages_WaitsForAnotherWriter(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	other, err := New(path)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer other.Close()
	if err := other.UpsertWorkspace(Workspace{ID: "T1", Name: "Test", Domain: "test"}); err != nil {
		t.Fatal(err)
	}
	db, err := New(path)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer db.Close()

	writing, err := other.conn.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := writing.Exec(`UPDATE workspaces SET name = name`); err != nil {
		t.Fatal(err)
	}
	written := make(chan error, 1)
	time.AfterFunc(100*time.Millisecond, func() { written <- writing.Commit() })

	msgs := benchMessages(3)
	if err := db.UpsertMessages(msgs); err != nil {
		t.Fatalf("UpsertMessages: %v", err)
	}
	if err := <-written; err != nil {
		t.Fatalf("the other writer's commit: %v", err)
	}
	var kept int
	if err := db.conn.QueryRow(`SELECT COUNT(*) FROM messages`).Scan(&kept); err != nil {
		t.Fatal(err)
	}
	if kept != len(msgs) {
		t.Errorf("a batch of %d written while another connection held the write lock kept %d", len(msgs), kept)
	}
}

// A row the cache refuses is the batch's error, so a caller knows not
// every message was kept; the rows beside it are written all the same.
func TestUpsertMessages_ReportsARowItCouldNotWrite(t *testing.T) {
	db := setupDBWithWorkspace(t)
	defer db.Close()
	if _, err := db.conn.Exec(`
		CREATE TRIGGER refuse_one BEFORE INSERT ON messages WHEN new.ts = '2.000000'
		BEGIN SELECT RAISE(ABORT, 'refused by the test'); END`); err != nil {
		t.Fatal(err)
	}
	err := db.UpsertMessages([]Message{
		{TS: "1.000000", ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "one"},
		{TS: "2.000000", ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "two"},
		{TS: "3.000000", ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "three"},
	})
	if !errors.Is(err, ErrMessagesRefused) || !strings.Contains(err.Error(), "refused by the test") {
		t.Errorf("UpsertMessages with a refused row answered %v; want the row's error, under ErrMessagesRefused", err)
	}
	rows, rerr := db.GetMessages("C1", 50, "")
	if rerr != nil {
		t.Fatal(rerr)
	}
	if len(rows) != 2 {
		t.Errorf("kept %d rows beside the refused one, want 2", len(rows))
	}
}

func benchMessages(n int) []Message {
	msgs := make([]Message, 0, n)
	for i := 0; i < n; i++ {
		msgs = append(msgs, Message{
			TS:          fmt.Sprintf("%d.%06d", 1700000000+i, i),
			ChannelID:   "C1",
			WorkspaceID: "T1",
			UserID:      "U1",
			Text:        "benchmark message body",
			RawJSON:     `{"type":"message","text":"benchmark message body"}`,
			CreatedAt:   int64(1700000000 + i),
		})
	}
	return msgs
}

func newBenchDB(b *testing.B) *DB {
	b.Helper()
	db, err := New(filepath.Join(b.TempDir(), "bench.db"))
	if err != nil {
		b.Fatalf("New: %v", err)
	}
	b.Cleanup(func() { db.Close() })
	return db
}

func BenchmarkUpsertMessage500Individual(b *testing.B) {
	db := newBenchDB(b)
	msgs := benchMessages(500)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		for _, m := range msgs {
			if err := db.UpsertMessage(m); err != nil {
				b.Fatal(err)
			}
		}
	}
}

func BenchmarkUpsertMessages500Batched(b *testing.B) {
	db := newBenchDB(b)
	msgs := benchMessages(500)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if err := db.UpsertMessages(msgs); err != nil {
			b.Fatal(err)
		}
	}
}

// TestUpsertMessages_KeepsStoredRoomWhenRewrittenWithoutOne is upstream's
// TestUpsertMessage_KeepsStoredRoomWhenRewrittenWithoutOne through the
// batch, which is the write path for history, thread replies and
// bootstrap history: a typed rewrite of a huddle message keeps the room
// it does not carry, a newer room replaces the stored one, and a row
// without valid JSON still upserts. Each step's rows are also compared
// with what UpsertMessage writes for the same rows.
func TestUpsertMessages_KeepsStoredRoomWhenRewrittenWithoutOne(t *testing.T) {
	individual := setupDBWithWorkspace(t)
	defer individual.Close()
	batched := setupDBWithWorkspace(t)
	defer batched.Close()
	write := func(msgs ...Message) {
		t.Helper()
		for _, m := range msgs {
			if err := individual.UpsertMessage(m); err != nil {
				t.Fatalf("UpsertMessage: %v", err)
			}
		}
		if err := batched.UpsertMessages(msgs); err != nil {
			t.Fatalf("UpsertMessages: %v", err)
		}
		const all = `
			SELECT ts, channel_id, workspace_id, user_id, text, thread_ts, reply_count, edited_at, is_deleted, raw_json, created_at, subtype
			FROM messages ORDER BY ts`
		want, err := individual.queryMessages(all)
		if err != nil {
			t.Fatal(err)
		}
		got, err := batched.queryMessages(all)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("batched rows differ from individual upserts:\ngot:  %+v\nwant: %+v", got, want)
		}
	}
	withRoom := `{"ts":"1.000000","subtype":"huddle_thread","room":{"created_by":"UFAKE0001","has_ended":false}}`
	typed := `{"ts":"1.000000","subtype":"huddle_thread","text":"edited"}`
	write(Message{TS: "1.000000", ChannelID: "C1", WorkspaceID: "T1", RawJSON: withRoom, Subtype: "huddle_thread"})
	write(Message{TS: "1.000000", ChannelID: "C1", WorkspaceID: "T1", RawJSON: typed, Subtype: "huddle_thread"})
	var n int
	if err := batched.conn.QueryRow(`SELECT json_extract(raw_json,'$.room.created_by') = 'UFAKE0001' AND json_extract(raw_json,'$.text') = 'edited' FROM messages WHERE ts='1.000000'`).Scan(&n); err != nil || n != 1 {
		got, _ := batched.GetMessage("C1", "1.000000")
		t.Errorf("raw_json after typed rewrite = %s, want new text and the old room", got.RawJSON)
	}

	newer := `{"ts":"1.000000","room":{"created_by":"UFAKE0001","has_ended":true}}`
	write(Message{TS: "1.000000", ChannelID: "C1", WorkspaceID: "T1", RawJSON: newer, Subtype: "huddle_thread"})
	if err := batched.conn.QueryRow(`SELECT json_extract(raw_json,'$.room.has_ended') FROM messages WHERE ts='1.000000'`).Scan(&n); err != nil || n != 1 {
		t.Errorf("newer room not stored (has_ended=%d, err=%v)", n, err)
	}

	write(Message{TS: "2.000000", ChannelID: "C1", WorkspaceID: "T1", RawJSON: ""})
	write(Message{TS: "2.000000", ChannelID: "C1", WorkspaceID: "T1", RawJSON: "not json"})
	if got, err := batched.GetMessage("C1", "2.000000"); err != nil || got.RawJSON != "not json" {
		t.Errorf("upsert over empty raw_json: row %+v, err %v", got, err)
	}
}
