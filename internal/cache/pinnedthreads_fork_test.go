package cache

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// oldMarksDB writes a cache file as a binary from before pinned threads
// left it: agent_thread_marks with its four columns and two :agent marks.
func oldMarksDB(t *testing.T) string {
	t.Helper()
	dsn := filepath.Join(t.TempDir(), "old.db")
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := conn.Exec(`
		CREATE TABLE agent_thread_marks (
			workspace_id TEXT NOT NULL,
			channel_id TEXT NOT NULL,
			thread_ts TEXT NOT NULL,
			marked_at INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (workspace_id, channel_id, thread_ts)
		);
		INSERT INTO agent_thread_marks VALUES
			('T1', 'C1', '100.0', 1700000000),
			('T1', 'C2', '200.0', 1700000500);`); err != nil {
		t.Fatal(err)
	}
	return dsn
}

type pinnedRow struct {
	marked, pinned, settled, autoSettled, unsettled, snooze, untilWoken, woke int64
	verdictKey, verdictState                                                  string
}

func readPinnedRow(t *testing.T, db *DB, ws, ch, ts string) pinnedRow {
	t.Helper()
	var r pinnedRow
	err := db.conn.QueryRow(`
		SELECT marked_at, pinned_at, settled_at, auto_settled, unsettled_at, snooze_until,
		       until_woken, woke_at, verdict_key, verdict_state
		FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		ws, ch, ts).Scan(&r.marked, &r.pinned, &r.settled, &r.autoSettled, &r.unsettled, &r.snooze,
		&r.untilWoken, &r.woke, &r.verdictKey, &r.verdictState)
	if err != nil {
		t.Fatalf("reading %s %s %s: %v", ws, ch, ts, err)
	}
	return r
}

// A cache with :agent marks from before pinned threads opens with every
// mark pinned at the time it was marked, and nothing else set.
func TestMigratePinnedThreads_OldMarksArePinnedWhenMarked(t *testing.T) {
	dsn := oldMarksDB(t)
	db, err := New(dsn)
	if err != nil {
		t.Fatalf("New on a cache with old marks: %v", err)
	}
	for _, c := range []struct {
		ch, ts string
		at     int64
	}{{"C1", "100.0", 1700000000}, {"C2", "200.0", 1700000500}} {
		if got, want := readPinnedRow(t, db, "T1", c.ch, c.ts), (pinnedRow{marked: c.at, pinned: c.at}); got != want {
			t.Errorf("%s: row %+v, want %+v", c.ch, got, want)
		}
	}
	var version int64
	if err := db.conn.QueryRow(`SELECT version FROM agent_thread_marks_version WHERE id = 1`).Scan(&version); err != nil || version != 0 {
		t.Errorf("version row: %d, %v; want 0 and no error", version, err)
	}
	if _, err := db.conn.Exec(`INSERT INTO agent_thread_marks_version (id, version) VALUES (2, 0)`); err == nil {
		t.Error("the version table took a second row")
	}

	// The copy runs once: a row whose pin a later write cleared is not
	// pinned again when another slk opens the file.
	if _, err := db.conn.Exec(`UPDATE agent_thread_marks SET pinned_at = 0 WHERE channel_id = 'C2'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = New(dsn)
	if err != nil {
		t.Fatalf("reopening: %v", err)
	}
	defer db.Close()
	if got := readPinnedRow(t, db, "T1", "C2", "200.0").pinned; got != 0 {
		t.Errorf("reopening copied marked_at again: pinned_at %d", got)
	}
}

// An older binary still running beside this one marks a thread with its
// own four-column insert, and the :agent paths of this binary's read it.
func TestMigratePinnedThreads_OlderBinaryInsertStillWorks(t *testing.T) {
	db, err := New(oldMarksDB(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.conn.Exec(`
		INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at)
		VALUES (?, ?, ?, ?)`, "T1", "C3", "300.0", 1700000900); err != nil {
		t.Fatalf("the older binary's insert: %v", err)
	}
	if got, want := readPinnedRow(t, db, "T1", "C3", "300.0"), (pinnedRow{marked: 1700000900}); got != want {
		t.Errorf("row %+v, want %+v (pinned_at 0: a reader takes marked_at)", got, want)
	}
	if ok, err := db.AgentThreadMarked("T1", "C3", "300.0"); err != nil || !ok {
		t.Errorf("AgentThreadMarked: %v, %v; want true", ok, err)
	}
	if err := db.UnmarkAgentThread("T1", "C3", "300.0"); err != nil {
		t.Fatal(err)
	}
	if ok, _ := db.AgentThreadMarked("T1", "C3", "300.0"); ok {
		t.Error("unmarked thread reads marked")
	}
}

func pinnedVersion(t *testing.T, db *DB) int64 {
	t.Helper()
	v, err := db.PinnedThreadsVersion()
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func pinnedList(t *testing.T, db *DB, ws string) []pinned.Pin {
	t.Helper()
	pins, err := db.PinnedThreads(ws)
	if err != nil {
		t.Fatal(err)
	}
	return pins
}

// Two slks share one cache.db (docs/fork.md, "Many slks, one cache"):
// each sees the other's pin, change and unpin, and sees each through the
// version, which moves once per write that changed something. An older
// binary's four-column :agent insert shows up as a pin at its marked_at
// and does not move the version.
func TestPinnedThreads_TwoSlksOnOneCacheSeeEachOthersWrites(t *testing.T) {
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

	at := func(s int64) time.Time { return time.Unix(s, 0) }
	pin := pinned.Pin{
		Key:          pinned.Key{Team: "T1", Channel: "C1", Thread: "100.000001"},
		PinnedAt:     at(1700000000),
		SnoozeUntil:  at(1700003600),
		UntilWoken:   false,
		WokeAt:       at(1700000100),
		VerdictKey:   "C1/100.000009",
		VerdictState: pinned.AgentBlocked,
	}
	v0 := pinnedVersion(t, b)
	if err := a.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	if got := pinnedList(t, b, "T1"); len(got) != 1 || got[0] != pin {
		t.Fatalf("b reads %+v after a pinned; want [%+v]", got, pin)
	}
	if got := pinnedVersion(t, b); got != v0+1 {
		t.Errorf("version after a's pin = %d, want %d", got, v0+1)
	}
	if got := pinnedList(t, b, "T2"); len(got) != 0 {
		t.Errorf("another workspace lists %+v", got)
	}

	settled := pin
	settled.SettledAt, settled.AutoSettled, settled.SnoozeUntil = at(1700009000), true, time.Time{}
	settled.UnsettledAt, settled.UntilWoken = at(1700008000), true
	settled.VerdictKey, settled.VerdictState = "", pinned.AgentNone
	if err := b.SavePinnedThread(settled); err != nil {
		t.Fatal(err)
	}
	if got := pinnedList(t, a, "T1"); len(got) != 1 || got[0] != settled {
		t.Fatalf("a reads %+v after b's change; want [%+v]", got, settled)
	}
	if got := pinnedVersion(t, a); got != v0+2 {
		t.Errorf("version after b's change = %d, want %d", got, v0+2)
	}

	if err := b.UnpinThread("T1", "C1", "100.000001"); err != nil {
		t.Fatal(err)
	}
	if got := pinnedList(t, a, "T1"); len(got) != 0 {
		t.Fatalf("a reads %+v after b unpinned", got)
	}
	if got := pinnedVersion(t, a); got != v0+3 {
		t.Errorf("version after b's unpin = %d, want %d", got, v0+3)
	}
	if err := a.UnpinThread("T1", "C1", "100.000001"); err != nil {
		t.Fatal(err)
	}
	if got := pinnedVersion(t, b); got != v0+3 {
		t.Errorf("unpinning a thread that is not pinned moved the version to %d", got)
	}

	// An older binary, still running, marks a thread with :agent.
	if _, err := a.conn.Exec(`
		INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at)
		VALUES (?, ?, ?, ?)`, "T1", "C2", "200.000001", 1700000500); err != nil {
		t.Fatalf("the older binary's insert: %v", err)
	}
	want := pinned.Pin{Key: pinned.Key{Team: "T1", Channel: "C2", Thread: "200.000001"}, PinnedAt: at(1700000500)}
	if got := pinnedList(t, b, "T1"); len(got) != 1 || got[0] != want {
		t.Errorf("b reads %+v after an older binary's mark; want [%+v]", got, want)
	}
	if got := pinnedVersion(t, b); got != v0+3 {
		t.Errorf("an older binary's mark moved the version to %d (it cannot)", got)
	}
}

// :agent in this binary pins the thread now and moves the version, so
// the page and every other slk see the toggle; a second :agent on a
// pinned thread changes nothing; the terminal's unmark unpins and moves
// the version.
func TestMarkAgentThread_PinsAndMovesTheVersion(t *testing.T) {
	db := newPaneStateTestDB(t)
	v0 := pinnedVersion(t, db)
	before := time.Now().Unix()
	if err := db.MarkAgentThread("T1", "C1", "100.000001"); err != nil {
		t.Fatal(err)
	}
	pins := pinnedList(t, db, "T1")
	if len(pins) != 1 || pins[0].PinnedAt.Unix() < before || pins[0].PinnedAt.Unix() > time.Now().Unix() {
		t.Fatalf(":agent left %+v; want one pin at the time of the mark", pins)
	}
	if r := readPinnedRow(t, db, "T1", "C1", "100.000001"); r.pinned == 0 || r.pinned != r.marked {
		t.Errorf("row %+v: want pinned_at set, equal to marked_at", r)
	}
	if got := pinnedVersion(t, db); got != v0+1 {
		t.Errorf("version after :agent = %d, want %d", got, v0+1)
	}

	settled := pins[0]
	settled.SettledAt = time.Unix(1700009000, 0)
	if err := db.SavePinnedThread(settled); err != nil {
		t.Fatal(err)
	}
	if err := db.MarkAgentThread("T1", "C1", "100.000001"); err != nil {
		t.Fatal(err)
	}
	if got := pinnedList(t, db, "T1"); len(got) != 1 || got[0] != settled {
		t.Errorf(":agent on a pinned thread changed it to %+v", got)
	}
	if got := pinnedVersion(t, db); got != v0+2 {
		t.Errorf(":agent on a pinned thread moved the version to %d, want %d", got, v0+2)
	}

	if err := db.UnmarkAgentThread("T1", "C1", "100.000001"); err != nil {
		t.Fatal(err)
	}
	if got := pinnedList(t, db, "T1"); len(got) != 0 {
		t.Errorf("unmark left %+v", got)
	}
	if got := pinnedVersion(t, db); got != v0+3 {
		t.Errorf("version after unmark = %d, want %d", got, v0+3)
	}
}

// A cursor Slack reported for a request keeps a row written while the
// request was out (here: at the request's second), and replaces one
// written before; a thread with no row gets one.
func TestUpdateThreadLastReadUnlessChangedSince(t *testing.T) {
	db := newPaneStateTestDB(t)
	stamp := func(ch string, at int64) {
		t.Helper()
		if _, err := db.conn.Exec(`
			INSERT INTO thread_subscriptions (workspace_id, channel_id, thread_ts, last_read, active, updated_at)
			VALUES ('T1', ?, '1.0', '1.5', 1, ?)`, ch, at); err != nil {
			t.Fatal(err)
		}
	}
	since := time.Now().Unix()
	stamp("CNEW", since)
	stamp("COLD", since-1)
	for _, ch := range []string{"CNEW", "COLD", "CNONE"} {
		if err := db.UpdateThreadLastReadUnlessChangedSince("T1", ch, "1.0", "1.2", since); err != nil {
			t.Fatal(err)
		}
	}
	for ch, want := range map[string]string{"CNEW": "1.5", "COLD": "1.2", "CNONE": "1.2"} {
		got, err := db.GetThreadLastRead("T1", ch, "1.0")
		if err != nil || got != want {
			t.Errorf("%s: last_read %q, %v; want %q", ch, got, err, want)
		}
	}
}

// A save that changes nothing in the row leaves the version, as the
// store's rule says (every slk on the cache reloads on a move); a save
// that changes a column, or gives a row with no title its titles back
// (Undo of an unpin), moves it once.
func TestSavePinnedThread_MovesTheVersionOnlyWhenTheRowChanges(t *testing.T) {
	db := newPaneStateTestDB(t)
	pin := pinned.Pin{
		Key:          pinned.Key{Team: "T1", Channel: "C1", Thread: "100.000001"},
		PinnedAt:     time.Unix(1700000000, 0),
		VerdictKey:   "C1/100.000009",
		VerdictState: pinned.AgentWorking,
	}
	if err := db.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	v := pinnedVersion(t, db)
	save := func(what string, p pinned.Pin, want int64) {
		t.Helper()
		if err := db.SavePinnedThread(p); err != nil {
			t.Fatal(err)
		}
		if got := pinnedVersion(t, db); got != want {
			t.Errorf("version after %s = %d, want %d", what, got, want)
		}
	}
	save("the same row again", pin, v)
	grouped := pin
	grouped.ThreadGroup = 7 // an update keeps the store's group
	save("a save whose only difference is the group", grouped, v)
	snoozed := pin
	snoozed.SnoozeUntil = time.Unix(1700003600, 0)
	save("a snooze", snoozed, v+1)
	save("the snooze again", snoozed, v+1)
	titled := snoozed
	titled.AutoTitle = "Brake cable stock"
	save("titles given back to a row with none", titled, v+2)
	save("the same titles again", titled, v+2)
}
