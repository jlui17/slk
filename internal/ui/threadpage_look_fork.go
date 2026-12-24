package ui

import (
	"slices"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
)

// Reading on the page counts as reading. slk marks read what arrives in
// the conversation and the thread it shows while someone can see them:
// its terminal has focus and its herdr tab is viewed. When the reader is
// on the page, the keyboard is in the browser's pane and the terminal has
// no focus, so the page reports what someone is looking at (gui.Look),
// and slk's rule takes a page's look where it takes the terminal's focus:
// a message it staged goes out as a mark when a page that someone is
// looking at shows its conversation or thread at the newest message. The
// page never marks anything itself, and with no page, or none looked at,
// slk does exactly what it did before.

// pageLookLasts is how long a page's report counts unless the page sends
// it again. The page sends it every pageLookBeat (look.js), so a page
// that died stops counting within this long.
const pageLookLasts = 35 * time.Second

// pageLooksKept is how many pages' reports slk keeps at once.
const pageLooksKept = 8

// pageLooks is what the pages report someone is looking at.
type pageLooks struct {
	byPage map[string]pageLook
	// flushScheduled is a pageMarkFlushMsg on its way, as
	// App.markFlushScheduled is for the terminal's tick.
	flushScheduled bool
	now            func() time.Time // time.Now; a test sets its own
}

// pageLook is one page's last report.
type pageLook struct {
	team  string
	seen  []string // "C1/" or "C1/1.0", at most two
	until time.Time
}

func (l *pageLooks) clock() time.Time {
	if l.now != nil {
		return l.now()
	}
	return time.Now()
}

// pageLook takes a page's report. It is not an action the page waits on:
// it keeps no outcome and no id, so a report every few seconds never
// pushes an action's outcome out.
func (a *App) pageLook(act gui.Action) tea.Cmd {
	look, _ := act.Args.(*gui.Look)
	if look == nil || look.Page == "" {
		return nil
	}
	l := &a.threadPage.looks
	if len(look.Seen) == 0 {
		if _, known := l.byPage[look.Page]; known {
			debuglog.Cache("page look: page=%s ends", look.Page)
		}
		delete(l.byPage, look.Page)
		return nil
	}
	now := l.clock()
	if _, known := l.byPage[look.Page]; !known && len(l.byPage) >= pageLooksKept {
		l.dropOldest()
	}
	if l.byPage == nil {
		l.byPage = make(map[string]pageLook, pageLooksKept)
	}
	seen := slices.Clone(look.Seen[:min(len(look.Seen), 2)])
	if !slices.Equal(l.byPage[look.Page].seen, seen) {
		debuglog.Cache("page look: page=%s sees %v", look.Page, seen)
	}
	l.byPage[look.Page] = pageLook{team: act.TeamID, seen: seen, until: now.Add(pageLookLasts)}
	return a.schedulePageMarkFlush()
}

// dropOldest drops the report that would stop counting first.
func (l *pageLooks) dropOldest() {
	var oldest string
	for id, p := range l.byPage {
		if oldest == "" || p.until.Before(l.byPage[oldest].until) {
			oldest = id
		}
	}
	delete(l.byPage, oldest)
}

// pageSees reports whether someone is looking at a page that shows the
// conversation channelID ("" threadTS) or the thread channelID/threadTS
// at its newest message. Only while slk's herdr tab is viewed: the page's
// pane is split beside slk's, so a hidden tab hides it too, whatever the
// browser says. A report past its time is dropped here.
func (a *App) pageSees(channelID, threadTS string) bool {
	l := &a.threadPage.looks
	if len(l.byPage) == 0 {
		return false
	}
	if a.threadPage.store == nil || !a.threadPage.store.Reading() || !a.PaneViewed() {
		return false
	}
	if threadTS == "" && (a.view != ViewChannels || a.mode == ModeWorkspaceSearch) {
		return false // slk shows something else in the conversation's place, and so does every page (pageNotice)
	}
	place := channelID + "/" + threadTS
	now := l.clock()
	seen := false
	for id, p := range l.byPage {
		if now.After(p.until) {
			delete(l.byPage, id)
			continue
		}
		seen = seen || (p.team == a.activeTeamID && slices.Contains(p.seen, place))
	}
	return seen
}

// arrivalSeen reports whether someone can see a message that arrives in
// the conversation slk shows (threadTS ""), or a reply that arrives in
// the thread open in slk, so that its mark goes out after the debounce
// and reduceNewMessage draws no unread dot, and leaves the thread's row
// in Threads read, meanwhile: the terminal has focus a mark goes out on
// (in tmux a focus report has come, scheduleMarkFlush; slk's herdr tab
// is the one viewed, flushPendingMarks), or a page someone is looking at
// shows it. With neither the mark waits, and the dot, or the row unread,
// shows while it does.
func (a *App) arrivalSeen(channelID, threadTS string) bool {
	if a.unreadHeld(channelID, threadTS) {
		return false // marked unread and not entered again: markunread_hold_fork.go
	}
	return a.terminalFocused && a.autoMarkArmed() && a.PaneViewed() || a.pageSees(channelID, threadTS)
}

// pageSeesStaged says which of slk's staged marks a page someone is
// looking at shows: the channel's while it is the conversation slk shows,
// the thread's while it is the thread open in slk.
func (a *App) pageSeesStaged() (channel, thread bool) {
	if pc := a.pendingChannelMark; pc.ts != "" && pc.channelID == a.activeChannelID {
		channel = a.pageSees(pc.channelID, "")
	}
	if pt := a.pendingThreadMark; pt.ts != "" && a.threadVisible &&
		pt.channelID == a.threadPanel.ChannelID() && pt.threadTS == a.threadPanel.ThreadTS() {
		thread = a.pageSees(pt.channelID, pt.threadTS)
	}
	return channel, thread
}

// pageMarkFlushMsg is the page's flush tick, after the same debounce as
// the terminal's (markFlushMsg).
type pageMarkFlushMsg struct{}

// schedulePageMarkFlush arms the page's flush tick when a page someone is
// looking at shows a staged mark. slk's scheduleMarkFlush calls it where
// it arms none of its own (the terminal has no focus), as do a page's
// report and a thread fetched while the terminal had none.
func (a *App) schedulePageMarkFlush() tea.Cmd {
	l := &a.threadPage.looks
	if l.flushScheduled || len(l.byPage) == 0 {
		return nil
	}
	if c, t := a.pageSeesStaged(); !c && !t {
		return nil
	}
	l.flushScheduled = true
	d := a.markFlushDebounce
	if d == 0 {
		d = defaultMarkFlushDebounce
	}
	return tea.Tick(d, func(time.Time) tea.Msg { return pageMarkFlushMsg{} })
}

// flushPageSeenMarks is the page's flush tick: it is spent, and sends
// what a page still shows (sendPageSeenMarks).
func (a *App) flushPageSeenMarks() tea.Cmd {
	a.threadPage.looks.flushScheduled = false
	return a.sendPageSeenMarks()
}

// sendPageSeenMarks sends the staged marks a page someone is looking at
// still shows, through slk's own flush, and keeps the others staged for
// the terminal's focus or the page's next look. A channel mark kept
// re-reads read state, so the unread dot that a looked-at arrival did not
// draw (reduceNewMessage) shows now.
func (a *App) sendPageSeenMarks() tea.Cmd {
	seesChannel, seesThread := a.pageSeesStaged()
	keepChannel, keepThread := pendingChannelMarkState{}, pendingThreadMarkState{}
	if !seesChannel {
		keepChannel, a.pendingChannelMark = a.pendingChannelMark, pendingChannelMarkState{}
	}
	if !seesThread {
		keepThread, a.pendingThreadMark = a.pendingThreadMark, pendingThreadMarkState{}
	}
	var cmd tea.Cmd
	if seesChannel || seesThread {
		cmd = a.flushPendingMarks()
	}
	if keepChannel.ts != "" {
		a.pendingChannelMark = keepChannel
		a.notifyReadStateChanged()
	}
	if keepThread.ts != "" {
		a.pendingThreadMark = keepThread
		a.showUnsentThreadMarkUnread(keepThread) // threadrow_unsent_fork.go
	}
	return cmd
}

// flushWithoutFocus is the terminal's flush tick with nobody at the
// terminal: its focus left, or slk's herdr tab stopped being the one
// viewed, inside the wait. It does what the page's tick does when a look
// ended inside the wait (sendPageSeenMarks): it sends the marks a page
// someone is looking at still shows, and keeps the others staged with
// the conversation's unread dot showing. A page's tick in flight stays
// in flight (looks.flushScheduled is left alone), so the arrivals after
// this arm no second one. ok is false while the terminal has focus in a
// viewed tab, and the tick is the terminal's.
func (a *App) flushWithoutFocus() (cmd tea.Cmd, ok bool) {
	if a.terminalFocused && a.PaneViewed() {
		return nil, false
	}
	return a.sendPageSeenMarks(), true
}
