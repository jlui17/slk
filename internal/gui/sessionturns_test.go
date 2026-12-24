package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

func turnTalk(v SessionPanel) string {
	return between(renderSessionPanel(v), `data-slot="talk">`, `<div class="sp-card"`)
}

// A line is one stretch of work's: what the session did between one of
// his messages and his next, or the turn's end. An ended stretch's line
// is the fold of its work: everything it did but its reply stands in
// the fold's box, shut, and the reply after it. Calls that failed are a
// count on the line, the token a row of calls has: no failure is
// hidden, and none stands a second time under the line.
func TestSessionTurnFold_AnEndedStretchFoldsItsWorkAndKeepsItsReplyOut(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	failed := tool("Bash", "go vet")
	failed.Failed = true
	v.Earlier = 4
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "fix it"}, {Kind: SessionItemText, Text: "Looking."}, tool("Read", "/a.go"), failed,
		{Kind: SessionItemText, Text: "Done."}, {Kind: SessionItemText, Text: "Pushed too."}, {Kind: SessionItemTurn},
	}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 12 s", End: 6, Key: 4}}
	got := turnTalk(v)
	count := `<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `1 failed</span>`
	if want := `<div class="sp-you"><p>fix it</p></div><details class="sp-turnfold" data-fold="t4"><summary class="sp-turn"><span>Worked for 12 s</span>` + count + sessionChevron +
		`</summary><div class="sp-turnwork"><div class="sp-text"><p>Looking.</p></div><details class="sp-group" data-fold="g6">`; !strings.Contains(got, want) {
		t.Errorf("the fold does not start under the prompt with the count of what failed and the stretch's work:\n%s\nwant\n%s", got, want)
	}
	if want := `</div></details></div></details><div class="sp-text"><p>Done.</p></div><div class="sp-text"><p>Pushed too.</p></div></div>`; !strings.HasSuffix(got, want) {
		t.Errorf("the reply, both its texts, does not stand right after the fold:\n%s", got)
	}
	if strings.Contains(got, " open") || strings.Contains(got, "data-live") || strings.Contains(got, "sp-kept") || strings.Count(got, `title="go vet"`) != 1 {
		t.Errorf("an ended stretch's fold is drawn open or live, or the failed call stands twice:\n%s", got)
	}
}

// A running turn's fold is open, says it runs and has no chevron: it
// does not fold. Its last texts stand after it from the moment they
// come, and the line of what runs now after those, so nothing changes
// its place when the turn ends. The call that runs now is no work to
// fold yet.
func TestSessionTurnFold_ARunningTurnIsOpenAndItsLastTextStandsAfterIt(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "fix it"}, {Kind: SessionItemText, Text: "Looking."}, tool("Read", "/a.go"), {Kind: SessionItemText, Text: "Found it."}}
	turn := SessionTurn{At: 0, Under: true, Text: "Working for", Took: "5 s", Since: 1700000000, Now: 1700000005, End: 4, Live: true}
	v.Turns = []SessionTurn{turn}
	got := turnTalk(v)
	words := `<span>Working for <span class="sp-took" data-since="1700000000" data-now="1700000005">5 s</span></span>`
	if want := `</div><details class="sp-turnfold" data-fold="t0" data-live="true" open><summary class="sp-turn" tabindex="-1">` + words + `</summary><div class="sp-turnwork"><div class="sp-text"><p>Looking.</p></div><details class="sp-call" data-fold="c2">`; !strings.Contains(got, want) {
		t.Errorf("the running turn's fold:\n%s\nwant\n%s", got, want)
	}
	if want := `</summary></details></div></details><div class="sp-text"><p>Found it.</p></div><p class="sp-working">`; !strings.Contains(got, want) {
		t.Errorf("the last text does not stand after the fold, before the line of what runs now:\n%s", got)
	}
	// The text and the call that runs now: the fold is there, empty, so
	// the turn's line is one element for as long as it runs.
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "fix it"}, {Kind: SessionItemText, Text: "Looking."}, tool("Read", "/a.go")}
	turn.End = 3
	v.Turns = []SessionTurn{turn}
	if got := turnTalk(v); !strings.Contains(got, `</div><details class="sp-turnfold" data-fold="t0" data-live="true" open><summary class="sp-turn" tabindex="-1">`+words+`</summary><div class="sp-turnwork"></div></details><div class="sp-text"><p>Looking.</p></div><p class="sp-working">`) {
		t.Errorf("a turn whose one call runs now has no empty fold before its text:\n%s", got)
	}
	// That call done and the next running: the text and the call are the fold's.
	v.Items = append(v.Items, tool("Bash", "go test"))
	turn.End = 4
	v.Turns = []SessionTurn{turn}
	if got := turnTalk(v); !strings.Contains(got, `<div class="sp-turnwork"><div class="sp-text"><p>Looking.</p></div><details class="sp-call" data-fold="c2">`) ||
		!strings.Contains(got, `</summary></details></div></details><p class="sp-working">`) {
		t.Errorf("the finished call and the text before it are not in the fold, the running call's line after it:\n%s", got)
	}
}

// Each of his messages has its own stretch: its line under it, its work
// in that line's fold. The line of the stretch that runs is under his
// newest message.
func TestSessionTurnFold_EachOfHisMessagesHasItsStretchsLineUnderIt(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "fix it"}, tool("Read", "/a.go"), tool("Read", "/b.go"), {Kind: SessionItemText, Text: "Reading."},
		{Kind: SessionItemYou, Text: "and the tests"}, tool("Bash", "go test"), {Kind: SessionItemText, Text: "They pass."},
	}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 5 s", End: 4}, {At: 4, Under: true, Text: "Working for 7 s", End: 7, Live: true, Key: 4}}
	got := turnTalk(v)
	if want := `<div class="sp-you"><p>fix it</p></div><details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span>Worked for 5 s</span>` + sessionChevron + `</summary><div class="sp-turnwork"><details class="sp-group" data-fold="g1">`; !strings.Contains(got, want) {
		t.Errorf("the first stretch is not folded under his first message:\n%s", got)
	}
	if want := `</div></details></div></details><div class="sp-text"><p>Reading.</p></div><div class="sp-you"><p>and the tests</p></div><details class="sp-turnfold" data-fold="t4" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for 7 s</span></summary><div class="sp-turnwork"><details class="sp-call" data-fold="c5">`; !strings.Contains(got, want) {
		t.Errorf("the stretch that runs has no line under his newest message, with its work under it:\n%s", got)
	}
}

// A line with nothing under it: one that runs is there, empty, from the
// stretch's first moment; an ended one is drawn gone, for the page to
// fold away the line it had while it ran; one that failed or that he
// interrupted stays and says so, with no chevron. An interrupted
// stretch with work is drawn open while it is the transcript's last.
func TestSessionTurnFold_ALineWithNothingUnderItGoesUnlessItSaysHowTheTurnEnded(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "a"}, tool("Bash", "sleep 6"), {Kind: SessionItemTurn},
		{Kind: SessionItemYou, Text: "b"}, {Kind: SessionItemText, Text: "Hello."}, {Kind: SessionItemTurn},
	}
	stopped := SessionTurn{At: 0, Under: true, Text: "Interrupted after 3 s", End: 2, Stopped: true}
	v.Turns = []SessionTurn{stopped}
	if got := turnTalk(v); !strings.Contains(got, `<details class="sp-turnfold" data-fold="t0" data-stopped="true" open><summary class="sp-turn"><span>Interrupted after 3 s</span>`+sessionChevron+`</summary>`) {
		t.Errorf("the last stretch, interrupted, is not drawn open: %s", got)
	}
	second := SessionTurn{At: 3, Under: true, Text: "Worked for 2 s", End: 5, Key: 3}
	v.Turns = []SessionTurn{stopped, second}
	got := turnTalk(v)
	if !strings.Contains(got, `<details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span>Interrupted after 3 s</span>`) {
		t.Errorf("an interrupted stretch with a newer one after it is drawn open: %s", got)
	}
	if want := `<div class="sp-you"><p>b</p></div><details class="sp-turnfold" data-fold="t3" data-gone="true"><summary class="sp-turn" tabindex="-1"><span>Worked for 2 s</span></summary><div class="sp-turnwork"></div></details><div class="sp-text"><p>Hello.</p></div>`; !strings.Contains(got, want) {
		t.Errorf("an ended stretch that is its reply alone is not drawn gone: %s", got)
	}
	for _, how := range []SessionTurn{{Text: "Interrupted after 2 s", Stopped: true}, {Text: "Failed after 2 s: the rate limit was reached", Failed: true}} {
		how.At, how.Under, how.End, how.Key = 3, true, 5, 3
		v.Turns = []SessionTurn{stopped, how}
		if got := turnTalk(v); !strings.Contains(got, `<div class="sp-you"><p>b</p></div><p class="sp-turn"><span`) || !strings.Contains(got, how.Text+`</span>`) || !strings.Contains(got, `</span></p><div class="sp-text"><p>Hello.</p></div>`) || strings.Contains(got, "data-gone") {
			t.Errorf("%q with nothing under it is not a line alone, with no chevron: %s", how.Text, got)
		}
	}
	// It runs, with nothing under it yet.
	v = sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "b"}, {Kind: SessionItemText, Text: "Hel"}}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Working for 1 s", End: 2, Live: true}}
	if got := turnTalk(v); !strings.Contains(got, `<details class="sp-turnfold" data-fold="t0" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for 1 s</span></summary><div class="sp-turnwork"></div></details><div class="sp-text"><p>Hel</p></div>`) {
		t.Errorf("a stretch that runs with nothing under it has no empty fold: %s", got)
	}
}

// A turn that failed says so with the failure's mark, as a failed call
// does: the triangle before its words, both in the failure's class, and
// the words whole in the title, since the line cuts them at its end.
func TestSessionTurnFold_AFailedTurnsLineHasTheFailuresMark(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, tool("Bash", "make"), {Kind: SessionItemTurn}}
	const words = "Failed after 1 min 2 s: Reached the turn limit"
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: words, End: 2, Failed: true}}
	want := `<details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span class="sp-failed" title="` + words + `">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>` + words + `</span></span>` + sessionChevron + `</summary>`
	if got := turnTalk(v); !strings.Contains(got, want) {
		t.Errorf("a failed turn's line has no triangle and failure's class:\n%s\nwant %s", got, want)
	}
	v.Turns[0].Failed = false
	if got := turnTalk(v); strings.Contains(got, `sp-failed`) {
		t.Errorf("a turn that did not fail has the failure's mark: %s", got)
	}
	// Its line is amber already: a call that failed under it is no count
	// on it.
	v.Items[1].Failed, v.Turns[0].Failed = true, true
	if got := turnTalk(v); strings.Contains(got, `1 failed</span>`+sessionChevron+`</summary><div class="sp-turnwork">`) {
		t.Errorf("a failed turn's line counts the calls that failed: %s", got)
	}
}

// A line that takes no press is no Tab stop: one that runs, and one
// drawn gone for the page to fold away. A running line joins the tab
// order when it becomes a line that opens.
func TestSessionTurnFold_ALineThatTakesNoPressIsNoTabStop(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, tool("Read", "/a.go"), tool("Bash", "go test")}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Working for 1 s", End: 3, Live: true}}
	if got := turnTalk(v); !strings.Contains(got, `data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for 1 s</span></summary>`) {
		t.Errorf("a running line is a Tab stop: %s", got)
	}
	v = sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, tool("Read", "/a.go"), {Kind: SessionItemText, Text: "Done."}, {Kind: SessionItemTurn}}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 2 s", End: 3}}
	if got := turnTalk(v); !strings.Contains(got, `<details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span>Worked for 2 s</span>`+sessionChevron+`</summary>`) || strings.Contains(got, "tabindex") {
		t.Errorf("an ended line that opens is no Tab stop: %s", got)
	}
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, {Kind: SessionItemText, Text: "Done."}, {Kind: SessionItemTurn}}
	v.Turns[0].End = 2
	if got := turnTalk(v); !strings.Contains(got, `data-gone="true"><summary class="sp-turn" tabindex="-1"><span>Worked for 2 s</span></summary>`) {
		t.Errorf("a line drawn gone is a Tab stop: %s", got)
	}
}

// Why a turn failed is said once, on its line. An error under the line
// that says no more than the line's reason is not drawn; one that says
// more stays. While the turn runs its line gives no reason yet, and
// every error is drawn.
func TestSessionTurnFold_AnErrorTheFailedLineSaysIsNotDrawnUnderIt(t *testing.T) {
	const why = "the rate limit was reached"
	repeats := SessionItem{Kind: SessionItemError, Text: "Claude Code reported an error: " + why}
	more := SessionItem{Kind: SessionItemError, Text: "Claude Code reported an error: the sign-in failed"}
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, tool("Bash", "make"), more, repeats, {Kind: SessionItemTurn}}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Failed after 3 s: " + why, End: 4, Failed: true}}
	got := turnTalk(v)
	if strings.Count(got, `class="sp-error"`) != 1 || !strings.Contains(got, `<span>Claude Code reported an error: the sign-in failed</span></p></div></details>`) {
		t.Errorf("the error the line says is drawn under it, or the one that says more is not: %s", got)
	}
	if !strings.Contains(got, `<span>Failed after 3 s: `+why+`</span></span>`+sessionChevron+`</summary>`) {
		t.Errorf("the line lost its reason: %s", got)
	}
	// The error is all the stretch did: its line stands alone, with no
	// chevron, as a failed line with nothing under it does.
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, repeats, {Kind: SessionItemTurn}}
	v.Turns[0].End = 2
	if got := turnTalk(v); !strings.Contains(got, `<div class="sp-you"><p>a</p></div><p class="sp-turn"><span class="sp-failed"`) || strings.Contains(got, "sp-error") || strings.Contains(got, "sp-turnfold") {
		t.Errorf("a failed stretch that is the error its line says is not the line alone: %s", got)
	}
	// A line with no reason says none of what an error says.
	v.Items[1] = SessionItem{Kind: SessionItemError, Text: "The claude host did not answer"}
	v.Turns[0].Text = "Failed after 3 s"
	if got := turnTalk(v); !strings.Contains(got, `<span>The claude host did not answer</span></p>`) {
		t.Errorf("an error under a failed line that gives no reason is not drawn: %s", got)
	}
	// While the turn runs.
	v = sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, tool("Bash", "make"), repeats}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Working for 3 s", End: 3, Live: true}}
	if got := turnTalk(v); !strings.Contains(got, `<span>Claude Code reported an error: `+why+`</span></p>`) {
		t.Errorf("an error in a turn that runs is not drawn: %s", got)
	}
}
