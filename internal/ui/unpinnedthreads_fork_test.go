package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Threads listed without a pin, on two real Apps that each hold their
// own handle of one cache file (pinnedthreads_twoslks_found_fork_test.go):
// what one slk lists, pins, unpins in place and closes, the other shows
// after its poll. A listed thread has no session: a close stops none,
// and every unpin stops the thread's, the one that keeps it listed too.

func (s *cachePinnedService) PinsAndUnpinned(team string) ([]pinned.Pin, []pinned.Unpinned, error) {
	return s.db.PinnedAndUnpinnedThreads(team)
}
func (s *cachePinnedService) ShowUnpinned(u pinned.Unpinned) error { return s.db.ShowUnpinnedThread(u) }
func (s *cachePinnedService) PutUnpinnedBack(u pinned.Unpinned) error {
	return s.db.PutUnpinnedThreadBack(u)
}
func (s *cachePinnedService) CloseUnpinned(k pinned.Key) error { return s.db.CloseUnpinnedThread(k) }
func (s *cachePinnedService) UnpinInPlace(u pinned.Unpinned) error {
	return s.db.UnpinThreadInPlace(u)
}
func (s *cachePinnedService) UndoPinOfUnpinned(u pinned.Unpinned) error {
	return s.db.UndoPinOfUnpinnedThread(u)
}

// listed is the threads this slk lists without a pin, as the first
// three characters of each thread's id, in the list's order.
func (s *slkOnCache) listed() string {
	var out []string
	for _, t := range s.app.pinnedThreads.unpinned {
		out = append(out, t.Thread[:3])
	}
	return strings.Join(out, " ")
}

// storedList is the list as the cache holds it, as listed names it.
func (s *slkOnCache) storedList() string {
	s.t.Helper()
	us, err := s.svc.db.UnpinnedThreads("T1")
	if err != nil {
		s.t.Fatal(err)
	}
	var out []string
	for _, u := range us {
		out = append(out, u.Thread[:3])
	}
	return strings.Join(out, " ")
}

// opensFull is him opening k in the page's thread view, and its write.
func (s *slkOnCache) opensFull(k pinned.Key) {
	s.t.Helper()
	runPinned(s.app, s.app.showUnpinnedThread(k))
	waitPinnedWrites(s.app)
}

// closes is him closing k, listed without a pin (q, or its row's Close
// thread), and its write; it answers the outcome's state.
func (s *slkOnCache) closes(k pinned.Key) gui.OutcomeState {
	s.t.Helper()
	cmd, out := s.app.pageCloseUnpinnedThread(gui.Action{Type: gui.ActionCloseUnpinnedThread,
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}})
	runPinned(s.app, cmd)
	waitPinnedWrites(s.app)
	return out.State
}

// undoes takes back his last move here, and waits for its write.
func (s *slkOnCache) undoes() {
	s.t.Helper()
	cmd, err := s.app.undoPinnedMove(s.app.pinnedThreads.lastMove)
	if err != nil {
		s.t.Fatalf("undo: %v", err)
	}
	runPinned(s.app, cmd)
	waitPinnedWrites(s.app)
}

// session gives this slk a session on k in state.
func (s *slkOnCache) session(k pinned.Key, state pinned.SessionState) {
	f := &s.app.follows
	if f.byKey == nil {
		f.byKey = map[pinned.Key]*claudesession.Transcript{}
	}
	f.byKey[k] = &claudesession.Transcript{Key: sessionKey(k), State: state, Since: pinClock}
}

// stopped says this slk asked for k's session to stop.
func (s *slkOnCache) stopped(k pinned.Key) bool { return s.app.follows.stopAsked[k] }

// steppingClock gives a an own clock that moves a second with each
// read, so threads opened one after another keep their order.
func steppingClock(a *App) {
	at := pinClock
	a.SetNowFunc(func() time.Time {
		at = at.Add(time.Second)
		return at
	})
}

// A thread he opens in the thread view of one slk is listed in both,
// with a row in each sidebar; pinned in the other, it is pinned in
// both and listed in neither.
func TestUnpinnedTwoSlks_AThreadOpenedFullIsListedInBoth(t *testing.T) {
	one, two := twoSlksOnOneCache(t)
	one.opensFull(twoSlkX)
	two.polls()
	for i, s := range []*slkOnCache{one, two} {
		if got := s.listed(); got != "100" {
			t.Errorf("slk %d lists %q without a pin; want the thread he opened", i+1, got)
		}
		rows := s.app.buildPinned(pinClock).Unpinned
		if len(rows) != 1 || rows[0].Key != twoSlkX {
			t.Errorf("slk %d draws the rows %+v; want one, of that thread", i+1, rows)
		}
		if _, ok := s.shown(twoSlkX); ok {
			t.Errorf("slk %d shows it pinned", i+1)
		}
	}
	two.moves(pinned.MovePin, twoSlkX)
	one.polls()
	for i, s := range []*slkOnCache{one, two} {
		if got := s.listed(); got != "" {
			t.Errorf("after the pin slk %d still lists %q without a pin", i+1, got)
		}
		if _, ok := s.shown(twoSlkX); !ok {
			t.Errorf("after the pin slk %d does not show it pinned", i+1)
		}
	}
	if got := one.storedList(); got != "" {
		t.Errorf("after the pin the store still lists %q", got)
	}
	// The pin's Undo lists it again, and stops the session the thread has
	// since: a session needs a pin.
	two.session(twoSlkX, pinned.StateWorking)
	two.undoes()
	one.polls()
	for i, s := range []*slkOnCache{one, two} {
		if got := s.listed(); got != "100" {
			t.Errorf("after the pin's Undo slk %d lists %q; want the thread again", i+1, got)
		}
		if _, ok := s.shown(twoSlkX); ok {
			t.Errorf("after the pin's Undo slk %d shows it pinned", i+1)
		}
	}
	if !two.stopped(twoSlkX) {
		t.Error("the Undo of a pin left the thread's session running with no pin")
	}
}

// He unpins the thread he is in: it stays in both sidebars, listed
// without a pin, and each slk stops its session, as at any unpin: the
// one he pressed in at once, the other at its poll. The notice says what
// an unpin's says. Undo pins it again.
func TestUnpinnedTwoSlks_AnUnpinInPlaceKeepsTheRowInBoth(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	one.session(twoSlkX, pinned.StateWorking)
	two.session(twoSlkX, pinned.StateWorking)
	one.moves(pinned.MoveUnpinInPlace, twoSlkX)
	two.polls()
	for i, s := range []*slkOnCache{one, two} {
		if _, ok := s.shown(twoSlkX); ok {
			t.Errorf("slk %d still shows it pinned", i+1)
		}
		if got := s.listed(); got != "100" {
			t.Errorf("slk %d lists %q without a pin; want the thread he unpinned in place", i+1, got)
		}
		if !s.stopped(twoSlkX) {
			t.Errorf("slk %d did not stop its session: a session needs a pin", i+1)
		}
	}
	if _, ok := one.stored(twoSlkX); ok {
		t.Error("the store still holds the pin")
	}
	if what, _ := pinned.Notice(pinned.MoveUnpinInPlace, pinned.Thread{Session: pinned.Session{State: pinned.StateWorking}}, pinned.List, pinClock); what != "Unpinned. Its Claude Code session stopped." {
		t.Errorf("the notice of an unpin in place of a thread whose session works reads %q; want an unpin's words", what)
	}
	one.undoes()
	two.polls()
	for i, s := range []*slkOnCache{one, two} {
		if _, ok := s.shown(twoSlkX); !ok {
			t.Errorf("after Undo slk %d does not show it pinned", i+1)
		}
		if got := s.listed(); got != "" {
			t.Errorf("after Undo slk %d still lists %q without a pin", i+1, got)
		}
	}
}

// An unpin of another row takes it out of the sidebar and stops its
// session, as it did.
func TestUnpinnedTwoSlks_AnUnpinOfAnotherRowTakesItOut(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	one.session(twoSlkX, pinned.StateWorking)
	two.session(twoSlkX, pinned.StateWorking)
	one.moves(pinned.MoveUnpin, twoSlkX)
	two.polls()
	for i, s := range []*slkOnCache{one, two} {
		if got := s.listed(); got != "" {
			t.Errorf("slk %d lists %q without a pin; an unpin of a row he is not in lists nothing", i+1, got)
		}
		if !s.stopped(twoSlkX) {
			t.Errorf("slk %d did not stop its session", i+1)
		}
	}
}

// He closes a thread listed without a pin: its row leaves both
// sidebars and nothing else happens, whatever session's transcript slk
// still holds of the thread: no stop is asked for. Undo lists the closed
// thread again where it was.
func TestUnpinnedTwoSlks_ACloseTakesTheRowOutOfBothAndStopsNothing(t *testing.T) {
	one, two := twoSlksOnOneCache(t)
	steppingClock(one.app)
	one.opensFull(twoSlkX)
	one.opensFull(twoSlkY)
	one.opensFull(twoSlkZ)
	two.polls()
	fakes := &followFakes{fail: map[string]error{}}
	for _, s := range []*slkOnCache{one, two} {
		s.app.SetSessionHost(fakeSessionHost{fakes}, testSessionConfig)
		s.session(twoSlkY, pinned.StateWorking)
	}

	if state := one.closes(twoSlkY); state != gui.Done {
		t.Fatalf("the close answered %s; want done", state)
	}
	two.polls()
	for i, s := range []*slkOnCache{one, two} {
		if got := s.listed(); got != "300 100" {
			t.Errorf("after the close slk %d lists %q; want the other two", i+1, got)
		}
		if s.stopped(twoSlkY) {
			t.Errorf("slk %d keeps that he ended the thread's session: a close ends none", i+1)
		}
	}
	if got := fakes.calls(); strings.Contains(got, "stop") {
		t.Errorf("the close asked the claude host for a stop: %s", got)
	}
	if n := one.app.threadPage.pinned.notice; n == nil || n.What != "Closed" || !n.Undo {
		t.Errorf("the close's notice is %+v; want Closed, with Undo", n)
	}
	one.undoes()
	two.polls()
	for i, s := range []*slkOnCache{one, two} {
		if got := s.listed(); got != "300 200 100" {
			t.Errorf("after Undo slk %d lists %q; want the closed thread back where it was", i+1, got)
		}
	}
}

// An Undo takes no other thread out: with five listed he closes one,
// opens a sixth and presses Undo, and all six are listed, here and in
// the store; the next thread he opens brings the list to five.
func TestUnpinnedThreads_AnUndoOfACloseTakesNoOtherThreadOut(t *testing.T) {
	one, two := twoSlksOnOneCache(t)
	steppingClock(one.app)
	keys := make([]pinned.Key, 7)
	for i := range keys {
		keys[i] = pinned.Key{Team: "T1", Channel: "C1", Thread: fmt.Sprintf("%d00.00000%d", i+1, i+1)}
	}
	for _, k := range keys[:5] {
		one.opensFull(k)
	}
	one.closes(keys[0])
	closed := one.app.pinnedThreads.lastMove
	one.opensFull(keys[5])
	cmd, err := one.app.undoPinnedMove(closed)
	if err != nil {
		t.Fatalf("undo: %v", err)
	}
	runPinned(one.app, cmd)
	waitPinnedWrites(one.app)
	two.polls()
	const six = "600 500 400 300 200 100"
	if one.listed() != six || two.listed() != six || one.storedList() != six {
		t.Fatalf("after the Undo: slk 1 lists %q, slk 2 %q, the store %q; want %q each", one.listed(), two.listed(), one.storedList(), six)
	}
	one.opensFull(keys[6])
	two.polls()
	const five = "700 600 500 400 300"
	if one.listed() != five || two.listed() != five || one.storedList() != five {
		t.Errorf("after the next thread he opened: slk 1 lists %q, slk 2 %q, the store %q; want %q each", one.listed(), two.listed(), one.storedList(), five)
	}
}

// The list keeps five: a sixth takes out the one opened longest ago, as
// the store decides, and this slk shows what the store holds.
func TestUnpinnedThreads_ASixthTakesOutTheOneOpenedLongestAgo(t *testing.T) {
	one, two := twoSlksOnOneCache(t)
	steppingClock(one.app)
	keys := make([]pinned.Key, 6)
	for i := range keys {
		keys[i] = pinned.Key{Team: "T1", Channel: "C1", Thread: []string{"100.000001", "200.000002", "300.000003", "400.000004", "500.000005", "600.000006"}[i]}
	}
	for _, k := range keys[:5] {
		one.opensFull(k)
	}
	one.opensFull(keys[0]) // he opens the first again: it keeps its place and is not the oldest
	one.opensFull(keys[5])
	two.polls()
	const want = "600 500 400 300 100"
	if one.listed() != want || two.listed() != want || one.storedList() != want {
		t.Errorf("after a sixth: slk 1 lists %q, slk 2 %q, the store %q; want %q each", one.listed(), two.listed(), one.storedList(), want)
	}
	if i := slices.IndexFunc(one.app.pinnedThreads.unpinned, func(u unpinnedThread) bool { return u.Key == keys[1] }); i >= 0 {
		t.Error("the thread the store took out is still listed here")
	}
}

// Pin on the row of a thread listed without a pin pins it, though slk
// shows another thread: the row is what he pins, and the pin keeps the
// title the row read.
func TestUnpinnedRow_PinPinsAThreadSlkDoesNotShow(t *testing.T) {
	one, _ := twoSlksOnOneCache(t)
	one.opensFull(twoSlkX)
	one.app.pinnedThreads.unpinned[0].title = "Kiosk receipt layout"
	cmd, out := one.app.pagePinThreadInPlace(gui.Action{Type: gui.ActionPinThreadInPlace, Args: &struct{}{},
		Target: gui.Target{TeamID: twoSlkX.Team, ChannelID: twoSlkX.Channel, ThreadTS: twoSlkX.Thread}})
	runPinned(one.app, cmd)
	waitPinnedWrites(one.app)
	if out.State != gui.Done {
		t.Fatalf("the pin answered %s %q; want done", out.State, out.Reason)
	}
	e := one.app.pinnedThreads.entries[twoSlkX]
	if e == nil || e.title != "Kiosk receipt layout" || one.listed() != "" || one.storedList() != "" {
		t.Errorf("after the pin the entry is %+v, he lists %q and the store %q; want it pinned with the row's title and listed nowhere", e, one.listed(), one.storedList())
	}
}

// The close's notice names its thread, so the Undo the page sends from
// it (with the thread it rings) is taken.
func TestUnpinnedClose_ItsNoticesUndoIsTaken(t *testing.T) {
	one, _ := twoSlksOnOneCache(t)
	one.opensFull(twoSlkX)
	one.closes(twoSlkX)
	n := one.app.threadPage.pinned.notice
	if n == nil || n.Ring != gui.PinnedKey(twoSlkX) {
		t.Fatalf("the close's notice is %+v; want it to ring the closed thread", n)
	}
	cmd, out := one.app.pageUndoThreadMove(gui.Action{Type: gui.ActionUndoThreadMove, Args: &gui.UndoThreadMove{Move: n.ID},
		Target: gui.Target{TeamID: twoSlkX.Team, ChannelID: twoSlkX.Channel, ThreadTS: twoSlkX.Thread}})
	runPinned(one.app, cmd)
	waitPinnedWrites(one.app)
	if out.State != gui.Done || one.listed() != "100" {
		t.Errorf("Undo answered %s %q and he lists %q; want the thread back", out.State, out.Reason, one.listed())
	}
}
