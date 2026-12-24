package ui

import (
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
)

// A way back that ends no mark unread's hold stages nothing for what is
// held: Esc on a picture opened full screen, and a pane the layout
// brings back (the full-screen key, on and off; a thread opened over
// the conversation in the stacked layout, and closed). The conversation
// and the thread he marked unread stay unread and held; the hold's own
// endings mark as they do (TestComingBackToAConversationMarkedUnreadEndsTheHold).
// The hold's own guard does it (recordChannelMark, recordThreadMark):
// enterPanesDrawnAgain stages through them.
func TestAWayBackThatEndsNoHoldMarksNothingHeldUnread(t *testing.T) {
	for _, way := range []struct {
		name       string
		focus      Panel
		away, back func(a *App) tea.Cmd
	}{
		{"Esc on a picture opened full screen", PanelMessages,
			func(a *App) tea.Cmd { coveringViews[3].open(a); return nil },
			func(a *App) tea.Cmd { _, cmd := a.Update(keyCode(tea.KeyEscape)); return cmd }},
		{"full screen on the thread, and off", PanelThread,
			func(a *App) tea.Cmd { _, cmd := a.Update(keyPress('f')); return cmd },
			func(a *App) tea.Cmd { _, cmd := a.Update(keyPress('f')); return cmd }},
		{"full screen on the conversation, and off", PanelMessages,
			func(a *App) tea.Cmd { _, cmd := a.Update(keyPress('f')); return cmd },
			func(a *App) tea.Cmd { _, cmd := a.Update(keyPress('f')); return cmd }},
	} {
		t.Run(way.name, func(t *testing.T) {
			app, calls := heldConversation(t)
			markUnreadByKey(t, app, true)
			app.focusedPanel = way.focus
			feed(t, app, way.away(app), 0)
			app.View()
			if c, th := app.contentPanesDrawn(); c && th {
				t.Fatal("precondition: both panes are still drawn")
			}
			feed(t, app, way.back(app), 0)
			if c, th := app.contentPanesDrawn(); !c || !th {
				t.Fatalf("after the way back: the conversation drawn %v, the thread %v; want both", c, th)
			}
			wantMarks(t, calls)
			if !app.unreadHeld("C1", "") || !app.unreadHeld("C1", "1.0") {
				t.Errorf("the way back ended a hold: the conversation held %v, the thread %v", app.unreadHeld("C1", ""), app.unreadHeld("C1", "1.0"))
			}
		})
	}
	t.Run("a stacked thread opened over the held conversation, and closed", func(t *testing.T) {
		app, calls := heldConversation(t)
		app.CloseThread()
		app.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
		if !app.messagepane.SelectByTS("1.0") {
			t.Fatal("no message 1.0 in the pane")
		}
		_, cmd := app.Update(keyCode(tea.KeyEnter))
		feed(t, app, cmd, 0)
		app.View()
		if c, th := app.contentPanesDrawn(); c || !th {
			t.Fatalf("precondition: the conversation drawn %v, the thread %v; want the thread over the conversation", c, th)
		}
		_, cmd = app.Update(keyCode(tea.KeyEscape))
		feed(t, app, cmd, 0)
		if c, _ := app.contentPanesDrawn(); !c || app.threadVisible {
			t.Fatalf("after Esc: the conversation drawn %v, the thread open %v; want the conversation alone", c, app.threadVisible)
		}
		if slices.ContainsFunc(*calls, func(mark string) bool { return strings.HasPrefix(mark, "ch:") }) || !app.unreadHeld("C1", "") {
			t.Errorf("marks %v, the conversation held %v; want no mark of the conversation and the hold kept", *calls, app.unreadHeld("C1", ""))
		}
	})
}
