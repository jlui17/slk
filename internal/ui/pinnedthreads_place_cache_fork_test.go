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
	db *cache.DB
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
	return s.db.PlacePinnedThread(k, group, at, room...)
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
	db, err := cache.New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &cachePinned{fakePinnedService: newFakePinned(), db: db}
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

// Undo of a move that took a thread out of its group is refused, with
// the reason, once that group is gone: the store keeps a group a move
// emptied only until the next write that drops empty groups, and a group
// he ungrouped is gone at once. Before the group goes, the same Undo puts
// the thread back in it.
func TestPlaceThread_UndoIntoAGroupThatIsGoneIsRefused(t *testing.T) {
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
			want: "refused",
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
				if now.ThreadGroup != g || !now.PlaceAt.IsZero() || listOrder(t, a) != grouped {
					t.Errorf("after Undo the store has it in group %d at %v, the list is %q; want group %d, no place, %q", now.ThreadGroup, now.PlaceAt, listOrder(t, a), g, grouped)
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
