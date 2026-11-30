// internal/ui/app_threadzoom_test.go
//
// The `t` thread zoom: the thread stacks in front at any width (the
// layout upstream uses when both panes don't fit), the toggle's state
// transitions, and the focus cycle with the messages pane not drawn.
package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/workspace"
)

// zoomTestApp builds an App with a thread open, wide enough that the
// side-by-side layout clears both pane minimums (a narrower terminal
// stacks the panes instead).
func zoomTestApp(t *testing.T) *App {
	t.Helper()
	return newHarnessApp(t,
		withHarnessSize(200, 50),
		withApp(func(a *App) { a.threadVisible = true }),
	)
}

// zoomFrame recomputes the layout the way App.View does.
func zoomFrame(a *App) panelLayoutFrame {
	return a.computeFrame()
}

func TestZoomLayoutThreadSpansMessagesArea(t *testing.T) {
	a := zoomTestApp(t)
	side := zoomFrame(a)
	msgArea := side.MsgWidth + side.MsgBorder + side.ThreadWidth + side.ThreadBorder

	a.threadFullscreen = true
	zoom := zoomFrame(a)

	if got := zoom.ThreadWidth + zoom.ThreadBorder; got != msgArea {
		t.Errorf("zoomed thread extent = %d, want the whole messages area %d", got, msgArea)
	}
	if side.MsgWidth == 0 {
		t.Fatal("precondition: the panes should sit side by side unzoomed")
	}
	if zoom.MsgWidth != 0 {
		t.Errorf("MsgWidth while zoomed = %d, want 0: the covered pane is not drawn", zoom.MsgWidth)
	}
}

func TestZoomLayoutCollapsesMessagesBand(t *testing.T) {
	a := zoomTestApp(t)
	side := zoomFrame(a)
	msgArea := side.MsgWidth + side.MsgBorder + side.ThreadWidth + side.ThreadBorder
	sidebarEnd := a.layout.SidebarEnd()

	a.threadFullscreen = true
	_ = zoomFrame(a)

	if a.layout.MsgEnd() != sidebarEnd {
		t.Errorf("MsgEnd = %d while zoomed, want it collapsed onto SidebarEnd %d", a.layout.MsgEnd(), sidebarEnd)
	}
	if want := sidebarEnd + msgArea; a.layout.ThreadEnd() != want {
		t.Errorf("ThreadEnd = %d, want %d", a.layout.ThreadEnd(), want)
	}
}

func TestZoomPanelAtRoutesMessagesColumnsToThread(t *testing.T) {
	a := zoomTestApp(t)
	_ = zoomFrame(a)
	x := a.layout.SidebarEnd() + 5
	if panel, _, _, _ := a.panelAt(x, 5); panel != PanelMessages {
		t.Fatalf("precondition: x=%d should be the messages pane unzoomed, got %v", x, panel)
	}

	a.threadFullscreen = true
	_ = zoomFrame(a)

	panel, px, py, ok := a.panelAt(x, 5)
	if !ok || panel != PanelThread {
		t.Fatalf("x=%d while zoomed: want thread/ok, got panel=%v ok=%v", x, panel, ok)
	}
	if want := x - a.layout.MsgEnd() - 1; px != want {
		t.Errorf("paneX = %d, want %d", px, want)
	}
	if py != 4 {
		t.Errorf("paneY = %d, want 4", py)
	}
}

func TestZoomKeyTogglesAndPullsFocusOffMessages(t *testing.T) {
	a := zoomTestApp(t)
	a.focusedPanel = PanelMessages
	z := tea.KeyPressMsg{Code: 't', Text: "t"}

	_ = handleNormalMode(a, z)
	if !a.threadFullscreen {
		t.Fatal("z with a thread open should zoom it")
	}
	if a.focusedPanel != PanelThread {
		t.Errorf("focusedPanel = %v after zooming, want PanelThread", a.focusedPanel)
	}

	_ = handleNormalMode(a, z)
	if a.threadFullscreen {
		t.Error("a second z should restore the side-by-side layout")
	}
}

func TestZoomKeyNoOpWithoutThread(t *testing.T) {
	a := zoomTestApp(t)
	a.threadVisible = false
	a.focusedPanel = PanelMessages

	_ = handleNormalMode(a, tea.KeyPressMsg{Code: 't', Text: "t"})

	if a.threadFullscreen {
		t.Error("z with no thread open should not zoom")
	}
	if a.focusedPanel != PanelMessages {
		t.Errorf("focusedPanel = %v, want it untouched", a.focusedPanel)
	}
}

func TestZoomResetsOnEveryCloseThreadPath(t *testing.T) {
	cases := []struct {
		name  string
		close func(*App)
	}{
		{"CloseThread", func(a *App) { a.CloseThread() }},
		{"ToggleThread", func(a *App) { a.ToggleThread() }},
		{"q", func(a *App) { _ = handleNormalMode(a, tea.KeyPressMsg{Code: 'q', Text: "q"}) }},
		{"esc", func(a *App) { _ = handleNormalMode(a, tea.KeyPressMsg{Code: tea.KeyEscape}) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			a := zoomTestApp(t)
			a.threadFullscreen = true
			a.focusedPanel = PanelThread

			tc.close(a)

			if a.threadVisible {
				t.Fatal("thread should be closed")
			}
			if a.threadFullscreen {
				t.Error("closing the thread must reset the zoom so a reopened thread starts unzoomed")
			}
		})
	}
}

func TestZoomFocusCycleSkipsMessages(t *testing.T) {
	a := zoomTestApp(t)
	a.threadFullscreen = true
	a.focusedPanel = PanelThread

	a.FocusNext()
	if a.focusedPanel != PanelSidebar {
		t.Fatalf("FocusNext from thread = %v, want PanelSidebar", a.focusedPanel)
	}
	a.FocusNext()
	if a.focusedPanel != PanelThread {
		t.Fatalf("FocusNext from sidebar = %v, want PanelThread (messages is not drawn)", a.focusedPanel)
	}
	a.FocusPrev()
	if a.focusedPanel != PanelSidebar {
		t.Fatalf("FocusPrev from thread = %v, want PanelSidebar", a.focusedPanel)
	}

	a.sidebarVisible = false
	a.focusedPanel = PanelThread
	a.FocusNext()
	if a.focusedPanel != PanelThread {
		t.Errorf("FocusNext with only the thread visible = %v, want PanelThread", a.focusedPanel)
	}
}

// zoomedFocusApp is a fully sized app with a zoomed thread and focus
// parked on the sidebar, the state Tab reaches while zoomed.
func zoomedFocusApp(t *testing.T) *App {
	t.Helper()
	a := newHarnessApp(t,
		withHarnessSize(200, 50),
		withApp(func(a *App) {
			a.threadVisible = true
			a.threadFullscreen = true
			a.focusedPanel = PanelThread
		}),
	)
	a.FocusNext()
	if a.focusedPanel != PanelSidebar {
		t.Fatalf("precondition: Tab while zoomed should land on the sidebar, got %v", a.focusedPanel)
	}
	return a
}

func TestZoomInsertTypesIntoTheThreadCompose(t *testing.T) {
	a := zoomedFocusApp(t)

	_ = handleNormalMode(a, tea.KeyPressMsg{Code: 'i', Text: "i"})
	for _, r := range "hello" {
		_ = dispatchModeKey(a, tea.KeyPressMsg{Code: r, Text: string(r)})
	}

	if a.focusedPanel != PanelThread {
		t.Errorf("focusedPanel = %v after i, want PanelThread: the channel compose is not on screen", a.focusedPanel)
	}
	if got := a.threadCompose.Value(); got != "hello" {
		t.Errorf("threadCompose = %q, want %q", got, "hello")
	}
	if got := a.compose.Value(); got != "" {
		t.Errorf("channel compose = %q, want empty: typing must not reach the covered pane", got)
	}
}

func TestZoomEscapeLeavesFocusOnTheThread(t *testing.T) {
	a := zoomedFocusApp(t)

	_ = handleNormalMode(a, tea.KeyPressMsg{Code: 'i', Text: "i"})
	_ = dispatchModeKey(a, tea.KeyPressMsg{Code: tea.KeyEscape})

	if a.mode != ModeNormal {
		t.Fatalf("mode = %v after esc, want ModeNormal", a.mode)
	}
	if a.focusedPanel != PanelThread {
		t.Errorf("focusedPanel = %v, want PanelThread: j/k must not drive a covered pane", a.focusedPanel)
	}
}

// The remaining focus paths are normalized after every Update, so each
// case sends its keys through Update and then checks where focus landed.
func TestZoomViewKeepsFocusOffTheCoveredPane(t *testing.T) {
	cases := []struct {
		name string
		act  func(*App)
	}{
		{"hide the focused sidebar", func(a *App) {
			_, _ = a.Update(tea.KeyPressMsg{Code: 'b', Mod: tea.ModCtrl})
		}},
		{"split a window", func(a *App) {
			_, _ = a.Update(tea.KeyPressMsg{Code: 'w', Mod: tea.ModCtrl})
			_, _ = a.Update(tea.KeyPressMsg{Code: 'v', Text: "v"})
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			a := zoomedFocusApp(t)

			tc.act(a)
			_ = a.View()

			if !a.threadFullscreen {
				t.Fatal("precondition: the zoom should still be on")
			}
			if a.focusedPanel == PanelMessages {
				t.Error("focus landed on the messages pane, which the zoomed thread covers")
			}
		})
	}
}

func TestZoomLiftsOnThreadsViewActivation(t *testing.T) {
	a := zoomedFocusApp(t)

	_, _ = a.Update(ThreadsViewActivatedMsg{})

	if a.threadFullscreen {
		t.Error("activating the threads view must lift the zoom; its list renders in the covered region")
	}
	if a.view != ViewThreads {
		t.Errorf("view = %v, want ViewThreads", a.view)
	}
}

// The rail stays drawn while the thread is zoomed, so the rail keys
// work as they do unzoomed: h from the sidebar enters the rail (Tab
// never does), Tab leaves it into the sidebar, and shift+Tab wraps to
// the right-most pane, the zoomed thread.
func TestZoomedThreadRailFocus(t *testing.T) {
	a := zoomedFocusApp(t)
	a.SetWorkspaces([]workspace.WorkspaceItem{{ID: "T1", Name: "Acme", Initials: "AC"}, {ID: "T2", Name: "Beta", Initials: "BE"}})

	a.FocusLeft()
	if a.focusedPanel != PanelWorkspace {
		t.Fatalf("h from the sidebar: focus %v, want the rail", a.focusedPanel)
	}
	a.FocusNext()
	if a.focusedPanel != PanelSidebar {
		t.Errorf("Tab from the rail: focus %v, want the sidebar", a.focusedPanel)
	}
	a.FocusLeft()
	a.FocusPrev()
	if a.focusedPanel != PanelThread {
		t.Errorf("shift+Tab from the rail: focus %v, want the zoomed thread", a.focusedPanel)
	}
}

// The Drafts list renders in the region a zoomed thread covers, so
// opening it from its sidebar row lifts the zoom, as the Threads row
// does, and the list it opens has focus.
func TestZoomLiftsOnDraftsViewActivation(t *testing.T) {
	a := zoomedFocusApp(t)
	a.SetDraftService(core.NewDraftService(core.DraftServiceFuncs{}))

	a.Update(DraftsViewActivatedMsg{})

	if a.threadFullscreen || a.view != ViewDrafts || a.focusedPanel != PanelMessages {
		t.Errorf("zoomed %v, view %v, focus %v; want the zoom lifted and the Drafts list focused", a.threadFullscreen, a.view, a.focusedPanel)
	}
}

// The Activity feed renders in the region a zoomed thread covers, so
// opening it from its sidebar row or its key lifts the zoom, as the
// Threads and Drafts views do, and the feed it opens has focus.
func TestZoomLiftsOnActivityViewActivation(t *testing.T) {
	a := zoomedFocusApp(t)

	a.Update(ActivityViewActivatedMsg{})

	if a.threadFullscreen || a.view != ViewActivity || a.focusedPanel != PanelMessages {
		t.Errorf("zoomed %v, view %v, focus %v; want the zoom lifted and the Activity feed focused", a.threadFullscreen, a.view, a.focusedPanel)
	}
}

// In ViewThreads the region the zoom covers holds the threads LIST,
// not a channel pane. Pinning that needs both halves in one test: what
// occupies the region unzoomed, and that the zoomed thread then takes
// exactly that space.
func TestZoomInThreadsViewCoversTheThreadsList(t *testing.T) {
	a := NewApp()
	_, _ = a.Update(tea.WindowSizeMsg{Width: 200, Height: 50})
	a.view = ViewThreads
	a.threadVisible = true

	side := zoomFrame(a)
	msgArea := side.MsgWidth + side.MsgBorder + side.ThreadWidth + side.ThreadBorder
	list := ansi.Strip(a.renderWindowsRegion(side, 0, false))
	if !strings.Contains(list, "no threads") {
		t.Fatalf("precondition: the threads list should own the region unzoomed:\n%s", list)
	}
	if strings.Contains(list, "(no channel)") {
		t.Fatal("precondition: that is the channel pane, not the threads list")
	}

	a.threadFullscreen = true
	frame := zoomFrame(a)

	if frame.MsgWidth != 0 {
		t.Errorf("the threads list must be covered while zoomed, got MsgWidth %d", frame.MsgWidth)
	}
	row, _, _ := strings.Cut(a.renderThreadRegion(frame, 0), "\n")
	if got := lipgloss.Width(row); got != msgArea {
		t.Errorf("zoomed thread width = %d, want the region the list had, %d", got, msgArea)
	}
}

// Window splits keep their geometry across a zoom toggle: windowBounds
// is always the channel-in-front layout.
func TestZoomLeavesWindowBoundsUntouched(t *testing.T) {
	a := newWideTestApp(t)
	a.threadVisible = true
	before := a.windowBounds()

	a.threadFullscreen = true
	zoomed := a.windowBounds()
	a.threadFullscreen = false
	after := a.windowBounds()

	if zoomed != before {
		t.Errorf("window bounds moved under the zoom: %+v, want %+v", zoomed, before)
	}
	if after != before {
		t.Errorf("window bounds after unzoom = %+v, want %+v", after, before)
	}
}

func TestZoomSuppressesMessagesRegionAndWidensThread(t *testing.T) {
	a := NewApp()
	_, _ = a.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
	a.threadVisible = true
	side := zoomFrame(a)
	msgArea := side.MsgWidth + side.MsgBorder + side.ThreadWidth + side.ThreadBorder

	a.threadFullscreen = true
	frame := zoomFrame(a)

	if frame.MsgWidth != 0 {
		t.Errorf("messages region must not be drawn while zoomed, got MsgWidth %d", frame.MsgWidth)
	}
	threadRegion := a.renderThreadRegion(frame, 0)
	row, _, _ := strings.Cut(threadRegion, "\n")
	if got := lipgloss.Width(row); got != msgArea {
		t.Errorf("zoomed thread region width = %d, want the whole messages area %d", got, msgArea)
	}
}

func TestZoomDropsSixelPlacements(t *testing.T) {
	a := NewApp()
	_, _ = a.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
	a.threadVisible = true
	a.threadFullscreen = true

	// The thread pane is halfblock-only for images, so the hidden
	// windows' sixels must not stay painted over it.
	if got := a.collectSixelPlacements(zoomFrame(a)); len(got) != 0 {
		t.Errorf("collectSixelPlacements while zoomed = %d placements, want 0", len(got))
	}
}
