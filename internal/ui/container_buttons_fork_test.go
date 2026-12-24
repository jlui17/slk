package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// kioskMove is an app's message whose one button is inside a container
// that folds and starts open.
func kioskMove(ts string) messages.MessageItem {
	return messages.MessageItem{TS: ts, UserID: "UBOT", UserName: "Harbor CI", BotID: "B01", Text: "Pier 9 kiosk move",
		Blocks: blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook")}
}

// b offers the buttons the pane draws. A button inside a shut container
// is not one of them until the container is opened, as in Slack; the
// hint under the message and the key agree.
func TestBSkipsButtonsInAShutContainer(t *testing.T) {
	a, presses := blockButtonApp(t, kioskMove("2.000000"))
	if s := screen(a); !strings.Contains(s, "[ Approve the move ]") || !strings.Contains(s, "b to respond") {
		t.Fatalf("the container starts open, its button and the hint drawn:\n%s", s)
	}
	pressKey(t, a, keyPress('z'))
	if s := screen(a); strings.Contains(s, "Approve the move") || strings.Contains(s, "b to respond") {
		t.Fatalf("z shuts the container: its button and the hint are not drawn:\n%s", s)
	}
	got := toastText(pressKey(t, a, keyPress('b')))
	if a.confirmPrompt.IsVisible() || a.mode == ModeConfirm {
		t.Fatalf("b must open no dialog for a button inside a shut container:\n%s", a.confirmPrompt.View())
	}
	if want := "Its buttons are in a collapsed container: z expands it"; got != want {
		t.Errorf("toast = %q, want %q", got, want)
	}
	pressKey(t, a, keyPress('z'))
	pressKey(t, a, keyPress('b'))
	if !dialogShows(a, "[1] Approve the move") {
		t.Fatalf("z then b lists the container's button:\n%s", a.confirmPrompt.View())
	}
	pressKey(t, a, keyPress('1'))
	if len(*presses) != 1 || (*presses)[0].blockID != "move-acts" || (*presses)[0].action.ActionID != "approve" {
		t.Errorf("presses = %+v, want the container's button", *presses)
	}
}

// With a button outside the containers too, b lists that one alone
// while the container is shut, and both once it is open.
func TestBListsTheButtonsOutsideAShutContainer(t *testing.T) {
	msg := kioskMove("2.000000")
	msg.Blocks = append(msg.Blocks, blocks.ActionsBlock{BlockID: "report-acts", Elements: []blocks.ActionElement{
		{Kind: "button", Label: "Mute this report", ActionID: "mute"}}})
	a, _ := blockButtonApp(t, msg)
	screen(a)
	pressKey(t, a, keyPress('z'))
	if s := screen(a); strings.Contains(s, "Approve the move") || !strings.Contains(s, "b to respond") {
		t.Fatalf("shut, the message still draws the button outside and the hint:\n%s", s)
	}
	pressKey(t, a, keyPress('b'))
	if !dialogShows(a, "[1] Mute this report") || dialogShows(a, "Approve the move") {
		t.Fatalf("b lists the button outside the shut container alone:\n%s", a.confirmPrompt.View())
	}
	pressKey(t, a, keyCode(tea.KeyEscape))
	pressKey(t, a, keyPress('z'))
	pressKey(t, a, keyPress('b'))
	if !dialogShows(a, "signs it off") || !dialogShows(a, "Mute this report") {
		t.Fatalf("open, b asks which card, the container's and the one outside:\n%s", a.confirmPrompt.View())
	}
}

// The thread pane keeps its own folds: b on a reply reads them, not the
// messages pane's.
func TestBSkipsButtonsInAShutContainerInTheThread(t *testing.T) {
	a, _ := blockButtonApp(t, messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"})
	a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"}, []messages.MessageItem{kioskMove("1.001")}, "C1", "1.0")
	a.threadVisible = true
	a.focusedPanel = PanelThread
	screen(a)
	pressKey(t, a, keyPress('z'))
	pressKey(t, a, keyPress('b'))
	if a.confirmPrompt.IsVisible() {
		t.Fatalf("b must open no dialog for a button inside a container shut in the thread:\n%s", a.confirmPrompt.View())
	}
	pressKey(t, a, keyPress('z'))
	pressKey(t, a, keyPress('b'))
	if !dialogShows(a, "[1] Approve the move") {
		t.Fatalf("z then b lists the container's button:\n%s", a.confirmPrompt.View())
	}
}

// With a container for each stage, b asks which one by the container's
// title, and the choice presses that container's button.
func TestBAsksWhichContainerByItsTitle(t *testing.T) {
	msg := messages.MessageItem{TS: "2.000000", UserID: "UBOT", UserName: "Harbor CI", BotID: "B01", Text: "Deploy v4", Blocks: blockkittest.FromJSON(`[
		{"type":"section","text":{"type":"mrkdwn","text":"Deploy v4 to production?"}},
		{"type":"container","title":{"type":"plain_text","text":"Staging"},"child_blocks":[
			{"type":"actions","block_id":"staging-acts","elements":[{"type":"button","action_id":"approve","text":{"type":"plain_text","text":"Approve"}}]}]},
		{"type":"container","title":{"type":"plain_text","text":"Production"},"child_blocks":[
			{"type":"actions","block_id":"production-acts","elements":[{"type":"button","action_id":"approve","text":{"type":"plain_text","text":"Approve"}}]}]}]`)}
	a, presses := blockButtonApp(t, msg)
	pressKey(t, a, keyPress('b'))
	if !dialogShows(a, "[1] Staging") || !dialogShows(a, "[2] Production") || dialogShows(a, "Deploy v4 to production?") {
		t.Fatalf("the dialog must name each container by its title:\n%s", a.confirmPrompt.View())
	}
	pressKey(t, a, keyPress('2'))
	pressKey(t, a, keyPress('1'))
	if len(*presses) != 1 || (*presses)[0].blockID != "production-acts" {
		t.Errorf("presses = %+v, want Production's Approve", *presses)
	}
}
