package messages

import (
	"slices"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// reportMessage is an app's report: three containers that fold and
// start shut, and two buttons under them.
func reportMessage() MessageItem {
	return MessageItem{
		TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Timestamp: "4:10 PM",
		Text: "Kiosk report: 4 shipped, 3 in review, 2 blocked", Blocks: blockkittest.ContainerReport(),
	}
}

func rowOf(t *testing.T, plain, needle string) int {
	t.Helper()
	for y, l := range strings.Split(plain, "\n") {
		if strings.Contains(l, needle) {
			return y
		}
	}
	t.Fatalf("%q not in view:\n%s", needle, plain)
	return -1
}

// shows reports, for each of the report's three folds, whether the view
// draws what it holds.
func shows(plain string) [3]bool {
	return [3]bool{strings.Contains(plain, "Receipt printer retry"), strings.Contains(plain, "Rental receipts by email"), strings.Contains(plain, "Pier 9 power")}
}

// A message of containers draws them and not its text, which is Slack's
// fallback for them; each fold starts as its block says, shut.
func TestContainersDrawInPlaceOfTheMessageText(t *testing.T) {
	m := New([]MessageItem{reportMessage()}, "kiosk-app")
	plain := viewPlain(m, 40, 100)
	if strings.Contains(plain, "[unsupported block") || strings.Contains(plain, "Kiosk report: 4 shipped") {
		t.Errorf("the containers must stand for the body:\n%s", plain)
	}
	for _, want := range []string{"Shipped: 4 kiosk fixes ▸", "Merged since Monday", "In review: 3 changes ▸", "Blocked: 2 questions ▸", "[ Mark as read ]"} {
		if !strings.Contains(plain, want) {
			t.Errorf("%q is not drawn:\n%s", want, plain)
		}
	}
	if got := shows(plain); got != [3]bool{} {
		t.Errorf("folds open at the start = %v, want none:\n%s", got, plain)
	}
}

// z on the message opens every fold, and z again shuts them all.
func TestZOpensAndShutsEveryContainerOfTheMessage(t *testing.T) {
	m := New([]MessageItem{reportMessage()}, "kiosk-app")
	viewPlain(m, 60, 100)
	if !m.ToggleAttachmentFold() {
		t.Fatal("z = false on a message whose folds are containers")
	}
	if plain := viewPlain(m, 60, 100); shows(plain) != [3]bool{true, true, true} || strings.Contains(plain, "▸") {
		t.Fatalf("z must open all three:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 60, 100); shows(plain) != [3]bool{} || strings.Contains(plain, "▾") {
		t.Errorf("a second z must shut all three:\n%s", plain)
	}
}

// A click on a container's header turns that container alone, as in
// Slack, and selects its message; z then opens the two still shut, and
// only when all are open does z shut them.
func TestClickOnAContainerHeaderTurnsThatContainerAlone(t *testing.T) {
	m := New([]MessageItem{
		reportMessage(),
		{TS: "1736093500.000100", UserID: "U2", UserName: "bob", Timestamp: "4:12 PM", Text: "newest, selected"},
	}, "kiosk-app")
	plain := viewPlain(m, 60, 100)
	if !m.ToggleAttachmentFoldAt(rowOf(t, plain, "In review: 3 changes")) {
		t.Fatalf("a click on a container's title did not turn it:\n%s", plain)
	}
	plain = viewPlain(m, 60, 100)
	if shows(plain) != [3]bool{false, true, false} {
		t.Fatalf("the click must open the second fold alone:\n%s", plain)
	}
	if sel, _ := m.SelectedMessage(); sel.TS != "1736093400.000100" {
		t.Errorf("the clicked message must become the selection, got %s", sel.TS)
	}
	if m.ToggleAttachmentFoldAt(rowOf(t, plain, "Rental receipts by email")) {
		t.Error("a click on a row inside the container must not turn it")
	}
	if !m.ToggleAttachmentFoldAt(rowOf(t, plain, "Needs an answer from the dock team")) {
		t.Fatal("a click on a container's subtitle did not turn it")
	}
	if plain = viewPlain(m, 60, 100); shows(plain) != [3]bool{false, true, true} {
		t.Fatalf("the click on the third's subtitle must open it too:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain = viewPlain(m, 60, 100); shows(plain) != [3]bool{true, true, true} {
		t.Fatalf("z with one fold still shut must open it:\n%s", plain)
	}
	m.ToggleAttachmentFoldAt(rowOf(t, plain, "Shipped: 4 kiosk fixes"))
	if plain = viewPlain(m, 60, 100); shows(plain) != [3]bool{false, true, true} {
		t.Fatalf("a click on an open fold's title must shut it:\n%s", plain)
	}
}

// A button inside a container is one of the message's buttons: b lists
// it, and a click where it is drawn finds it.
func TestButtonInAContainerIsPressed(t *testing.T) {
	msg := MessageItem{
		TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Timestamp: "4:10 PM",
		Text: "Pier 9 kiosk move", Blocks: blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook"),
	}
	actions := ButtonActions(msg)
	if len(actions) != 1 || actions[0].BlockID != "move-acts" || actions[0].Block.ActionID != "approve" || actions[0].Block.Value != "pier9" {
		t.Fatalf("ButtonActions = %+v, want the container's one button", actions)
	}
	if !strings.Contains(actions[0].Card, "signs it off") {
		t.Errorf("the button's card = %q, want the section above it in the container", actions[0].Card)
	}
	m := New([]MessageItem{msg}, "kiosk-app")
	lines := strings.Split(viewPlain(m, 40, 100), "\n")
	y := slices.IndexFunc(lines, func(l string) bool { return strings.Contains(l, "[ Approve the move ]") })
	if y < 0 {
		t.Fatalf("the button is not drawn:\n%s", strings.Join(lines, "\n"))
	}
	x := len([]rune(lines[y][:strings.Index(lines[y], "[ Approve")])) + 3
	got, idx, ok := m.HitTestButton(y-m.ChromeHeight(), x)
	if !ok || idx != 0 || got.TS != msg.TS {
		t.Errorf("a click on the button found %v, button %d of %s", ok, idx, got.TS)
	}
}

// The links inside a container are the message's links, in the order
// drawn, each with the text beside it.
func TestLinksInAContainerAreTheMessagesLinks(t *testing.T) {
	links := MessageLinks(MessageItem{TS: "1.0", Blocks: blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook")})
	if len(links) != 1 || links[0].URL != "https://kiosk.example/runbook" {
		t.Errorf("MessageLinks = %+v, want the section's link", links)
	}
	links = MessageLinks(reportMessage())
	if len(links) != 9 || links[0].URL != "https://kiosk.example/changes/11" || links[0].Label != "Receipt printer retry" || links[8].URL != "https://kiosk.example/changes/32" {
		t.Errorf("MessageLinks = %+v, want the nine links of the three folds in order", links)
	}
}

// twoStages is a section, then a container "Staging" and a container
// "Production", each holding one Approve button, then a Cancel button
// under them.
func twoStages() MessageItem {
	return MessageItem{TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Text: "Deploy v4", Blocks: blockkittest.FromJSON(`[
		{"type":"section","text":{"type":"mrkdwn","text":"Deploy v4 to production?"}},
		{"type":"container","title":{"type":"plain_text","text":"Staging"},"is_collapsible":true,"child_blocks":[
			{"type":"actions","block_id":"staging-acts","elements":[{"type":"button","action_id":"approve","text":{"type":"plain_text","text":"Approve"}}]}]},
		{"type":"container","title":{"type":"plain_text","text":"Production"},"is_collapsible":true,"child_blocks":[
			{"type":"section","text":{"type":"mrkdwn","text":"Twelve kiosks restart."}},
			{"type":"actions","block_id":"production-acts","elements":[{"type":"button","action_id":"approve","text":{"type":"plain_text","text":"Approve"}}]},
			{"type":"actions","block_id":"production-more","elements":[{"type":"button","action_id":"hold","text":{"type":"plain_text","text":"Hold"}}]}]},
		{"type":"actions","block_id":"deploy-acts","elements":[{"type":"button","action_id":"cancel","text":{"type":"plain_text","text":"Cancel"}}]}]`)}
}

// A row of buttons inside a container is about that container: its card
// is the section above it inside the container, else the container's
// title, and never a section outside it. A section before a container
// is not the card of a row after the container.
func TestButtonsInAContainerAreLabelledByTheContainer(t *testing.T) {
	var got []string
	for _, a := range ButtonActions(twoStages()) {
		got = append(got, a.BlockID+": "+a.Card)
	}
	want := []string{"staging-acts: Staging", "production-acts: Twelve kiosks restart.", "production-more: Production", "deploy-acts: "}
	if !slices.Equal(got, want) {
		t.Errorf("the buttons' cards =\n%q, want\n%q", got, want)
	}
}

// The buttons a pane draws are the message's without those inside a
// container shut in the pane's folds; ButtonActions keeps them all, as
// a button's place in it is how a click and the page name it.
func TestShownButtonActionsSkipsShutContainers(t *testing.T) {
	msg := twoStages()
	ids := func(as []ButtonAction) string {
		var out []string
		for _, a := range as {
			out = append(out, a.BlockID)
		}
		return strings.Join(out, " ")
	}
	folds := map[string]bool{ContainerFoldKey(msg.TS, 0): false}
	if got := ids(ShownButtonActions(folds, msg)); got != "production-acts production-more deploy-acts" {
		t.Errorf("with Staging shut the pane's buttons = %q", got)
	}
	folds[ContainerFoldKey(msg.TS, 1)] = false
	if got := ids(ShownButtonActions(folds, msg)); got != "deploy-acts" {
		t.Errorf("with both shut the pane's buttons = %q", got)
	}
	if got := ids(ButtonActions(msg)); got != "staging-acts production-acts production-more deploy-acts" {
		t.Errorf("ButtonActions = %q, want every button", got)
	}
}

// An app's Home has no fold: with the context the Home is drawn with, a
// container that starts collapsed is drawn open, with no chevron and no
// fold row, where one drawn shut could never be opened.
func TestHomeDrawsACollapsedContainerOpen(t *testing.T) {
	m := New(nil, "kiosk-app")
	r := blockkit.Render(blockkittest.ContainerReport(), m.HomeBlockKitContext(), 64)
	plain := ansi.Strip(strings.Join(r.Lines, "\n"))
	if strings.ContainsAny(plain, "▸▾") || !strings.Contains(plain, "Receipt printer retry") || !strings.Contains(plain, "Refund limit") || len(r.FoldRows) != 0 {
		t.Errorf("want the Home's containers open with no chevron and no fold row, got rows %v:\n%s", r.FoldRows, plain)
	}
}

// The images inside a container are the message's images: its icon and
// the images of the blocks it holds are among the URLs the panes may
// fetch, which is what I and the page's Load images allow.
func TestImagesInAContainerAreTheMessagesImages(t *testing.T) {
	msg := MessageItem{TS: "1.0", Blocks: append(blockkittest.ContainerDigest(), blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook")...)}
	got := ImageURLs(msg)
	if want := []string{"https://kiosk.example/icons/harbor.png", "https://kiosk.example/photos/pier9.png"}; !slices.Equal(got, want) {
		t.Errorf("ImageURLs = %q, want %q", got, want)
	}
}

// The hint under a message counts the controls inside its containers:
// when the only control is a link button in a container, o opens it and
// the hint says so.
func TestHintCountsTheControlsInAContainer(t *testing.T) {
	msg := MessageItem{TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Timestamp: "4:10 PM", Text: "Tide table",
		Blocks: blockkittest.FromJSON(`[{"type":"container","title":{"type":"plain_text","text":"Tide table"},"child_blocks":[
			{"type":"actions","block_id":"tide-acts","elements":[{"type":"button","action_id":"open","text":{"type":"plain_text","text":"Open the table"},"url":"https://kiosk.example/tides"}]}]}]`)}
	if got := InteractHint(msg); got != "o to open" {
		t.Errorf("InteractHint = %q, want %q", got, "o to open")
	}
	if plain := viewPlain(New([]MessageItem{msg}, "kiosk-app"), 40, 100); !strings.Contains(plain, "o to open") || strings.Contains(plain, "b to respond") {
		t.Errorf("the hint under the message must be o to open:\n%s", plain)
	}
}

// A fold row that names a container the message does not have (the
// message changed between the draw and the click) turns nothing.
func TestTurnFoldAtIgnoresAFoldTheMessageDoesNotHave(t *testing.T) {
	msg := reportMessage()
	folds := map[string]bool{}
	TurnFoldAt(folds, msg, blockkit.FoldRow{Row: 1, Container: 7})
	if len(folds) != 0 {
		t.Errorf("folds = %v, want none turned", folds)
	}
	TurnFoldAt(folds, msg, blockkit.FoldRow{Row: 1, Container: 2})
	if open, chosen := folds[ContainerFoldKey(msg.TS, 2)]; !open || !chosen {
		t.Errorf("folds = %v, want the third opened", folds)
	}
}

// A container among the blocks of a legacy attachment's card is drawn
// open, with no chevron and no fold row of its own: the card's fold is
// the fold there.
func TestLegacyCardDrawsAContainerOpen(t *testing.T) {
	msg := MessageItem{TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Timestamp: "4:10 PM", Text: "Kiosk report",
		LegacyAttachments: []blockkit.LegacyAttachment{{Blocks: blockkittest.ContainerReport()[:1]}}}
	m := New([]MessageItem{msg}, "kiosk-app")
	if plain := viewPlain(m, 40, 100); !strings.Contains(plain, "Shipped: 4 kiosk fixes") || !strings.Contains(plain, "more lines · z to expand") || strings.Contains(plain, "fixes ▸") {
		t.Fatalf("the long card folds as a card does, its container's title with no chevron:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 40, 100); !strings.Contains(plain, "Receipt printer retry") || !strings.Contains(plain, "Night dimming") || strings.Contains(plain, "fixes ▾") {
		t.Errorf("z opens the card, and its container shows what it holds with no chevron:\n%s", plain)
	}
}

// A mention inside a container is one of the message's names: when the
// person's name arrives, the message is drawn again with it.
func TestMentionInAContainerIsDrawnAgainWhenItsNameArrives(t *testing.T) {
	msg := MessageItem{TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Timestamp: "4:10 PM", Text: "Pier 9 kiosk move",
		Blocks: blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook")}
	m := New([]MessageItem{msg}, "kiosk-app")
	if plain := viewPlain(m, 40, 100); strings.Contains(plain, "Mira Soto") || !strings.Contains(plain, "signs it off") {
		t.Fatalf("before the name arrives:\n%s", plain)
	}
	m.PatchUserName("U7", "Mira Soto")
	if plain := viewPlain(m, 40, 100); !strings.Contains(plain, "@Mira Soto signs it off") {
		t.Errorf("the mention inside the container must show the name that arrived:\n%s", plain)
	}
}

// z on a message that has a plan and containers turns them together:
// with the plan shut and a container open it opens the plan, and z
// again shuts the plan and every container.
func TestZTurnsAPlanAndContainersTogether(t *testing.T) {
	msg := MessageItem{TS: "1736093400.000100", UserID: "U1", UserName: "Harbor CI", BotID: "B1", Timestamp: "4:10 PM", Text: "Rollout",
		Blocks: append(blockkittest.Plan("Rollout plan", "complete", "pending"), blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook")...)}
	m := New([]MessageItem{msg}, "kiosk-app")
	shows := func(plain string) [2]bool {
		return [2]bool{strings.Contains(plain, "Find the cause"), strings.Contains(plain, "Unbolt the kiosk")}
	}
	if plain := viewPlain(m, 60, 100); shows(plain) != [2]bool{false, true} {
		t.Fatalf("the plan starts shut and the container open:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 60, 100); shows(plain) != [2]bool{true, true} {
		t.Fatalf("z with the plan shut must open it and leave the container open:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 60, 100); shows(plain) != [2]bool{false, false} {
		t.Fatalf("z with every fold open must shut the plan and the container:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 60, 100); shows(plain) != [2]bool{true, true} {
		t.Fatalf("z with every fold shut must open them all:\n%s", plain)
	}
}

// The walk that finds what a message's rows draw (an emoji whose image
// arrives, a status) reads a container's header and the blocks it holds.
func TestStaleWalkReadsAContainer(t *testing.T) {
	var got []string
	walkMessageText(MessageItem{TS: "1.0", Blocks: blockkittest.ContainerDigest()}, func(s string) { got = append(got, s) })
	read := strings.Join(got, "\n")
	for _, want := range []string{"Weekly digest", "For *#kiosk-app*, the week of the regatta", "*Rentals*\n1,204", "Sent every Friday at five."} {
		if !strings.Contains(read, want) {
			t.Errorf("the walk did not read %q; it read:\n%s", want, read)
		}
	}
}
