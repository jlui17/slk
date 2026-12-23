package ui

import (
	"errors"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/bubbles/channelpicker"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// savedEdit is an App whose box held "draft" when he began an edit of
// his message 1.0, changed it to text and pressed Enter: the save is on
// its way to Slack.
func savedEdit(t *testing.T, text string) *App {
	t.Helper()
	app := NewApp()
	app.activeChannelID = "C1"
	app.SetCurrentUserID("U_ME")
	app.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "my msg"}})
	app.focusedPanel = PanelMessages
	app.compose.SetValue("draft")
	app.beginEditOfSelected()
	if !app.editing.active {
		t.Fatal("the edit did not open")
	}
	app.compose.SetValue(text)
	app.Update(EditMessageMsg{ChannelID: "C1", TS: "1.0", NewText: text})
	return app
}

func TestEditSlackRefuses_StaysOpenWithHisTextAndSaysWhy(t *testing.T) {
	app := savedEdit(t, "my msg, changed")
	_, cmd := app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0", Err: errors.New("edit_window_closed")})
	if !app.editing.Matches("C1", "1.0") || app.compose.Value() != "my msg, changed" {
		t.Errorf("after Slack refused the save the edit is open: %v, and the box holds %q; want it open with %q", app.editing.active, app.compose.Value(), "my msg, changed")
	}
	if app.editing.StashedDraft() != "draft" {
		t.Errorf("the draft put aside is %q, want %q kept for when the edit ends", app.editing.StashedDraft(), "draft")
	}
	if app.mode != ModeInsert {
		t.Errorf("mode = %v, want insert: his next key goes into the edit", app.mode)
	}
	if cmd == nil {
		t.Fatal("no toast says the save failed")
	}
	if failed, ok := cmd().(statusbar.EditFailedMsg); !ok || failed.Reason != "edit_window_closed" {
		t.Errorf("the answer shows %#v, want the failure's toast with Slack's reason", cmd())
	}
}

func TestEditTypedOnAfterEnter_StaysOpenWhenSlackTookTheSave(t *testing.T) {
	app := savedEdit(t, "my msg, changed")
	app.compose.SetValue("my msg, changed again")
	app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0"})
	if !app.editing.Matches("C1", "1.0") || app.compose.Value() != "my msg, changed again" {
		t.Errorf("after the answer the edit is open: %v, and the box holds %q; want it open with what he typed after Enter", app.editing.active, app.compose.Value())
	}
}

func TestEditSlackTook_ClosesAndPutsTheDraftBack(t *testing.T) {
	app := savedEdit(t, "my msg, changed")
	app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0"})
	if app.editing.active || app.compose.Value() != "draft" {
		t.Errorf("after Slack took the save the edit is open: %v, and the box holds %q; want it closed with the draft back", app.editing.active, app.compose.Value())
	}
}

// Two saves of one edit, the second refused and its answer heard first:
// the first save's answer comes with no other on its way and the box as
// the last save left it, and the edit stays open, since Slack refused
// that text. Enter saves again, and that save's answer closes it.
func TestEditSavedTwice_SecondRefusedAndHeardFirst_StaysOpen(t *testing.T) {
	app := savedEdit(t, "my msg, changed")
	app.compose.SetValue("my msg, changed twice")
	app.Update(EditMessageMsg{ChannelID: "C1", TS: "1.0", NewText: "my msg, changed twice"})
	app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0", Err: errors.New("edit_window_closed")})
	app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0"})
	if !app.editing.Matches("C1", "1.0") || app.compose.Value() != "my msg, changed twice" {
		t.Fatalf("after the first save's answer the edit is open: %v, and the box holds %q; want it open with the text Slack refused", app.editing.active, app.compose.Value())
	}
	app.Update(EditMessageMsg{ChannelID: "C1", TS: "1.0", NewText: "my msg, changed twice"})
	app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0"})
	if app.editing.active {
		t.Errorf("after he pressed Enter again and Slack took the save the edit is still open")
	}
}

// editSaveOf is the save of an edit among what a key answered, and
// whether there was one.
func editSaveOf(cmd tea.Cmd) (EditMessageMsg, bool) {
	for _, msg := range drainCmds(cmd) {
		if save, ok := msg.(EditMessageMsg); ok {
			return save, true
		}
	}
	return EditMessageMsg{}, false
}

// Enter in an edit box that holds the text it opened with sends nothing
// to Slack and closes the edit as a save does, with the draft put aside
// back in the box: as in the Slack app, and as the page's edit box
// does. slk saved the text it had read from the message and written
// again, which Slack marked as an edit and which could change it.
func TestEditLeftAsOpened_EnterSendsNothingAndCloses(t *testing.T) {
	channel := func(t *testing.T) *App {
		app := NewApp()
		app.activeChannelID = "C1"
		app.SetCurrentUserID("U_ME")
		app.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "my msg"}})
		app.focusedPanel = PanelMessages
		app.compose.SetValue("draft")
		return app
	}
	thread := func(t *testing.T) *App {
		app := NewApp()
		app.activeChannelID = "C1"
		app.SetCurrentUserID("U_ME")
		app.threadPanel.SetThread(messages.MessageItem{TS: "P1", UserID: "U_OTHER", Text: "parent"},
			[]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "my msg"}}, "C1", "P1")
		app.threadVisible = true
		app.focusedPanel = PanelThread
		app.threadCompose.SetValue("draft")
		return app
	}
	for name, c := range map[string]struct {
		app func(*testing.T) *App
		box func(*App) *compose.Model
	}{
		"channel": {channel, func(a *App) *compose.Model { return &a.compose }},
		"thread":  {thread, func(a *App) *compose.Model { return &a.threadCompose }},
	} {
		t.Run(name, func(t *testing.T) {
			app := c.app(t)
			app.beginEditOfSelected()
			box := c.box(app)
			if !app.editing.Matches("C1", "1.0") || box.Value() != "my msg" {
				t.Fatalf("the edit is open: %v, and its box holds %q; want it open with %q", app.editing.active, box.Value(), "my msg")
			}
			if save, sent := editSaveOf(pressEnter(app)); sent {
				t.Errorf("Enter in the edit as it opened saves %q to Slack, want nothing sent", save.NewText)
			}
			if app.editing.active || box.Value() != "draft" || app.mode != ModeNormal {
				t.Errorf("after Enter the edit is open: %v, the box holds %q and the mode is %v; want it closed with the draft back, in normal mode as after a taken save", app.editing.active, box.Value(), app.mode)
			}

			// Changed and changed back, the box holds what it opened
			// with.
			app = c.app(t)
			app.beginEditOfSelected()
			box = c.box(app)
			box.SetValue("my msg, changed")
			box.SetValue("my msg")
			if save, sent := editSaveOf(pressEnter(app)); sent || app.editing.active {
				t.Errorf("Enter in the edit changed back to what it opened with: saved %q (%v), open %v; want nothing sent and the edit closed", save.NewText, sent, app.editing.active)
			}

			// A changed edit is saved, and stays open until Slack
			// answers.
			app = c.app(t)
			app.beginEditOfSelected()
			box = c.box(app)
			box.SetValue("my msg, changed")
			save, sent := editSaveOf(pressEnter(app))
			if !sent || save.TS != "1.0" || save.NewText != "my msg, changed" || !app.editing.active {
				t.Errorf("Enter in a changed edit: saved %+v (%v), open %v; want the changed text saved and the edit open", save, sent, app.editing.active)
			}
		})
	}
}

// An edit that has sent a save is no longer as it opened: Slack may
// hold the saved text, so Enter in the box put back to the text it
// opened with saves that text. It sent nothing, and the message kept
// the text of the save before.
func TestEditSavedThenPutBack_EnterSavesTheOpeningText(t *testing.T) {
	// begun is an edit of "my msg" changed and saved; the save's
	// message has reached slk, and Slack has not answered.
	begun := func(t *testing.T) *App {
		t.Helper()
		app := NewApp()
		app.activeChannelID = "C1"
		app.SetCurrentUserID("U_ME")
		app.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "my msg"}})
		app.focusedPanel = PanelMessages
		app.compose.SetValue("draft")
		app.beginEditOfSelected()
		app.compose.SetValue("my msg, changed")
		save, sent := editSaveOf(pressEnter(app))
		if !sent {
			t.Fatal("the changed edit sent nothing")
		}
		app.Update(save)
		return app
	}
	for name, then := range map[string]func(*App){
		"before Slack answers": func(*App) {},
		"after Slack took the save, he having typed on": func(app *App) {
			app.compose.SetValue("my msg, changed again")
			app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0"})
		},
		"after Slack answered with an error": func(app *App) {
			app.Update(MessageEditedMsg{ChannelID: "C1", TS: "1.0", Err: errors.New("context deadline exceeded")})
		},
	} {
		t.Run(name, func(t *testing.T) {
			app := begun(t)
			then(app)
			if !app.editing.active {
				t.Fatal("the edit closed")
			}
			app.compose.SetValue("my msg")
			save, sent := editSaveOf(pressEnter(app))
			if !sent || save.NewText != "my msg" || !app.editing.active {
				t.Errorf("Enter in the box put back to %q: saved %q (%v), open %v; want that text saved, since Slack may hold %q", "my msg", save.NewText, sent, app.editing.active, "my msg, changed")
			}
		})
	}

	// Enter on a text of only spaces sends no save, so the edit put
	// back after it is still as it opened.
	app := NewApp()
	app.activeChannelID = "C1"
	app.SetCurrentUserID("U_ME")
	app.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "my msg"}})
	app.focusedPanel = PanelMessages
	app.beginEditOfSelected()
	app.compose.SetValue("  ")
	pressEnter(app)
	app.compose.SetValue("my msg")
	if save, sent := editSaveOf(pressEnter(app)); sent || app.editing.active {
		t.Errorf("after Enter on spaces, Enter in the box put back: saved %q (%v), open %v; want nothing sent and the edit closed", save.NewText, sent, app.editing.active)
	}
}

// A name taken from the picker since the box opened is a change, also
// where it leaves the text the box opened with: his message holds
// "@Nadia can you look" as plain text, and the name picked makes it a
// mention. Typed and not picked, the same text is the box as it
// opened, and Enter sends nothing.
func TestEditNamePickedSinceItOpened_EnterSaves(t *testing.T) {
	opened := func(t *testing.T) *App {
		t.Helper()
		app, _, _ := ownPageApp(t, nil)
		app.threadPanel.SetThread(
			messages.MessageItem{TS: "1.0", UserID: "U9", UserName: "Nadia", Text: "the receipt total is wrong"},
			[]messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "@Nadia can you look"}}, "C1", "1.0")
		app.threadPanel.SelectByTS("2.0")
		app.focusedPanel = PanelThread
		pressKey(t, app, keyPress('E'))
		if !app.editing.Matches("C1", "2.0") || app.threadCompose.Value() != "@Nadia can you look" {
			t.Fatalf("the edit is open: %v, and its box holds %q", app.editing.active, app.threadCompose.Value())
		}
		// He takes the name and the space after it out.
		app.threadCompose.SetValue("can you look")
		app.threadCompose.MoveCursorToStart()
		return app
	}

	app := opened(t)
	for _, r := range "@Na" {
		pressKey(t, app, keyPress(r))
	}
	if !app.threadCompose.IsMentionActive() {
		t.Fatal("typing @Na opened no picker")
	}
	pressKey(t, app, keyCode(tea.KeyEnter)) // takes Nadia from the picker
	if got := app.threadCompose.Value(); got != "@Nadia can you look" {
		t.Fatalf("after the pick the box holds %q, want the text it opened with", got)
	}
	save, sent := editSaveOf(pressEnter(app))
	if !sent || save.NewText != "<@U7> can you look" {
		t.Errorf("Enter after a name was picked: saved %q (%v), want the mention saved", save.NewText, sent)
	}

	app = opened(t)
	for _, r := range "@Nadia " {
		pressKey(t, app, keyPress(r))
	}
	if app.threadCompose.IsMentionActive() {
		pressKey(t, app, keyCode(tea.KeyEscape)) // the picker, not the edit
	}
	if got := app.threadCompose.Value(); got != "@Nadia can you look" || !app.editing.active {
		t.Fatalf("after the name was typed the box holds %q and the edit is open: %v", got, app.editing.active)
	}
	if save, sent := editSaveOf(pressEnter(app)); sent || app.editing.active {
		t.Errorf("Enter after the name was typed back, nothing picked: saved %q (%v), open %v; want nothing sent and the edit closed", save.NewText, sent, app.editing.active)
	}

	// A channel taken from the channel picker is a change too: his
	// message holds "#general" as plain text.
	app = NewApp()
	app.activeChannelID = "C1"
	app.SetCurrentUserID("U_ME")
	app.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "see #general please"}})
	app.focusedPanel = PanelMessages
	app.compose.SetChannels([]channelpicker.Channel{{ID: "C9", Name: "general", Type: "channel"}})
	pressKey(t, app, keyPress('E'))
	if !app.editing.Matches("C1", "1.0") || app.compose.Value() != "see #general please" {
		t.Fatalf("the edit is open: %v, and its box holds %q", app.editing.active, app.compose.Value())
	}
	// He takes the channel and the space after it out.
	app.compose.SetValue("see please")
	app.compose.MoveCursorToStart()
	for range "see " {
		pressKey(t, app, keyCode(tea.KeyRight))
	}
	for _, r := range "#gen" {
		pressKey(t, app, keyPress(r))
	}
	if !app.compose.IsChannelActive() {
		t.Fatalf("typing #gen opened no picker; the box holds %q", app.compose.Value())
	}
	pressKey(t, app, keyCode(tea.KeyEnter)) // takes general from the picker
	if got := app.compose.Value(); got != "see #general please" {
		t.Fatalf("after the pick the box holds %q, want the text it opened with", got)
	}
	save, sent = editSaveOf(pressEnter(app))
	if !sent || save.NewText != "see <#C9|general> please" {
		t.Errorf("Enter after a channel was picked: saved %q (%v), want the channel saved", save.NewText, sent)
	}
}
