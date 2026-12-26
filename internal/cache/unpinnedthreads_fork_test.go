package cache

import (
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

func unpinnedKey(n int) pinned.Key {
	return pinned.Key{Team: "T1", Channel: "C1", Thread: fmt.Sprintf("%d.000100", 1765300000+n)}
}

// unpinnedAt is a time n milliseconds into one second: threads opened
// one after another within it keep their order.
func unpinnedAt(n int) time.Time { return time.UnixMilli(1_765_400_000_000 + int64(n)) }

func showUnpinned(t *testing.T, db *DB, k pinned.Key, at time.Time) {
	t.Helper()
	if err := db.ShowUnpinnedThread(pinned.Unpinned{Key: k, ListedAt: at, OpenedAt: at}); err != nil {
		t.Fatal(err)
	}
}

// unpinnedList is the threads db lists without a pin, as their thread
// ids' last digit before the dot, in the list's order.
func unpinnedList(t *testing.T, db *DB, ws string) []pinned.Key {
	t.Helper()
	us, err := db.UnpinnedThreads(ws)
	if err != nil {
		t.Fatal(err)
	}
	var out []pinned.Key
	for _, u := range us {
		out = append(out, u.Key)
	}
	return out
}

func sameKeys(got []pinned.Key, want ...pinned.Key) bool {
	if len(got) != len(want) {
		return false
	}
	for i := range got {
		if got[i] != want[i] {
			return false
		}
	}
	return true
}

// sessionOf writes k's session record in state, not ended.
func sessionOf(t *testing.T, db *DB, k pinned.Key, state pinned.SessionState) {
	t.Helper()
	if err := db.SaveSessionRecord(claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: "session-of-" + k.Thread,
		Folder: "/src/kiosk", Options: claudesession.DefaultOptions, StartedAt: unpinnedAt(0), State: state, StateAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
}

func recordOf(t *testing.T, db *DB, k pinned.Key) (claudesession.Record, bool) {
	t.Helper()
	recs, err := db.SessionRecords(k.Team)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range recs {
		if r.Channel == k.Channel && r.Thread == k.Thread {
			return r, true
		}
	}
	return claudesession.Record{}, false
}

func twoSlks(t *testing.T) (a, b *DB, dsn string) {
	t.Helper()
	dsn = filepath.Join(t.TempDir(), "cache.db")
	a, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	b, err = New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { b.Close() })
	return a, b, dsn
}

// Two slks share one cache.db (docs/fork.md, "Many slks, one cache"):
// each sees the thread the other listed without a pin and the other's
// close of it, and sees each through the pins' version, which moves once
// per write that changed something.
func TestUnpinnedThreads_TwoSlksOnOneCacheSeeEachOthersWrites(t *testing.T) {
	a, b, _ := twoSlks(t)
	x, y := unpinnedKey(1), unpinnedKey(2)
	v0 := pinnedVersion(t, b)
	showUnpinned(t, a, x, unpinnedAt(1))
	if got := unpinnedList(t, b, "T1"); !sameKeys(got, x) {
		t.Fatalf("b lists %v after a showed one; want [%v]", got, x)
	}
	if got := pinnedVersion(t, b); got != v0+1 {
		t.Errorf("version after a's show = %d, want %d", got, v0+1)
	}
	if got := unpinnedList(t, b, "T2"); len(got) != 0 {
		t.Errorf("another workspace lists %v", got)
	}
	showUnpinned(t, a, x, unpinnedAt(1))
	if got := pinnedVersion(t, b); got != v0+1 {
		t.Errorf("showing it again as it is moved the version to %d", got)
	}

	// The one listed last is first, and one opened again keeps its place.
	showUnpinned(t, b, y, unpinnedAt(2))
	showUnpinned(t, b, x, unpinnedAt(3))
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, y, x) {
		t.Fatalf("a lists %v; want the one listed last first, [%v %v]", got, y, x)
	}
	if got := pinnedVersion(t, a); got != v0+3 {
		t.Errorf("version after b's two writes = %d, want %d", got, v0+3)
	}

	if err := b.CloseUnpinnedThread(x); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, y) {
		t.Fatalf("a lists %v after b closed one; want [%v]", got, y)
	}
	if got := pinnedVersion(t, a); got != v0+4 {
		t.Errorf("version after b's close = %d, want %d", got, v0+4)
	}
	if err := a.CloseUnpinnedThread(x); err != nil {
		t.Errorf("closing a thread that is not listed: %v; want nothing done", err)
	}
	if got := pinnedVersion(t, b); got != v0+4 {
		t.Errorf("closing a thread that is not listed moved the version to %d", got)
	}
}

// A thread is pinned or listed without a pin, never both: a pin, the
// reader's or :agent's, takes it out of the list in the pin's own write,
// and a pinned thread is not listed.
func TestUnpinnedThreads_APinTakesTheThreadOutInItsOwnWrite(t *testing.T) {
	a, b, _ := twoSlks(t)
	x, y, z := unpinnedKey(1), unpinnedKey(2), unpinnedKey(3)
	showUnpinned(t, a, x, unpinnedAt(1))
	showUnpinned(t, a, y, unpinnedAt(2))
	v0 := pinnedVersion(t, a)
	pinFor(t, b, x)
	if rows := rowsWhere(t, a.conn, "unpinned_threads", "thread_ts = ?", x.Thread); len(rows) != 0 {
		t.Errorf("after the pin the list's table still holds %v", rows)
	}
	if got := pinnedVersion(t, a); got != v0+1 {
		t.Errorf("version after the pin = %d, want %d: one write", got, v0+1)
	}
	if err := b.MarkAgentThread(y.Team, y.Channel, y.Thread); err != nil {
		t.Fatal(err)
	}
	if rows := rowsWhere(t, a.conn, "unpinned_threads", "1"); len(rows) != 0 {
		t.Errorf("after :agent's mark the list's table still holds %v", rows)
	}
	if got := unpinnedList(t, a, "T1"); len(got) != 0 {
		t.Errorf("a lists %v without a pin; both are pinned", got)
	}

	pinFor(t, a, z)
	v1 := pinnedVersion(t, a)
	showUnpinned(t, b, z, unpinnedAt(3))
	if rows := rowsWhere(t, a.conn, "unpinned_threads", "1"); len(rows) != 0 {
		t.Errorf("a pinned thread was listed without a pin: %v", rows)
	}
	if got := pinnedVersion(t, a); got != v1 {
		t.Errorf("showing a pinned thread moved the version to %d", got)
	}
}

// The list keeps five, with no exception: opening a sixth takes out the
// one opened longest ago, which is not the one listed first when he
// opened that one again, and whatever its session's record says (a
// thread listed without a pin has no session: one needs a pin). The one
// he just opened stays.
func TestUnpinnedThreads_KeepsFive(t *testing.T) {
	a, b, _ := twoSlks(t)
	k := unpinnedKey
	for n := 1; n <= 5; n++ {
		showUnpinned(t, a, k(n), unpinnedAt(n))
	}
	sessionOf(t, a, k(2), pinned.StateWorking)
	showUnpinned(t, a, k(1), unpinnedAt(6))
	showUnpinned(t, b, k(6), unpinnedAt(7))
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, k(6), k(5), k(4), k(3), k(1)) {
		t.Fatalf("after a sixth the list is %v; want 6 5 4 3 1: 2 was opened longest ago", got)
	}
	// One opened long ago and listed again (an older time than the
	// rest) is the one just opened: it stays, and the next oldest goes.
	showUnpinned(t, b, k(7), unpinnedAt(0))
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, k(6), k(5), k(4), k(1), k(7)) {
		t.Fatalf("the list is %v; want 6 5 4 1 7: the one just opened stays", got)
	}
	// Another workspace's list is its own.
	other := pinned.Key{Team: "T2", Channel: "C9", Thread: "1765300000.000900"}
	showUnpinned(t, a, other, unpinnedAt(10))
	if got := unpinnedList(t, b, "T1"); len(got) != 5 {
		t.Errorf("another workspace's thread took one out of this list: %v", got)
	}
}

// Closing a thread takes its row out of the sidebar and nothing else:
// a session's record of the thread, whatever it says, is as it was.
func TestCloseUnpinnedThread_TakesTheRowOutAndTouchesNoSession(t *testing.T) {
	a, b, _ := twoSlks(t)
	x, y := unpinnedKey(1), unpinnedKey(2)
	showUnpinned(t, a, x, unpinnedAt(1))
	showUnpinned(t, a, y, unpinnedAt(2))
	for _, state := range []pinned.SessionState{pinned.StateFollowing, pinned.StateWorking, pinned.StateAsks} {
		showUnpinned(t, a, x, unpinnedAt(1))
		sessionOf(t, a, x, state)
		before, _ := recordOf(t, a, x)
		if err := b.CloseUnpinnedThread(x); err != nil {
			t.Fatal(err)
		}
		if got := unpinnedList(t, a, "T1"); !sameKeys(got, y) {
			t.Fatalf("after the close of a thread whose record reads %s the list is %v; want [%v]", state, got, y)
		}
		if after, _ := recordOf(t, a, x); after != before {
			t.Errorf("the close changed the session's record:\n got %+v\nwant %+v", after, before)
		}
		if rows := rowsWhere(t, a.conn, "pinned_thread_sessions", "thread_ts = ? AND unpinned_at <> 0", x.Thread); len(rows) != 0 {
			t.Errorf("the close dated the record: %v", rows)
		}
	}
}

// Unpinning the thread he is in keeps it in the sidebar, listed without
// a pin, in one write, and does to its session's record what an unpin
// does: the reader ended it. With five listed already, the one opened
// longest ago goes.
func TestUnpinThreadInPlace_ListsTheThreadAndEndsItsSessionAsAnUnpinDoes(t *testing.T) {
	a, b, _ := twoSlks(t)
	x := unpinnedKey(1)
	pinFor(t, a, x)
	sessionOf(t, a, x, pinned.StateWorking)
	v0 := pinnedVersion(t, a)
	if err := b.UnpinThreadInPlace(pinned.Unpinned{Key: x, ListedAt: unpinnedAt(1), OpenedAt: unpinnedAt(1)}); err != nil {
		t.Fatal(err)
	}
	if got := pinnedList(t, a, "T1"); len(got) != 0 {
		t.Errorf("a still lists the pin %+v", got)
	}
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, x) {
		t.Errorf("a lists %v without a pin; want [%v]", got, x)
	}
	r, ok := recordOf(t, a, x)
	if !ok || r.Ended != "Stopped by you." || r.EndedBy != claudesession.EndedByReader {
		t.Errorf("the session's record reads %+v (%v); want ended by the reader, as an unpin writes it", r, ok)
	}
	if rows := rowsWhere(t, a.conn, "pinned_thread_sessions", "thread_ts = ? AND unpinned_at > 0", x.Thread); len(rows) != 1 {
		t.Errorf("the record does not say when its thread lost its pin: %v", rows)
	}
	if got := pinnedVersion(t, a); got != v0+1 {
		t.Errorf("version = %d, want %d: one write", got, v0+1)
	}

	// A thread that is not pinned is not listed by it.
	y := unpinnedKey(2)
	if err := b.UnpinThreadInPlace(pinned.Unpinned{Key: y, ListedAt: unpinnedAt(2), OpenedAt: unpinnedAt(2)}); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, x) {
		t.Errorf("unpinning in place a thread that was not pinned listed it: %v", got)
	}
	if got := pinnedVersion(t, a); got != v0+1 {
		t.Errorf("and moved the version to %d", got)
	}

	// Pinning it again (the unpin's Undo) takes it out of the list.
	pinFor(t, a, x)
	if got := unpinnedList(t, b, "T1"); len(got) != 0 {
		t.Errorf("pinned again, it is still listed without a pin: %v", got)
	}

	// With five listed, the unpin in place is a sixth: the oldest goes.
	k := unpinnedKey
	for n := 3; n <= 7; n++ {
		showUnpinned(t, a, k(n), unpinnedAt(n))
	}
	if err := b.UnpinThreadInPlace(pinned.Unpinned{Key: x, ListedAt: unpinnedAt(8), OpenedAt: unpinnedAt(8)}); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, x, k(7), k(6), k(5), k(4)) {
		t.Errorf("the list is %v; want 1 7 6 5 4", got)
	}
}

// An unpin takes the thread out of the list too: a thread an older slk
// pinned while it was listed keeps its row in the list's table (the
// older slk knows no such table), and without this the unpin would list
// it again.
func TestUnpinThread_TakesOutTheListsRowAnOlderSlksPinLeft(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	newer, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { newer.Close() })
	older := openOlder(t, dsn)
	x := unpinnedKey(1)
	showUnpinned(t, newer, x, unpinnedAt(1))
	if err := older.MarkAgentThread(x.Team, x.Channel, x.Thread); err != nil {
		t.Fatal(err)
	}
	if rows := rowsWhere(t, newer.conn, "unpinned_threads", "1"); len(rows) != 1 {
		t.Fatalf("the list's table holds %v; want the row the older slk's pin left", rows)
	}
	if err := newer.UnpinThread(x.Team, x.Channel, x.Thread); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, newer, "T1"); len(got) != 0 {
		t.Errorf("after the unpin the thread is listed without a pin: %v", got)
	}
	if rows := rowsWhere(t, newer.conn, "unpinned_threads", "1"); len(rows) != 0 {
		t.Errorf("the list's table still holds %v", rows)
	}
}

// An Undo puts a thread back in the list and takes none out: the Undo of
// a close (PutUnpinnedThreadBack) and the Undo of a pin of a listed
// thread (UndoPinOfUnpinnedThread) leave six where five others were
// listed since, and the next thread he opens brings the list to five.
func TestUnpinnedThreads_AnUndoTakesNoThreadOut(t *testing.T) {
	a, b, _ := twoSlks(t)
	k := unpinnedKey
	for n := 1; n <= 5; n++ {
		showUnpinned(t, a, k(n), unpinnedAt(n))
	}
	if err := a.CloseUnpinnedThread(k(1)); err != nil {
		t.Fatal(err)
	}
	showUnpinned(t, a, k(6), unpinnedAt(6))
	if err := b.PutUnpinnedThreadBack(pinned.Unpinned{Key: k(1), ListedAt: unpinnedAt(1), OpenedAt: unpinnedAt(1)}); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, k(6), k(5), k(4), k(3), k(2), k(1)) {
		t.Fatalf("after the Undo of a close the list is %v; want all six, 1 where it was", got)
	}

	pinFor(t, a, k(2))
	sessionOf(t, a, k(2), pinned.StateWorking)
	showUnpinned(t, a, k(7), unpinnedAt(7))
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, k(7), k(6), k(5), k(4), k(3)) {
		t.Fatalf("the list is %v; want 7 6 5 4 3", got)
	}
	v := pinnedVersion(t, a)
	if err := b.UndoPinOfUnpinnedThread(pinned.Unpinned{Key: k(2), ListedAt: unpinnedAt(2), OpenedAt: unpinnedAt(2)}); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, k(7), k(6), k(5), k(4), k(3), k(2)) {
		t.Fatalf("after the Undo of a pin the list is %v; want all six, 2 where it was", got)
	}
	if got := pinnedList(t, a, "T1"); len(got) != 0 {
		t.Errorf("the pin is still there: %+v", got)
	}
	if r, ok := recordOf(t, a, k(2)); !ok || r.EndedBy != claudesession.EndedByReader {
		t.Errorf("the session the pin was for reads %+v (%v); want ended by the reader, as an unpin writes it", r, ok)
	}
	if got := pinnedVersion(t, a); got != v+1 {
		t.Errorf("version = %d, want %d: one write", got, v+1)
	}
	showUnpinned(t, a, k(8), unpinnedAt(8))
	if got := unpinnedList(t, a, "T1"); !sameKeys(got, k(8), k(7), k(6), k(5), k(4)) {
		t.Errorf("after the next thread he opened the list is %v; want 8 7 6 5 4", got)
	}
}

// A thread is in the pins or in the list in every read of both
// (PinnedAndUnpinnedThreads), while another slk moves it from one to the
// other and back: a slk that read the two apart would find it in
// neither, and its row would go from the sidebar.
func TestPinnedAndUnpinnedThreads_ReadsBothAsOneWriteLeftThem(t *testing.T) {
	a, b, _ := twoSlks(t)
	x := unpinnedKey(1)
	showUnpinned(t, a, x, unpinnedAt(1))
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
			}
			_ = b.SavePinnedThread(pinned.Pin{Key: x, PinnedAt: time.Unix(1700000000, 0)})
			_ = b.UnpinThreadInPlace(pinned.Unpinned{Key: x, ListedAt: unpinnedAt(1), OpenedAt: unpinnedAt(1)})
		}
	}()
	var neither, both int
	for i := 0; i < 3000; i++ {
		pins, listed, err := a.PinnedAndUnpinnedThreads("T1")
		if err != nil {
			t.Fatal(err)
		}
		switch len(pins) + len(listed) {
		case 0:
			neither++
		case 2:
			both++
		}
	}
	close(stop)
	wg.Wait()
	if neither+both > 0 {
		t.Errorf("of 3000 reads %d found the thread in neither and %d in both; want it in one, every time", neither, both)
	}
}

// Another slk that shares the cache writes pins all the while: no write
// of the list fails (each waits its turn, as every write through
// writePinnedThreads does), and the list never holds more than it keeps.
func TestUnpinnedThreads_NoWriteFailsUnderAnotherSlksWrites(t *testing.T) {
	a, b, _ := twoSlks(t)
	other := unpinnedKey(99)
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
			// A slk writes its pins at his acts, not in a loop that never
			// lets go: with no pause this writer can hold the lock past
			// the other's 5 s wait, which no slk does.
			time.Sleep(time.Millisecond)
		}
	}()
	var errs []error
	for i := 0; i < 300; i++ {
		k := unpinnedKey(i % 7)
		if err := a.ShowUnpinnedThread(pinned.Unpinned{Key: k, ListedAt: unpinnedAt(i), OpenedAt: unpinnedAt(i)}); err != nil {
			errs = append(errs, err)
		}
		if i%3 == 0 {
			if err := a.CloseUnpinnedThread(k); err != nil {
				errs = append(errs, err)
			}
		}
	}
	close(stop)
	wg.Wait()
	if len(errs) > 0 {
		t.Fatalf("under another slk's writes %d writes of the list failed; first: %v", len(errs), errs[0])
	}
	if got := unpinnedList(t, b, "T1"); len(got) > pinned.UnpinnedKept {
		t.Errorf("the list holds %d, more than %d: %v", len(got), pinned.UnpinnedKept, got)
	}
}

// An older slk on the same cache reads agent_thread_marks, where every
// row is a pin to it: a thread listed without a pin is in a table it
// never reads, so it lists none as pinned and reads none as marked, the
// one he unpinned in place too.
func TestOlderSlk_ReadsNoUnpinnedThreadAsPinned(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	newer, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { newer.Close() })
	older := openOlder(t, dsn)
	opened, unpinnedInPlace, pinnedStill := unpinnedKey(1), unpinnedKey(2), unpinnedKey(3)
	for _, k := range []pinned.Key{opened, unpinnedInPlace, pinnedStill} {
		pinFor(t, newer, k)
	}
	if err := newer.UnpinThread(opened.Team, opened.Channel, opened.Thread); err != nil {
		t.Fatal(err)
	}
	showUnpinned(t, newer, opened, unpinnedAt(1))
	if err := newer.UnpinThreadInPlace(pinned.Unpinned{Key: unpinnedInPlace, ListedAt: unpinnedAt(2), OpenedAt: unpinnedAt(2)}); err != nil {
		t.Fatal(err)
	}

	pins, err := older.PinnedThreads("T1")
	if err != nil || len(pins) != 1 || pins[0].Key != pinnedStill {
		t.Fatalf("the older slk lists %+v %v; want only the thread that is pinned", pins, err)
	}
	for _, k := range []pinned.Key{opened, unpinnedInPlace} {
		if marked, err := older.AgentThreadMarked(k.Team, k.Channel, k.Thread); err != nil || marked {
			t.Errorf("the older slk reads %v marked: %v %v", k, marked, err)
		}
	}
	if rows := rowsWhere(t, newer.conn, "agent_thread_marks", "thread_ts <> ?", pinnedStill.Thread); len(rows) != 0 {
		t.Errorf("the pins' table holds a thread that is not pinned: %v", rows)
	}

	// The older slk marks a listed thread with :agent: it is pinned, the
	// newer slk lists it so and not without a pin, and its next write of
	// the list drops the stale row.
	if err := older.MarkAgentThread(opened.Team, opened.Channel, opened.Thread); err != nil {
		t.Fatal(err)
	}
	if got := unpinnedList(t, newer, "T1"); !sameKeys(got, unpinnedInPlace) {
		t.Errorf("the newer slk lists %v without a pin; want only [%v]", got, unpinnedInPlace)
	}
	if got := pinnedList(t, newer, "T1"); len(got) != 2 {
		t.Errorf("the newer slk lists the pins %+v; want two", got)
	}
	showUnpinned(t, newer, unpinnedKey(4), unpinnedAt(4))
	if rows := rowsWhere(t, newer.conn, "unpinned_threads", "thread_ts = ?", opened.Thread); len(rows) != 0 {
		t.Errorf("the stale row is still there: %v", rows)
	}
}
