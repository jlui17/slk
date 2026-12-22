package cache

import (
	"path/filepath"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// olderBinaryUpsert is SavePinnedThread's statement in the binary before
// thread groups, word for word: an older slk still running on the same
// cache writes a pin with it.
const olderBinaryUpsert = `
		INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at,
			pinned_at, settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
			verdict_key, verdict_state)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET
			pinned_at = excluded.pinned_at,
			settled_at = excluded.settled_at,
			auto_settled = excluded.auto_settled,
			unsettled_at = excluded.unsettled_at,
			snooze_until = excluded.snooze_until,
			until_woken = excluded.until_woken,
			woke_at = excluded.woke_at,
			verdict_key = excluded.verdict_key,
			verdict_state = excluded.verdict_state`

func groupKey(ch, ts string) pinned.Key { return pinned.Key{Team: "T1", Channel: ch, Thread: ts} }

func pinFor(t *testing.T, db *DB, k pinned.Key) {
	t.Helper()
	if err := db.SavePinnedThread(pinned.Pin{Key: k, PinnedAt: time.Unix(1700000000, 0)}); err != nil {
		t.Fatal(err)
	}
}

func groupOfRow(t *testing.T, db *DB, k pinned.Key) int64 {
	t.Helper()
	for _, p := range pinnedList(t, db, k.Team) {
		if p.Key == k {
			return p.ThreadGroup
		}
	}
	t.Fatalf("%v is not pinned", k)
	return 0
}

func listedGroups(t *testing.T, db *DB, team string) []pinned.ThreadGroup {
	t.Helper()
	gs, err := db.PinnedThreadGroups(team)
	if err != nil {
		t.Fatal(err)
	}
	return gs
}

// A cache from before thread groups opens with every pin in no group and
// no group listed.
func TestMigrateThreadGroups_OldCacheOpens(t *testing.T) {
	db, err := New(oldMarksDB(t))
	if err != nil {
		t.Fatalf("New on an old cache: %v", err)
	}
	defer db.Close()
	for _, p := range pinnedList(t, db, "T1") {
		if p.ThreadGroup != 0 {
			t.Errorf("%v reads group %d", p.Key, p.ThreadGroup)
		}
	}
	if gs := listedGroups(t, db, "T1"); len(gs) != 0 {
		t.Errorf("groups %+v on an old cache", gs)
	}
}

// What an older binary still running on the cache does to a grouped
// thread: its upsert (a settle) and its :agent insert leave the thread in
// its group; its insert of a new thread puts it in none; its unpin (the
// delete) takes the thread out, and the group, with no member left, is
// no longer listed and goes at the next group write. Its pin write does
// not move the version, as before.
func TestThreadGroups_OlderBinaryStatementsKeepMembership(t *testing.T) {
	db := newPaneStateTestDB(t)
	a, b := groupKey("C1", "100.0"), groupKey("C2", "200.0")
	pinFor(t, db, a)
	pinFor(t, db, b)
	id, err := db.NewPinnedThreadGroup(a, "Release", time.Unix(1700000100, 0))
	if err != nil {
		t.Fatal(err)
	}
	if err := db.PlacePinnedThread(b, id, time.Time{}); err != nil {
		t.Fatal(err)
	}

	if _, err := db.conn.Exec(olderBinaryUpsert, "T1", "C1", "100.0", 1700000000,
		1700000000, 1700000500, 0, 0, 0, 0, 0, "", ""); err != nil {
		t.Fatalf("the older binary's upsert: %v", err)
	}
	if got := groupOfRow(t, db, a); got != id {
		t.Errorf("after the older binary's upsert, the thread is in group %d, want %d", got, id)
	}
	if _, err := db.conn.Exec(`
		INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at)
		VALUES (?, ?, ?, ?)`, "T1", "C1", "100.0", 1700000900); err != nil {
		t.Fatalf("the older binary's insert: %v", err)
	}
	if got := groupOfRow(t, db, a); got != id {
		t.Errorf("after the older binary's :agent insert, the thread is in group %d, want %d", got, id)
	}
	if _, err := db.conn.Exec(`
		INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at)
		VALUES (?, ?, ?, ?)`, "T1", "C3", "300.0", 1700000900); err != nil {
		t.Fatal(err)
	}
	if got := groupOfRow(t, db, groupKey("C3", "300.0")); got != 0 {
		t.Errorf("a thread the older binary pinned is in group %d", got)
	}

	v := pinnedVersion(t, db)
	for _, k := range []pinned.Key{a, b} {
		if _, err := db.conn.Exec(`DELETE FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`, k.Team, k.Channel, k.Thread); err != nil {
			t.Fatalf("the older binary's unpin: %v", err)
		}
	}
	if gs := listedGroups(t, db, "T1"); len(gs) != 0 {
		t.Errorf("a group with no member left is listed: %+v", gs)
	}
	if got := pinnedVersion(t, db); got != v {
		t.Errorf("the older binary's unpins moved the version to %d", got)
	}
	var rows int
	countGroups := func() int {
		if err := db.conn.QueryRow(`SELECT COUNT(*) FROM pinned_thread_groups`).Scan(&rows); err != nil {
			t.Fatal(err)
		}
		return rows
	}
	if countGroups() != 1 {
		t.Fatalf("group rows before the next group write: %d, want 1", rows)
	}
	if _, err := db.NewPinnedThreadGroup(groupKey("C3", "300.0"), "Kiosk", time.Unix(1700001000, 0)); err != nil {
		t.Fatal(err)
	}
	if countGroups() != 1 {
		t.Errorf("group rows after the next group write: %d, want 1 (the empty group deleted)", rows)
	}
}

// Each group write moves the version once, a write that changes nothing
// leaves it, and a second slk on the cache reads the change.
func TestThreadGroups_OneVersionMovePerWriteAndTwoSlksSeeIt(t *testing.T) {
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
	x, y := groupKey("C1", "100.0"), groupKey("C2", "200.0")
	pinFor(t, a, x)
	pinFor(t, a, y)

	step := func(what string, want int64, write func() error) {
		t.Helper()
		v := pinnedVersion(t, b)
		if err := write(); err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if got := pinnedVersion(t, b); got != v+want {
			t.Errorf("%s moved the version by %d, want %d", what, got-v, want)
		}
	}
	var id int64
	step("a new group", 1, func() (err error) { id, err = a.NewPinnedThreadGroup(x, "Release", time.Unix(1700000100, 0)); return })
	step("joining it by name, case ignored", 1, func() error {
		got, err := a.NewPinnedThreadGroup(y, "rELEASE", time.Unix(1700000200, 0))
		if err == nil && got != id {
			t.Errorf("joined group %d, want %d", got, id)
		}
		return err
	})
	step("joining it again", 0, func() error { _, err := a.NewPinnedThreadGroup(y, "Release", time.Unix(1700000300, 0)); return err })
	step("setting the group it is in", 0, func() error { return a.PlacePinnedThread(y, id, time.Time{}) })
	name := `<b>"Q&A"</b> 🚀 שחרור`
	step("a rename with an icon", 1, func() error {
		return a.EditPinnedThreadGroup(pinned.ThreadGroup{ID: id, Team: "T1", Name: name, Icon: "🚀"})
	})
	step("the same name and icon", 0, func() error {
		return a.EditPinnedThreadGroup(pinned.ThreadGroup{ID: id, Team: "T1", Name: name, Icon: "🚀"})
	})
	if got, want := listedGroups(t, b, "T1"), []pinned.ThreadGroup{{ID: id, Team: "T1", Name: name, Icon: "🚀"}}; !reflect.DeepEqual(got, want) {
		t.Errorf("b lists %+v, want %+v", got, want)
	}
	if groupOfRow(t, b, x) != id || groupOfRow(t, b, y) != id {
		t.Errorf("b reads the members in groups %d and %d, want %d", groupOfRow(t, b, x), groupOfRow(t, b, y), id)
	}
	step("taking one out", 1, func() error { return a.PlacePinnedThread(y, 0, time.Time{}) })
	step("ungrouping", 1, func() error { return a.UngroupPinnedThreads("T1", id) })
	if gs := listedGroups(t, b, "T1"); len(gs) != 0 || groupOfRow(t, b, x) != 0 {
		t.Errorf("after ungrouping: groups %+v, x in %d", gs, groupOfRow(t, b, x))
	}
	if got := len(pinnedList(t, b, "T1")); got != 2 {
		t.Errorf("ungrouping left %d pinned threads, want 2", got)
	}
}

// A move (SavePinnedThread on a pinned row) keeps the thread's group;
// an unpin takes it out; its Undo (SavePinnedThread inserting the row
// again with the pin it had) puts it back in the group.
func TestThreadGroups_MovesKeepTheGroupAndUndoOfUnpinRestoresIt(t *testing.T) {
	db := newPaneStateTestDB(t)
	x, y := groupKey("C1", "100.0"), groupKey("C2", "200.0")
	pinFor(t, db, x)
	pinFor(t, db, y)
	id, err := db.NewPinnedThreadGroup(x, "Release", time.Unix(1700000100, 0))
	if err != nil {
		t.Fatal(err)
	}
	if err := db.PlacePinnedThread(y, id, time.Time{}); err != nil {
		t.Fatal(err)
	}
	settled := pinned.Pin{Key: x, PinnedAt: time.Unix(1700000000, 0), SettledAt: time.Unix(1700000500, 0)}
	if err := db.SavePinnedThread(settled); err != nil {
		t.Fatal(err)
	}
	if got := groupOfRow(t, db, x); got != id {
		t.Errorf("a settle left the thread in group %d, want %d", got, id)
	}
	before := pinnedList(t, db, "T1")[0]
	if err := db.UnpinThread("T1", "C1", "100.0"); err != nil {
		t.Fatal(err)
	}
	if err := db.SavePinnedThread(before); err != nil {
		t.Fatal(err)
	}
	if got := groupOfRow(t, db, x); got != id {
		t.Errorf("Undo of the unpin put the thread in group %d, want %d", got, id)
	}
}

// What a group write refuses: a thread not pinned, a group of another
// workspace, a group that is gone.
func TestThreadGroups_Refusals(t *testing.T) {
	db := newPaneStateTestDB(t)
	x := groupKey("C1", "100.0")
	other := pinned.Key{Team: "T2", Channel: "C9", Thread: "900.0"}
	pinFor(t, db, x)
	pinFor(t, db, other)
	if _, err := db.NewPinnedThreadGroup(groupKey("C5", "500.0"), "Release", time.Unix(1, 0)); err == nil {
		t.Error("a thread that is not pinned joined a group")
	}
	theirs, err := db.NewPinnedThreadGroup(other, "Theirs", time.Unix(1, 0))
	if err != nil {
		t.Fatal(err)
	}
	if err := db.PlacePinnedThread(x, theirs, time.Time{}); err == nil {
		t.Error("a thread joined another workspace's group")
	}
	if err := db.PlacePinnedThread(x, 999, time.Time{}); err == nil {
		t.Error("a thread joined a group that does not exist")
	}
	if err := db.EditPinnedThreadGroup(pinned.ThreadGroup{ID: theirs, Team: "T1", Name: "Mine"}); err == nil {
		t.Error("another workspace's group was renamed")
	}
	if err := db.UngroupPinnedThreads("T1", theirs); err == nil {
		t.Error("another workspace's group was ungrouped")
	}
	if groupOfRow(t, db, other) != theirs {
		t.Error("the other workspace's thread left its group")
	}
}

// Another slk that shares the cache writes pins all the while: each group
// write waits for it (the busy timeout) and lands, as a pin write does,
// rather than failing at once when its transaction, which read first,
// cannot take the write lock.
func TestThreadGroups_WritesWaitForAnotherSlksWrites(t *testing.T) {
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
	ka, kb, other := groupKey("C1", "1.0"), groupKey("C2", "2.0"), groupKey("C3", "3.0")
	for _, k := range []pinned.Key{ka, kb, other} {
		pinFor(t, a, k)
	}
	if _, err := a.NewPinnedThreadGroup(ka, "Release", time.Unix(1700000000, 0)); err != nil {
		t.Fatal(err)
	}
	g := listedGroups(t, a, "T1")[0].ID
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := 0; ; i++ {
			select {
			case <-stop:
				return
			default:
			}
			_ = b.SavePinnedThread(pinned.Pin{Key: other, PinnedAt: time.Unix(1700000000, 0), SnoozeUntil: time.Unix(int64(1800000000+i), 0)})
		}
	}()
	var groupErrs, pinErrs []error
	for i := 0; i < 300; i++ {
		target := g
		if i%2 == 1 {
			target = 0
		}
		if err := a.PlacePinnedThread(kb, target, time.Time{}); err != nil {
			groupErrs = append(groupErrs, err)
		}
		if err := a.SavePinnedThread(pinned.Pin{Key: ka, PinnedAt: time.Unix(1700000000, 0), SettledAt: time.Unix(int64(1700000100+i), 0)}); err != nil {
			pinErrs = append(pinErrs, err)
		}
	}
	close(stop)
	wg.Wait()
	if len(groupErrs) > 0 || len(pinErrs) > 0 {
		t.Fatalf("under another slk's writes %d of 300 group writes and %d of 300 pin writes failed; first: %v %v", len(groupErrs), len(pinErrs), groupErrs, pinErrs)
	}
}
