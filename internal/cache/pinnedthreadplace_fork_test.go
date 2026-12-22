package cache

import (
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

func placeOfRow(t *testing.T, db *DB, k pinned.Key) time.Time {
	t.Helper()
	for _, p := range pinnedList(t, db, k.Team) {
		if p.Key == k {
			return p.PlaceAt
		}
	}
	t.Fatalf("%v is not pinned", k)
	return time.Time{}
}

// A place is kept to the nanosecond, moves the version, and is left as
// it is by every other write of the pin: a settle, a snooze, an older
// binary's upsert. An unpin drops it, and a save of the pin as it was
// (the unpin's Undo) brings it back.
func TestPlacePinnedThread_ThePlaceOutlivesTheOtherWrites(t *testing.T) {
	db := newPaneStateTestDB(t)
	k := groupKey("C1", "100.0")
	pinFor(t, db, k)
	place := time.Unix(1700000123, 456789012)

	before := pinnedVersion(t, db)
	if err := db.PlacePinnedThread(k, 0, place); err != nil {
		t.Fatal(err)
	}
	if got := placeOfRow(t, db, k); !got.Equal(place) {
		t.Fatalf("place %v, want %v", got, place)
	}
	if after := pinnedVersion(t, db); after != before+1 {
		t.Errorf("version %d after a place, want %d", after, before+1)
	}
	if err := db.PlacePinnedThread(k, 0, place); err != nil {
		t.Fatal(err)
	}
	if after := pinnedVersion(t, db); after != before+1 {
		t.Errorf("version %d after the same place again, want %d", after, before+1)
	}

	settled := pinned.Pin{Key: k, PinnedAt: time.Unix(1700000000, 0), SettledAt: time.Unix(1700000500, 0)}
	if err := db.SavePinnedThread(settled); err != nil {
		t.Fatal(err)
	}
	if got := placeOfRow(t, db, k); !got.Equal(place) {
		t.Errorf("after a settle the place is %v, want %v", got, place)
	}
	if _, err := db.conn.Exec(olderBinaryUpsert, "T1", "C1", "100.0", 1700000000,
		1700000000, 0, 0, 0, 1700009000, 0, 0, "", ""); err != nil {
		t.Fatalf("the older binary's upsert: %v", err)
	}
	if got := placeOfRow(t, db, k); !got.Equal(place) {
		t.Errorf("after an older binary's snooze the place is %v, want %v", got, place)
	}

	pin := pinnedList(t, db, "T1")[0]
	if err := db.UnmarkAgentThread("T1", "C1", "100.0"); err != nil {
		t.Fatal(err)
	}
	if err := db.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	if got := placeOfRow(t, db, k); !got.Equal(place) {
		t.Errorf("pinned again as it was, the place is %v, want %v", got, place)
	}

	if err := db.PlacePinnedThread(k, 0, time.Time{}); err != nil {
		t.Fatal(err)
	}
	if got := placeOfRow(t, db, k); !got.IsZero() {
		t.Errorf("place %v after it was given up, want none", got)
	}
}

// One write moves a thread to a group and a place. It is refused for a
// thread that is not pinned and a group that is not the workspace's. The
// group it emptied stays until the next group write, so the move can be
// taken back.
func TestPlacePinnedThread_GroupAndPlaceInOneWrite(t *testing.T) {
	db := newPaneStateTestDB(t)
	a, b := groupKey("C1", "100.0"), groupKey("C2", "200.0")
	pinFor(t, db, a)
	pinFor(t, db, b)
	id, err := db.NewPinnedThreadGroup(a, "Release", time.Unix(1700000100, 0))
	if err != nil {
		t.Fatal(err)
	}
	place := time.Unix(1700000200, 7)
	if err := db.PlacePinnedThread(b, id, place); err != nil {
		t.Fatal(err)
	}
	if g, p := groupOfRow(t, db, b), placeOfRow(t, db, b); g != id || !p.Equal(place) {
		t.Errorf("group %d place %v, want %d %v", g, p, id, place)
	}
	if err := db.PlacePinnedThread(groupKey("C9", "900.0"), id, place); err == nil {
		t.Error("placed a thread that is not pinned")
	}
	if err := db.PlacePinnedThread(b, id+7, place); err == nil {
		t.Error("placed a thread in a group that does not exist")
	}

	// Both leave: the group is no longer listed, and one comes back.
	for _, k := range []pinned.Key{a, b} {
		if err := db.PlacePinnedThread(k, 0, time.Time{}); err != nil {
			t.Fatal(err)
		}
	}
	if gs := listedGroups(t, db, "T1"); len(gs) != 0 {
		t.Errorf("groups %+v with no thread in one", gs)
	}
	if err := db.PlacePinnedThread(b, id, place); err != nil {
		t.Errorf("the move out of the group's last thread could not be taken back: %v", err)
	}
	if gs := listedGroups(t, db, "T1"); len(gs) != 1 || gs[0].Name != "Release" {
		t.Errorf("groups %+v, want Release back", gs)
	}
}

func TestPlacePinnedThreadGroup(t *testing.T) {
	db := newPaneStateTestDB(t)
	a := groupKey("C1", "100.0")
	pinFor(t, db, a)
	id, err := db.NewPinnedThreadGroup(a, "Release", time.Unix(1700000100, 0))
	if err != nil {
		t.Fatal(err)
	}
	place := time.Unix(1700000300, 9)
	before := pinnedVersion(t, db)
	if err := db.PlacePinnedThreadGroup("T1", id, place); err != nil {
		t.Fatal(err)
	}
	if gs := listedGroups(t, db, "T1"); len(gs) != 1 || !gs[0].PlaceAt.Equal(place) {
		t.Errorf("groups %+v, want Release placed at %v", gs, place)
	}
	if after := pinnedVersion(t, db); after != before+1 {
		t.Errorf("version %d after a group's place, want %d", after, before+1)
	}
	if err := db.PlacePinnedThreadGroup("T2", id, place); err == nil {
		t.Error("placed another workspace's group")
	}
	if err := db.PlacePinnedThreadGroup("T1", id, time.Time{}); err != nil {
		t.Fatal(err)
	}
	if gs := listedGroups(t, db, "T1"); len(gs) != 1 || !gs[0].PlaceAt.IsZero() {
		t.Errorf("groups %+v, want Release with no place", gs)
	}
}

// The places slk gives other entries to make room are written with the
// drop in one transaction: the version moves once, and a room entry that
// is not there leaves every row as it was, the dropped one too.
func TestPlacePinnedThread_RoomIsWrittenWithTheDropOrNotAtAll(t *testing.T) {
	db := newPaneStateTestDB(t)
	a, b, c := groupKey("C1", "100.0"), groupKey("C2", "200.0"), groupKey("C3", "300.0")
	for _, k := range []pinned.Key{a, b, c} {
		pinFor(t, db, k)
	}
	id, err := db.NewPinnedThreadGroup(c, "Release", time.Unix(1700000100, 0))
	if err != nil {
		t.Fatal(err)
	}
	at := func(ns int64) time.Time { return time.Unix(1700000200, ns) }
	before := pinnedVersion(t, db)
	if err := db.PlacePinnedThread(a, 0, at(5), pinned.Place{Key: b, At: at(3)}, pinned.Place{Group: id, At: at(1)}); err != nil {
		t.Fatal(err)
	}
	if pa, pb, gs := placeOfRow(t, db, a), placeOfRow(t, db, b), listedGroups(t, db, "T1"); !pa.Equal(at(5)) || !pb.Equal(at(3)) || len(gs) != 1 || !gs[0].PlaceAt.Equal(at(1)) {
		t.Errorf("places %v %v, groups %+v; want the drop at %v, the row beside it at %v and the group at %v", pa, pb, gs, at(5), at(3), at(1))
	}
	if after := pinnedVersion(t, db); after != before+1 {
		t.Errorf("version %d after a drop that made room, want %d", after, before+1)
	}

	gone := groupKey("C9", "900.0")
	if err := db.PlacePinnedThread(a, 0, at(50), pinned.Place{Key: b, At: at(30)}, pinned.Place{Key: gone, At: at(10)}); err == nil {
		t.Error("made room with a thread that is not pinned")
	}
	if err := db.PlacePinnedThreadGroup("T1", id, at(70), pinned.Place{Key: b, At: at(60)}, pinned.Place{Group: id + 7, At: at(10)}); err == nil {
		t.Error("made room with a group that does not exist")
	}
	if pa, pb, gs := placeOfRow(t, db, a), placeOfRow(t, db, b), listedGroups(t, db, "T1"); !pa.Equal(at(5)) || !pb.Equal(at(3)) || !gs[0].PlaceAt.Equal(at(1)) {
		t.Errorf("after two refused writes the places are %v %v and the group's %v; want them as they were", pa, pb, gs[0].PlaceAt)
	}
	if after := pinnedVersion(t, db); after != before+1 {
		t.Errorf("version %d after two refused writes, want %d", after, before+1)
	}
}

// A cache from before places opens with no row placed.
func TestMigrateThreadPlaces_OldCacheOpens(t *testing.T) {
	db, err := New(oldMarksDB(t))
	if err != nil {
		t.Fatalf("New on an old cache: %v", err)
	}
	defer db.Close()
	pins := pinnedList(t, db, "T1")
	if len(pins) == 0 {
		t.Fatal("the old cache has no pin")
	}
	for _, p := range pins {
		if !p.PlaceAt.IsZero() {
			t.Errorf("%v reads place %v", p.Key, p.PlaceAt)
		}
	}
}

// Room is made in the workspace of the write alone: an entry that names
// another workspace's thread refuses the whole write, and one that names
// a thread with no Slack thread of the same workspace is written under
// that thread's own stored workspace value.
func TestPlacePinnedThread_RoomIsTheWritesWorkspaceAlone(t *testing.T) {
	db := newPaneStateTestDB(t)
	a := groupKey("C1", "100.0")
	noSlack := pinned.Key{Team: "T1", Thread: "t-k3m9x2p7q1bz"}
	other := pinned.Key{Team: "T2", Channel: "C1", Thread: "100.0"}
	for _, k := range []pinned.Key{a, other} {
		pinFor(t, db, k)
	}
	if err := db.SavePinnedThread(pinned.Pin{Key: noSlack, PinnedAt: time.Unix(1700000000, 0), FirstPrompt: "Tidy the build"}); err != nil {
		t.Fatal(err)
	}
	at := func(ns int64) time.Time { return time.Unix(1700000200, ns) }
	if err := db.PlacePinnedThread(a, 0, at(5), pinned.Place{Key: other, At: at(3)}); err == nil {
		t.Error("made room with another workspace's thread")
	}
	if pa, po := placeOfRow(t, db, a), placeOfRow(t, db, other); !pa.IsZero() || !po.IsZero() {
		t.Errorf("after the refused write the places are %v and the other workspace's %v; want none", pa, po)
	}
	if err := db.PlacePinnedThread(a, 0, at(5), pinned.Place{Key: noSlack, At: at(3)}); err != nil {
		t.Fatalf("room with the workspace's thread with no Slack thread: %v", err)
	}
	if pa, pn := placeOfRow(t, db, a), placeOfRow(t, db, noSlack); !pa.Equal(at(5)) || !pn.Equal(at(3)) {
		t.Errorf("places %v and %v, want %v and %v", pa, pn, at(5), at(3))
	}
}
