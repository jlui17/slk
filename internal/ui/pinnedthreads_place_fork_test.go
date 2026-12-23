package ui

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// placeFields is place-thread's or place-thread-group's own fields, as
// the page posts them: the rows over and under the drop, "" for none.
func placeFields(group int64, above, below string) string {
	return fmt.Sprintf(`,"group":%d,"above":%q,"below":%q`, group, above, below)
}

func rowName(k pinned.Key) string { return gui.PinnedKey(k) }

// A row dropped between two rows of the list sits between them at once
// and after the store answers; the store holds its place; the top and
// the end of the list take a row too.
func TestPlaceThread_ADropPutsTheRowBetweenTheTwoRowsItNames(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	if got, want := listOrder(t, a), "m100 m200 m300"; got != want {
		t.Fatalf("before any drop the list is %q; want %q", got, want)
	}
	drop := func(id string, k pinned.Key, above, below, want string) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, id, gui.ActionPlaceThread, "T1", k, placeFields(0, above, below)); st != "done" {
			t.Fatalf("%s: %s %q", id, st, why)
		}
		if got := listOrder(t, a); got != want {
			t.Errorf("%s: the list is %q; want %q", id, got, want)
		}
	}
	drop("between", k300, rowName(k100), rowName(k200), "m100 m300 m200")
	if got := svc.stored(k300).PlaceAt; got.IsZero() || !got.Before(pinnedTSTime(k100.Thread)) || !got.After(pinnedTSTime(k200.Thread)) {
		t.Errorf("the store has m300 placed at %v; want a time between m100's and m200's", got)
	}
	drop("top", k200, "", rowName(k100), "m200 m100 m300")
	if got := svc.stored(k200).PlaceAt; !got.Equal(pinClock) {
		t.Errorf("the store has m200 placed at %v; want now (%v), the top of the list", got, pinClock)
	}
	drop("end", k200, rowName(k300), "", "m100 m300 m200")
	// A reply in a row he placed leaves it where he put it; one in a row
	// he never placed still lifts that row.
	a.Update(pinReply(k200, 2, "UHUMAN", "it jammed again"))
	a.Update(pinReply(k300, 3, "UHUMAN", "found them"))
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "m100 m300 m200"; got != want {
		t.Errorf("after replies in the two rows he placed the list is %q; want %q", got, want)
	}
}

// slk refuses a drop it cannot honour, and stores nothing: two rows that
// are no longer neighbours, a group slk does not know, a slot among the
// rows that need him, a row on a shelf, and a frozen order.
func TestPlaceThread_Refusals(t *testing.T) {
	svc := newGroupsService()
	k400 := personPin(svc.fakePinnedService, 400, "the door sticks")
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	refused := func(id string, k pinned.Key, above, below, want string) {
		t.Helper()
		before := listOrder(t, a)
		st, why := postPinned(t, a, pageURL, id, gui.ActionPlaceThread, "T1", k, placeFields(0, above, below))
		if st != "refused" || why != want {
			t.Errorf("%s: %s %q; want refused %q", id, st, why, want)
		}
		if got := listOrder(t, a); got != before {
			t.Errorf("%s: the list went from %q to %q", id, before, got)
		}
	}
	refused("not neighbours", k400, rowName(k100), rowName(k300), refusePlaceStale)
	refused("a row that is not there", k400, "C1/1.000100", rowName(k100), refusePlaceStale)
	refused("no row over the second row", k400, "", rowName(k200), refusePlaceStale)
	// A thread that is not pinned has no row to place, dropped or put back.
	for id, fields := range map[string]string{"not pinned, dropped": placeFields(0, "", rowName(k100)), "not pinned, put back": `,"auto":true`} {
		if st, why := postPinned(t, a, pageURL, id, gui.ActionPlaceThread, "T1", pinKey(pinnedAgo(999)), fields); st != "refused" || why != "That thread is not pinned, so nothing was done." {
			t.Errorf("%s: %s %q; want refused, the thread is not pinned", id, st, why)
		}
	}
	// On the header of a group slk does not know: the row joins nothing.
	before := listOrder(t, a)
	if st, why := postPinned(t, a, pageURL, "a group that is gone", gui.ActionPlaceThread, "T1", k400, placeFields(9, "", "")); st != "refused" || why != "That group is gone, so the thread was not moved." {
		t.Errorf("a group that is gone: %s %q; want refused, the group is gone", st, why)
	}
	if got := listOrder(t, a); got != before || len(svc.saved()) != 0 || a.pinnedThreads.entries[k400].pin.ThreadGroup != 0 {
		t.Errorf("a group that is gone: the list went from %q to %q, the store took %v, slk has the row in group %d", before, got, svc.saved(), a.pinnedThreads.entries[k400].pin.ThreadGroup)
	}

	// m300 needs him: it is on top, and no row goes over it.
	a.Update(pinReply(k300, 2, "UHUMAN", "<@USELF> can you sign off?"))
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "m300 m100 m200 m400"; got != want {
		t.Fatalf("with m300 needing him the list is %q; want %q", got, want)
	}
	refused("over a row that needs him", k400, "", rowName(k300), refusePlaceNeeds)
	// Under the rows that need him is the top of the list.
	if st, why := postPinned(t, a, pageURL, "under needs", gui.ActionPlaceThread, "T1", k400, placeFields(0, rowName(k300), rowName(k100))); st != "done" {
		t.Fatalf("under the rows that need him: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m300 m400 m100 m200"; got != want {
		t.Errorf("the list is %q; want %q", got, want)
	}

	if st, why := postPinned(t, a, pageURL, "settle", gui.ActionSettleThread, "T1", k200, ""); st != "done" {
		t.Fatalf("settle: %s %q", st, why)
	}
	refused("a settled row", k200, rowName(k400), rowName(k100), refusePlaceShelf)

	s, _, _ := a.pinnedView(a.now())
	a.pinnedThreads.frozen = &s
	refused("a frozen order", k100, rowName(k300), rowName(k400), refusePlaceFrozen)
	a.pinnedThreads.frozen = nil

	for _, w := range svc.writes {
		if strings.HasPrefix(w, "place ") && w != fmt.Sprintf("place %s %d", k400.Thread, placeNanos(svc.stored(k400).PlaceAt)) {
			t.Errorf("a refused drop wrote %q", w)
		}
	}
}

// Two rows with no time between them still take a row between them: slk
// gives the row he placed beside the slot a new place, in the drop's own
// write, and leaves the rows he never placed to their activity. Undo
// gives that row its place back. However often he drops into one gap, no
// drop is refused.
func TestPlaceThread_NoTimeBetweenTwoRowsMakesRoom(t *testing.T) {
	svc := newGroupsService()
	k400 := personPin(svc.fakePinnedService, 400, "the door sticks")
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	drop := func(id string, k pinned.Key, above, below, want string) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, id, gui.ActionPlaceThread, "T1", k, placeFields(0, above, below)); st != "done" {
			t.Fatalf("%s: %s %q", id, st, why)
		}
		if got := listOrder(t, a); got != want {
			t.Fatalf("%s: the list is %q; want %q", id, got, want)
		}
	}
	// m300, placed one nanosecond under m200.
	tight := placeTime(pinned.ListAt(a.pinnedThreadOf(a.pinnedThreads.entries[k200])).Add(-1))
	a.pinnedThreads.entries[k300].pin.PlaceAt = tight
	a.pinnedThreads.changed()
	svc.mu.Lock()
	p := svc.pins[k300]
	p.PlaceAt = tight
	svc.pins[k300] = p
	svc.mu.Unlock()
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "m100 m200 m300 m400"; got != want {
		t.Fatalf("the list is %q; want %q", got, want)
	}
	writes := len(svc.writes)
	drop("no time between", k400, rowName(k200), rowName(k300), "m100 m200 m400 m300")
	moved := svc.stored(k300).PlaceAt
	if !moved.Before(tight) || !svc.stored(k400).PlaceAt.After(moved) {
		t.Errorf("the store has m400 at %v and m300 at %v; want m300 moved down from %v and m400 over it", svc.stored(k400).PlaceAt, moved, tight)
	}
	if got, want := strings.Join(svc.writes[writes:], ", "), fmt.Sprintf("room %s %d, place %s %d", k300.Thread, placeNanos(moved), k400.Thread, placeNanos(svc.stored(k400).PlaceAt)); got != want {
		t.Errorf("the drop wrote %q; want one write, %q", got, want)
	}
	if !svc.stored(k200).PlaceAt.IsZero() || !svc.stored(k100).PlaceAt.IsZero() {
		t.Errorf("a row he never placed was given a place: m200 %v, m100 %v", svc.stored(k200).PlaceAt, svc.stored(k100).PlaceAt)
	}
	_, id := shownNotice(a)
	if st, why := undoMove(t, a, pageURL, "undo", k400, id); st != "done" {
		t.Fatalf("undo: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m100 m200 m300 m400"; got != want {
		t.Errorf("after Undo the list is %q; want %q", got, want)
	}
	if got := svc.stored(k300).PlaceAt; !got.Equal(tight) || !svc.stored(k400).PlaceAt.IsZero() {
		t.Errorf("after Undo the store has m300 at %v and m400 at %v; want %v and no place", got, svc.stored(k400).PlaceAt, tight)
	}

	// The same gap, a hundred times over: each drop halves it.
	writes = len(svc.writes)
	x, y := k400, k300
	for i := range 100 {
		drop(fmt.Sprintf("drop %d", i), x, rowName(k200), rowName(y), fmt.Sprintf("m100 m200 m%d m%d", minuteOf(x), minuteOf(y)))
		x, y = y, x
	}
	if made := slices.ContainsFunc(svc.writes[writes:], func(w string) bool { return strings.HasPrefix(w, "room ") }); !made {
		t.Error("a hundred drops into one gap never ran out of time between two rows: the loop tested nothing")
	}
	if !svc.stored(k200).PlaceAt.IsZero() || !svc.stored(k100).PlaceAt.IsZero() {
		t.Errorf("a row he never placed was given a place: m200 %v, m100 %v", svc.stored(k200).PlaceAt, svc.stored(k100).PlaceAt)
	}

	// A group he placed moves the same way.
	if st, why := postPinned(t, a, pageURL, "new", gui.ActionNewThreadGroup, "T1", k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new-thread-group: %s %q", st, why)
	}
	a.pinnedThreads.groups[0].PlaceAt = tight
	a.pinnedThreads.changed()
	svc.mu.Lock()
	svc.groups[0].PlaceAt = tight
	svc.mu.Unlock()
	a.Update(threadPageNoopMsg{})
	if st, why := postPinned(t, a, pageURL, "out of the way", gui.ActionPlaceThread, "T1", k400, placeFields(0, "group:1", "")); st != "done" {
		t.Fatalf("m400 to the end: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m100 m200 g1 m300 m400"; got != want {
		t.Fatalf("the list is %q; want %q", got, want)
	}
	drop("over a group with no time between", k400, rowName(k200), "group:1", "m100 m200 m400 g1 m300")
	if got := svc.groups[0].PlaceAt; !got.Before(tight) {
		t.Errorf("the store has the group at %v; want it moved down from %v", got, tight)
	}
}

// minuteOf is k as listOrder names its row.
func minuteOf(k pinned.Key) int {
	return int(pinClock.Sub(pinnedTSTime(k.Thread)).Round(time.Minute) / time.Minute)
}

// A drop on the header of a group one of whose rows needs him joins the
// group as on any header: the row goes under the group's rows that need
// him, on top of its others. The rule that no row goes among the rows
// that need him is about the slots between rows.
func TestPlaceThread_AHeaderDropJoinsAGroupWhoseRowNeedsHim(t *testing.T) {
	svc := newGroupsService()
	k400 := personPin(svc.fakePinnedService, 400, "the door sticks")
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	for _, k := range []pinned.Key{k300, k400} {
		if st, why := postPinned(t, a, pageURL, "group "+k.Thread, gui.ActionNewThreadGroup, "T1", k, `,"name":"Dock"`); st != "done" {
			t.Fatalf("new-thread-group: %s %q", st, why)
		}
	}
	a.Update(pinReply(k400, 2, "UHUMAN", "<@USELF> can you sign off?"))
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "g1 m400 m300 m100 m200"; got != want {
		t.Fatalf("with m400 needing him the list is %q; want %q", got, want)
	}
	if st, why := postPinned(t, a, pageURL, "on the header", gui.ActionPlaceThread, "T1", k100, placeFields(1, "", "")); st != "done" {
		t.Fatalf("on the header: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "g1 m400 m100 m300 m200"; got != want {
		t.Errorf("the list is %q; want %q, the row under the group's row that needs him", got, want)
	}
	if got := svc.stored(k100).ThreadGroup; got != 1 {
		t.Errorf("the store has m100 in group %d; want 1", got)
	}
}

// A drop on a group's header puts the row on top of the group's rows
// and leaves the group where it is; a drop between two of its rows puts
// it there; a drop outside takes it out of the group; and a group's
// header dropped between two entries of the list moves the whole group.
func TestPlaceThread_GroupsTakeRowsAndMoveWhole(t *testing.T) {
	svc := newGroupsService()
	k400 := personPin(svc.fakePinnedService, 400, "the door sticks")
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	if st, why := postPinned(t, a, pageURL, "new", gui.ActionNewThreadGroup, "T1", k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new-thread-group: %s %q", st, why)
	}
	step := func(id, typ string, k pinned.Key, fields, want string) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, id, typ, "T1", k, fields); st != "done" {
			t.Fatalf("%s: %s %q", id, st, why)
		}
		if got := listOrder(t, a); got != want {
			t.Errorf("%s: the list is %q; want %q", id, got, want)
		}
	}
	if got, want := listOrder(t, a), "m100 m200 g1 m300 m400"; got != want {
		t.Fatalf("the list is %q; want %q", got, want)
	}
	step("on the header", gui.ActionPlaceThread, k100, placeFields(1, "", ""), "m200 g1 m100 m300 m400")
	if got := svc.stored(k100).ThreadGroup; got != 1 {
		t.Errorf("the store has m100 in group %d; want 1", got)
	}
	step("between two of its rows", gui.ActionPlaceThread, k400, placeFields(1, rowName(k100), rowName(k300)), "m200 g1 m100 m400 m300")
	step("to the end of the group", gui.ActionPlaceThread, k100, placeFields(1, rowName(k300), ""), "m200 g1 m400 m300 m100")
	step("out, under the group", gui.ActionPlaceThread, k400, placeFields(0, "group:1", ""), "m200 g1 m300 m100 m400")
	if got := svc.stored(k400).ThreadGroup; got != 0 {
		t.Errorf("the store has m400 in group %d; want none", got)
	}
	step("the group to the top", gui.ActionPlaceThreadGroup, pinned.Key{}, placeFields(1, "", rowName(k200)), "g1 m300 m100 m200 m400")
	step("the group to the end", gui.ActionPlaceThreadGroup, pinned.Key{}, placeFields(1, rowName(k400), ""), "m200 m400 g1 m300 m100")
	step("the group between two rows", gui.ActionPlaceThreadGroup, pinned.Key{}, placeFields(1, rowName(k200), rowName(k400)), "m200 g1 m300 m100 m400")
	// A reply in one of its rows no longer moves a group he placed.
	a.Update(pinReply(k300, 2, "UHUMAN", "found them"))
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "m200 g1 m300 m100 m400"; got != want {
		t.Errorf("after a reply in the placed group the list is %q; want %q", got, want)
	}
	// A row dropped beside a group he placed lands beside the group's
	// place, not beside where its first row's activity would sort.
	step("a row under the placed group", gui.ActionPlaceThread, k200, placeFields(0, "group:1", rowName(k400)), "g1 m300 m100 m200 m400")

	for _, c := range []struct{ id, fields, want string }{
		{"a group that is gone", placeFields(9, "", rowName(k200)), "That group is gone, so nothing was done."},
		{"a slot inside a group", placeFields(1, rowName(k100), rowName(k300)), refusePlaceStale},
		{"beside itself", placeFields(1, "group:1", rowName(k400)), refusePlaceStale},
	} {
		if st, why := postPinned(t, a, pageURL, c.id, gui.ActionPlaceThreadGroup, "T1", pinned.Key{}, c.fields); st != "refused" || why != c.want {
			t.Errorf("%s: %s %q; want refused %q", c.id, st, why, c.want)
		}
	}
}

// The open thread's row keeps the slot he clicked it in while its own
// replies would lift it; a row dropped beside it lands between the rows
// the order put there, and the open row then takes its real place.
func TestPlaceThread_BesideTheOpenRowThatHoldsItsSlot(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	th := svc.threads[k300]
	a.setThreadPanel(th.Root, th.Replies, k300.Channel, k300.Thread)
	a.threadVisible = true
	a.Update(threadPageNoopMsg{})
	a.Update(pinReply(k300, 5, "UHUMAN", "found them"))
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "m100 m200 m300"; got != want {
		t.Fatalf("with m300 open and replied in, the list is %q; want %q (held in its slot)", got, want)
	}
	// Over the held row: m200 is the row above, and nothing the order put
	// there is below.
	if st, why := postPinned(t, a, pageURL, "drop", gui.ActionPlaceThread, "T1", k100, placeFields(0, rowName(k200), rowName(k300))); st != "done" {
		t.Fatalf("drop: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m300 m200 m100"; got != want {
		t.Errorf("after the drop the list is %q; want %q (m100 under m200, the open row where its reply puts it)", got, want)
	}
	if got, want := svc.stored(k100).PlaceAt, pinnedTSTime(k200.Thread).Add(-time.Second); !got.Equal(want) {
		t.Errorf("the store has m100 placed at %v; want %v, a second under m200", got, want)
	}
}

// shownNotice is the notice the sidebar shows, as "what | title | ring",
// and its move's id; "" and 0 when it shows none.
func shownNotice(a *App) (string, int) {
	n := a.threadPage.pinned.notice
	if n == nil {
		return "", 0
	}
	undo := ""
	if n.Undo {
		undo = " | Undo"
	}
	what := n.What
	if n.Group != "" {
		what += " " + n.Group
	}
	return what + " | " + n.Title + n.Tail + " | " + n.Ring + undo, n.ID
}

func undoMove(t *testing.T, a *App, pageURL, id string, k pinned.Key, move int) (string, string) {
	t.Helper()
	return postPinned(t, a, pageURL, id, gui.ActionUndoThreadMove, "T1", k, fmt.Sprintf(`,"move":%d`, move))
}

// A drop, and a group change from the menu, show the notice the other
// moves show, with Undo; Undo puts the row back in the group and at the
// place it had, in slk and in the store, and is refused once the row
// changed again.
func TestPlaceThread_NoticeAndUndo(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	title := func(k pinned.Key) string { return a.pinnedThreadOf(a.pinnedThreads.entries[k]).Facts.Title }
	notice := func(what string, k pinned.Key) string {
		return what + " | " + title(k) + " | " + rowName(k) + " | Undo"
	}
	// stays is the notice of a row that keeps the place he gave it.
	stays := func(what string, k pinned.Key) string {
		return what + " | " + title(k) + " · stays here | " + rowName(k) + " | Undo"
	}
	check := func(step, wantNotice, wantList string) int {
		t.Helper()
		got, id := shownNotice(a)
		if got != wantNotice {
			t.Errorf("%s: the notice is %q; want %q", step, got, wantNotice)
		}
		if got := listOrder(t, a); got != wantList {
			t.Errorf("%s: the list is %q; want %q", step, got, wantList)
		}
		return id
	}
	post := func(step, typ string, k pinned.Key, fields string) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, step, typ, "T1", k, fields); st != "done" {
			t.Fatalf("%s: %s %q", step, st, why)
		}
	}

	// A drop in the list.
	post("drop", gui.ActionPlaceThread, k300, placeFields(0, "", rowName(k100)))
	id := check("drop", stays("Moved", k300), "m300 m100 m200")
	if st, why := undoMove(t, a, pageURL, "undo drop", k300, id); st != "done" {
		t.Fatalf("undo of the drop: %s %q", st, why)
	}
	check("undo of the drop", "", "m100 m200 m300")
	if got := svc.stored(k300).PlaceAt; !got.IsZero() {
		t.Errorf("after Undo the store has m300 placed at %v; want no place", got)
	}

	// A new group from the menu's field: the notice shows at once.
	post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`)
	id = check("new group", notice("Moved to Dock", k300), "m100 m200 g1 m300")
	if st, why := undoMove(t, a, pageURL, "undo new", k300, id); st != "done" {
		t.Fatalf("undo of the new group: %s %q", st, why)
	}
	check("undo of the new group", "", "m100 m200 m300")
	if got := svc.stored(k300).ThreadGroup; got != 0 {
		t.Errorf("after Undo the store has m300 in group %d; want none", got)
	}

	// Into a group and out of it from the menu. The group made again is
	// a new one: the first went when its one thread left.
	post("new again", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`)
	post("set", gui.ActionSetThreadGroup, k200, `,"group":2`)
	id = check("into the group", notice("Moved to Dock", k200), "m100 g2 m200 m300")
	if st, why := undoMove(t, a, pageURL, "undo set", k200, id); st != "done" {
		t.Fatalf("undo of the move into the group: %s %q", st, why)
	}
	check("undo of the move into the group", "", "m100 m200 g2 m300")
	post("out", gui.ActionSetThreadGroup, k300, `,"group":0`)
	id = check("out of the group, its last row", notice("Moved out of Dock", k300), "m100 m200 m300")
	if st, why := undoMove(t, a, pageURL, "undo out", k300, id); st != "done" {
		t.Fatalf("undo of the move out of the group: %s %q", st, why)
	}
	check("undo of the move out", "", "m100 m200 g2 m300")
	post("the same group again", gui.ActionSetThreadGroup, k300, `,"group":2`)
	check("a move to the group it is in", "", "m100 m200 g2 m300")

	// A drop into the group, between groups' rows, names the group.
	post("drop in", gui.ActionPlaceThread, k100, placeFields(2, "", ""))
	id = check("a drop on the header", stays("Moved to Dock", k100), "m200 g2 m100 m300")
	post("drop within", gui.ActionPlaceThread, k100, placeFields(2, rowName(k300), ""))
	check("a drop within the group", stays("Moved", k100), "m200 g2 m300 m100")
	// The first drop's Undo is refused: the row moved again since.
	if st, why := undoMove(t, a, pageURL, "undo stale", k100, id); st != "refused" || why != "That thread changed since, so the move was not undone." {
		t.Errorf("undo of a move the row moved on from: %s %q; want refused", st, why)
	}

	// The group, moved whole: the notice names it and rings its first row.
	post("group", gui.ActionPlaceThreadGroup, pinned.Key{}, placeFields(2, "", rowName(k200)))
	id = check("the group moved", "Moved | Dock · stays here | "+rowName(k300)+" | Undo", "g2 m300 m100 m200")
	if st, why := undoMove(t, a, pageURL, "undo other row", k100, id); st != "refused" {
		t.Errorf("undo of the group's move from another row's notice: %s %q; want refused", st, why)
	}
	if st, why := undoMove(t, a, pageURL, "undo group", k300, id); st != "done" {
		t.Fatalf("undo of the group's move: %s %q", st, why)
	}
	check("undo of the group's move", "", "m200 g2 m300 m100")
	if gs, _ := svc.ThreadGroups("T1"); len(gs) != 1 || !gs[0].PlaceAt.IsZero() {
		t.Errorf("after Undo the store's groups are %+v; want Dock with no place", gs)
	}

	// A row that needs him: the notice says where the place shows.
	a.Update(pinReply(k200, 2, "UHUMAN", "<@USELF> can you sign off?"))
	a.Update(threadPageNoopMsg{})
	post("needs", gui.ActionPlaceThread, k200, placeFields(0, "group:2", ""))
	check("a row that needs him", "Placed for later | "+title(k200)+" · still needs you | "+rowName(k200)+" | Undo", "m200 g2 m300 m100")
}

// A row, and a group, that hold a place by hand have "Order by activity
// again" in their menu, and no other row has it; it gives the place up,
// shows "Back in activity order" with Undo, and Undo gives the place back.
func TestPlaceThread_OrderByActivityAgain(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	const item = `data-action="order-auto"`
	menuOf := func(marker string) string {
		t.Helper()
		html, _ := pinnedHTML(a)
		_, rest, ok := strings.Cut(html, marker)
		if !ok {
			t.Fatalf("the part has no %s", marker)
		}
		_, rest, _ = strings.Cut(rest, `<span class="pn-rowmenu" hidden>`)
		menu, _, _ := strings.Cut(rest, `</div>`)
		return menu
	}
	rowMenu := func(k pinned.Key) string { return menuOf(`data-key="` + rowName(k) + `"`) }
	post := func(step, typ string, k pinned.Key, fields string) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, step, typ, "T1", k, fields); st != "done" {
			t.Fatalf("%s: %s %q", step, st, why)
		}
	}
	if strings.Contains(rowMenu(k300), item) {
		t.Fatal("a row he never placed offers Put back in activity order")
	}
	post("drop", gui.ActionPlaceThread, k300, placeFields(0, "", rowName(k100)))
	if !strings.Contains(rowMenu(k300), item) || !strings.Contains(rowMenu(k300), "Put back in activity order") {
		t.Errorf("the placed row's menu has no Put back in activity order:\n%s", rowMenu(k300))
	}
	if strings.Contains(rowMenu(k100), item) {
		t.Error("another row's menu offers Put back in activity order")
	}
	post("auto", gui.ActionPlaceThread, k300, `,"auto":true`)
	got, id := shownNotice(a)
	if want := "Back in activity order | " + a.pinnedThreadOf(a.pinnedThreads.entries[k300]).Facts.Title + " | " + rowName(k300) + " | Undo"; got != want {
		t.Errorf("the notice is %q; want %q", got, want)
	}
	if got, want := listOrder(t, a), "m100 m200 m300"; got != want {
		t.Errorf("the list is %q; want %q", got, want)
	}
	if got := svc.stored(k300).PlaceAt; !got.IsZero() || strings.Contains(rowMenu(k300), item) {
		t.Errorf("the store has m300 placed at %v and its menu still offers the item; want neither", got)
	}
	if st, why := undoMove(t, a, pageURL, "undo auto", k300, id); st != "done" {
		t.Fatalf("undo: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m300 m100 m200"; got != want {
		t.Errorf("after Undo the list is %q; want %q", got, want)
	}
	post("auto again", gui.ActionPlaceThread, k300, `,"auto":true`)
	// A row with no place: nothing changes and no notice shows.
	a.threadPage.pinned.notice = nil
	post("auto on a row with no place", gui.ActionPlaceThread, k200, `,"auto":true`)
	if got, _ := shownNotice(a); got != "" {
		t.Errorf("giving up a place the row does not hold shows %q", got)
	}

	// The group's header has it once the group is placed.
	post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`)
	groupMenu := func() string { return menuOf(`data-key="group:1"`) }
	if strings.Contains(groupMenu(), item) {
		t.Error("a group he never placed offers Put back in activity order")
	}
	post("group", gui.ActionPlaceThreadGroup, pinned.Key{}, placeFields(1, "", rowName(k100)))
	if got, want := listOrder(t, a), "g1 m300 m100 m200"; got != want {
		t.Fatalf("the list is %q; want %q", got, want)
	}
	if !strings.Contains(groupMenu(), item) {
		t.Errorf("the placed group's menu has no Put back in activity order:\n%s", groupMenu())
	}
	post("group auto", gui.ActionPlaceThreadGroup, pinned.Key{}, `,"group":1,"auto":true`)
	if got, want := listOrder(t, a), "m100 m200 g1 m300"; got != want {
		t.Errorf("after the group gave up its place the list is %q; want %q", got, want)
	}
	if got, _ := shownNotice(a); got != "Back in activity order | Dock | "+rowName(k300)+" | Undo" {
		t.Errorf("the notice is %q", got)
	}
}

// A thread with no Slack thread takes a place by hand as a pinned Slack
// thread does, and a row dropped beside it lands there: the page names
// it by its key, which has no channel, and slk takes no Slack step for
// it.
func TestPlaceThread_AThreadWithNoSlackThread(t *testing.T) {
	svc := newNoSlackService()
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	thread := noSlackThread("t-k3m9x2p7q1bz")
	svc.pins[thread] = pinned.Pin{Key: thread, PinnedAt: pinClock.Add(-time.Hour), FirstPrompt: "tidy the label printer's driver"}
	a, pageURL := noSlackPageApp(t, svc)
	drop := func(id string, k pinned.Key, fields string, want ...pinned.Key) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, id, gui.ActionPlaceThread, "T1", k, fields); st != "done" {
			t.Fatalf("%s: %s %q", id, st, why)
		}
		s, _, _ := a.pinnedView(a.now())
		if got := s.Top; !slices.Equal(got, want) {
			t.Errorf("%s: the list is %+v; want %+v", id, got, want)
		}
	}
	drop("between", thread, placeFields(0, rowName(k100), rowName(k200)), k100, thread, k200)
	if got := svc.stored(thread).PlaceAt; got.IsZero() || !got.Before(pinnedTSTime(k100.Thread)) || !got.After(pinnedTSTime(k200.Thread)) {
		t.Errorf("the store has it placed at %v; want a time between the two rows'", got)
	}
	drop("beside it", k200, placeFields(0, rowName(k100), rowName(thread)), k100, k200, thread)
	drop("top", thread, placeFields(0, "", rowName(k100)), thread, k100, k200)
	drop("auto", thread, `,"auto":true`, thread, k100, k200)
	if got := svc.stored(thread).PlaceAt; !got.IsZero() {
		t.Errorf("with its place given up the store still has it placed at %v", got)
	}
	// In a group he placed, it sorts where the group is.
	if st, why := postPinned(t, a, pageURL, "new", gui.ActionNewThreadGroup, "T1", thread, `,"name":"Printers"`); st != "done" {
		t.Fatalf("new group: %s %q", st, why)
	}
	group := pinnedFacts(t, a, thread).ThreadGroup
	if st, why := postPinned(t, a, pageURL, "group", gui.ActionPlaceThreadGroup, "T1", pinned.Key{}, placeFields(group, rowName(k200), "")); st != "done" {
		t.Fatalf("the group to the end of the list: %s %q", st, why)
	}
	if s, _, _ := a.pinnedView(a.now()); !slices.Equal(s.Top, []pinned.Key{k100, k200, thread}) {
		t.Errorf("with its group at the end of the list, the list is %+v; want it last", s.Top)
	}
	for _, s := range svc.steps() {
		if strings.Contains(s, thread.Thread) {
			t.Errorf("a step for a thread with no Slack thread: %q", s)
		}
	}
}

// "Put back in activity order" for a group he placed whose every thread
// is on a shelf is refused, as a drop of that group is: the group has no
// row in the list, so its notice would ring none and its Undo, which the
// page asks for the notice's row, could not be asked.
func TestPlaceThread_AGroupWithNoRowInTheListIsNotPutBack(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	for _, step := range []struct {
		id, typ string
		k       pinned.Key
		fields  string
	}{
		{"new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`},
		{"group", gui.ActionPlaceThreadGroup, pinned.Key{}, placeFields(1, "", rowName(k100))},
		{"settle", gui.ActionSettleThread, k300, ""},
	} {
		if st, why := postPinned(t, a, pageURL, step.id, step.typ, "T1", step.k, step.fields); st != "done" {
			t.Fatalf("%s: %s %q", step.id, st, why)
		}
	}
	a.threadPage.pinned.notice = nil
	place, writes := svc.groups[0].PlaceAt, len(svc.saved())
	if place.IsZero() {
		t.Fatal("the group holds no place")
	}
	if st, why := postPinned(t, a, pageURL, "auto", gui.ActionPlaceThreadGroup, "T1", pinned.Key{}, `,"group":1,"auto":true`); st != "refused" || why != refusePlaceShelf {
		t.Errorf("put back: %s %q; want refused %q", st, why, refusePlaceShelf)
	}
	if got, _ := shownNotice(a); got != "" {
		t.Errorf("the refused request shows the notice %q", got)
	}
	if got := svc.saved()[writes:]; len(got) != 0 || !svc.groups[0].PlaceAt.Equal(place) {
		t.Errorf("the refused request wrote %v; the group's place is %v, was %v", got, svc.groups[0].PlaceAt, place)
	}
}

// Undo of a group's drop gives the group the place it had before, which
// may be one he gave it, and a row the drop moved to make room its own;
// the store holds the room the drop made, and what Undo gave back.
func TestPlaceThread_AGroupsDropAndItsUndo(t *testing.T) {
	svc := newGroupsService()
	k400 := personPin(svc.fakePinnedService, 400, "the door sticks")
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	if st, why := postPinned(t, a, pageURL, "new", gui.ActionNewThreadGroup, "T1", k400, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new-thread-group: %s %q", st, why)
	}
	groupTo := func(id, above, below, want string) {
		t.Helper()
		if st, why := postPinned(t, a, pageURL, id, gui.ActionPlaceThreadGroup, "T1", pinned.Key{}, placeFields(1, above, below)); st != "done" {
			t.Fatalf("%s: %s %q", id, st, why)
		}
		if got := listOrder(t, a); got != want {
			t.Fatalf("%s: the list is %q; want %q", id, got, want)
		}
	}
	undo := func(id string) {
		t.Helper()
		_, move := shownNotice(a)
		if st, why := undoMove(t, a, pageURL, id, k400, move); st != "done" {
			t.Fatalf("%s: %s %q", id, st, why)
		}
	}
	const atTop = "g1 m400 m100 m200 m300"
	groupTo("to the top", "", rowName(k100), atTop)
	// The notice is about the whole group, so the page rings its block
	// and not the one row the notice names for the keyboard.
	if html, _ := pinnedHTML(a); !strings.Contains(html, ` data-ring="`+gui.PinnedKey(k400)+`" data-ring-group="1"`) {
		t.Errorf("the notice of a group's drop does not name the group to ring: %s", regexp.MustCompile(`<div class="pn-notice"[^>]*>`).FindString(html))
	}
	first := svc.groups[0].PlaceAt
	groupTo("under m200", rowName(k200), rowName(k300), "m100 m200 g1 m400 m300")
	undo("undo of the second drop")
	if got := listOrder(t, a); got != atTop || !svc.groups[0].PlaceAt.Equal(first) {
		t.Errorf("after Undo the list is %q and the store has the group at %v; want %q and %v, its place before", got, svc.groups[0].PlaceAt, atTop, first)
	}

	// m300, placed one nanosecond under m200: the group dropped between
	// them moves m300 to make room.
	tight := placeTime(pinned.ListAt(a.pinnedThreadOf(a.pinnedThreads.entries[k200])).Add(-1))
	a.pinnedThreads.entries[k300].pin.PlaceAt = tight
	a.pinnedThreads.changed()
	svc.mu.Lock()
	p := svc.pins[k300]
	p.PlaceAt = tight
	svc.pins[k300] = p
	svc.mu.Unlock()
	a.Update(threadPageNoopMsg{})
	writes := len(svc.writes)
	groupTo("no time between", rowName(k200), rowName(k300), "m100 m200 g1 m400 m300")
	moved, group := svc.stored(k300).PlaceAt, svc.groups[0].PlaceAt
	if !moved.Before(tight) || !group.After(moved) {
		t.Errorf("the store has the group at %v and m300 at %v; want m300 moved down from %v and the group over it", group, moved, tight)
	}
	if got, want := strings.Join(svc.writes[writes:], ", "), fmt.Sprintf("room %s %d, place group 1 %d", k300.Thread, placeNanos(moved), placeNanos(group)); got != want {
		t.Errorf("the drop wrote %q; want one write, %q", got, want)
	}
	undo("undo of the drop that made room")
	if got := listOrder(t, a); got != atTop {
		t.Errorf("after Undo the list is %q; want %q", got, atTop)
	}
	if got := svc.stored(k300).PlaceAt; !got.Equal(tight) || !svc.groups[0].PlaceAt.Equal(first) {
		t.Errorf("after Undo the store has m300 at %v and the group at %v; want %v and %v", got, svc.groups[0].PlaceAt, tight, first)
	}
}

// unlistedGroups is groupsService whose listing of the groups can fail.
type unlistedGroups struct {
	*groupsService
	listFails bool
}

func (s *unlistedGroups) ThreadGroups(team string) ([]pinned.ThreadGroup, error) {
	s.mu.Lock()
	fails := s.listFails
	s.mu.Unlock()
	if fails {
		return nil, errors.New("database is locked (5) (SQLITE_BUSY)")
	}
	return s.groupsService.ThreadGroups(team)
}

// A read of the store gets the pins but not the groups, so slk knows no
// group and draws every thread in none, while the store still holds each
// thread's group. He drags a thread that is in a group, then presses
// Undo: the thread is back in its group. A group slk could not read is
// not a group that is gone.
func TestPlaceThread_UndoOfADragWhileTheGroupsWereNotRead(t *testing.T) {
	svc := &unlistedGroups{groupsService: newGroupsService()}
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, _, pageURL := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	runPinned(a, reducePinnedOnly(a, loadPinnedThreadsFrom(svc, "T1")))
	a.Update(threadPageNoopMsg{})
	if st, why := postPinned(t, a, pageURL, "dock", gui.ActionNewThreadGroup, "T1", k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new group: %s %q", st, why)
	}
	if st, why := postPinned(t, a, pageURL, "join", gui.ActionSetThreadGroup, "T1", k200, `,"group":1`); st != "done" {
		t.Fatalf("join: %s %q", st, why)
	}
	svc.mu.Lock()
	svc.listFails = true
	svc.mu.Unlock()
	runPinned(a, a.pinnedVersionMoved(-1))
	svc.mu.Lock()
	svc.listFails = false
	svc.mu.Unlock()
	if n, g := len(a.pinnedThreads.groups), a.pinnedThreads.entries[k200].pin.ThreadGroup; n != 0 || g != 1 || svc.stored(k200).ThreadGroup != 1 {
		t.Fatalf("after the read whose listing failed slk knows %d groups and holds the thread in group %d, the store in group %d: this test is for no group known and the thread in group 1", n, g, svc.stored(k200).ThreadGroup)
	}
	a.Update(threadPageNoopMsg{})
	if st, why := postPinned(t, a, pageURL, "drag", gui.ActionPlaceThread, "T1", k200, toListTop(a, rowName(k200))); st != "done" {
		t.Fatalf("the drag: %s %q", st, why)
	}
	_, drag := shownNotice(a)
	st, why := undoMove(t, a, pageURL, "undo", k200, drag)
	if g := svc.stored(k200).ThreadGroup; st != "done" || g != 1 {
		t.Errorf("after Undo of the drag (%s %q) the store has the thread in group %d; want group 1, where it was before the drag", st, why, g)
	}
}
