package ui

import (
	"fmt"
	"slices"
	"sort"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// What the send walk found, each as the short run of moves that shows it
// (internal/ui/sendwalk_fork_test.go is the walk). A run here is written
// with the walk's own moves and checked by the walk's own sentences, so
// it reads as the walk's failure does.
//
// sendWalkFixed is the breaches that are fixed: each run must hold every
// sentence. sendWalkKnownRuns is the breaches that are not (sendWalkKnown
// says why not): each run must still break a sentence when its row is
// taken off the list, so a breach that is fixed cannot stay listed.

// The moves of a written run.
func swHe(kind swKind, picks ...int) swMove {
	mv := swMove{kind: kind}
	if len(picks) > 0 {
		mv.a = picks[0]
	}
	if len(picks) > 1 {
		mv.b = picks[1]
	}
	return mv
}

// swSlackTakes, swSlackRefuses and swSlackTakesAndErrors let the oldest
// call of that kind in; swSlkHears delivers the oldest answer to one.
func swSlackTakes(call string) swMove          { return swMove{kind: swLetIn, call: call, b: 0} }
func swSlackRefuses(call string) swMove        { return swMove{kind: swLetIn, call: call, b: 3} }
func swSlackTakesAndErrors(call string) swMove { return swMove{kind: swLetIn, call: call, b: 4} }
func swSlkHears(call string) swMove            { return swMove{kind: swDeliver, call: call} }

// The picks of swOpenConv and swList in the workspace T1.
const (
	swC1, swC2 = 0, 1
	swT1       = 0
	// swTwoSeconds is the swTick pick that lets two seconds pass.
	swTwoSeconds = 0
)

// swSavedDraftThenEnter is the start of both runs of the fixed breach: a
// draft of T1/C2 that Slack holds, and Enter pressed on it, with the
// send still on its way.
var swSavedDraftThenEnter = []swMove{
	swHe(swInsert), swHe(swOpenConv, swC2), swHe(swType),
	swHe(swRestart), // quitting saves the draft, and the new slk lists it
	swHe(swInsert), swHe(swEnter),
}

var sendWalkFixed = map[string][]swMove{
	// The list is asked for and answered while the send is on its way:
	// Slack still holds the draft, and the list put the sent text back.
	"a list of the drafts that lands while a send is on its way does not put the sent text back": append(append([]swMove{}, swSavedDraftThenEnter...),
		swHe(swList, swT1), swHe(swOpenConv, swC1),
		swSlackTakes("load"), swSlkHears("load"),
	),
	// The list is answered before Slack takes the send and heard after
	// the send's answer.
	"a list of the drafts asked for before a send lands and heard after it does not put the sent text back": append(append([]swMove{}, swSavedDraftThenEnter...),
		swHe(swList, swT1), swHe(swOpenConv, swC1),
		swSlackTakes("load"), swSlackTakes("post"), swSlkHears("post"), swSlkHears("load"),
	),
}

// swSeventySeconds is the swTick pick that lets seventy seconds pass.
const swSeventySeconds = 3

func init() {
	// The send is still on its way minutes after Enter when the list
	// lands. No time limit ends "a send is on its way" (a limit would
	// let a slow send's text back in the box), and this run fails one.
	sendWalkFixed["a list of the drafts that lands minutes after Enter, the send still on its way, does not put the sent text back"] = append(append([]swMove{}, swSavedDraftThenEnter...),
		swHe(swTick, swSeventySeconds), swHe(swTick, swSeventySeconds), swHe(swTick, swSeventySeconds),
		swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
	)

	// The answer to a send comes later than slk waits for it
	// (selfSendPendingLimit), and the echo came first.
	sendWalkFixed["a send answered late, whose echo came first, shows once"] = []swMove{
		swHe(swInsert), swHe(swType), swHe(swEnter),
		swSlackTakes("post"), swHe(swTick, swSeventySeconds), swHe(swEcho),
	}
	sendWalkFixed["a reply answered late, whose echo came first, shows once"] = []swMove{
		swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swAltEnter),
		swSlackTakes("post"), swHe(swTick, swSeventySeconds), swHe(swEcho),
	}
}

// swSlackTakesNth lets in the nth call Slack may take now, counted from
// 0 in the order they were made.
func swSlackTakesNth(n int) swMove { return swMove{kind: swLetIn, a: n, b: 0} }

func init() {
	// One conversation id in two workspaces (a channel shared across an
	// Enterprise Grid): a slow send from T1/C1, a send from T2/C1
	// answered first, and back in T1 a list of its drafts. The answer
	// carries no workspace, and ended the send of T1.
	sendWalkFixed["an answer ends its own send, not one from the same conversation in another workspace"] = append(append([]swMove{}, swSceneSavedDraft...),
		swHe(swEnter), swHe(swSwitchLand), swSlackTakes("load"), swSlkHears("load"),
		swHe(swInsert), swHe(swType), swHe(swEnter),
		swSlackTakesNth(1), swSlkHears("post"),
		swHe(swSwitchLand), swSlackTakes("load"), swSlkHears("load"),
	)
}

func init() {
	// Not a breach slk had, a hole the walk had: its world never held a
	// thread of a conversation other than the one on screen, so Enter
	// posting a reply to the conversation on screen passed it.
	const name = "a reply in a thread of a conversation that is not on screen goes to the thread's conversation"
	sendWalkFixed[name] = []swMove{swHe(swOpenThread, 2, 0), swHe(swInsert), swHe(swType), swHe(swEnter)}
	sendWalkFixedReaches[name] = "a thread of a conversation that is not on screen"
}

// sendWalkFixedReaches is, for a fixed run that is about one case, the
// case it must reach (a name of swWorld.reached): a run that no longer
// gets there shows nothing.
var sendWalkFixedReaches = map[string]string{}

func init() {
	// The page's send does not pass through Update as a message, so
	// pageSend and pageReply note the send on its way themselves
	// (draftSendBegan). A draft Slack holds, the page sends it, and a
	// list lands before the answer.
	savedThenPageSends := []swMove{
		swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakes("save"), swSlkHears("save"),
		swHe(swPageLook), swHe(swPageSend, 0, 1),
		swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
	}
	for name, start := range map[string][]swMove{
		"a list of the drafts that lands while a send of the page's is on its way does not put the sent text back":  {swHe(swInsert), swHe(swOpenConv, swC2)},
		"a list of the drafts that lands while a reply of the page's is on its way does not put the sent text back": {swHe(swOpenConv, swC2), swHe(swOpenThread), swHe(swInsert)},
	} {
		sendWalkFixed[name] = append(start, savedThenPageSends...)
		sendWalkFixedReaches[name] = "a page send slk took"
	}
}

var sendWalkKnownRuns = map[string][]swMove{
	swKnownFailedSendLosesText: {
		swHe(swInsert), swHe(swType), swHe(swEnter),
		swSlackRefuses("post"), swSlkHears("post"),
	},
	swKnownFailedEditLosesText: {
		swHe(swBeginEdit), swHe(swType), swHe(swEnter),
		swSlackRefuses("edit"), swSlkHears("edit"),
	},
	swKnownEditTypedAfterSave: {
		swHe(swBeginEdit), swHe(swType), swHe(swEnter), swHe(swType),
		swSlackTakes("edit"), swSlkHears("edit"),
	},
	swKnownSwitchMovesSend: {
		swHe(swInsert), swHe(swType), swHe(swSwitchAsk), swHe(swEnter),
	},
	swKnownKeysDropped: {
		swHe(swInsert), swHe(swOpenThread), swHe(swType),
	},
	swKnownLandedSendUnseen: {
		swHe(swInsert), swHe(swType), swHe(swEnter),
		swSlackTakesAndErrors("post"), swHe(swEcho), swSlkHears("post"),
	},
	swKnownUnheardDraft: {
		swHe(swInsert), swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds),
		swSlackTakesAndErrors("save"), swSlkHears("save"),
		swHe(swClear), swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
	},
}

// swTold is a run as a person reads it.
func swTold(run swRun) string {
	var b strings.Builder
	for i, s := range run.said {
		fmt.Fprintf(&b, "  %2d. %s\n", i+1, s)
	}
	if run.failed != "" {
		fmt.Fprintf(&b, "Then: %s\n", run.failed)
	}
	return b.String()
}

// TestSendWalk_FixedBreachesStayFixed runs each breach the walk found and
// that is fixed: every sentence must hold through it. Each runs twice,
// the second time with a browser reading the page: slk then wraps the
// terminal's sends and their answers on the way to the reducers, and
// the fixes must see through the wrapping (sendStep).
func TestSendWalk_FixedBreachesStayFixed(t *testing.T) {
	for name, moves := range sendWalkFixed {
		for _, page := range []swPageUse{swPageServed, swPageRead} {
			with := map[swPageUse]string{swPageServed: "no browser reads the page", swPageRead: "a browser reads the page"}[page]
			t.Run(name+"/"+with, func(t *testing.T) {
				run := sendWalkRunWith(t, moves, sendWalkKnownAll(), page)
				if len(run.said) < len(moves) {
					t.Fatalf("the run made %d of its %d moves, so it no longer shows the breach: a move has no place in the world (internal/ui/sendwalk_found_fork_test.go, sendWalkFixed)\n%s", len(run.said), len(moves), swTold(run))
				}
				if run.failed != "" {
					t.Fatalf("this breach was fixed (internal/ui/drafts_sending_fork.go for a list of the drafts, internal/ui/selfsend_once_fork.go for a message shown twice; internal/ui/sendstep_fork.go hands both each message, unwrapped) and is back, where %s:\n%s", with, swTold(run))
				}
				if must := sendWalkFixedReaches[name]; must != "" && run.reached[must] == 0 {
					t.Fatalf("the run is about %q and never got there, so it shows nothing (sendWalkFixedReaches in internal/ui/sendwalk_found_fork_test.go):\n%s", must, swTold(run))
				}
			})
		}
	}
}

// TestSendWalk_KnownBreachesAreStillThere holds sendWalkKnown to slk: a
// row has a run that breaks a sentence without the row and holds every
// sentence with it. When slk is fixed the run stops failing, and this
// test says to take the row off.
func TestSendWalk_KnownBreachesAreStillThere(t *testing.T) {
	var names []string
	for name := range sendWalkKnown {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		t.Run(name, func(t *testing.T) {
			if cases, ok := swTwoKnownCases[name]; ok {
				for _, c := range cases {
					told, orders := swTwoFirstFailure(t, c)
					if told == "" {
						t.Fatalf("slk no longer does this: %s.\nEvery one of the %d orders of %q now holds: move the case from swTwoKnownCases to swTwoCases (internal/ui/sendwalk_twoslks_fork_test.go); when no case is left, take %q out of sendWalkKnown (internal/ui/sendwalk_fork_test.go).", sendWalkKnown[name], orders, c.name, name)
					}
					t.Logf("still there:\n%s", told)
				}
				return
			}
			moves, ok := sendWalkKnownRuns[name]
			if !ok {
				t.Fatalf("sendWalkKnown lists %q and no run shows it: add the shortest run the walk printed for it to sendWalkKnownRuns (internal/ui/sendwalk_found_fork_test.go), or its case of two slks to swTwoKnownCases (internal/ui/sendwalk_twoslks_fork_test.go)", name)
			}
			with := sendWalkRun(t, moves, sendWalkKnownAll())
			if with.failed != "" {
				t.Fatalf("with %q listed as known, its run must hold every sentence, and it does not: the model of what slk does today is off (swWorld.do and modelAnswer in internal/ui/sendwalk_fork_test.go)\n%s", name, swTold(with))
			}
			without := sendWalkKnownAll()
			delete(without, name)
			run := sendWalkRun(t, moves, without)
			if run.failed == "" {
				t.Fatalf("slk no longer does this: %s.\nTake %q out of sendWalkKnown (internal/ui/sendwalk_fork_test.go), move its run from sendWalkKnownRuns to sendWalkFixed.\n%s", sendWalkKnown[name], name, swTold(run))
			}
			t.Logf("still there:\n%s", swTold(run))
		})
	}
	for name := range sendWalkKnownRuns {
		if _, ok := sendWalkKnown[name]; !ok {
			t.Errorf("sendWalkKnownRuns has a run for %q, which sendWalkKnown does not list: move it to sendWalkFixed", name)
		}
	}
}

// TestSendWalk_AListDuringASendStillLiftsHandsOff: slk keeps its hands
// off a conversation where Slack has a draft slk may not write over, and
// a list that no longer shows that draft lets it save there again
// (reduceDraftsLoaded), unless he changed the conversation after the
// list was asked for. The marks that keep a list out of the box of a
// send on its way are such changes, and they kept slk's hands off past
// that list: what he typed there next was not saved, at the tick or at
// quit, until the next list. A send from a hands-off conversation goes
// out without a draft, so there is nothing for a list to put back, and
// the marks are not made there.
//
// The fake Slack has no draft slk may not write over, so the test sets
// hands off as slk does when a save is answered with it.
func TestSendWalk_AListDuringASendStillLiftsHandsOff(t *testing.T) {
	key := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
	for name, answers := range map[string][]swMove{
		"the list lands while the send is on its way":                {swSlackTakes("load"), swSlkHears("load"), swSlackTakes("post"), swSlkHears("post")},
		"the list is asked for before the answer and heard after it": {swSlackTakes("load"), swSlackTakes("post"), swSlkHears("post"), swSlkHears("load")},
	} {
		t.Run(name, func(t *testing.T) {
			w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
			defer w.close()
			do := func(moves ...swMove) {
				t.Helper()
				for _, mv := range moves {
					said, ok := w.do(mv)
					if !ok {
						t.Fatalf("a move has no place in the world: %+v", mv)
					}
					t.Log(said)
				}
			}
			do(swHe(swInsert), swHe(swType))
			w.app.drafts.handsOff[key] = true
			do(swHe(swEnter), swHe(swList, swT1))
			do(answers...)
			if w.app.drafts.handsOff[key] {
				t.Fatalf("a list with no draft of T1/C1 was asked for after he sent from there, and slk still keeps its hands off T1/C1: a mark of the send on its way kept the list from lifting it (internal/ui/drafts_sending_fork.go makes no mark in a hands-off conversation)")
			}
			do(swHe(swInsert), swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds))
			if !slices.ContainsFunc(w.parked, func(c *swCall) bool { return c.kind == "save" && c.key == key }) {
				t.Fatalf("he typed on in T1/C1 and two ticks ran, and slk saves no draft there: the calls at Slack's door are %v", w.parked)
			}
		})
	}
}
