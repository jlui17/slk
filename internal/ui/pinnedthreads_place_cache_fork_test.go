package ui

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// cachePinned is the pinned threads' service over slk's cache database,
// as cmd/slk wires it, so a test runs the store's own rules (which empty
// group it keeps, which it refuses); the threads' text is the fake's.
type cachePinned struct {
	*fakePinnedService
	db   *cache.DB
	path string
	// refused is the errors the store answered a thread's place with.
	// Each fails the page's action that made the write ("slk could not
	// save that change to a pinned thread: …"), and slk reads the pins
	// again.
	refused []string
}

func (s *cachePinned) Pins(team string) ([]pinned.Pin, error) { return s.db.PinnedThreads(team) }
func (s *cachePinned) SavePin(p pinned.Pin) error             { return s.db.SavePinnedThread(p) }
func (s *cachePinned) ChangePin(was, now pinned.Pin) error    { return s.db.ChangePinnedThread(was, now) }
func (s *cachePinned) OwnVersion() int64                      { return s.db.PinnedThreadsOwnVersion() }
func (s *cachePinned) Unpin(k pinned.Key) error               { return s.db.UnpinThread(k.Team, k.Channel, k.Thread) }
func (s *cachePinned) Version() (int64, error)                { return s.db.PinnedThreadsVersion() }
func (s *cachePinned) ThreadGroups(team string) ([]pinned.ThreadGroup, error) {
	return s.db.PinnedThreadGroups(team)
}
func (s *cachePinned) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	return s.placed(s.db.PlacePinnedThread(k, group, at, room...))
}
func (s *cachePinned) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	return s.placed(s.db.PlacePinnedThreadBack(k, group, at, time.Now(), room...))
}
func (s *cachePinned) placed(err error) error {
	if err != nil {
		s.refused = append(s.refused, err.Error())
	}
	return err
}
func (s *cachePinned) PlaceThreadGroup(team string, group int64, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThreadGroup(team, group, at, room...)
}
func (s *cachePinned) NewThreadGroup(k pinned.Key, name string) error {
	_, err := s.db.NewPinnedThreadGroup(k, name, time.Now())
	return err
}
func (s *cachePinned) EditThreadGroup(g pinned.ThreadGroup) error {
	return s.db.EditPinnedThreadGroup(g)
}
func (s *cachePinned) Ungroup(team string, group int64) error {
	return s.db.UngroupPinnedThreads(team, group)
}

func newCachePinned(t *testing.T) *cachePinned {
	t.Helper()
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := cache.New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &cachePinned{fakePinnedService: newFakePinned(), db: db, path: path}
}

// anotherSlk is a second slk on svc's cache file: its own handle of the
// database, as a pane beside the app has.
func (s *cachePinned) anotherSlk(t *testing.T) *cache.DB {
	t.Helper()
	db, err := cache.New(s.path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

// pin pins a person's thread whose root is rootMin minutes old, in the
// cache.
func (s *cachePinned) pin(t *testing.T, rootMin int, text string) pinned.Key {
	t.Helper()
	k := personPin(s.fakePinnedService, rootMin, text)
	if err := s.db.SavePinnedThread(s.fakePinnedService.pins[k]); err != nil {
		t.Fatal(err)
	}
	return k
}

// stored is k's pin as the cache holds it.
func (s *cachePinned) stored(t *testing.T, k pinned.Key) pinned.Pin {
	t.Helper()
	pins, err := s.db.PinnedThreads(k.Team)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range pins {
		if p.Key == k {
			return p
		}
	}
	t.Fatalf("%v is not in the cache", k)
	return pinned.Pin{}
}

// cachePageApp is groupsPageApp over the cache; post posts an action of
// the page and lets slk read the store again after its write.
func cachePageApp(t *testing.T, svc *cachePinned) (a *App, post func(id, typ string, k pinned.Key, fields string) (state, reason string)) {
	t.Helper()
	a, _, pageURL := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	runPinned(a, reducePinnedOnly(a, loadPinnedThreadsFrom(svc, "T1")))
	a.Update(threadPageNoopMsg{})
	return a, func(id, typ string, k pinned.Key, fields string) (string, string) {
		t.Helper()
		state, reason := postPinned(t, a, pageURL, id, typ, "T1", k, fields)
		waitPinnedWrites(a)
		a.Update(threadPageNoopMsg{})
		return state, reason
	}
}

// toListTop is the fields of a drop of moving (a row's name on the page)
// above the first entry of the list's top level.
func toListTop(a *App, moving string) string {
	items, _, _ := a.pinnedSlotItems(0, moving, pinClock)
	return placeFields(0, "", items[0].id)
}

// Undo of a move that took the last thread out of a group puts it back
// in the group: at once, and after a later drop of his, a write that
// deletes the emptied group's row, which Undo makes again. Undo of a
// move out of a group that kept a thread and that he ungrouped since is
// refused, with the reason: that group went on purpose.
func TestPlaceThread_UndoIntoAGroupThatIsGone(t *testing.T) {
	const gone = "That group is gone, so the move was not undone."
	for _, tc := range []struct {
		name string
		// between runs between the move out of the group and its Undo.
		between func(t *testing.T, a *App, post func(id, typ string, k pinned.Key, fields string) (string, string), g int64, k200 pinned.Key)
		others  bool // the group holds a second thread
		want    string
	}{
		{name: "at once", want: "done"},
		{
			name: "after another drop",
			between: func(t *testing.T, a *App, post func(id, typ string, k pinned.Key, fields string) (string, string), _ int64, k200 pinned.Key) {
				if st, why := post("other", gui.ActionPlaceThread, k200, toListTop(a, rowName(k200))); st != "done" {
					t.Fatalf("the other drop: %s %q", st, why)
				}
			},
			want: "done",
		},
		{
			name: "after the group was ungrouped",
			between: func(t *testing.T, _ *App, post func(id, typ string, k pinned.Key, fields string) (string, string), g int64, _ pinned.Key) {
				if st, why := post("ungroup", gui.ActionUngroupThreads, pinned.Key{}, fmt.Sprintf(`,"group":%d`, g)); st != "done" {
					t.Fatalf("ungroup: %s %q", st, why)
				}
			},
			others: true,
			want:   "refused",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc := newCachePinned(t)
			k300 := svc.pin(t, 300, "who has the van keys?")
			k200 := svc.pin(t, 200, "the label printer jams")
			svc.pin(t, 100, "order more inner tubes")
			a, post := cachePageApp(t, svc)
			if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
				t.Fatalf("new group: %s %q", st, why)
			}
			g := svc.stored(t, k300).ThreadGroup
			if g == 0 {
				t.Fatal("the thread is in no group")
			}
			if tc.others {
				if st, why := post("join", gui.ActionSetThreadGroup, k200, fmt.Sprintf(`,"group":%d`, g)); st != "done" {
					t.Fatalf("join: %s %q", st, why)
				}
			}
			grouped := listOrder(t, a)
			if st, why := post("out", gui.ActionPlaceThread, k300, toListTop(a, rowName(k300))); st != "done" {
				t.Fatalf("the move out: %s %q", st, why)
			}
			_, id := shownNotice(a)
			if tc.between != nil {
				tc.between(t, a, post, g, k200)
			}
			list, dropped := listOrder(t, a), svc.stored(t, k300)
			st, why := post("undo", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, id))
			if st != tc.want {
				t.Fatalf("Undo: %s %q; want %s", st, why, tc.want)
			}
			now := svc.stored(t, k300)
			if tc.want == "done" {
				gs, err := svc.db.PinnedThreadGroups("T1")
				if err != nil {
					t.Fatal(err)
				}
				// The other drop gave another row a place, so the list is
				// as it was before the move only when nothing came between.
				if now.ThreadGroup != g || !now.PlaceAt.IsZero() || len(gs) != 1 || gs[0].ID != g || gs[0].Name != "Dock" || tc.between == nil && listOrder(t, a) != grouped {
					t.Errorf("after Undo the store has it in group %d at %v and lists the groups %+v, the list is %q; want group %d (Dock), no place, %q", now.ThreadGroup, now.PlaceAt, gs, listOrder(t, a), g, grouped)
				}
				return
			}
			if why != gone {
				t.Errorf("Undo was refused with %q; want %q", why, gone)
			}
			if now != dropped || listOrder(t, a) != list {
				t.Errorf("the refused Undo left the store with %+v (was %+v), the list %q (was %q)", now, dropped, listOrder(t, a), list)
			}
			if toast := a.statusbar.Toast(); strings.Contains(toast, "gone") {
				t.Errorf("the store refused a write: %q", toast)
			}
			if e := a.pinnedThreads.entries[k300]; e.pin.ThreadGroup != now.ThreadGroup || !e.pin.PlaceAt.Equal(now.PlaceAt) {
				t.Errorf("slk holds it in group %d at %v, the store in group %d at %v", e.pin.ThreadGroup, e.pin.PlaceAt, now.ThreadGroup, now.PlaceAt)
			}
		})
	}
}

// "New group…" on the one thread of a group, then Undo: the thread is
// back in the group it left, which the store kept for that Undo though
// the write left it empty.
func TestPlaceThread_UndoOfNewGroupFromAGroupOfOne(t *testing.T) {
	svc := newCachePinned(t)
	k300 := svc.pin(t, 300, "who has the van keys?")
	svc.pin(t, 200, "the label printer jams")
	a, post := cachePageApp(t, svc)
	if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new group: %s %q", st, why)
	}
	dock, before := svc.stored(t, k300).ThreadGroup, listOrder(t, a)
	if st, why := post("new again", gui.ActionNewThreadGroup, k300, `,"name":"Yard"`); st != "done" {
		t.Fatalf("a second new group: %s %q", st, why)
	}
	_, id := shownNotice(a)
	if yard := svc.stored(t, k300).ThreadGroup; dock == 0 || yard == 0 || yard == dock || id == 0 {
		t.Fatalf("Dock is group %d, Yard group %d, the notice's move %d", dock, yard, id)
	}
	if st, why := post("undo", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, id)); st != "done" {
		t.Fatalf("Undo: %s %q", st, why)
	}
	if got := svc.stored(t, k300).ThreadGroup; got != dock || listOrder(t, a) != before {
		t.Errorf("after Undo the store has the thread in group %d and the list is %q; want Dock (%d) and %q; toast %q", got, listOrder(t, a), dock, before, a.statusbar.Toast())
	}
}

// A move takes the last thread out of a group, and another slk on the
// cache writes a group before Undo is pressed: its write deletes the
// emptied group's row (every build's does, and a build from before the
// row was kept for Undo deletes it with the move itself). Undo still
// puts the thread back in the group, which is as it was: its id, its
// name, its icon.
func TestPlaceThread_UndoPutsTheThreadBackInAGroupAnotherSlkDeleted(t *testing.T) {
	svc := newCachePinned(t)
	k300 := svc.pin(t, 300, "who has the van keys?")
	k200 := svc.pin(t, 200, "the label printer jams")
	svc.pin(t, 100, "order more inner tubes")
	a, post := cachePageApp(t, svc)
	if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new group: %s %q", st, why)
	}
	g := svc.stored(t, k300).ThreadGroup
	if st, why := post("icon", gui.ActionEditThreadGroup, pinned.Key{}, fmt.Sprintf(`,"group":%d,"icon":"🚲"`, g)); st != "done" {
		t.Fatalf("icon: %s %q", st, why)
	}
	groups := func() string {
		t.Helper()
		gs, err := svc.db.PinnedThreadGroups("T1")
		if err != nil {
			t.Fatal(err)
		}
		return fmt.Sprintf("%+v", gs)
	}
	grouped, groupedList := groups(), listOrder(t, a)
	if st, why := post("out", gui.ActionPlaceThread, k300, toListTop(a, rowName(k300))); st != "done" {
		t.Fatalf("the move out: %s %q", st, why)
	}
	_, id := shownNotice(a)

	// The other slk makes a group of another thread and ungroups it, so
	// the list is again as it was but for the emptied group's row.
	other := svc.anotherSlk(t)
	yard, err := other.NewPinnedThreadGroup(k200, "Yard", pinClock)
	if err != nil {
		t.Fatalf("the other slk's new group: %v", err)
	}
	if err := other.UngroupPinnedThreads("T1", yard); err != nil {
		t.Fatalf("the other slk's ungroup: %v", err)
	}

	st, why := post("undo", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, id))
	now := svc.stored(t, k300)
	if st != "done" || now.ThreadGroup != g || !now.PlaceAt.IsZero() || groups() != grouped || listOrder(t, a) != groupedList || len(svc.refused) > 0 {
		t.Errorf("Undo of the move out of a group another slk deleted since:\n"+
			"  the page's answer: %s %q; want done\n"+
			"  the store has the thread in group %d at %v; want group %d and no place\n"+
			"  the groups: %s; want %s\n"+
			"  the list:   %q; want %q\n"+
			"  the store refused the Undo's write with %q, which slk says in a toast after that answer; want no refusal",
			st, why, now.ThreadGroup, now.PlaceAt, g, groups(), grouped, listOrder(t, a), groupedList,
			svc.refused)
	}
}

// A move takes one of a group's two threads out, and the group is
// ungrouped in another slk before Undo is pressed. The group still had a
// thread after the move, so it did not go for being empty: somebody
// ungrouped it, and Undo does not bring it back. Once slk has read the
// store Undo is refused with the reason; before that the store refuses
// the write, and the page's Undo fails with the same reason. Either way
// the group stays gone, and the page is not told done.
func TestPlaceThread_UndoDoesNotBringBackAGroupAnotherSlkUngrouped(t *testing.T) {
	for _, tc := range []struct {
		name      string
		readStore bool // slk reads the store again before Undo is pressed
		want, why string
	}{
		{name: "after slk read the store", readStore: true, want: "refused", why: "That group is gone, so the move was not undone."},
		{name: "before slk read the store", want: "failed", why: "That group is gone, so the move was not undone."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc := newCachePinned(t)
			k300 := svc.pin(t, 300, "who has the van keys?")
			k200 := svc.pin(t, 200, "the label printer jams")
			svc.pin(t, 100, "order more inner tubes")
			a, post := cachePageApp(t, svc)
			if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
				t.Fatalf("new group: %s %q", st, why)
			}
			g := svc.stored(t, k300).ThreadGroup
			if st, why := post("join", gui.ActionSetThreadGroup, k200, fmt.Sprintf(`,"group":%d`, g)); st != "done" {
				t.Fatalf("join: %s %q", st, why)
			}
			if st, why := post("out", gui.ActionPlaceThread, k300, toListTop(a, rowName(k300))); st != "done" {
				t.Fatalf("the move out: %s %q", st, why)
			}
			_, id := shownNotice(a)
			if err := svc.anotherSlk(t).UngroupPinnedThreads("T1", g); err != nil {
				t.Fatalf("the other slk's ungroup: %v", err)
			}
			if tc.readStore {
				v, err := svc.db.PinnedThreadsVersion()
				if err != nil {
					t.Fatal(err)
				}
				runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: v}))
			}
			dropped := svc.stored(t, k300)
			st, why := post("undo", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, id))
			gs, err := svc.db.PinnedThreadGroups("T1")
			if err != nil {
				t.Fatal(err)
			}
			if now := svc.stored(t, k300); st != tc.want || why != tc.why || len(gs) != 0 || now != dropped || svc.stored(t, k200).ThreadGroup != 0 {
				t.Errorf("Undo of a move out of a group another slk ungrouped since:\n"+
					"  the page's answer: %s %q; want %s %q\n"+
					"  the groups: %+v; want none\n"+
					"  the store has the moved thread as %+v; want it as the move left it, %+v\n"+
					"  the store refused %q",
					st, why, tc.want, tc.why, gs, now, dropped, svc.refused)
			}
		})
	}
}

// An unpin takes the last thread out of a group, and another slk on the
// cache writes a group before Undo is pressed, which deletes the emptied
// group's row. Undo pins the thread again in its group, which is as it
// was: its id, its name, its icon.
func TestUnpin_UndoPutsTheThreadBackInTheGroupTheUnpinEmptied(t *testing.T) {
	svc := newCachePinned(t)
	k300 := svc.pin(t, 300, "who has the van keys?")
	k200 := svc.pin(t, 200, "the label printer jams")
	svc.pin(t, 100, "order more inner tubes")
	a, post := cachePageApp(t, svc)
	if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new group: %s %q", st, why)
	}
	g := svc.stored(t, k300).ThreadGroup
	if st, why := post("icon", gui.ActionEditThreadGroup, pinned.Key{}, fmt.Sprintf(`,"group":%d,"icon":"🚲"`, g)); st != "done" {
		t.Fatalf("icon: %s %q", st, why)
	}
	// seen is the groups the store lists, the group the thread's row
	// holds (-1: not pinned) and the list slk draws.
	seen := func() string {
		t.Helper()
		gs, err := svc.db.PinnedThreadGroups("T1")
		if err != nil {
			t.Fatal(err)
		}
		pins, err := svc.db.PinnedThreads("T1")
		if err != nil {
			t.Fatal(err)
		}
		in := int64(-1)
		for _, p := range pins {
			if p.Key == k300 {
				in = p.ThreadGroup
			}
		}
		return fmt.Sprintf("groups %+v, the thread's row in group %d, the list %q", gs, in, listOrder(t, a))
	}
	grouped := seen()
	if st, why := post("unpin", gui.ActionUnpinThread, k300, ""); st != "done" {
		t.Fatalf("unpin: %s %q", st, why)
	}
	_, id := shownNotice(a)
	other := svc.anotherSlk(t)
	yard, err := other.NewPinnedThreadGroup(k200, "Yard", pinClock)
	if err != nil {
		t.Fatalf("the other slk's new group: %v", err)
	}
	if err := other.UngroupPinnedThreads("T1", yard); err != nil {
		t.Fatalf("the other slk's ungroup: %v", err)
	}

	st, why := post("undo", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, id))
	if got := seen(); st != "done" || got != grouped || len(svc.refused) > 0 {
		t.Errorf("Undo of the unpin of a group's last thread, after another slk deleted the group:\n"+
			"  the page's answer: %s %q; want done\n"+
			"  the store and the list: %s\n"+
			"  want, as before:        %s\n"+
			"  the store refused %q",
			st, why, got, grouped, svc.refused)
	}
}

// A thread's row can hold the id of a group that is gone: Undo of an
// unpin pins the thread again with the group it had, and when that
// group kept a thread and was ungrouped meanwhile, no group has the id
// any more. slk draws such a thread in no group. A drag of it, then
// Undo, puts it back as it was drawn: in no group, with no place of
// his. It used to write the gone group's id, which the store refuses.
func TestPlaceThread_UndoOfADragOfAThreadWhoseRowHoldsAGoneGroup(t *testing.T) {
	svc := newCachePinned(t)
	k300 := svc.pin(t, 300, "who has the van keys?")
	k200 := svc.pin(t, 200, "the label printer jams")
	svc.pin(t, 100, "order more inner tubes")
	a, post := cachePageApp(t, svc)
	if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new group: %s %q", st, why)
	}
	g := svc.stored(t, k300).ThreadGroup
	if st, why := post("join", gui.ActionSetThreadGroup, k200, fmt.Sprintf(`,"group":%d`, g)); st != "done" {
		t.Fatalf("join: %s %q", st, why)
	}
	if st, why := post("unpin", gui.ActionUnpinThread, k300, ""); st != "done" {
		t.Fatalf("unpin: %s %q", st, why)
	}
	_, unpin := shownNotice(a)
	if err := svc.anotherSlk(t).UngroupPinnedThreads("T1", g); err != nil {
		t.Fatalf("the other slk's ungroup: %v", err)
	}
	v, err := svc.db.PinnedThreadsVersion()
	if err != nil {
		t.Fatal(err)
	}
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: v}))
	if st, why := post("pin again", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, unpin)); st != "done" {
		t.Fatalf("Undo of the unpin: %s %q", st, why)
	}
	gs, err := svc.db.PinnedThreadGroups("T1")
	if err != nil {
		t.Fatal(err)
	}
	if row := svc.stored(t, k300); row.ThreadGroup != g || len(gs) != 0 {
		t.Fatalf("the thread's row holds group %d and the store lists the groups %+v; this test is for a row that holds the id of a group that is gone (%d)", row.ThreadGroup, gs, g)
	}
	drawn := listOrder(t, a)

	if st, why := post("drag", gui.ActionPlaceThread, k300, toListTop(a, rowName(k300))); st != "done" {
		t.Fatalf("the drag: %s %q", st, why)
	}
	_, drag := shownNotice(a)
	st, why := post("undo", gui.ActionUndoThreadMove, k300, fmt.Sprintf(`,"move":%d`, drag))
	now := svc.stored(t, k300)
	if st != "done" || now.ThreadGroup != 0 || !now.PlaceAt.IsZero() || listOrder(t, a) != drawn || len(svc.refused) > 0 {
		t.Errorf("Undo of a drag of a thread whose row held the id of a group that is gone:\n"+
			"  the page's answer: %s %q; want done\n"+
			"  the store has the thread in group %d at %v; want no group and no place\n"+
			"  the list: %q; want it as before the drag, %q\n"+
			"  the store refused %q; want no refusal",
			st, why, now.ThreadGroup, now.PlaceAt, listOrder(t, a), drawn, svc.refused)
	}
}

// He acts on a group that another slk ungrouped a moment ago, before
// slk read the store: the store refuses the write, and the page's
// action fails in plain words, the ones the terminal's toast has. A
// thread he moved into the group stays where it was.
func TestPlaceThread_AGroupAnotherSlkUngroupedFailsInPlainWords(t *testing.T) {
	for _, tc := range []struct {
		name, typ string
		fields    func(g int64) string
		onThread  bool
		want      string
	}{
		{name: "a thread moved into it", typ: gui.ActionSetThreadGroup, onThread: true, want: "That group is gone, so the thread was not moved.",
			fields: func(g int64) string { return fmt.Sprintf(`,"group":%d`, g) }},
		{name: "its new name", typ: gui.ActionEditThreadGroup, want: "That group is gone, so nothing was done.",
			fields: func(g int64) string { return fmt.Sprintf(`,"group":%d,"name":"Yard"`, g) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc := newCachePinned(t)
			k300 := svc.pin(t, 300, "who has the van keys?")
			k200 := svc.pin(t, 200, "the label printer jams")
			k100 := svc.pin(t, 100, "order more inner tubes")
			a, post := cachePageApp(t, svc)
			keepToasts(t)
			if st, why := post("new", gui.ActionNewThreadGroup, k300, `,"name":"Dock"`); st != "done" {
				t.Fatalf("new group: %s %q", st, why)
			}
			g := svc.stored(t, k300).ThreadGroup
			if st, why := post("join", gui.ActionSetThreadGroup, k200, fmt.Sprintf(`,"group":%d`, g)); st != "done" {
				t.Fatalf("join: %s %q", st, why)
			}
			if err := svc.anotherSlk(t).UngroupPinnedThreads("T1", g); err != nil {
				t.Fatalf("the other slk's ungroup: %v", err)
			}
			was, on := svc.stored(t, k100), pinned.Key{}
			if tc.onThread {
				on = k100
			}
			st, why := post("act", tc.typ, on, tc.fields(g))
			gs, err := svc.db.PinnedThreadGroups("T1")
			if err != nil {
				t.Fatal(err)
			}
			if now, toast := svc.stored(t, k100), sentence(a.statusbar.Toast()); st != "failed" || why != tc.want || toast != tc.want || now != was || len(gs) != 0 {
				t.Errorf("on a group another slk ungrouped a moment ago:\n"+
					"  the page's answer: %s %q; want failed %q\n"+
					"  the terminal's toast: %q; want the same words\n"+
					"  the store has the thread as %+v; want it as it was, %+v\n"+
					"  the store lists the groups %+v; want none",
					st, why, tc.want, toast, now, was, gs)
			}
		})
	}
}
