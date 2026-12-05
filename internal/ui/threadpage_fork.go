package ui

import (
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// threadPage is the `w` key's state: the thread page's store and server,
// both started by the first press, and the browser pane showing the page.
type threadPage struct {
	pane   ThreadPagePane
	store  *gui.Store
	server *gui.Server
	paneID string
	joined chan struct{} // see joinedCh
	// opening is a press whose pane is still being opened or revealed: a
	// second press meanwhile would open a second pane.
	opening bool
	fed     threadPageFed
}

// threadPageFed is what the store was last given, enough to tell when the
// thread panel may show something else.
type threadPageFed struct {
	open      bool
	channelID string
	threadTS  string
	content   int64  // the panel's ContentVersion: a cursor move leaves it
	today     string // so "Today" and "Yesterday" move on at midnight
}

// ThreadPagePane opens and finds the herdr pane the thread page shows in.
type ThreadPagePane struct {
	// Open runs the browser on url in a new pane split beside slk's and
	// returns the pane's id; focus moves herdr's focus to it.
	Open func(url string, focus bool) (string, error)
	// Reveal returns nil when paneID is still open, after focusing it
	// when focus is set.
	Reveal func(paneID string, focus bool) error
	// Running lists the command lines paneID runs in front of its shell:
	// none when the shell is at its prompt. An error means the pane is
	// gone.
	Running func(paneID string) ([]string, error)
	// Close closes paneID.
	Close func(paneID string) error
}

// SetThreadPagePane installs the herdr pane the `w` key opens. Installed
// whenever slk runs in a herdr pane; unset, `w` only says why it can't.
func (a *App) SetThreadPagePane(p ThreadPagePane) { a.threadPage.pane = p }

// threadPageCloseWait is how long slk's quit waits on herdr to close the
// page's pane; past it the pane stays open.
const threadPageCloseWait = time.Second

// CloseThreadPagePane lets go of the page's pane when slk quits, by the
// rule `w` follows too (slkOwns): it closes the pane only when it still
// runs the browser slk started or the shell that browser left.
func (a *App) CloseThreadPagePane() {
	p := &a.threadPage
	if p.paneID == "" || p.server == nil {
		return
	}
	pane, paneID, url := p.pane, p.paneID, p.server.URL()
	p.paneID = ""
	done := make(chan struct{})
	go func() {
		defer close(done)
		if pane.holds(paneID, url).slkOwns() {
			if err := pane.Close(paneID); err != nil {
				debuglog.Notify("thread page: close its pane: %v", err)
			}
		}
	}()
	select {
	case <-done:
	case <-time.After(threadPageCloseWait):
		debuglog.Notify("thread page: herdr did not close the page's pane within %v", threadPageCloseWait)
	}
}

// paneHolds is what the page's pane runs now.
type paneHolds int

const (
	paneGone    paneHolds = iota // herdr no longer has it
	paneBrowser                  // the browser slk started, on the page
	paneShell                    // its shell at the prompt: the browser was quit
	paneOther                    // anything else: the user's now
)

// holds tells what paneID runs, from the command lines in front of its
// shell. herdr reports only the foreground, so a shell holding a
// suspended or background job looks bare (docs/fork.md).
func (p ThreadPagePane) holds(paneID, url string) paneHolds {
	running, err := p.Running(paneID)
	switch {
	case err != nil:
		return paneGone
	case slices.ContainsFunc(running, func(c string) bool { return strings.Contains(c, url) }):
		return paneBrowser
	case len(running) == 0:
		return paneShell
	}
	return paneOther
}

// slkOwns reports whether slk may close a pane that holds h: the browser
// it started, or the shell that browser left. Any other pane is the
// user's, and slk leaves it and forgets it.
func (h paneHolds) slkOwns() bool { return h == paneBrowser || h == paneShell }

// threadPageOpenedMsg ends a press: paneID is the pane showing the page,
// empty when none could be opened.
type threadPageOpenedMsg struct{ paneID string }

// openThreadPage is the `w` key: the open thread as slk's own web page in
// a browser pane beside slk, or that pane again when it is still open.
func (a *App) openThreadPage() tea.Cmd {
	p := &a.threadPage
	if p.pane.Open == nil {
		return toastCmd("The thread page opens in a herdr pane: run slk inside herdr")
	}
	if !a.threadVisible || a.threadPanel.IsEmpty() {
		return toastCmd("Open a thread first")
	}
	if p.opening {
		return nil
	}
	var listen tea.Cmd
	if p.server == nil {
		store := gui.NewStore()
		store.NotifyReaders(p.joinedCh())
		// The fetcher holds the Slack credentials images need; the page
		// gets only the bytes.
		images, _ := a.imageFetcher.(gui.ImageSource)
		server, err := gui.Serve(store, images)
		if err != nil {
			debuglog.Notify("thread page: %v", err)
			return toastCmd("Failed to start the thread page")
		}
		p.store, p.server = store, server
		// From here on a page may start reading; nothing ran before.
		listen = a.listenThreadPageReader()
	}
	// Focus follows only a press in the tab on screen: herdr moves its
	// focus to a hidden tab whose pane is focused, and a key sent to a
	// hidden slk (an agent driving it) must not move the user's view.
	pane, paneID, url, focus := p.pane, p.paneID, p.server.URL(), a.PaneViewed()
	p.opening = true
	return tea.Batch(listen, func() tea.Msg {
		if paneID != "" {
			// The browser still on the page is revealed; otherwise the
			// page opens again, in a new pane, after its old one is let
			// go by the rule quitting follows (slkOwns).
			holds := pane.holds(paneID, url)
			if holds == paneBrowser && pane.Reveal(paneID, focus) == nil {
				return threadPageOpenedMsg{paneID: paneID}
			}
			if holds.slkOwns() {
				if err := pane.Close(paneID); err != nil {
					debuglog.Notify("thread page: close its pane: %v", err)
				}
			}
		}
		id, err := pane.Open(url, focus)
		if err != nil {
			debuglog.Notify("thread page: open pane: %v", err)
			return tea.BatchMsg{
				func() tea.Msg { return threadPageOpenedMsg{} },
				toastCmd("Failed to open the thread page"),
			}
		}
		return threadPageOpenedMsg{paneID: id}
	})
}

// threadPageReaderMsg says a page started reading the store.
type threadPageReaderMsg struct{}

// joinedCh carries the store's signal that a page started reading.
func (p *threadPage) joinedCh() chan struct{} {
	if p.joined == nil {
		p.joined = make(chan struct{}, 1)
	}
	return p.joined
}

// listenThreadPageReader delivers a page starting to read as a
// threadPageReaderMsg. The first `w` starts it, so nothing runs until
// then; reduceThreadPage starts it again.
func (a *App) listenThreadPageReader() tea.Cmd {
	joined := a.threadPage.joinedCh()
	return func() tea.Msg {
		<-joined
		return threadPageReaderMsg{}
	}
}

var reduceThreadPage reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	if _, ok := msg.(threadPageReaderMsg); ok {
		return a.listenThreadPageReader(), true
	}
	return nil, false
}

// followThreadPage runs after every Update: it records the pane `w`
// opened, and hands the store the thread panel's thread when the panel
// may show something new. Free until `w` starts the page.
func (a *App) followThreadPage(msg tea.Msg) {
	p := &a.threadPage
	if m, ok := msg.(threadPageOpenedMsg); ok {
		p.paneID, p.opening = m.paneID, false
	}
	if p.server == nil {
		return
	}
	// With no page reading, render nothing. A page that joins
	// (threadPageReaderMsg) is fed whether or not the thread changed:
	// the store drops its page when the last reader leaves, so a reload
	// finds it empty.
	reading := p.store.Reading()
	if _, ok := msg.(threadPageReaderMsg); ok || !reading {
		p.fed = threadPageFed{}
	}
	if !reading {
		return
	}
	fed := threadPageFed{
		open:      a.threadVisible && !a.threadPanel.IsEmpty(),
		channelID: a.threadPanel.ChannelID(),
		threadTS:  a.threadPanel.ThreadTS(),
		content:   a.threadPanel.ContentVersion(),
		today:     time.Now().Format(time.DateOnly),
	}
	if fed == p.fed {
		return
	}
	p.fed = fed
	if !fed.open {
		p.store.Set(gui.Thread{})
		return
	}
	// Set renders before it returns, so the panel's live maps and
	// messages are read here, on the UI goroutine, and never after.
	p.store.Set(gui.Thread{
		ChannelID:    fed.channelID,
		ThreadTS:     fed.threadTS,
		Parent:       a.threadPanel.ParentMsg(),
		Replies:      a.threadPanel.Replies(),
		UserNames:    a.threadPanel.UserNames(),
		ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups:   a.userGroups,
		EmojiCustoms: a.emojiCustoms,
		Now:          time.Now(),
		Clock24:      messages.Clock24(),
	})
}
