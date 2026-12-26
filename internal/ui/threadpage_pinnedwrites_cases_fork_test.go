package ui

// More cases of a page action waiting on its writes to the pinned
// threads' store (threadpage_pinnedwrites_fork.go), from the review of
// that change: two actions pending at once, an action of two writes, an
// outcome slk let go of, the same action again, and the writes that are
// no action's.

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// refusingByWrite is refusingGroups with a refusal chosen write by write:
// refuseOn sees "save <thread>", "unpin <thread>", "place <thread>",
// "placeback <thread>".
type refusingByWrite struct {
	*refusingGroups
	refuseOn func(what string) error
}

func (s *refusingByWrite) no(what string) error {
	s.mu.Lock()
	f := s.refuseOn
	s.mu.Unlock()
	if f == nil {
		return nil
	}
	return f(what)
}

func (s *refusingByWrite) SavePin(p pinned.Pin) error {
	if err := s.no("save " + p.Thread); err != nil {
		return err
	}
	return s.refusingGroups.SavePin(p)
}

func (s *refusingByWrite) Unpin(k pinned.Key) error {
	if err := s.no("unpin " + k.Thread); err != nil {
		return err
	}
	return s.refusingGroups.Unpin(k)
}

func (s *refusingByWrite) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	if err := s.no("place " + k.Thread); err != nil {
		return err
	}
	return s.refusingGroups.PlaceThread(k, group, at, room...)
}

func (s *refusingByWrite) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	if err := s.no("placeback " + k.Thread); err != nil {
		return err
	}
	return s.refusingGroups.PlaceThreadBack(k, group, at, room...)
}

func (s *refusingByWrite) refuse(f func(what string) error) {
	s.mu.Lock()
	s.refuseOn = f
	s.mu.Unlock()
}

var errStoreBusy = errors.New("database is locked (5) (SQLITE_BUSY)")

func pinnedWritesByWriteApp(t *testing.T) (a *App, svc *refusingByWrite, pageURL string, k300, k200, k100 pinned.Key) {
	t.Helper()
	svc = &refusingByWrite{refusingGroups: &refusingGroups{groupsService: newGroupsService()}}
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
	keepToasts(t)
	return a, svc, pageURL, k300, k200, k100
}

func withID(act gui.Action, id string) gui.Action {
	act.ID = id
	return act
}

// Two actions are pending at once, and the later one's answer is handed
// to slk first: each answer settles its own action.
func TestPinnedPage_TwoPendingActionsEachTakeTheirOwnAnswer(t *testing.T) {
	for _, refuseA := range []bool{false, true} {
		t.Run(fmt.Sprintf("A refused %v", refuseA), func(t *testing.T) {
			a, svc, _, _, k200, k100 := pinnedWritesByWriteApp(t)
			if refuseA {
				svc.refuse(func(what string) error {
					if what == "save "+k100.Thread {
						return errStoreBusy
					}
					return nil
				})
			}
			cmdA := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k100, &struct{}{}), "A"))
			cmdB := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k200, &struct{}{}), "B"))
			if gotA, gotB := outcomeNow(a, "A"), outcomeNow(a, "B"); gotA != "pending" || gotB != "pending" {
				t.Fatalf("both taken: A %q, B %q; want both pending", gotA, gotB)
			}
			runToEnd(a, cmdB)
			if gotA, gotB := outcomeNow(a, "A"), outcomeNow(a, "B"); gotA != "pending" || gotB != "done" {
				t.Errorf("after B's answer alone: A %q, B %q; want A pending, B done", gotA, gotB)
			}
			runToEnd(a, cmdA)
			wantA := "done"
			if refuseA {
				wantA = "failed slk could not save that change to a pinned thread: database is locked (5) (SQLITE_BUSY)."
			}
			if gotA, gotB := outcomeNow(a, "A"), outcomeNow(a, "B"); gotA != wantA || gotB != "done" {
				t.Errorf("after both answers: A %q, B %q; want A %q, B done", gotA, gotB, wantA)
			}
		})
	}
}

// Undo of an unpin that emptied its group queues two writes (the save,
// then the group's). The action is done only after both, and failed
// when either is refused, whichever comes first.
func TestPinnedPage_AnActionOfTwoWritesWaitsForBoth(t *testing.T) {
	for _, tc := range []struct {
		name   string
		refuse string // the write refused: "save", "placeback", ""
		want   string
	}{
		{name: "both taken", want: "done"},
		{name: "the first refused", refuse: "save", want: "failed slk could not save that change to a pinned thread: database is locked (5) (SQLITE_BUSY)."},
		{name: "the second refused", refuse: "placeback", want: "failed slk could not save that change to a pinned thread: database is locked (5) (SQLITE_BUSY)."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a, svc, pageURL, _, _, k100 := pinnedWritesByWriteApp(t)
			if st, why := postPinned(t, a, pageURL, "yard", gui.ActionNewThreadGroup, "T1", k100, `,"name":"Yard"`); st != "done" {
				t.Fatalf("yard: %s %q", st, why)
			}
			if st, why := postPinned(t, a, pageURL, "unpin", gui.ActionUnpinThread, "T1", k100, ""); st != "done" {
				t.Fatalf("unpin: %s %q", st, why)
			}
			_, id := shownNotice(a)
			if tc.refuse != "" {
				svc.refuse(func(what string) error {
					if strings.HasPrefix(what, tc.refuse+" ") {
						return errStoreBusy
					}
					return nil
				})
			}
			cmd := takePinnedAction(a, pinnedAct(gui.ActionUndoThreadMove, k100, &gui.UndoThreadMove{Move: id}))
			if got := outcomeNow(a, "act"); got != "pending" {
				t.Fatalf("the setup is off: Undo of an unpin that emptied its group is %q; want pending", got)
			}
			msgs := drainCaused(cmd)
			var states []string
			for len(msgs) > 0 {
				m := msgs[0]
				msgs = msgs[1:]
				if _, ok := m.(threadPageReaderMsg); ok {
					continue
				}
				inner := pageCausedInner(m)
				_, next := a.Update(m)
				msgs = append(msgs, drainCaused(next)...)
				// By name: the store's answer to a write that it took is a
				// message only since the page waits for it.
				switch answer := fmt.Sprintf("%T", inner); answer {
				case "ui.pinnedWroteMsg", "ui.pinnedWriteFailedMsg":
					states = append(states, answer+" -> "+outcomeNow(a, "act"))
				}
			}
			t.Logf("the answers, in the order slk took them: %q", states)
			if got := outcomeNow(a, "act"); got != tc.want {
				t.Errorf("the action ends %q; want %q", got, tc.want)
			}
			if tc.refuse == "" && (len(states) != 2 || !strings.HasSuffix(states[0], "-> pending") || !strings.HasSuffix(states[1], "-> done")) {
				t.Errorf("want pending after the first write's answer and done after the second: %q", states)
			}
			if tc.refuse == "save" && (len(states) != 2 || !strings.Contains(states[0], "-> failed") || !strings.Contains(states[1], "-> failed")) {
				t.Errorf("want failed from the first answer on, the second write's taking it back to nothing else: %q", states)
			}
		})
	}
}

// slk lets go of a pending action's outcome (16 kept, all pending): its
// write's answer finds no outcome, breaks nothing, and locks nothing.
func TestPinnedPage_AnAnswerForAnOutcomeSlkLetGoOfChangesNoOther(t *testing.T) {
	a, _, _, _, k200, k100 := pinnedWritesByWriteApp(t)
	cmd := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k100, &struct{}{}), "A"))
	for i := 0; i < pageOutcomesKept; i++ {
		a.threadPage.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: fmt.Sprintf("x%d", i), State: gui.Pending}, awaits: fmt.Sprintf("other %d", i)})
	}
	if got := outcomeNow(a, "A"); got != "no outcome" {
		t.Fatalf("the setup is off: A is %q; want it let go", got)
	}
	runToEnd(a, cmd)
	for i := 0; i < pageOutcomesKept; i++ {
		if got := outcomeNow(a, fmt.Sprintf("x%d", i)); got != "pending" {
			t.Errorf("A's answer changed another action's outcome x%d to %q", i, got)
		}
	}
	// The same change is taken again.
	a.threadPage.outcomes = nil
	cmd = takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k200, &struct{}{}), "B"))
	runToEnd(a, cmd)
	if got := outcomeNow(a, "B"); got != "done" {
		t.Errorf("a later action: %q; want done", got)
	}
}

// A refused write of an earlier action leaves the notice a later action
// shows.
func TestPinnedPage_ARefusedWriteLeavesALaterActionsNotice(t *testing.T) {
	a, svc, _, _, k200, k100 := pinnedWritesByWriteApp(t)
	svc.refuse(func(what string) error {
		if what == "save "+k100.Thread {
			return errStoreBusy
		}
		return nil
	})
	cmdA := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k100, &struct{}{}), "A"))
	_, nA := shownNotice(a)
	cmdB := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k200, &struct{}{}), "B"))
	whatB, nB := shownNotice(a)
	if nA == 0 || nB == 0 || nA == nB {
		t.Fatalf("the setup is off: notices %d then %d", nA, nB)
	}
	runToEnd(a, cmdA)
	if got := outcomeNow(a, "A"); !strings.HasPrefix(got, "failed") {
		t.Fatalf("the setup is off: A is %q; want failed", got)
	}
	if what, n := shownNotice(a); n != nB {
		t.Errorf("A's refused write took down B's notice: shown now %d %q; want %d %q", n, what, nB, whatB)
	}
	runToEnd(a, cmdB)
	if what, n := shownNotice(a); n != nB || outcomeNow(a, "B") != "done" {
		t.Errorf("after B's write: notice %d %q, B %q", n, what, outcomeNow(a, "B"))
	}
}

// The same action while the first is pending is refused; once the first
// ended, done or failed, it is taken again.
func TestPinnedPage_TheSameActionAgainWaitsForTheFirst(t *testing.T) {
	a, svc, _, _, _, k100 := pinnedWritesByWriteApp(t)
	snooze := func(id string) gui.Action {
		return withID(pinnedAct(gui.ActionSnoozeThread, k100, &gui.SnoozeThread{Until: pinned.Snooze1h}), id)
	}
	svc.refuse(func(string) error { return errStoreBusy })
	cmd1 := takePinnedAction(a, snooze("s1"))
	cmd2 := takePinnedAction(a, snooze("s2"))
	if got := outcomeNow(a, "s2"); got != "refused "+sameChangeWaits {
		t.Errorf("the same action while the first is pending: %q; want refused, the same change waits", got)
	}
	runToEnd(a, cmd1)
	runToEnd(a, cmd2)
	if got := outcomeNow(a, "s1"); !strings.HasPrefix(got, "failed") {
		t.Fatalf("the setup is off: the first is %q; want failed", got)
	}
	svc.refuse(nil)
	a.Update(threadPageNoopMsg{})
	cmd3 := takePinnedAction(a, snooze("s3"))
	if got := outcomeNow(a, "s3"); got != "pending" {
		t.Errorf("the same action after the first failed: %q; want pending (taken again)", got)
	}
	runToEnd(a, cmd3)
	if got := outcomeNow(a, "s3"); got != "done" {
		t.Errorf("the same action after the first failed ends %q; want done", got)
	}
}

// A rename from the page (SaveTypedTitle, which pinnedWriteActions does
// not hold) is pending until the store answered, then done.
func TestPinnedPage_RenameIsPendingThenDone(t *testing.T) {
	ts := newTitleService()
	k := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	a, _, _ := titledApp(t, ts, true)
	act := pinnedAct(gui.ActionRenameThread, k, &gui.RenameThread{Title: "Van keys"})
	cmd := takePinnedAction(a, act)
	if got := outcomeNow(a, "act"); got != "pending" {
		t.Errorf("as slk took the rename: %q; want pending", got)
	}
	runToEnd(a, cmd)
	if got := outcomeNow(a, "act"); got != "done" {
		t.Errorf("after the store answered: %q; want done", got)
	}
	if got := ts.stored(k).TypedTitle; got != "Van keys" {
		t.Errorf("stored title %q", got)
	}
}

// The picker's pin, with and without Open (a mover), is pending until
// the store answered, then done.
func TestPinnedPage_ThePickersPinIsPendingThenDone(t *testing.T) {
	for _, open := range []bool{false, true} {
		t.Run(fmt.Sprintf("open %v", open), func(t *testing.T) {
			svc := newPickerService()
			k := pinKey(pinnedAgo(120))
			root := messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night", ReplyCount: 1}
			svc.threads[k] = CachedThread{Root: root, Replies: []messages.MessageItem{{TS: pinnedAgo(110), ThreadTS: k.Thread, UserID: "UNEW", Text: "the timer is set to PM"}}, LastRead: pinnedAgo(110)}
			a, _ := pickerApp(t, svc, root)
			typ, args := gui.ActionPinThreadInPlace, any(&struct{}{})
			if open {
				typ, args = gui.ActionPinThread, &gui.PinThread{}
			}
			cmd := takePinnedAction(a, pinnedAct(typ, k, args))
			if got := outcomeNow(a, "act"); got != "pending" {
				t.Errorf("as slk took the pin: %q; want pending", got)
			}
			runToEnd(a, cmd)
			if got := outcomeNow(a, "act"); got != "done" {
				t.Errorf("after the store answered: %q; want done", got)
			}
			if svc.stored(k).PinnedAt.IsZero() {
				t.Error("the thread is not stored as pinned")
			}
		})
	}
}

// An action that queues no write (a move to the group the thread is in
// already) is done at once.
func TestPinnedPage_AnActionWithNoWriteIsDoneAtOnce(t *testing.T) {
	a, _, _, _, k200, _ := pinnedWritesByWriteApp(t)
	cmd := takePinnedAction(a, pinnedAct(gui.ActionSetThreadGroup, k200, &gui.SetThreadGroup{Group: 1}))
	if got := outcomeNow(a, "act"); got != "done" {
		t.Errorf("a move to the group it is in: %q; want done at once", got)
	}
	runToEnd(a, cmd)
	if got := outcomeNow(a, "act"); got != "done" {
		t.Errorf("after: %q", got)
	}
}

// A write slk queues on its own after a page action's do returned (here
// a terminal-side move made between two page actions) is no page
// action's: its answer settles nothing.
func TestPinnedPage_AWriteMadeOutsideADoIsNoActions(t *testing.T) {
	a, svc, _, _, k200, k100 := pinnedWritesByWriteApp(t)
	cmdA := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k100, &struct{}{}), "A"))
	// slk's own move, as :agent or a key would make it, outside any do.
	_, own, err := a.pinnedMove(pinned.MoveSettle, k200, "")
	if err != nil {
		t.Fatal(err)
	}
	runPinned(a, own)
	if got := outcomeNow(a, "A"); got != "pending" {
		t.Errorf("slk's own write settled the page's action: %q; want pending", got)
	}
	runToEnd(a, cmdA)
	if got := outcomeNow(a, "A"); got != "done" {
		t.Errorf("A ends %q; want done", got)
	}
	if got := svc.saved(); len(got) == 0 {
		t.Error("nothing written")
	}
}

// He presses Undo while the move's write is not answered yet, and the
// store refuses the move's write but takes the Undo's.
func TestPinnedPage_UndoPressedBeforeTheMovesWriteWasAnswered(t *testing.T) {
	a, svc, _, _, _, k100 := pinnedWritesByWriteApp(t)
	a.Update(threadPageNoopMsg{})
	held := listOrder(t, a)
	was := svc.stored(k100)
	n := 0
	svc.refuse(func(what string) error {
		if what == "save "+k100.Thread {
			if n++; n == 1 {
				return errStoreBusy
			}
		}
		return nil
	})
	cmdA := takePinnedAction(a, withID(pinnedAct(gui.ActionSettleThread, k100, &struct{}{}), "A"))
	_, id := shownNotice(a)
	cmdU := takePinnedAction(a, withID(pinnedAct(gui.ActionUndoThreadMove, k100, &gui.UndoThreadMove{Move: id}), "U"))
	if gotA, gotU := outcomeNow(a, "A"), outcomeNow(a, "U"); gotA != "pending" || gotU != "pending" {
		t.Fatalf("both taken: A %q, U %q", gotA, gotU)
	}
	runToEnd(a, cmdA)
	runToEnd(a, cmdU)
	a.Update(threadPageNoopMsg{})
	gotA, gotU := outcomeNow(a, "A"), outcomeNow(a, "U")
	if !strings.HasPrefix(gotA, "failed") || gotU != "done" {
		t.Errorf("A %q, U %q; want A failed and U done", gotA, gotU)
	}
	if now := svc.stored(k100); !samePin(now, was) {
		t.Errorf("the store has %+v; want it as before the move, %+v", now, was)
	}
	if got := listOrder(t, a); got != held {
		t.Errorf("the list is %q; want %q", got, held)
	}
	if what, shown := shownNotice(a); shown != 0 {
		t.Errorf("a notice is still shown: %d %q", shown, what)
	}
}
