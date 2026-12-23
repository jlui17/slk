package ui

import (
	"errors"
	"testing"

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
