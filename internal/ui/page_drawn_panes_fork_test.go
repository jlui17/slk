package ui

import (
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// stackPanes sizes app as slk gui sizes its App, 160x48, with a sidebar
// of 40: that layout has no room for the conversation beside the open
// thread, stacks them, and draws only the one slk's focus is on (front).
func stackPanes(t *testing.T, app *App, front Panel) {
	t.Helper()
	app.sidebar.SetWidth(40)
	app.Update(tea.WindowSizeMsg{Width: 160, Height: 48})
	app.focusedPanel = front
	var scratch panelLayout
	f := app.frameInto(&scratch)
	if c, th := f.MsgWidth > 0, f.ThreadWidth > 0; c == th || th != (front == PanelThread) {
		t.Fatalf("slk's layout draws channel %v, thread %v with the focus on %v; the tests need only the focused one drawn", c, th, front)
	}
}

// stackedGUIApp is guiLookApp, slk gui's App, whose layout nobody looks
// at, with that layout stacking the panes (stackPanes). The page shows
// both columns whatever that layout does.
func stackedGUIApp(t *testing.T, front Panel) (*App, *[]string) {
	t.Helper()
	app, calls := guiLookApp(t)
	stackPanes(t, app, front)
	return app, calls
}

// pageStepAnswers hands msg, a page's action, to slk as its listener
// does, through App.Update, and returns what its commands answer, causes
// kept. The listener the step starts again waits for the page's next
// action or for a page to join: one joins here, so it answers at once,
// and its answer is left out.
func pageStepAnswers(t *testing.T, app *App, msg tea.Msg) []tea.Msg {
	t.Helper()
	select {
	case app.threadPage.joinedCh() <- struct{}{}:
	default:
	}
	_, cmd := app.Update(msg)
	var out []tea.Msg
	for _, m := range drainCaused(cmd) {
		if _, listener := pageCausedInner(m).(threadPageReaderMsg); !listener {
			out = append(out, m)
		}
	}
	return out
}

// pageStepToEnd is pageStepAnswers with the answers run to the end.
func pageStepToEnd(t *testing.T, app *App, msg tea.Msg) {
	t.Helper()
	for _, m := range pageStepAnswers(t, app, msg) {
		_, next := app.Update(m)
		feed(t, app, next, 0)
	}
}

// looksAt is the page's report that someone is looking at seen, through
// App.Update as slk's loop hands it on; with no seen the look ends.
func looksAt(t *testing.T, app *App, seen ...string) {
	t.Helper()
	pageStepToEnd(t, app, pageActionMsg(app, look("p1", seen...)))
}

// In slk gui the layout of its own terminal hides no pane: an arrival in
// the column that layout stacks behind is staged as one in a drawn pane
// is, and marked read while someone looks at a page that shows it.
func TestSlkGUIMarksAnArrivalInThePaneItsLayoutStacksBehind(t *testing.T) {
	t.Run("the conversation, slk's focus on the thread", func(t *testing.T) {
		app, calls := stackedGUIApp(t, PanelThread)
		looksAt(t, app, "C1/", "C1/1.0")
		arriveSeen(t, app, "5.0", false)
		wantMarks(t, calls, "ch:C1/5.0")
	})
	t.Run("the thread, slk's focus on the conversation", func(t *testing.T) {
		app, calls := stackedGUIApp(t, PanelMessages)
		looksAt(t, app, "C1/", "C1/1.0")
		arriveSeen(t, app, "5.0", true)
		wantMarks(t, calls, "th:C1/1.0/5.0")
	})
}

// A page that shows one column alone (its narrow layout) names only that
// one in its look. What arrives there is marked. What arrives in the
// other column keeps its staged mark, whichever pane slk's focus is on,
// until a look names that column at its newest message.
func TestAPageShowingOneColumnMarksOnlyThatColumn(t *testing.T) {
	t.Run("the thread's column, slk's focus on the conversation", func(t *testing.T) {
		app, calls := stackedGUIApp(t, PanelMessages)
		looksAt(t, app, "C1/1.0")
		arriveSeen(t, app, "5.0", false)
		arriveSeen(t, app, "6.0", true)
		wantMarks(t, calls, "th:C1/1.0/6.0")
		if app.pendingChannelMark.ts != "5.0" {
			t.Fatalf("staged for the conversation %+v, want its arrival kept", app.pendingChannelMark)
		}
		looksAt(t, app, "C1/", "C1/1.0")
		wantMarks(t, calls, "th:C1/1.0/6.0", "ch:C1/5.0")
	})
	t.Run("the conversation's column, slk's focus on the thread", func(t *testing.T) {
		app, calls := stackedGUIApp(t, PanelThread)
		looksAt(t, app, "C1/")
		arriveSeen(t, app, "5.0", true)
		arriveSeen(t, app, "6.0", false)
		wantMarks(t, calls, "ch:C1/6.0")
		if app.pendingThreadMark.ts != "5.0" {
			t.Fatalf("staged for the thread %+v, want its reply kept", app.pendingThreadMark)
		}
		looksAt(t, app, "C1/", "C1/1.0")
		wantMarks(t, calls, "ch:C1/6.0", "th:C1/1.0/5.0")
	})
}

// A look report stages nothing and is no entry: the page cannot mark
// what slk did not stage. A message or a reply he marked unread stays
// unread when his look ends and begins again (he scrolls up and back,
// goes to another app and returns), in the column slk's layout stacks
// behind as in the one it draws.
func TestALookThatEndsAndBeginsAgainMarksNothing(t *testing.T) {
	for _, front := range []Panel{PanelThread, PanelMessages} {
		for _, unread := range []struct{ name, thread, ts string }{
			{"a message of the conversation", "", "3.0"},
			{"a reply of the thread", "1.0", "2.0"},
		} {
			app, calls := stackedGUIApp(t, front)
			app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
				MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
					return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n}
				},
			}))
			looksAt(t, app, "C1/", "C1/1.0")
			for _, m := range pageStepAnswers(t, app, pageActionMsg(app, markUnreadOf(unread.thread, unread.ts))) {
				_, next := app.Update(m)
				runUnread(app, next) // not the timer that clears the toast
			}
			line := app.messagepane.LastReadTS()
			if unread.thread != "" {
				line = app.threadPanel.LastReadTS()
			}
			if line == "" || line >= unread.ts {
				t.Fatalf("%s: slk's unread line is at %q after the mark unread, want it ahead of %s", unread.name, line, unread.ts)
			}
			looksAt(t, app)
			looksAt(t, app, "C1/", "C1/1.0")
			if len(*calls) != 0 {
				t.Errorf("%s, slk's focus on %v: marks %v went out after his look began again; want none", unread.name, front, *calls)
			}
		}
	}
}

// A conversation slk gui restored at its start, unread and never asked
// for, is not marked by the first look at the page, whichever pane slk's
// focus is on. (A restored thread is another matter: its fetch stages
// its mark and the first look sends it,
// TestGUI_ASavedPlacesThreadWaitsForAPageLook.)
func TestAFirstLookMarksNothingSlkDidNotStage(t *testing.T) {
	for _, front := range []Panel{PanelThread, PanelMessages} {
		app, calls := stackedGUIApp(t, front)
		app.readStateReader = func() map[string]core.ReadState {
			return map[string]core.ReadState{"C1": {HasUnread: true, LastReadTS: "1.0"}}
		}
		looksAt(t, app, "C1/", "C1/1.0")
		if len(*calls) != 0 || app.pendingChannelMark.ts != "" || app.pendingThreadMark.ts != "" {
			t.Errorf("slk's focus on %v: marks %v, staged %+v and %+v after the first look; want nothing", front, *calls, app.pendingChannelMark, app.pendingThreadMark)
		}
	}
}

// In slk gui, slk's focus moving between the conversation and the open
// thread is no return: both were on the page all along. A view drawn in
// the conversation's place still hides it, as in a terminal.
func TestSlkGUIsLayoutHidesNoPaneButAViewDoes(t *testing.T) {
	t.Run("the focus moves from the thread to the conversation", func(t *testing.T) {
		app, calls := stackedGUIApp(t, PanelThread)
		app.readStateReader = func() map[string]core.ReadState {
			return map[string]core.ReadState{"C1": {HasUnread: true, LastReadTS: "1.0"}}
		}
		_, cmd := app.Update(keyMod(tea.KeyTab, tea.ModShift))
		feed(t, app, cmd, 0)
		if app.focusedPanel != PanelMessages {
			t.Fatalf("slk's focus is on %v after shift+tab, want the conversation", app.focusedPanel)
		}
		looksAt(t, app, "C1/", "C1/1.0")
		if len(*calls) != 0 || app.pendingChannelMark.ts != "" {
			t.Errorf("marks %v, staged %+v; want nothing: the conversation was not left", *calls, app.pendingChannelMark)
		}
	})
	t.Run("the Activity view in the conversation's place", func(t *testing.T) {
		app, calls := stackedGUIApp(t, PanelThread)
		showView(app, "activity")
		arriveSeen(t, app, "5.0", false)
		if len(*calls) != 0 || app.pendingChannelMark.ts != "" {
			t.Errorf("marks %v, staged %+v under Activity; want nothing", *calls, app.pendingChannelMark)
		}
	})
}

// A slk in a terminal with a page also open keeps the terminal's rule:
// its layout decides what is staged. What arrives in the pane it stacks
// behind stages nothing, with a page looked at or without, so the
// terminal's tick has nothing to send that nobody at the terminal saw.
func TestATerminalSlkWithAPageKeepsItsLayoutsRule(t *testing.T) {
	terminal := func(t *testing.T, front Panel, focused bool) (*App, *[]string) {
		t.Helper()
		app, calls, _ := lookApp(t)
		stackPanes(t, app, front)
		if focused {
			app.inTmux = false
			app.Update(tea.FocusMsg{})
		}
		return app, calls
	}
	nothing := func(t *testing.T, app *App, calls *[]string) {
		t.Helper()
		if len(*calls) != 0 || app.pendingChannelMark.ts != "" || app.pendingThreadMark.ts != "" {
			t.Errorf("marks %v, staged %+v and %+v; want nothing", *calls, app.pendingChannelMark, app.pendingThreadMark)
		}
	}
	t.Run("the terminal's focus, no page looking: an arrival in the conversation behind", func(t *testing.T) {
		app, calls := terminal(t, PanelThread, true)
		arriveSeen(t, app, "5.0", false)
		nothing(t, app, calls)
	})
	t.Run("the terminal's focus and a page looked at: a reply in the thread behind", func(t *testing.T) {
		app, calls := terminal(t, PanelMessages, true)
		looksAt(t, app, "C1/", "C1/1.0")
		_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", ThreadTS: "1.0", UserID: "U2"}})
		feed(t, app, cmd, 0)
		nothing(t, app, calls)
	})
	t.Run("no focus and a page looked at: an arrival in the conversation behind", func(t *testing.T) {
		app, calls := terminal(t, PanelThread, false)
		looksAt(t, app, "C1/", "C1/1.0")
		arriveSeen(t, app, "5.0", false)
		nothing(t, app, calls)
	})
}
