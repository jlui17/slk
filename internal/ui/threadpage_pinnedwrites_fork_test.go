package ui

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// refusingGroups is groupsService whose every write answers refuse
// while it is set, and writes nothing.
type refusingGroups struct {
	*groupsService
	refuse error
}

func (s *refusingGroups) refused() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.refuse
}

func (s *refusingGroups) SavePin(p pinned.Pin) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.SavePin(p)
}

func (s *refusingGroups) Unpin(k pinned.Key) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.Unpin(k)
}

func (s *refusingGroups) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.PlaceThread(k, group, at, room...)
}

func (s *refusingGroups) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.PlaceThreadBack(k, group, at, room...)
}

func (s *refusingGroups) PlaceThreadGroup(team string, id int64, at time.Time, room ...pinned.Place) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.PlaceThreadGroup(team, id, at, room...)
}

func (s *refusingGroups) NewThreadGroup(k pinned.Key, name string) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.NewThreadGroup(k, name)
}

func (s *refusingGroups) EditThreadGroup(g pinned.ThreadGroup) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.EditThreadGroup(g)
}

func (s *refusingGroups) Ungroup(team string, id int64) error {
	if err := s.refused(); err != nil {
		return err
	}
	return s.groupsService.Ungroup(team, id)
}

// pinnedWritesApp is a page over three pinned threads, the two oldest in
// the group Dock (id 1), on a store that can refuse its writes.
func pinnedWritesApp(t *testing.T) (a *App, svc *refusingGroups, pageURL string, k300, k200, k100 pinned.Key) {
	t.Helper()
	svc = &refusingGroups{groupsService: newGroupsService()}
	k300 = personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 = personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 = personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, _, pageURL = pageApp(t, nil)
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
	return a, svc, pageURL, k300, k200, k100
}

// outcomeNow is where slk holds the page's action id, as the page would
// read it now: "pending", "done", "failed <reason>".
func outcomeNow(a *App, id string) string {
	for _, o := range a.threadPage.pageOutcomes() {
		if o.ID == id {
			return strings.TrimSpace(string(o.State) + " " + o.Reason)
		}
	}
	return "no outcome"
}

// pinnedWriteActions is the page's actions that write the pinned
// threads' store, one for each write the store has, on the threads of
// pinnedWritesApp. before, when set, is a move made first, whose
// notice's id the action's Undo names.
var pinnedWriteActions = []struct {
	name   string
	before func(a *App, k300, k200, k100 pinned.Key) gui.Action
	act    func(a *App, k300, k200, k100 pinned.Key) gui.Action
}{
	{name: "unpin", act: func(_ *App, _, _, k100 pinned.Key) gui.Action {
		return pinnedAct(gui.ActionUnpinThread, k100, &struct{}{})
	}},
	{name: "settle", act: func(_ *App, _, _, k100 pinned.Key) gui.Action {
		return pinnedAct(gui.ActionSettleThread, k100, &struct{}{})
	}},
	{name: "snooze", act: func(_ *App, _, _, k100 pinned.Key) gui.Action {
		return pinnedAct(gui.ActionSnoozeThread, k100, &gui.SnoozeThread{Until: pinned.Snooze1h})
	}},
	{
		name: "Undo of a settle",
		before: func(_ *App, _, _, k100 pinned.Key) gui.Action {
			return pinnedAct(gui.ActionSettleThread, k100, &struct{}{})
		},
		act: func(a *App, _, _, k100 pinned.Key) gui.Action {
			_, id := shownNotice(a)
			return pinnedAct(gui.ActionUndoThreadMove, k100, &gui.UndoThreadMove{Move: id})
		},
	},
	{
		name: "Undo of an unpin",
		before: func(_ *App, _, _, k100 pinned.Key) gui.Action {
			return pinnedAct(gui.ActionUnpinThread, k100, &struct{}{})
		},
		act: func(a *App, _, _, k100 pinned.Key) gui.Action {
			_, id := shownNotice(a)
			return pinnedAct(gui.ActionUndoThreadMove, k100, &gui.UndoThreadMove{Move: id})
		},
	},
	{name: "a thread into a group", act: func(_ *App, _, _, k100 pinned.Key) gui.Action {
		return pinnedAct(gui.ActionSetThreadGroup, k100, &gui.SetThreadGroup{Group: 1})
	}},
	{name: "a new group", act: func(_ *App, _, _, k100 pinned.Key) gui.Action {
		return pinnedAct(gui.ActionNewThreadGroup, k100, &gui.NewThreadGroup{Name: "Yard"})
	}},
	{name: "a group's new name", act: func(*App, pinned.Key, pinned.Key, pinned.Key) gui.Action {
		name := "Loading dock"
		return pinnedAct(gui.ActionEditThreadGroup, pinned.Key{Team: "T1"}, &gui.EditThreadGroup{Group: 1, Name: &name})
	}},
	{name: "an ungroup", act: func(*App, pinned.Key, pinned.Key, pinned.Key) gui.Action {
		return pinnedAct(gui.ActionUngroupThreads, pinned.Key{Team: "T1"}, &gui.UngroupThreads{Group: 1})
	}},
	{name: "a thread dropped in a place", act: func(a *App, _, _, k100 pinned.Key) gui.Action {
		return dropAtListTop(a, k100)
	}},
	{
		name: "Undo of a drop",
		before: func(a *App, _, _, k100 pinned.Key) gui.Action {
			return dropAtListTop(a, k100)
		},
		act: func(a *App, _, _, k100 pinned.Key) gui.Action {
			_, id := shownNotice(a)
			return pinnedAct(gui.ActionUndoThreadMove, k100, &gui.UndoThreadMove{Move: id})
		},
	},
	{name: "a group dropped in a place", act: func(_ *App, _, _, k100 pinned.Key) gui.Action {
		return pinnedAct(gui.ActionPlaceThreadGroup, pinned.Key{Team: "T1"}, &gui.PlaceThreadGroup{Group: 1, Above: rowName(k100)})
	}},
}

// takePinnedAction hands act to a as the page's listener does, and
// answers its commands, not yet run. The listener the action starts
// again is let go, so running them ends.
func takePinnedAction(a *App, act gui.Action) tea.Cmd {
	a.threadPage.joined = make(chan struct{}, 1)
	_, cmd := a.Update(pageActionMsg(a, act))
	a.threadPage.joined <- struct{}{}
	return cmd
}

// dropAtListTop is the page's drop of thread k above the first entry of
// the list's top level.
func dropAtListTop(a *App, k pinned.Key) gui.Action {
	items, _, _ := a.pinnedSlotItems(0, rowName(k), pinClock)
	return pinnedAct(gui.ActionPlaceThread, k, &gui.PlaceThread{Below: items[0].id})
}

func pinnedAct(typ string, k pinned.Key, args any) gui.Action {
	return gui.Action{Type: typ, ID: "act", Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: args}
}

// An action of the page that writes the pinned threads' store is
// pending until the store answered the write, and then done. It used to
// be done as slk took it, before the write was made.
func TestPinnedPage_AnActionIsPendingUntilTheStoreAnsweredItsWrite(t *testing.T) {
	for _, tc := range pinnedWriteActions {
		t.Run(tc.name, func(t *testing.T) {
			a, svc, _, k300, k200, k100 := pinnedWritesApp(t)
			if tc.before != nil {
				first := tc.before(a, k300, k200, k100)
				first.ID = "first"
				cmd := takePinnedAction(a, first)
				runToEnd(a, cmd)
				if got := outcomeNow(a, "first"); got != "done" {
					t.Fatalf("the move before it: %s", got)
				}
			}
			written := len(svc.saved())
			cmd := takePinnedAction(a, tc.act(a, k300, k200, k100))
			if got := outcomeNow(a, "act"); got != "pending" {
				t.Errorf("as slk took the action, before the store answered its write, the page reads %q; want pending", got)
			}
			runToEnd(a, cmd)
			if got := outcomeNow(a, "act"); got != "done" {
				t.Errorf("once the store answered the write the page reads %q; want done", got)
			}
			if len(svc.saved()) == written {
				t.Errorf("the action wrote nothing to the store: %q", svc.saved())
			}
		})
	}
}

// A write the store refuses fails the page's action, with the reason:
// the page is never told done for a write that was not made. slk says
// it once, in the action's own answer, and draws what the store holds.
func TestPinnedPage_AWriteTheStoreRefusesFailsTheAction(t *testing.T) {
	const want = "failed slk could not save that change to a pinned thread: database is locked (5) (SQLITE_BUSY)."
	for _, tc := range pinnedWriteActions {
		t.Run(tc.name, func(t *testing.T) {
			a, svc, pageURL, k300, k200, k100 := pinnedWritesApp(t)
			keepToasts(t)
			if tc.before != nil {
				first := tc.before(a, k300, k200, k100)
				first.ID = "first"
				cmd := takePinnedAction(a, first)
				runToEnd(a, cmd)
			}
			a.Update(threadPageNoopMsg{})
			held, written := listOrder(t, a), slices.Clone(svc.saved())
			svc.mu.Lock()
			svc.refuse = errors.New("database is locked (5) (SQLITE_BUSY)")
			svc.mu.Unlock()
			cmd := takePinnedAction(a, tc.act(a, k300, k200, k100))
			runToEnd(a, cmd)
			a.Update(threadPageNoopMsg{})
			if got := outcomeNow(a, "act"); got != want {
				t.Errorf("the store refused the write and the page reads %q; want %q", got, want)
			}
			if got := pageOutcomeOf(t, pageURL, "act"); got != want {
				t.Errorf("the page's outcome is %q; want %q", got, want)
			}
			if said := pageToastsOf(t, pageURL); len(said) != 0 {
				t.Errorf("the page is also given the toasts %q; want the reason once, in the action's answer", said)
			}
			if got := listOrder(t, a); got != held {
				t.Errorf("after the refused write the list is %q; want what the store holds, %q", got, held)
			}
			if got := svc.saved(); fmt.Sprint(got) != fmt.Sprint(written) {
				t.Errorf("the store took writes: %q; had %q", got, written)
			}
		})
	}
}

// A change slk makes on its own while a page action's do runs is no
// write of the action: opening a pinned thread that reads "Woke" ends
// the "Woke", and the open is done at once. The change's answer goes out
// with the update's (pinnedOwed), so an action that waited on it would
// wait for ever.
func TestPinnedPage_SlksOwnChangeIsNoWriteOfTheAction(t *testing.T) {
	a, svc, _, _, _, k100 := pinnedWritesApp(t)
	e := a.pinnedThreads.entries[k100]
	woke := e.pin
	woke.WokeAt = pinClock.Add(-time.Hour)
	if cmd := a.savePinned(e, woke); cmd != nil {
		cmd()
	}
	written := len(svc.saved())
	cmd := takePinnedAction(a, pinnedAct(gui.ActionOpenPinnedThread, k100, &struct{}{}))
	if got := outcomeNow(a, "act"); got != "done" {
		t.Errorf("as slk took the open, the page reads %q; want done: no write of his is queued", got)
	}
	runToEnd(a, cmd)
	if got := outcomeNow(a, "act"); got != "done" {
		t.Errorf("after the open's commands ran, the page reads %q; want done", got)
	}
	if got := svc.saved()[written:]; !slices.Contains(got, "change "+k100.Thread) {
		t.Fatalf("the open wrote %q; this test is for an open that ends the thread's \"Woke\", a change slk makes on its own", got)
	}
}

// A refused write takes down the notice its action showed: "Settled",
// with Undo, beside the reason the write failed says two opposite
// things, and that Undo would take back a move that was not made. A
// notice whose write the store took stays.
func TestPinnedPage_ARefusedWriteTakesTheActionsNoticeDown(t *testing.T) {
	for _, tc := range pinnedWriteActions {
		for _, refuse := range []bool{true, false} {
			t.Run(fmt.Sprintf("%s, refused %v", tc.name, refuse), func(t *testing.T) {
				a, svc, _, k300, k200, k100 := pinnedWritesApp(t)
				keepToasts(t)
				if tc.before != nil {
					first := tc.before(a, k300, k200, k100)
					first.ID = "first"
					runToEnd(a, takePinnedAction(a, first))
				}
				_, before := shownNotice(a)
				if refuse {
					svc.mu.Lock()
					svc.refuse = errors.New("database is locked (5) (SQLITE_BUSY)")
					svc.mu.Unlock()
				}
				cmd := takePinnedAction(a, tc.act(a, k300, k200, k100))
				_, shown := shownNotice(a)
				runToEnd(a, cmd)
				what, after := shownNotice(a)
				switch {
				case refuse && after != 0 && after != before:
					t.Errorf("the store refused the write and the action's notice is still shown: %q", what)
				case !refuse && after != shown:
					t.Errorf("the store took the write and the notice shown changed from move %d to move %d (%q)", shown, after, what)
				}
			})
		}
	}
}

// The page's :agent on a thread, with pinned threads on, pins the thread
// and says what it did in its answer: the sentence the do gave is still
// the action's once the store answered the pin's write. Unmark too.
func TestPinnedPage_AgentStillSaysWhatItDidOnceItsPinIsStored(t *testing.T) {
	app, _, pageURL := headerApp(t)
	svc := newFakePinned()
	app.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	app.SetPinnedThreadService(svc)
	loadPins(t, app, svc)
	app.Update(threadPageNoopMsg{})
	pageRun(t, app, onThread(gui.ActionCommand, "a1", "", command(gui.CommandAgent)))
	waitPinnedWrites(app)
	app.Update(threadPageNoopMsg{})
	if k := (pinned.Key{Team: "T1", Channel: "C2", Thread: "1.0"}); svc.stored(k).PinnedAt.IsZero() {
		t.Fatalf(":agent did not pin the thread, and this test is for the pin's write: the store's writes are %q", svc.saved())
	}
	if got, want := pageOutcomeOf(t, pageURL, "a1"), "done Marked agent thread (@Pilot)."; got != want {
		t.Errorf("after the mark the page reads %q; want %q", got, want)
	}
	pageRun(t, app, onThread(gui.ActionCommand, "a2", "", &gui.Command{Name: gui.CommandAgent, Marked: true}))
	waitPinnedWrites(app)
	app.Update(threadPageNoopMsg{})
	if got, want := pageOutcomeOf(t, pageURL, "a2"), "done Unmarked agent thread."; got != want {
		t.Errorf("after the unmark the page reads %q; want %q", got, want)
	}
}

// refusingTitles is titleService whose save of a typed title can be
// refused.
type refusingTitles struct {
	*titleService
	refuseTyped bool
}

func (s *refusingTitles) SaveTypedTitle(k pinned.Key, typed string) error {
	s.mu.Lock()
	refuse := s.refuseTyped
	s.mu.Unlock()
	if refuse {
		return errors.New("database is locked (5) (SQLITE_BUSY)")
	}
	return s.titleService.SaveTypedTitle(k, typed)
}

// A refused write takes down only the notice of its own action's move.
// An Auto rename of one thread has had no answer for over a minute; he
// renames another by hand, and slk's do ends the first one's request and
// shows "Auto rename failed" for it. The store then refuses the rename:
// the first thread's notice stays, it being no notice of the rename.
func TestPinnedPage_ARefusedRenameLeavesAnotherThreadsNotice(t *testing.T) {
	ts := &refusingTitles{titleService: newTitleService()}
	x := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	y := personPin(ts.fakePinnedService, 200, "the label printer jams")
	ts.mu.Lock()
	for _, k := range []pinned.Key{x, y} {
		p := ts.pins[k]
		p.AutoTitle = "Titled " + k.Thread
		ts.pins[k] = p
	}
	ts.mu.Unlock()
	a, _, _ := newAgentTestApp(t)
	recordAgentCalls(a)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	asked := 0
	a.SetPinnedTitler(func(pinned.Key, string, string, uint64, bool) { asked++ })
	a.SetPinnedThreadService(ts)
	pins, _ := ts.Pins("T1")
	runPinned(a, reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Pins: pins, Threads: ts.threads, Version: ts.version}))
	keepToasts(t)

	auto := pinnedAct(gui.ActionAutoRenameThread, x, &struct{}{})
	auto.ID = "auto"
	runToEnd(a, takePinnedAction(a, auto))
	if tt := a.pinnedTitles; tt.asking != x || !tt.byName || asked != 1 {
		t.Fatalf("the Auto rename of the first thread is not in flight (asking %+v, by name %v, asked %d): this test is for one with no answer", tt.asking, tt.byName, asked)
	}
	now = now.Add(2 * time.Minute)
	ts.mu.Lock()
	ts.refuseTyped = true
	ts.mu.Unlock()
	cmd := takePinnedAction(a, pinnedAct(gui.ActionRenameThread, y, &gui.RenameThread{Title: "Printer"}))
	what, shown := shownNotice(a)
	if shown == 0 || !strings.Contains(what, "Auto rename failed") {
		t.Fatalf("the rename did not end the first thread's Auto rename with its notice (%d %q): this test is for that notice", shown, what)
	}
	runToEnd(a, cmd)
	if got := outcomeNow(a, "act"); !strings.HasPrefix(got, "failed ") {
		t.Fatalf("the store refused the rename and the page reads %q; want failed", got)
	}
	if whatNow, now := shownNotice(a); now != shown {
		t.Errorf("the refused rename took down the other thread's notice %q: shown now is %d %q", what, now, whatNow)
	}
}
