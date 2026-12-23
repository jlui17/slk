package cache

import (
	"path/filepath"
	"slices"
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
	moved := r
	moved.State, moved.StateAt = pinned.StateFollowing, at.Add(time.Minute)
	moved.Options.Mode = "auto" // a state write's own copy of the options, older than the row's: not written
	for range 2 {
		if err := db.SaveSessionState(moved); err != nil {
			t.Fatal(err)
		}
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

// Who ended a session, the question it waited on, slk's own continues and
// its decision to leave a lost turn waiting are kept: a state write keeps
// the first two, SaveSessionContinued the rest, and neither touches the
// other's columns nor another session's row.
func TestSessionRecords_KeepWhoEndedItAndSlksContinues(t *testing.T) {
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
	r.State, r.Question = pinned.StateAsks, "May it run Bash: ls?"
	if err := db.SaveSessionState(r); err != nil {
		t.Fatal(err)
	}
	r = r.ContinuedByItself(at.Add(time.Minute)).ContinuedByItself(at.Add(2 * time.Minute))
	for range 2 {
		if err := db.SaveSessionContinued(r); err != nil {
			t.Fatal(err)
		}
	}
	r.HaltWhy = "slk did not continue it by itself, because it already did so 3 times in 5 minutes and lost the session each time."
	for range 2 {
		if err := db.SaveSessionContinued(r); err != nil {
			t.Fatal(err)
		}
	}
	other := r
	other.SessionID = claudesession.NewSessionID()
	other.AutoContinueOpen, other.EndedBy, other.HaltWhy = false, claudesession.EndedByReader, ""
	db.SaveSessionContinued(other)
	db.SaveSessionState(other)
	if v := version(); v != v0+3 {
		t.Errorf("version moved %d; want 3", v-v0)
	}
	if got, _ := db.SessionRecords("T1"); len(got) != 1 || got[0] != r {
		t.Errorf("%+v, want %+v", got, r)
	}
	r.Ended, r.EndedBy, r.Question = "Stopped by you.", claudesession.EndedByReader, ""
	if err := db.SaveSessionState(r); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.SessionRecords("T1"); len(got) != 1 || got[0] != r {
		t.Errorf("%+v, want %+v", got, r)
	}
	// A new session of the thread starts with none of it.
	next := claudesession.Record{Team: "T1", Channel: "C1", Thread: "1.000100", SessionID: claudesession.NewSessionID(), Folder: "/src/kiosk",
		Options: r.Options, StartedAt: at.Add(time.Hour), State: pinned.StateWorking, StateAt: at.Add(time.Hour)}
	if err := db.SaveSessionRecord(next); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.SessionRecords("T1"); len(got) != 1 || got[0] != next {
		t.Errorf("%+v, want %+v", got, next)
	}
}

// slk's own continue is kept only while the stored row still reads lost
// and undecided, whatever the copy the asking slk holds: not once the
// reader ended it, a slk decided to leave it waiting, a continue of slk's
// own is open, or the thread has another session.
func TestSessionRecords_SlksContinueIsKeptOnlyWhileTheRowIsUndecided(t *testing.T) {
	at := time.Unix(1_800_000_000, 0)
	lost := claudesession.Record{Team: "T1", Channel: "C1", Thread: "1.000100", SessionID: claudesession.NewSessionID(), Folder: "/src/kiosk",
		Options: claudesession.Options{Model: "opus", Effort: "high", Mode: "auto", Where: "folder", Chrome: "off"}, StartedAt: at, State: pinned.StateWorking, StateAt: at}
	for _, c := range []struct {
		name string
		// stored changes the row after the asking slk took its copy.
		stored func(db *DB, r claudesession.Record)
		kept   bool
	}{
		{"nothing changed", func(*DB, claudesession.Record) {}, true},
		{"the reader ended it", func(db *DB, r claudesession.Record) {
			r.Ended, r.EndedBy = "Stopped by you.", claudesession.EndedByReader
			db.SaveSessionState(r)
		}, false},
		{"its host was stopped on request", func(db *DB, r claudesession.Record) {
			r.EndedBy = claudesession.EndedByHost
			db.SaveSessionState(r)
		}, false},
		{"a slk decided to leave it waiting", func(db *DB, r claudesession.Record) {
			r.HaltWhy = claudesession.SettingOff
			db.SaveSessionContinued(r)
		}, false},
		{"a continue of another slk is open", func(db *DB, r claudesession.Record) {
			db.SaveSessionContinued(r.ContinuedByItself(at.Add(time.Minute)))
		}, false},
		{"the thread has another session", func(db *DB, r claudesession.Record) {
			r.SessionID = claudesession.NewSessionID()
			db.SaveSessionRecord(r)
		}, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			db, err := New(filepath.Join(t.TempDir(), "cache.db"))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			if err := db.SaveSessionRecord(lost); err != nil {
				t.Fatal(err)
			}
			c.stored(db, lost)
			before, _ := db.SessionRecords("T1")
			v0, _ := db.PinnedThreadsVersion()
			mine := lost.ContinuedByItself(at.Add(2 * time.Minute))
			kept, err := db.SaveSessionContinuedIfUndecided(mine)
			if err != nil || kept != c.kept {
				t.Fatalf("kept %t, %v; want %t", kept, err, c.kept)
			}
			after, _ := db.SessionRecords("T1")
			v, _ := db.PinnedThreadsVersion()
			switch {
			case c.kept && (len(after) != 1 || after[0] != mine || v != v0+1):
				t.Errorf("the row reads %+v (version moved %d), want %+v", after, v-v0, mine)
			case !c.kept && (len(after) != 1 || after[0] != before[0] || v != v0):
				t.Errorf("a continue that was not kept changed the row: %+v (version moved %d), was %+v", after, v-v0, before)
			}
		})
	}
}

// A row from before ended_by reads ended, each time it is read: by the
// reader where slk wrote "Stopped by you.", by Claude Code for any other
// sentence, and with "Stopped while slk was away." where it has none. So
// slk brings none of them back by itself. The start that adds the column
// writes no row (the rows are as they were stored, ended_by at its
// default), and a row a slk that knows the column wrote reads as written.
func TestSessionRecords_ARowFromBeforeEndedByReadsEnded(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	at := time.Unix(1_800_000_000, 0)
	for thread, ended := range map[string]string{"1.000100": "Stopped by you.", "1.000200": "The claude host stopped.", "1.000300": "Claude Code exited with code 1.", "1.000400": ""} {
		if err := db.SaveSessionRecord(claudesession.Record{Team: "T1", Channel: "C1", Thread: thread, SessionID: claudesession.NewSessionID(),
			Folder: "/src", Options: claudesession.DefaultOptions, StartedAt: at, State: pinned.StateWorking, StateAt: at, Ended: ended}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.conn.Exec(`ALTER TABLE pinned_thread_sessions DROP COLUMN ended_by`); err != nil {
		t.Fatal(err)
	}
	stored := func(db *DB) (out []string) {
		rows, err := db.conn.Query(`SELECT thread_ts, ended_why, ended_by FROM pinned_thread_sessions ORDER BY thread_ts`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		for rows.Next() {
			var thread, why, by string
			if err := rows.Scan(&thread, &why, &by); err != nil {
				t.Fatal(err)
			}
			out = append(out, thread+" "+why+"|"+by)
		}
		return out
	}
	v0, _ := db.PinnedThreadsVersion()
	db.Close()
	want := map[string][2]string{"1.000100": {"Stopped by you.", "reader"}, "1.000200": {"The claude host stopped.", "claude"}, "1.000300": {"Claude Code exited with code 1.", "claude"}, "1.000400": {"Stopped while slk was away.", "claude"}}
	wantStored := []string{"1.000100 Stopped by you.|unwritten", "1.000200 The claude host stopped.|unwritten", "1.000300 Claude Code exited with code 1.|unwritten", "1.000400 |unwritten"}
	for pass := range 2 {
		db, err = New(path)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := db.SessionRecords("T1")
		if len(got) != len(want) {
			t.Fatalf("pass %d: %d records", pass, len(got))
		}
		for _, r := range got {
			if w := want[r.Thread]; r.Ended != w[0] || r.EndedBy != w[1] || (r.Thread != "1.000400" || pass == 0) && r.Lost() != claudesession.NotLost {
				t.Errorf("pass %d, %s: ended %q by %q (lost %v), want %q by %q and not lost", pass, r.Thread, r.Ended, r.EndedBy, r.Lost(), w[0], w[1])
			}
		}
		if got := stored(db); !slices.Equal(got, wantStored) {
			t.Errorf("pass %d: the rows are stored as %q, want %q: a start writes no row", pass, got, wantStored)
		}
		if v, _ := db.PinnedThreadsVersion(); v != v0 {
			t.Errorf("pass %d: the start moved the pins' version from %d to %d", pass, v0, v)
		}
		// A row a slk that knows the column wrote says nobody ended it, and
		// the next start leaves that as written.
		if pass == 0 {
			if _, err := db.conn.Exec(`UPDATE pinned_thread_sessions SET ended_why = '', ended_by = '' WHERE thread_ts = '1.000400'`); err != nil {
				t.Fatal(err)
			}
			want["1.000400"] = [2]string{"", ""}
			wantStored[3] = "1.000400 |"
		}
		db.Close()
	}
}

// A row from before end_written_for (a slk that knew ended_by wrote it,
// and no slk since) reads as written: a lost session is still lost, with
// its question, its continues and slk's decision. The start that adds the
// column writes no row, and each write of the session's end names the
// session: slk's decision to leave it, a continue of slk's, and an unpin.
// It does not reproduce the fault the column is for: it holds what a row
// that names no session reads as.
func TestSessionRecords_ARowFromBeforeItsEndNamedItsSessionReadsAsWritten(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	at := time.Unix(1_800_000_000, 0)
	was := map[string]claudesession.Record{}
	for _, thread := range []string{"1.000100", "1.000200", "1.000300"} {
		r := claudesession.Record{Team: "T1", Channel: "C1", Thread: thread, SessionID: claudesession.NewSessionID(), Folder: "/src",
			Options: claudesession.DefaultOptions, StartedAt: at, State: pinned.StateAsks, StateAt: at, Question: "May it run Bash: make?"}
		r.AutoContinued[2] = at.Unix()
		if err := db.SavePinnedThread(pinned.Pin{Key: pinned.Key{Team: "T1", Channel: "C1", Thread: thread}, PinnedAt: at}); err != nil {
			t.Fatal(err)
		}
		if err := db.SaveSessionRecord(r); err != nil {
			t.Fatal(err)
		}
		was[thread] = r
	}
	if _, err := db.conn.Exec(`ALTER TABLE pinned_thread_sessions DROP COLUMN end_written_for`); err != nil {
		t.Fatal(err)
	}
	v0, _ := db.PinnedThreadsVersion()
	db.Close()
	db, err = New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	named := func(thread string) (id string) {
		if err := db.conn.QueryRow(`SELECT end_written_for FROM pinned_thread_sessions WHERE thread_ts = ?`, thread).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	read := func(thread string) claudesession.Record {
		t.Helper()
		got, err := db.SessionRecords("T1")
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range got {
			if r.Thread == thread {
				return r
			}
		}
		t.Fatalf("no record of %s", thread)
		return claudesession.Record{}
	}
	if v, _ := db.PinnedThreadsVersion(); v != v0 {
		t.Errorf("the start moved the pins' version from %d to %d", v0, v)
	}
	for thread, w := range was {
		if got := read(thread); got.Lost() != claudesession.LostAsk || got.EndedBy != "" || got.Question != w.Question || got.AutoContinued != w.AutoContinued || named(thread) != "" {
			t.Fatalf("%s reads %+v and names %q; want it lost at its question, as written (%+v), and naming no session", thread, got, named(thread), w)
		}
	}

	// slk's decision to leave it.
	halted := read("1.000100")
	halted.HaltWhy = "it waited for your answer"
	if err := db.SaveSessionContinued(halted); err != nil {
		t.Fatal(err)
	}
	if got := read("1.000100"); got.HaltWhy != halted.HaltWhy || got.Lost() != claudesession.LostAsk || named("1.000100") != got.SessionID {
		t.Errorf("after slk's decision it reads %+v and names %q; want the decision kept, the session lost, and the row naming its session", got, named("1.000100"))
	}
	// A continue of slk's.
	continued := read("1.000200")
	continued.AutoContinued[1], continued.AutoContinueOpen = at.Add(time.Minute).Unix(), true
	if kept, err := db.SaveSessionContinuedIfUndecided(continued); err != nil || !kept {
		t.Fatalf("slk's continue was not kept (%v, err %v)", kept, err)
	}
	if got := read("1.000200"); !got.AutoContinueOpen || named("1.000200") != got.SessionID {
		t.Errorf("after slk's continue it reads %+v and names %q; want the continue open and the row naming its session", got, named("1.000200"))
	}
	// An unpin.
	if err := db.UnpinThread("T1", "C1", "1.000300"); err != nil {
		t.Fatal(err)
	}
	if got := read("1.000300"); got.EndedBy != claudesession.EndedByReader || got.Ended != "Stopped by you." || named("1.000300") != got.SessionID {
		t.Errorf("after the unpin it reads ended %q by %q and names %q; want the reader's end and the row naming its session", got.Ended, got.EndedBy, named("1.000300"))
	}
}

// An unpin ends the thread's session as the reader's, whichever slk shows
// it: its record says so, so nothing brings it back when the thread is
// pinned again. One that had ended already keeps its own end; one lost to
// a claude host stopped on request had not ended, and is the reader's too.
func TestUnpinThread_EndsItsSessionAsTheReaders(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	at := time.Unix(1_800_000_000, 0)
	for thread, r := range map[string]claudesession.Record{
		"1.000100": {State: pinned.StateWorking},
		"1.000200": {State: pinned.StateFollowing, Ended: "Claude Code exited with code 1.", EndedBy: claudesession.EndedByClaude},
		"1.000300": {State: pinned.StateWorking, EndedBy: claudesession.EndedByHost},
	} {
		if err := db.SavePinnedThread(pinned.Pin{Key: pinned.Key{Team: "T1", Channel: "C1", Thread: thread}, PinnedAt: at}); err != nil {
			t.Fatal(err)
		}
		r.Team, r.Channel, r.Thread, r.SessionID, r.Folder, r.Options, r.StartedAt, r.StateAt = "T1", "C1", thread, claudesession.NewSessionID(), "/src", claudesession.DefaultOptions, at, at
		if err := db.SaveSessionRecord(r); err != nil {
			t.Fatal(err)
		}
		if err := db.UnpinThread("T1", "C1", thread); err != nil {
			t.Fatal(err)
		}
	}
	got, _ := db.SessionRecords("T1")
	if len(got) != 3 {
		t.Fatalf("%d records", len(got))
	}
	if r := got[0]; r.Ended != "Stopped by you." || r.EndedBy != claudesession.EndedByReader || r.Lost() != claudesession.NotLost {
		t.Errorf("the running one: ended %q by %q", r.Ended, r.EndedBy)
	}
	if r := got[1]; r.Ended != "Claude Code exited with code 1." || r.EndedBy != claudesession.EndedByClaude {
		t.Errorf("the ended one: ended %q by %q", r.Ended, r.EndedBy)
	}
	if r := got[2]; r.Ended != "Stopped by you." || r.EndedBy != claudesession.EndedByReader || r.Lost() != claudesession.NotLost {
		t.Errorf("the one lost to an asked stop of the host: ended %q by %q", r.Ended, r.EndedBy)
	}
}
