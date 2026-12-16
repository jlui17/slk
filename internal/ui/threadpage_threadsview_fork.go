package ui

import (
	"slices"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// threadsWindow is how many of the Threads view's rows the page shows at
// first, and how many more each time the reader nears the end of them
// (pageThreadsMore): the list grows a page from Slack at a time as the
// reader scrolls, and the page renders on slk's update loop.
const threadsWindow = 50

// threadsViewFed is what the Threads view's part last fed.
type threadsViewFed struct {
	shown   bool
	teamID  string
	version int64  // the view's Version: a cursor move in slk's view moves it too
	names   uint64 // the user names' version
	window  int
	today   int // yyyymmdd: "Today" moves on at midnight
}

// threadsViewState is what the part draws beside the rows.
type threadsViewState struct{ loading, available, more bool }

// threadsViewPart feeds slk's Threads view while slk shows it. The
// view's Version moves on every cursor move in slk's view, so when only
// it moved, the part compares the rows it last fed with the view's and
// returns when they are the same: a cursor move renders nothing.
type threadsViewPart struct {
	fed   threadsViewFed
	rows  []core.ThreadSummary // the view's rows when it last fed
	state threadsViewState
	// window is how many rows the page shows, from the first.
	window int
}

func (t *threadsViewPart) forget() { t.fed = threadsViewFed{} }

func (t *threadsViewPart) feed(a *App) {
	v := a.shownPageView()
	fed := threadsViewFed{shown: v != nil && v.view == ViewThreads, teamID: a.activeTeamID}
	if !fed.shown || fed.teamID != t.fed.teamID || !t.fed.shown {
		t.window = threadsWindow
	}
	if fed.shown {
		fed.version, fed.window, fed.today = a.threadsView.Version(), t.window, a.threadPage.day
		if a.userNames != nil {
			fed.names = a.userNames.Version()
		}
	}
	if fed == t.fed {
		return
	}
	rows := a.threadsView.Summaries()
	state := threadsViewState{a.threadsView.Loading(), a.threadsView.Available(), a.threadsView.HasMore()}
	moved := t.fed
	moved.version = fed.version
	if fed.shown && moved == fed && state == t.state && slices.Equal(rows, t.rows) {
		t.fed = fed // only slk's cursor moved
		return
	}
	t.fed, t.state, t.rows = fed, state, append(t.rows[:0], rows...)
	store := a.threadPage.store
	if !fed.shown {
		store.SetThreadsView(gui.ThreadsView{})
		return
	}
	unread := 0
	for _, s := range rows {
		if s.Unread {
			unread++
		}
	}
	// SetThreadsView renders before it returns, so the view's rows and
	// the maps are read here, on the UI goroutine, and never after.
	store.SetThreadsView(gui.ThreadsView{
		TeamID:       fed.teamID,
		Threads:      rows[:min(len(rows), t.window)],
		Unread:       unread,
		More:         len(rows) > t.window || state.more,
		Loading:      state.loading,
		Unavailable:  !state.available,
		UserNames:    a.threadPanel.UserNames(),
		ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups:   a.userGroups,
		EmojiCustoms: a.emojiCustoms,
		Now:          time.Now(),
		Clock24:      messages.Clock24(),
		SelfID:       a.currentUserID,
	})
}

// pageThreadsOpen is Enter on a row of slk's Threads view
// (handleEnter), for the row the page names: the view's cursor goes to
// the row, and slk opens its thread by the same path, forced past its
// dedup as Enter forces it. slk's focus stays where it is, where Enter
// moves it to the thread: the page moves what slk shows, never where its
// keys go. It is refused while slk is busy in the terminal
// (pageThreadBusy), as opening a thread from the channel is.
func (a *App) pageThreadsOpen(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.refuseView("threads"); why != "" {
		return nil, refused(why)
	}
	if !slices.ContainsFunc(a.threadsView.Summaries(), func(s core.ThreadSummary) bool {
		return s.ChannelID == act.ChannelID && s.ThreadTS == act.ThreadTS
	}) {
		return nil, refused("That thread is no longer in slk's Threads view, so nothing was opened.")
	}
	if why := a.pageThreadBusy(); why != "" {
		return nil, refused(why)
	}
	a.threadsView.SelectByKey(act.ChannelID, act.ThreadTS)
	a.lastOpenedChannelID, a.lastOpenedThreadTS = "", ""
	return a.openSelectedThreadCmd(false), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageThreadsMore is the reader nearing the end of the rows the page
// shows: the page's window takes threadsWindow more of the rows slk
// holds, and once it holds them all, slk asks Slack for its next page,
// the call its own view makes when its end comes on screen.
func (a *App) pageThreadsMore(gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.refuseView("threads"); why != "" {
		return nil, refused(why)
	}
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	t := partOf[*threadsViewPart](&a.threadPage)
	held := len(a.threadsView.Summaries())
	if t.window < held {
		t.window += threadsWindow
		return nil, done
	}
	cursor, ok := a.threadsView.RequestNextPage()
	if !ok {
		return nil, done
	}
	t.window = held + threadsWindow
	threads, team := a.threads, ids.TeamID(a.activeTeamID)
	return func() tea.Msg { return threads.ListFetch(team, cursor) }, done
}
