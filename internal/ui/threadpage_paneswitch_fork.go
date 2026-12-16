package ui

import (
	"charm.land/bubbles/v2/key"
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
)

// The switch between slk's terminal and its page: alt+w in slk fills
// herdr's tab with the page (opening it first when it is not open), and
// alt+w on the page, or its Terminal button, fills the tab with slk's
// terminal. Each side asks for the other one by name, never "toggle".
// Both panes stay open and slk keeps running in its own: herdr's zoom
// only hides the other pane, and `w` shows the two side by side again.

// paneSwitchKey is alt+w in every mode of slk's: the switch changes what
// herdr shows and nothing of slk's, so typing, a prompt or a picker
// open in the terminal is where it was when the terminal comes back.
var paneSwitchKey = key.NewBinding(key.WithKeys("alt+w"), key.WithHelp("alt+w", "show the web page full size in herdr's tab"))

// paneSwitchKeyHook is handleKey's hook, ahead of every mode's keys.
func (a *App) paneSwitchKeyHook(msg tea.KeyMsg) (tea.Cmd, bool) {
	if !key.Matches(msg, paneSwitchKey) {
		return nil, false
	}
	return a.showPageFull(), true
}

// showPageFull is alt+w in slk: the page full size in the tab, with the
// cursor in it. Only in the tab on screen: herdr focuses the pane it
// zooms, and a key sent to a hidden slk (an agent driving it) must not
// move the user's view.
func (a *App) showPageFull() tea.Cmd {
	switch {
	case a.threadPage.pane.Zoom == nil:
		return toastCmd("The web page shows in a herdr pane: run slk inside herdr")
	case !a.PaneViewed():
		return toastCmd("slk's herdr tab is not on screen, so the web page was not shown")
	}
	return a.showThreadPage(true)
}

// zoomed ends a press of `w` or alt+w in the tab on screen, once paneID
// shows the page: alt+w (full) fills the tab with it, `w` shows the
// tab's panes side by side.
func (p ThreadPagePane) zoomed(paneID string, full bool) tea.Msg {
	opened := func() tea.Msg { return threadPageOpenedMsg{paneID: paneID} }
	if p.Zoom == nil {
		return opened()
	}
	if err := p.Zoom(paneID, full); err != nil {
		debuglog.Notify("thread page: zoom %v: %v", full, err)
		if full {
			return tea.BatchMsg{opened, toastCmd("herdr did not show the web page full size")}
		}
	}
	return opened()
}

// pagePaneShownMsg is herdr's answer to the page's show-pane: err is nil
// once slk's terminal fills the tab.
type pagePaneShownMsg struct {
	id  string // the action's
	err error
}

// pageShowPane is the page's alt+w and its Terminal button: slk's
// terminal full size in the tab, with the cursor in it. Not refused while
// the terminal is busy: it changes nothing of slk's, and what was typed
// or open there is waiting when the terminal shows.
func (a *App) pageShowPane(act gui.Action) (tea.Cmd, pageOutcome) {
	zoom := a.threadPage.pane.Zoom
	switch {
	case act.Args.(*gui.ShowPane).Pane != gui.PaneTerminal:
		return nil, refused("slk shows only its terminal from the page.")
	case zoom == nil:
		return nil, refused("There is no terminal pane to show: slk is not running inside herdr.")
	case !a.PaneViewed():
		return nil, refused("slk's tab in herdr is not on screen, so the terminal was not shown.")
	}
	id := act.ID
	return func() tea.Msg { return pagePaneShownMsg{id: id, err: zoom("", true)} },
		pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: id}
}

// settleShowPane ends a show-pane once herdr answered.
func (p *threadPage) settleShowPane(msg tea.Msg) {
	m, ok := msg.(pagePaneShownMsg)
	if !ok {
		return
	}
	failed := ""
	if m.err != nil {
		debuglog.Notify("thread page: show the terminal: %v", m.err)
		failed = "herdr did not show the terminal."
	}
	p.settleOutcome(m.id, failed)
}

// paneSwitchPart feeds whether the page has a terminal to switch to: slk
// runs in herdr and the page has a pane there.
type paneSwitchPart struct {
	fed, terminal bool
}

func (s *paneSwitchPart) forget() { s.fed = false }

func (s *paneSwitchPart) feed(a *App) {
	terminal := a.threadPage.pane.Zoom != nil && a.threadPage.paneID != ""
	if s.fed && s.terminal == terminal {
		return
	}
	s.fed, s.terminal = true, terminal
	a.threadPage.store.SetPaneSwitch(terminal)
}
