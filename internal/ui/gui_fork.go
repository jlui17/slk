package ui

import (
	"sync"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// slk gui is slk with no terminal, serving the thread page at an address
// that stays the same across restarts (docs/fork.md, "slk gui: the page
// with no terminal"). It runs this App in a program with no renderer and
// no input, so nothing a terminal would show is ever seen: it marks read
// only what a page asked to open or what a page someone looks at shows,
// as a slk whose terminal has no focus does.

// guiApp is the App's part in slk gui, and a terminal slk's way to the
// running app (`w`).
type guiApp struct {
	on    bool   // this App is slk gui's
	token string // the page's token, kept across restarts
	port  int    // where the page listens with no relay; 0 behind one
	host  string // the app's own host name (gui.AppHostFor)
	open  bool   // open the page in the reader's browser once it serves
	err   error  // why the page could not start; the program then ends

	// pageStep is whether the update in hand is a page request's or a
	// step its commands answered with (pageCausedMsg).
	pageStep bool
	// entries holds, for each conversation entered, whether a page asked
	// for that entry, until the entry's one mark asks (entryMark). Read
	// by the channel fetch, which runs off the update loop.
	mu      sync.Mutex
	entries map[string]bool

	// app is the running slk gui as a terminal slk finds it; nil in slk
	// gui and where nothing can say.
	app RunningGUI
}

// RunningGUI is the running slk gui, as a terminal slk's `w` finds it.
// URL holds the token: the caller opens it and keeps it nowhere else.
type RunningGUI interface {
	// Running says whether slk gui runs now, sending nothing anywhere.
	Running() bool
	// URL is the page's address, token and all, or "" without one.
	URL() string
	// Open opens url in the reader's browser without putting it in any
	// command line.
	Open(url string) error
}

// SetGUI makes this App slk gui's: the page serves under token at port
// (or behind the relay AddrEnv names), and at host's / to a browser with
// its cookie (gui.AppHostFor), opened once it serves when open is set.
// The terminal that does not exist never has focus.
func (a *App) SetGUI(token string, port int, host string, open bool) {
	a.gui.on, a.gui.token, a.gui.port, a.gui.host, a.gui.open = true, token, port, host, open
	a.terminalFocused = false
}

// withoutGUIStacking is the frame f for contentPanesDrawn in slk gui:
// both panes have a width in it. slk gui's terminal is one nobody looks
// at, sized 160x48, and with the workspace rail or a wide sidebar its
// layout has no room for the open thread beside the conversation and
// draws only the pane slk's focus is on. What that layout hides is not
// hidden from anyone: the page draws both columns. So an arrival in
// either is staged as one in a drawn pane is, and slk's focus moving
// between them is no return (enterPanesDrawnAgain).
//
// It decides staging alone. Nothing is sent on it: with no terminal
// focus the one sender is sendPageSeenMarks, which asks the page's look
// for each pane, so a column the page does not show, or shows scrolled
// up, keeps its staged mark and its dot. A view drawn in the
// conversation's place still hides it (withoutCoveredPanes, which runs
// after this). A slk in a terminal keeps its layout's rule, with a page
// open or not.
func (a *App) withoutGUIStacking(f panelLayoutFrame) panelLayoutFrame {
	if a.gui.on {
		f.MsgWidth, f.ThreadWidth = max(f.MsgWidth, 1), max(f.ThreadWidth, 1)
	}
	return f
}

// SetRunningGUI lets `w` open the running slk gui's page instead of this
// slk's own.
func (a *App) SetRunningGUI(app RunningGUI) { a.gui.app = app }

// GUIError is why slk gui's page did not start, or nil.
func (a *App) GUIError() error { return a.gui.err }

// GUIAddress is where slk gui's page is served, host:port with no token;
// "" before it serves.
func (a *App) GUIAddress() string {
	if a.threadPage.server == nil {
		return ""
	}
	return a.threadPage.server.Address()
}

// GUIStartMsg starts slk gui's page as the program starts.
type GUIStartMsg struct{}

// guiProbedMsg says whether `w` found slk gui running.
type guiProbedMsg struct{ running bool }

// guiOpenFailedMsg says the app's opener could not open slk gui's page
// for `w`, which then opens this slk's own.
type guiOpenFailedMsg struct{}

var reduceGUI reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case GUIStartMsg:
		listen, err := a.startThreadPage()
		if err != nil {
			a.gui.err = err
			return tea.Quit, true
		}
		if !a.gui.open {
			return listen, true
		}
		return tea.Batch(listen, a.openGUIPage(a.threadPage.server.URL(), false)), true
	case guiProbedMsg:
		if m.running {
			if url := a.gui.app.URL(); url != "" {
				return a.openGUIPage(url, true), true
			}
		}
		return a.openOwnThreadPage(), true
	case guiOpenFailedMsg:
		return a.openOwnThreadPage(), true
	}
	return nil, false
}

// openGUIPage opens url in the reader's browser through the app's opener,
// which keeps it out of every command line, else through slk's. For `w`
// (orOwn), an opener that cannot open it opens this slk's own page
// instead.
func (a *App) openGUIPage(url string, orOwn bool) tea.Cmd {
	app := a.gui.app
	if app == nil {
		return a.openURLCmd(url)
	}
	return func() tea.Msg {
		if err := app.Open(url); err != nil {
			if orOwn {
				return guiOpenFailedMsg{}
			}
			return ToastMsg{Text: "Failed to open the page"}
		}
		return nil
	}
}

// openThreadPageOrGUI is the `w` key: slk gui's page when it runs, else
// this slk's own (openOwnThreadPage).
func (a *App) openThreadPageOrGUI() tea.Cmd {
	app := a.gui.app
	if app == nil {
		return a.openOwnThreadPage()
	}
	return func() tea.Msg { return guiProbedMsg{running: app.Running()} }
}

// serveThreadPage starts the page's server: under slk gui's own token and
// port in slk gui, under a new token at a free port in any other slk.
func (a *App) serveThreadPage(store *gui.Store, images gui.ImageSource) (*gui.Server, error) {
	if a.gui.on {
		return gui.ServeAt(store, images, a.gui.token, a.gui.port, a.gui.host)
	}
	return gui.Serve(store, images)
}

// notePageStep records, as App.Update takes msg, whether it is a page
// request or a step its commands answered with.
func (g *guiApp) notePageStep(msg tea.Msg) {
	if !g.on {
		return
	}
	switch msg.(type) {
	case threadPageActionMsg, pageCausedMsg, pageSwitchMsg, pageSwitchedMsg, pageLandedMsg:
		g.pageStep = true
	default:
		g.pageStep = false
	}
}

// noteEntry records whether a page asked for this entry of channelID: in
// slk gui an entry marks the conversation read only then, since no one
// sees a conversation slk gui opened on its own (at start, say).
func (g *guiApp) noteEntry(channelID string) {
	if !g.on {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.entries == nil {
		g.entries = map[string]bool{}
	}
	g.entries[channelID] = g.pageStep
}

// entryMark says whether the entry of channelID may mark it read, and
// uses the entry up: one mark per entry. Always yes outside slk gui.
func (g *guiApp) entryMark(channelID string) bool {
	if !g.on {
		return true
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	asked := g.entries[channelID]
	delete(g.entries, channelID)
	return asked
}

// stepMayMark says whether the update in hand may mark read a
// conversation it puts on screen without entering it (an app's Messages
// tab): always outside slk gui, and in slk gui only a page's step, the
// rule noteEntry keeps for an entry.
func (g *guiApp) stepMayMark() bool { return !g.on || g.pageStep }

// EntryMarkAllowed is entryMark for the channel fetch, which marks the
// conversation it fetched read on entry. A conversation marked unread
// since that entry is not marked (markunread_hold_fork.go); the entry
// is used up all the same. Safe off the update loop.
func (a *App) EntryMarkAllowed(channelID string) bool {
	return a.gui.entryMark(channelID) && !a.unreadHeld(channelID, "")
}
