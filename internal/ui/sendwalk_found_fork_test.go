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

// A send from the terminal that Slack refused emptied the box, and the
// text was gone (internal/ui/drafts_sending_fork.go, putBackUnsent).
func init() {
	const fix = "internal/ui/drafts_sending_fork.go, putBackUnsent"
	for name, moves := range map[string][]swMove{
		"a send from the terminal that Slack refuses puts the text back in its box": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackRefuses("post"), swSlkHears("post"),
		},
		"a reply from the terminal that Slack refuses puts the text back in its box": {
			swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackRefuses("post"), swSlkHears("post"),
		},
		// He typed on after Enter: both stay.
		"a refused send's text comes back beside what he typed since": {
			swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swInsert), swHe(swType),
			swSlackRefuses("post"), swSlkHears("post"),
		},
		// Slack's draft holds less than he sent: a list after the
		// refusal leaves the box as the refusal left it.
		"a refused send's text comes back, and a list of the drafts does not put an older draft in its place": append(append([]swMove{}, swSavedDraftThenEnter[:5]...),
			swHe(swType), swHe(swEnter),
			swSlackRefuses("post"), swSlkHears("post"),
			swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
		),
		// Slack's draft holds text he deleted before he typed what he sent.
		"a refused send's text comes back, and a list of the drafts does not bring back a draft he deleted": append(append([]swMove{}, swSavedDraftThenEnter[:5]...),
			swHe(swClear), swHe(swType), swHe(swEnter),
			swSlackRefuses("post"), swSlkHears("post"),
			swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
		),
		// The draft tick's save reached Slack and its answer came after
		// Enter, so slk does not know Slack holds a draft; the send is
		// refused, the text comes back and he deletes it. Slack's draft
		// must go too, or the next list puts the text back.
		"a refused send's text comes back, he deletes it, and Slack's draft of it goes too": {
			swHe(swInsert), swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds),
			swSlackTakes("save"), swHe(swEnter), swSlkHears("save"),
			swSlackRefuses("post"), swHe(swInsert), swSlkHears("post"), swHe(swClear),
		},
		// The same, and he leaves the conversation before the tick: the
		// tick still reaches the box he emptied and left.
		"a refused send's text comes back, he deletes it and leaves, and Slack's draft of it goes too": {
			swHe(swInsert), swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds),
			swSlackTakes("save"), swHe(swEnter), swSlkHears("save"),
			swSlackRefuses("post"), swHe(swInsert), swSlkHears("post"), swHe(swClear), swHe(swOpenConv, swC2), swHe(swRestart),
		},
		// Two sends from one conversation, the second refused and its
		// answer heard first: the second's text comes back, not the
		// first's.
		"the second of two sends is refused and answered first: its own text comes back": {
			swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakes("post"), swSlackRefuses("post"), {kind: swDeliver, a: 1},
		},
		// Slack holds the text as a draft, and a list lands between
		// Enter and the refusal: the list leaves the box empty, and the
		// refusal fills it, with no wait for the next list.
		"a send refused after a list of the drafts landed has its text back at once": append(append([]swMove{}, swSavedDraftThenEnter...),
			swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
			swSlackRefuses("post"), swSlkHears("post"),
		),
		// He is in another workspace when the refusal is heard, and
		// quits there: the text is saved as a draft all the same.
		"a send refused while he is in another workspace keeps its text through a quit": {
			swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swSwitchLand),
			swSlackRefuses("post"), swHe(swRestart),
		},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name] = moves, fix
	}
}

// A draft whose first save reached Slack and was answered with an error
// was one slk did not know Slack held: deleting or sending the text left
// the draft at Slack, and the next list put the text back
// (cmd/slk/drafts_unheard_fork.go, internal/ui/drafts_unheard_fork.go).
func init() {
	const fix = "cmd/slk/drafts_unheard_fork.go lists the drafts before the discard or the send, internal/ui/drafts_unheard_fork.go makes the tick discard"
	unheard := []swMove{
		swHe(swInsert), swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds),
		swSlackTakesAndErrors("save"), swSlkHears("save"),
	}
	for name, moves := range map[string][]swMove{
		"a draft saved with an error for an answer, then deleted, does not come back": append(append([]swMove{}, unheard...),
			swHe(swClear), swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
		),
		"a draft saved with an error for an answer, then sent, does not come back": append(append([]swMove{}, unheard...),
			swHe(swEnter), swSlackTakes("post"), swSlkHears("post"),
			swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
		),
		// He deletes the text and leaves before the tick: the tick still
		// reaches the box he emptied and left.
		"a draft saved with an error for an answer, then deleted and left, does not come back": append(append([]swMove{}, unheard...),
			swHe(swClear), swHe(swOpenConv, swC2), swHe(swRestart),
		),
	} {
		sendWalkFixed[name], sendWalkFixedIn[name] = moves, fix
	}
}

// A send Slack took and answered with an error was reported as failed:
// the message did not show, and with the text put back he would send it
// again (internal/ui/sends_landed_fork.go).
func init() {
	const fix = "internal/ui/sends_landed_fork.go"
	for name, moves := range map[string][]swMove{
		"a send Slack took and answered with an error, echoed first, shows and its text is not put back": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swHe(swEcho), swSlkHears("post"),
		},
		"a reply Slack took and answered with an error, echoed first, shows and its text is not put back": {
			swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swHe(swEcho), swSlkHears("post"),
		},
		"a send Slack took and answered with an error, echoed after, shows and its text leaves the box again": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swEcho),
		},
		"a reply Slack took and answered with an error, echoed after, shows and its text leaves the box again": {
			swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swAltEnter),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swEcho),
		},
		// He typed on after the text that came back: the echo takes the
		// sent text out and leaves what he typed.
		"a send echoed after its error leaves the box he has typed in since, and what he typed stays": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swInsert), swHe(swType), swHe(swEcho),
		},
		// He deleted the text that came back and typed a word that begins
		// as it did: the echo took the sent text's letters off his word.
		"a send echoed after its error takes nothing from a word he typed in place of the text that came back": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swInsert), swHe(swClear), swHe(swType, 0, 1), swHe(swEcho),
		},
		// The same with text typed between Enter and the error, which
		// stands under the text that came back.
		"a send echoed after its error leaves the box, and what he typed before and after the error stays": {
			swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swInsert), swHe(swType),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swType), swHe(swEcho),
		},
		// A refused send, sent again: the first send is still remembered
		// as failed when the second's echo comes, and the echo is the
		// second's. Taken for the first, it left the second's error to
		// put the text back, with the message at Slack.
		"a refused send, sent again, taken and answered with an error, echoed first, shows and its text is not put back": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackRefuses("post"), swHe(swInsert), swSlkHears("post"),
			swHe(swInsert), swHe(swEnter),
			swSlackTakesAndErrors("post"), swHe(swEcho), swSlkHears("post"),
		},
		// The text of a send answered with an error is back in the box,
		// he types under it and presses Enter on both; the first send's
		// echo comes, and Slack refuses the second. Only what he typed
		// since comes back.
		"a failed send's text, sent again with more and echoed before that send is refused, does not come back with it": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swHe(swInsert), swHe(swType), swSlkHears("post"),
			swHe(swEnter), swHe(swEcho), swSlackRefuses("post"), swSlkHears("post"),
		},
		"a refused send, sent again, taken and answered with an error, echoed after, shows and its text leaves the box": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackRefuses("post"), swHe(swInsert), swSlkHears("post"),
			swHe(swInsert), swHe(swEnter),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swEcho),
		},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name] = moves, fix
	}
}

// sendWalkFixedIn is where each fixed breach's fix is, for the failure
// that says it is back.
var sendWalkFixedIn = map[string]string{}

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

// A save and a send are each their own command, and the engine takes
// them in the order they reach its lock. A save made after Enter that
// got there first became the draft the send marked sent, and what he
// typed after Enter was in no draft.
func init() {
	const name = "what he types after Enter is saved once the send is answered, not while it is on its way"
	sendWalkFixed[name], sendWalkFixedIn[name] = []swMove{
		swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swInsert), swHe(swType),
		swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds),
		swSlackTakes("post"), swSlkHears("post"),
		swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakes("save"),
	}, "internal/ui/drafts_sending_fork.go, sendOnItsWayFrom"
	sendWalkFixedReaches[name] = "the draft tick with text in a box a send is on its way from"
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

// An answer to an edit's save closed the edit whatever it said, and the
// draft put aside went back in the box: a save Slack refused took the
// text he typed with it, and so did an answer that came after he typed
// on (internal/ui/edit_open_fork.go).
func init() {
	const fix = "internal/ui/edit_open_fork.go"
	for name, moves := range map[string][]swMove{
		"an edit Slack refuses stays open with his text": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter),
			swSlackRefuses("edit"), swSlkHears("edit"),
		},
		"an edit Slack took and answered with an error stays open with his text": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("edit"), swSlkHears("edit"),
		},
		"an edit he typed on in after Enter stays open when the answer comes": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter), swHe(swType),
			swSlackTakes("edit"), swSlkHears("edit"),
		},
		// Two saves of one edit: the answer to the first does not close
		// the edit while the second, which Slack refuses, is on its way.
		"an edit saved twice, the second save refused, stays open with his text": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter), swHe(swType), swHe(swEnter),
			swSlackTakes("edit"), swSlkHears("edit"), swSlackRefuses("edit"), swSlkHears("edit"),
		},
		// The same two saves, Slack takes the first and refuses the
		// second, and the refusal is heard first: the first save's
		// answer, with no other on its way, does not close the edit over
		// the text Slack refused.
		"an edit saved twice, the second save refused and heard first, stays open with his text": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter), swHe(swType), swHe(swEnter),
			swSlackTakes("edit"), swSlackRefuses("edit"), {kind: swDeliver, a: 1}, {kind: swDeliver, a: 0},
		},
		// He gave the edit up after Enter and began it again: the answer
		// to the first edit's save leaves the second open.
		"an edit begun again after Enter and Esc stays open when the first one's answer comes": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter), swHe(swEsc), swHe(swBeginEdit), swHe(swType),
			swSlackTakes("edit"), swSlkHears("edit"),
		},
		// The edit Slack took closes, as before.
		"an edit Slack took closes": {
			swHe(swBeginEdit), swHe(swType), swHe(swEnter),
			swSlackTakes("edit"), swSlkHears("edit"),
		},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name] = moves, fix
	}
}

// A click that moved the focus while he typed left the cursor where it
// was, or in no box, and slk dropped his keys until he pressed Esc
// (internal/ui/insert_cursor_fork.go).
func init() {
	const fix = "internal/ui/insert_cursor_fork.go"
	const reaches = "a thread opened or closed while he types"
	for name, moves := range map[string][]swMove{
		"a thread opened while he types takes what he types next in its box": {
			swHe(swInsert), swHe(swOpenThread), swHe(swType),
		},
		"a thread closed while he types in its box leaves what he types next in the conversation's box": {
			swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swCloseThread), swHe(swType),
		},
		"a thread closed while he types in the conversation's box leaves him typing there": {
			swHe(swOpenThread), swHe(swFocus), swHe(swFocus), swHe(swFocus), swHe(swInsert), swHe(swType), swHe(swCloseThread), swHe(swType),
		},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name], sendWalkFixedReaches[name] = moves, fix, reaches
	}
	const name = "a click on the other pane while he types takes what he types next in that pane's box"
	sendWalkFixed[name], sendWalkFixedIn[name] = []swMove{
		swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swFocus), swHe(swType), swHe(swFocus), swHe(swType),
	}, fix
	sendWalkFixedReaches[name] = "a click on the other pane while he types"
}

// A send, a reply or an edit made while a switch of workspace was on
// its way went through the workspace being switched to: cmd/slk's
// closures asked its router for the active workspace when the call
// started (internal/core/workspace_calls_fork.go).
func init() {
	const fix = "internal/core/workspace_calls_fork.go; internal/ui/workspace_calls_fork.go binds the call, cmd/slk/workspace_calls_fork.go's sendIn, editIn, deleteIn and sendReplyIn take the workspace"
	for name, run := range map[string]struct {
		moves   []swMove
		reaches string
	}{
		"a send made while a workspace switch is on its way goes to the workspace he is in": {
			[]swMove{swHe(swInsert), swHe(swType), swHe(swSwitchAsk), swHe(swEnter)},
			"a send while a workspace switch is on its way"},
		"a reply made while a workspace switch is on its way goes to the workspace he is in": {
			[]swMove{swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swSwitchAsk), swHe(swEnter)},
			"a send while a workspace switch is on its way"},
		"an edit saved while a workspace switch is on its way goes to the workspace he is in": {
			[]swMove{swHe(swBeginEdit), swHe(swType), swHe(swSwitchAsk), swHe(swEnter)},
			"an edit saved while a workspace switch is on its way"},
		// The switch reaches slk before Slack's answer does.
		"a send made while a workspace switch is on its way, answered after the switch, is one message in its own workspace": {
			[]swMove{swHe(swInsert), swHe(swType), swHe(swSwitchAsk), swHe(swEnter), swHe(swSwitchLand), swSlackTakes("post"), swSlkHears("post")},
			"a send while a workspace switch is on its way"},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name], sendWalkFixedReaches[name] = run.moves, fix, run.reaches
	}
}

// The key's message is taken one update after the key, and a switch of
// workspace that reached slk in between bound the call to the workspace
// switched to: the binding read the workspace slk showed when the
// message was taken, not at the key.
func init() {
	const fix = "internal/ui/workspace_calls_fork.go: the key reads the workspace and the message carries it (TeamID)"
	const reaches = "a switch of workspace between Enter and its message"
	for name, moves := range map[string][]swMove{
		"a send goes to the workspace he pressed Enter in when the switch reaches slk before the key's message": {
			swHe(swInsert), swHe(swType), swHe(swSwitchAsk), swHe(swEnter, 0, 1), swSlackTakes("post"), swSlkHears("post")},
		"a reply goes to the workspace he pressed Enter in when the switch reaches slk before the key's message": {
			swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swSwitchAsk), swHe(swEnter, 0, 1), swSlackTakes("post"), swSlkHears("post")},
		"an edit goes to the workspace he pressed Enter in when the switch reaches slk before the key's message": {
			swHe(swBeginEdit), swHe(swType), swHe(swSwitchAsk), swHe(swEnter, 0, 1), swSlackTakes("edit"), swSlkHears("edit")},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name], sendWalkFixedReaches[name] = moves, fix, reaches
	}
}

func init() {
	// Not a breach: the page's box keeps the text of a send Slack
	// refused, and the page is not run here. slk stopped following
	// Slack's draft when the page sent, Slack still holds it, and a list
	// puts its text back in slk's box. Since a draft saved with an error
	// for an answer no longer comes back, the seeds seldom get here, so
	// this run holds the walk's words for it.
	const name = "a send of the page's that Slack refuses leaves Slack's draft, and a list puts its text back in slk's box"
	sendWalkFixed[name] = []swMove{
		swHe(swInsert), swHe(swOpenConv, swC2),
		swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakes("save"), swSlkHears("save"),
		swHe(swPageLook), swHe(swPageSend, 0, 1),
		swSlackRefuses("post"), swSlkHears("post"),
		swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"),
	}
	sendWalkFixedReaches[name] = "a word in limbo came back to its box"
}

// The echo of a failed send takes its text out of the box where the
// text begins a line. A line he typed since that began as that text did
// lost its beginning, and the text that came back stayed.
func init() {
	const name = "the echo of a failed send takes its own line out of the box, not the beginning of a line he typed since"
	sendWalkFixed[name], sendWalkFixedIn[name] = []swMove{
		swHe(swInsert), swHe(swType), swHe(swEnter), swSlackTakesAndErrors("post"), swSlkHears("post"),
		swHe(swInsert), swHe(swEnter), // the text that came back, sent again
		swHe(swInsert), swHe(swType, 0, 1), swHe(swEnter), // and a word that begins as that text does
		swSlackRefuses("post"), swSlkHears("post"), swSlackRefuses("post"), swSlkHears("post"),
		swHe(swEcho), // the first send's
	}, "internal/ui/sends_landed_fork.go, withoutSent and draftSend.carries"
	sendWalkFixedReaches[name] = "a word typed that begins as the text of an earlier send from its box"
}

// The page types on text it showed, and the box got more text at the
// same place since. slk kept both texts whole, one under the other, so
// the words the page showed stood in the box twice: text of a send was
// back beside its message, and the echo of a failed send took one copy
// out and left the other.
func init() {
	const fix = "internal/ui/compose/pagebox_fork.go, MergeText: two insertions at one place"
	const reaches = "the page typed where the box got text since it looked"
	for name, moves := range map[string][]swMove{
		"text of a failed send that the page still showed is in the box once, and its echo takes it out": {
			swHe(swInsert), swHe(swType), swHe(swPageLook), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swPageType), swHe(swEcho),
		},
		"text he sent does not come back when the page types on it and he typed a word that begins as it did": {
			swHe(swInsert), swHe(swType), swHe(swPageLook), swHe(swEnter),
			swHe(swInsert), swHe(swType, 0, 1), swHe(swPageType),
		},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name], sendWalkFixedReaches[name] = moves, fix, reaches
	}
}

// Only a message the socket brought counted as a send's echo. A send
// Slack took and answered with an error kept its text in the box when
// the socket dropped before the echo, or brought it while he was in
// another workspace, and slk then showed the message beside the text:
// Enter sent it again. A message slk shows now counts
// (internal/ui/sends_shown_fork.go).
func init() {
	const fix = "internal/ui/sends_shown_fork.go, shownEchoOf"
	for name, run := range map[string]struct {
		reaches string
		moves   []swMove
	}{
		"a send Slack took while the socket was down, answered with an error, leaves its text out of the box once slk loads the conversation": {
			"a send answered with an error whose message slk then shows", []swMove{
				swHe(swInsert), swHe(swType), swHe(swEnter),
				swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swReconnect, swT1),
			}},
		"a send Slack took while the socket was down is heard as taken when its error comes after slk loaded the conversation": {
			"a send answered with an error whose message slk shows already", []swMove{
				swHe(swInsert), swHe(swType), swHe(swEnter),
				swSlackTakesAndErrors("post"), swHe(swReconnect, swT1), swSlkHears("post"),
			}},
		"a reply Slack took while the socket was down leaves its text out of the thread's box once slk shows the reply": {
			"a send answered with an error whose message slk then shows", []swMove{
				swHe(swOpenThread), swHe(swInsert), swHe(swType), swHe(swEnter),
				swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swReconnect, swT1),
			}},
		"a send Slack took, echoed while he is in another workspace, leaves its text out of the box when he is back": {
			"a send answered with an error whose message slk then shows", []swMove{
				swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swSwitchLand),
				swSlackTakesAndErrors("post"), swHe(swEcho), swSlkHears("post"),
			}},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name], sendWalkFixedReaches[name] = run.moves, fix, run.reaches
	}
}

// The text of a failed send that stood in a box was saved as a draft at
// quit, and the slk started next did not know the send had failed: the
// text stayed in the box beside the message. Quit now asks Slack for
// his messages since the send (internal/ui/sends_quit_fork.go).
func init() {
	const fix = "internal/ui/sends_quit_fork.go, DraftsLessSentText; cmd/slk/shutdown_sent_fork.go"
	const reaches = "a send answered with an error whose message Slack has, found at quit"
	for name, moves := range map[string][]swMove{
		"a send Slack took and answered with an error, with slk quit before its echo, is not back as a draft": {
			swHe(swInsert), swHe(swType), swHe(swEnter),
			swSlackTakesAndErrors("post"), swHe(swRestart),
		},
		"the same, quit in another workspace, with words he typed after Enter: those stay in the draft": {
			swHe(swInsert), swHe(swType), swHe(swEnter), swHe(swInsert), swHe(swType), swHe(swSwitchLand),
			swSlackTakesAndErrors("post"), swHe(swRestart),
		},
	} {
		sendWalkFixed[name], sendWalkFixedIn[name], sendWalkFixedReaches[name] = moves, fix, reaches
	}
}

var sendWalkKnownRuns = map[string][]swMove{}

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
					fix := sendWalkFixedIn[name]
					if fix == "" {
						fix = "internal/ui/drafts_sending_fork.go for a list of the drafts, internal/ui/selfsend_once_fork.go for a message shown twice"
					}
					t.Fatalf("this breach was fixed (%s; internal/ui/sendstep_fork.go hands each fix every message, unwrapped) and is back, where %s:\n%s", fix, with, swTold(run))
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
