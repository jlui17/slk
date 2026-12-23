package cache

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// A thread's latest session is kept for that thread, seen by every slk
// on the cache; a write that changes it moves the pins' version, one
// that changes nothing and the items' writes do not; a new session
// replaces the one before and its items.
func TestSessionRecords_KeptPerThreadAcrossSlks(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	a, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	b, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	at := time.Unix(1_800_000_000, 0)
	r := claudesession.Record{Team: "T1", Channel: "C1", Thread: "1.000100", SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Worktree: "slack-c1-1000100", Options: claudesession.Options{Model: "opus", Effort: "high", Mode: "plan", Where: "worktree", Chrome: "off", Fast: "on"},
		StartedAt: at, State: pinned.StateWorking, StateAt: at.Add(time.Minute)}
	version := func() int64 { v, _ := b.PinnedThreadsVersion(); return v }
	v0 := version()
	if err := a.SaveSessionRecord(r); err != nil {
		t.Fatal(err)
	}
	if err := a.SaveSessionRecord(r); err != nil {
		t.Fatal(err)
	}
	if v := version(); v != v0+1 {
		t.Errorf("version moved %d; want 1 (the second write changed nothing)", v-v0)
	}
	if err := a.SaveSessionItems("T1", "C1", "1.000100", r.SessionID, []byte(`{"v":1}`), "a1b2c3d4", 12); err != nil {
		t.Fatal(err)
	}
	if err := a.SaveSessionItems("T1", "C1", "1.000100", "another", []byte(`{"v":2}`), "e5f6a7b8", 3); err != nil {
		t.Fatal(err)
	}
	// The items' run and n come back with the record.
	r.ItemsRun, r.ItemsN = "a1b2c3d4", 12
	if v := version(); v != v0+1 {
		t.Errorf("the items moved the version")
	}
	got, err := b.SessionRecords("T1")
	if err != nil || len(got) != 1 || got[0] != r {
		t.Fatalf("the other slk reads %+v %v; want %+v", got, err, r)
	}
	if items, err := b.SessionItems("T1", "C1", "1.000100", r.SessionID); err != nil || string(items) != `{"v":1}` {
		t.Errorf("items %q %v", items, err)
	}
	// The same session's state moves; its items stay.
	r.State, r.Ended = pinned.StateFollowing, "Stopped by you."
	if err := b.SaveSessionRecord(r); err != nil {
		t.Fatal(err)
	}
	if items, _ := a.SessionItems("T1", "C1", "1.000100", r.SessionID); string(items) != `{"v":1}` {
		t.Errorf("a state change lost the items: %q", items)
	}
	// A new session replaces it and its items.
	old := r.SessionID
	r.SessionID, r.Worktree, r.Options.Where, r.Ended = claudesession.NewSessionID(), "", "folder", ""
	r.ItemsRun, r.ItemsN = "", 0
	if err := a.SaveSessionRecord(r); err != nil {
		t.Fatal(err)
	}
	if got, _ := b.SessionRecords("T1"); len(got) != 1 || got[0] != r {
		t.Errorf("%+v", got)
	}
	for _, id := range []string{old, r.SessionID} {
		if items, _ := b.SessionItems("T1", "C1", "1.000100", id); len(items) != 0 {
			t.Errorf("%s keeps items %q", id, items)
		}
	}
	if v := version(); v != v0+3 {
		t.Errorf("version moved %d; want 3", v-v0)
	}
	if got, _ := b.SessionRecords("T2"); len(got) != 0 {
		t.Errorf("another workspace reads %+v", got)
	}
}

// Each slk writes only what it knows of a session: its state, or one
// option, never the whole row from a copy that may be older.
func TestSessionRecords_StateAndOptionWritesLeaveTheRest(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	at := time.Unix(1_800_000_000, 0)
	r := claudesession.Record{Team: "T1", Channel: "C1", Thread: "1.000100", SessionID: claudesession.NewSessionID(), Folder: "/src/kiosk",
		Options: claudesession.Options{Model: "opus", Effort: "high", Mode: "auto", Where: "folder", Chrome: "off"}, StartedAt: at, State: pinned.StateWorking, StateAt: at}
	if err := db.SaveSessionRecord(r); err != nil {
		t.Fatal(err)
	}
	version := func() int64 { v, _ := db.PinnedThreadsVersion(); return v }
	v0 := version()
	if err := db.SaveSessionRecordOption("T1", "C1", "1.000100", r.SessionID, claudesession.OptionMode, "plan"); err != nil {
		t.Fatal(err)
	}
	if err := db.SaveSessionState("T1", "C1", "1.000100", r.SessionID, pinned.StateFollowing, at.Add(time.Minute), ""); err != nil {
		t.Fatal(err)
	}
	if err := db.SaveSessionState("T1", "C1", "1.000100", r.SessionID, pinned.StateFollowing, at.Add(time.Minute), ""); err != nil {
		t.Fatal(err)
	}
	// Another session's writes reach nothing.
	db.SaveSessionRecordOption("T1", "C1", "1.000100", claudesession.NewSessionID(), claudesession.OptionMode, "auto")
	if v := version(); v != v0+2 {
		t.Errorf("version moved %d; want 2", v-v0)
	}
	got, _ := db.SessionRecords("T1")
	r.Options.Mode, r.State, r.StateAt = "plan", pinned.StateFollowing, at.Add(time.Minute)
	if len(got) != 1 || got[0] != r {
		t.Errorf("%+v, want %+v", got, r)
	}
	// Fast mode goes off in a stopped session's record as its model changes
	// to one without it.
	if err := db.SaveSessionRecordOption("T1", "C1", "1.000100", r.SessionID, claudesession.OptionFast, "on"); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.SessionRecords("T1"); len(got) != 1 || got[0].Options.Fast != "on" || got[0].Options.Mode != "plan" {
		t.Errorf("after fast on: %+v", got)
	}
	if err := db.SaveSessionRecordOption("T1", "C1", "1.000100", r.SessionID, claudesession.OptionWhere, "worktree"); err == nil {
		t.Error("where changed after the start")
	}
}

// A record goes once its thread's unpin is past Undo (and the thread was
// not pinned again), and once its state has not moved for 30 days.
func TestPruneSessionRecords(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	now := time.Now()
	rec := func(thread string, stateAt time.Time, ended string) {
		if err := db.SavePinnedThread(pinned.Pin{Key: pinned.Key{Team: "T1", Channel: "C1", Thread: thread}, PinnedAt: stateAt}); err != nil {
			t.Fatal(err)
		}
		if err := db.SaveSessionRecord(claudesession.Record{Team: "T1", Channel: "C1", Thread: thread, SessionID: claudesession.NewSessionID(),
			Folder: "/src", Options: claudesession.DefaultOptions, StartedAt: stateAt, State: pinned.StateFollowing, StateAt: stateAt, Ended: ended}); err != nil {
			t.Fatal(err)
		}
	}
	rec("1.000100", now, "")                                      // unpinned: goes once past Undo
	rec("1.000200", now, "")                                      // unpinned, then pinned again: stays
	rec("1.000300", now, "")                                      // pinned: stays
	rec("1.000400", now.Add(-31*24*time.Hour), "Stopped by you.") // ended 31 days ago: goes
	rec("1.000500", now.Add(-31*24*time.Hour), "")                // between turns for 31 days, still running: stays
	for _, th := range []string{"1.000100", "1.000200"} {
		if err := db.UnpinThread("T1", "C1", th); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.SavePinnedThread(pinned.Pin{Key: pinned.Key{Team: "T1", Channel: "C1", Thread: "1.000200"}, PinnedAt: now}); err != nil {
		t.Fatal(err)
	}
	kept := func() string {
		got, _ := db.SessionRecords("T1")
		var threads []string
		for _, r := range got {
			threads = append(threads, r.Thread)
		}
		return strings.Join(threads, " ")
	}
	idle := now.Add(-30 * 24 * time.Hour)
	// Undo can still take the unpin back: it stays.
	if err := db.PruneSessionRecords(now.Add(-time.Hour), idle); err != nil {
		t.Fatal(err)
	}
	if got, want := kept(), "1.000100 1.000200 1.000300 1.000500"; got != want {
		t.Errorf("within Undo kept %q, want %q", got, want)
	}
	// The clock is read again: an unpin is stamped with the second it
	// was made in, which is the one after now's when a second ended
	// between the two.
	if err := db.PruneSessionRecords(time.Now().Add(time.Second), idle); err != nil {
		t.Fatal(err)
	}
	if got, want := kept(), "1.000200 1.000300 1.000500"; got != want {
		t.Errorf("past Undo kept %q, want %q", got, want)
	}
}

// A cache.db whose table an earlier build of the session records made,
// without unpinned_at, gains the column as it opens: an unpin works.
func TestSessionRecords_ATableWithoutUnpinnedAtGainsIt(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.conn.Exec(`ALTER TABLE pinned_thread_sessions DROP COLUMN unpinned_at`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = New(path); err != nil {
		t.Fatalf("open: %v", err)
	}
	defer db.Close()
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1.000100"}
	if err := db.SavePinnedThread(pinned.Pin{Key: k, PinnedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	if err := db.UnpinThread("T1", "C1", k.Thread); err != nil {
		t.Errorf("unpin: %v", err)
	}
	if err := db.PruneSessionRecords(time.Now(), time.Now()); err != nil {
		t.Errorf("prune: %v", err)
	}
}
