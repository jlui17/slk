package ui

import (
	"fmt"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// reactorsApp is moreApp with two more messages in #general and a
// record of who slk asked Slack for (core.CallsIn.AskName):
//
//   - 7.0: Nadia, U0DEE and U0ELI waved, and U0DEE left :eyes: too. slk
//     has a name for Nadia alone.
//   - 8.0: thirty people slk has no name for (U0GUEST01 to 30) left
//     :tada:, and the first five of them :wave: as well.
func reactorsApp(t *testing.T) (app *App, pageURL string, asked *[]string) {
	t.Helper()
	app, _, pageURL = moreApp(t)
	asked = new([]string)
	app.callsIn.AskName = func(teamID, userID string) { *asked = append(*asked, teamID+" "+userID) }
	app.messagepane.AppendMessage(messages.MessageItem{
		TS: "7.0", UserID: "U9", UserName: "Nadia", Text: "the screens are up, wave if you saw them",
		Reactions: []messages.ReactionItem{
			{Emoji: "wave", UserIDs: []string{"U9", "U0DEE", "U0ELI"}, Count: 3},
			{Emoji: "eyes", UserIDs: []string{"U0DEE"}, Count: 1},
		},
	})
	app.messagepane.AppendMessage(messages.MessageItem{
		TS: "8.0", UserID: "U9", UserName: "Nadia", Text: "and the doors open at nine",
		Reactions: []messages.ReactionItem{
			{Emoji: "tada", UserIDs: guests(30), Count: 30},
			{Emoji: "wave", UserIDs: guests(5), Count: 5},
		},
	})
	return app, pageURL, asked
}

func guests(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("U0GUEST%02d", i+1)
	}
	return out
}

// morePartNow is the more part as the page has it once slk has caught
// up.
func morePartNow(t *testing.T, app *App, pageURL string) string {
	t.Helper()
	app.Update(threadPageNoopMsg{})
	return fetchPart(t, pageURL, "more")
}

// Who reacted names everyone Slack names. Someone who reacted and has
// written nothing slk has shown is someone slk has no name for: the
// page asking who reacted asks Slack who she is, once, though she left
// two reactions, and when the answer comes the same answer to the page
// is fed again with her name. A name that arrives for someone who is
// not in the list feeds nothing.
func TestWhoReactedOnThePageAsksSlackForAReactorWithNoName(t *testing.T) {
	app, pageURL, asked := reactorsApp(t)
	runBack(app, pageAct(t, app, moreOn(gui.ActionMessageMore, "m1", "", "7.0", &gui.MessageMore{})))

	got := morePartNow(t, app, pageURL)
	for _, want := range []string{
		`<li data-emoji="wave" data-count="3"><i>Nadia</i><i>U0DEE</i><i>U0ELI</i></li>`,
		`<li data-emoji="eyes" data-count="1"><i>U0DEE</i></li>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("before Slack answered, the more part lacks %s:\n%s", want, got)
		}
	}
	if got, want := strings.Join(*asked, "; "), "T1 U0DEE; T1 U0ELI"; got != want {
		t.Errorf("who reacted asked Slack for %q, want %q", got, want)
	}

	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0DEE", DisplayName: "Dee Okafor"})
	got = morePartNow(t, app, pageURL)
	for _, want := range []string{
		`data-id="m1" data-message="7.0"`,
		`<li data-emoji="wave" data-count="3"><i>Nadia</i><i>Dee Okafor</i><i>U0ELI</i></li>`,
		`<li data-emoji="eyes" data-count="1"><i>Dee Okafor</i></li>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("once Slack said who U0DEE is, the more part lacks %s:\n%s", want, got)
		}
	}
	if len(*asked) != 2 {
		t.Errorf("the name's arrival asked Slack again: %q", *asked)
	}

	fed := partOf[*morePart](&app.threadPage).gen
	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0ELSE", DisplayName: "Someone Else"})
	morePartNow(t, app, pageURL)
	if now := partOf[*morePart](&app.threadPage).gen; now != fed {
		t.Errorf("a name of someone who did not react fed the more part again (%d to %d)", fed, now)
	}
}

// Thirty reactors slk has no name for are asked for once each, when
// the list is asked for: five of them left two reactions, the list is
// fed again as their names come, and the list is asked for a second
// time, and none of that asks again. (cmd/slk's resolver sends those
// thirty to Slack in its batches: TestAskNameSendsManyPeopleInOneBatch.)
func TestWhoReactedAsksForEachReactorOnce(t *testing.T) {
	app, pageURL, asked := reactorsApp(t)
	runBack(app, pageAct(t, app, moreOn(gui.ActionMessageMore, "m1", "", "8.0", &gui.MessageMore{})))
	want := make([]string, 30)
	for i, id := range guests(30) {
		want[i] = "T1 " + id
	}
	if got := strings.Join(*asked, "; "); got != strings.Join(want, "; ") {
		t.Fatalf("who reacted asked Slack for %q, want each of the thirty once", got)
	}

	for i, id := range guests(30) {
		app.Update(UserResolvedMsg{TeamID: "T1", UserID: id, DisplayName: fmt.Sprintf("Guest %d", i+1)})
		morePartNow(t, app, pageURL)
	}
	got := morePartNow(t, app, pageURL)
	if strings.Contains(got, "U0GUEST") || !strings.Contains(got, "<i>Guest 1</i>") || !strings.Contains(got, "<i>Guest 30</i>") {
		t.Errorf("once Slack said who the thirty are, the more part still names one by id:\n%s", got)
	}
	runBack(app, pageAct(t, app, moreOn(gui.ActionMessageMore, "m2", "", "8.0", &gui.MessageMore{})))
	if len(*asked) != 30 {
		t.Errorf("the names' arrival, or asking for the list again, asked Slack again: %d questions, want 30", len(*asked))
	}
}

// L in the terminal lists who reacted the same way: it asks Slack for
// each reactor slk has no name for, once, and the open list shows the
// name when it comes, scrolled where it was.
func TestWhoReactedInTheTerminalAsksSlackForAReactorWithNoName(t *testing.T) {
	app, _, asked := reactorsApp(t)
	app.focusedPanel = PanelMessages
	if !app.messagepane.SelectByTS("8.0") {
		t.Fatal("the message is not in the pane")
	}
	app.openReactionsView()
	list := func() string { return app.reactionsView.ViewOverlay(160, 24, strings.Repeat("\n", 24)) }
	if out := list(); !strings.Contains(out, "U0GUEST01") {
		t.Fatalf("the list does not show its first reactor:\n%s", out)
	}
	if len(*asked) != 30 || (*asked)[0] != "T1 U0GUEST01" {
		t.Errorf("L asked Slack for %q, want each of the thirty once", *asked)
	}
	for range 3 {
		handleReactionsViewMode(app, keyPress('j'))
	}
	list()
	at := app.reactionsView.Offset()
	if at != 3 {
		t.Fatalf("the list is scrolled to %d, want 3", at)
	}

	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0GUEST05", DisplayName: "Dee Okafor"})
	if out := list(); !strings.Contains(out, "Dee Okafor") || strings.Contains(out, "U0GUEST05") {
		t.Errorf("once Slack said who U0GUEST05 is, the open list does not name her:\n%s", out)
	}
	if got := app.reactionsView.Offset(); got != at {
		t.Errorf("the name's arrival scrolled the list from %d to %d", at, got)
	}
	if len(*asked) != 30 {
		t.Errorf("the name's arrival asked Slack again: %d questions", len(*asked))
	}
}
