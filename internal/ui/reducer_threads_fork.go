package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/messages"
)

// markFetchedThreadRead marks the open thread read up to the newest of
// the fetched replies when the user can see them: the pane's herdr tab
// is in view and the terminal has focus. Otherwise the mark is staged,
// as an arriving reply's is, and the refocus flush sends it, or the
// page's flush while someone is looking at it there. Not every
// fetch is one the user asked for: the refetch on reconnect after a
// laptop wake lands in every pane with a thread open, and Slack marks
// read only what is viewed.
func (a *App) markFetchedThreadRead(channelID, threadTS string, replies []messages.MessageItem) tea.Cmd {
	if a.unreadHeld(channelID, threadTS) {
		return nil // marked unread and not entered again: markunread_hold_fork.go
	}
	if !a.PaneViewed() || !a.terminalFocused {
		latestTS := threadTS
		if t := newestMarkableReplyTS(replies); t != "" {
			latestTS = t
		}
		a.recordThreadMark(channelID, threadTS, latestTS)
		return a.schedulePageMarkFlush()
	}
	if a.threadOffScreenAtTheTerminal() {
		return nil // marked when its pane is next drawn: enterPanesDrawnAgain, hidden_pane_marks_fork.go
	}
	// The fetched replies are the newest there are: a mark staged for
	// this thread from the pane as it was (a reply's, a return's from
	// cached replies) is behind this one, and sent after it would move
	// Slack's cursor back.
	if pt := a.pendingThreadMark; pt.channelID == channelID && pt.threadTS == threadTS && pt.ts <= newestMarkableReplyTS(replies) {
		a.pendingThreadMark = pendingThreadMarkState{}
	}
	cmd := a.markOpenThreadRead(channelID, threadTS, replies)
	a.markAgentThreadRead(a.activeTeamID, channelID, threadTS)
	return cmd
}

// threadOffScreenAtTheTerminal says the reader is at the terminal (its
// focus, slk's herdr tab viewed) and the open thread's pane is not drawn
// there: full screen or the stacked layout has another pane on screen, or
// a picture is drawn in its place. With the reader elsewhere the thread
// counts as opened for whoever looks next, as before: a page draws the
// thread whatever the terminal's layout does.
func (a *App) threadOffScreenAtTheTerminal() bool {
	if !a.PaneViewed() || !a.terminalFocused {
		return false
	}
	_, drawn := a.contentPanesDrawn()
	return !drawn
}

// markOpenedThreadReadLocally is markThreadReadLocally for the thread the
// Threads list has just opened (openSelectedThreadCmd), ahead of the mark
// its fetch sends. A thread opened off screen gets no such mark until
// its pane is drawn, so its row stays unread until then.
func (a *App) markOpenedThreadReadLocally(channelID, threadTS string) {
	if a.threadOffScreenAtTheTerminal() {
		return
	}
	a.markThreadReadLocally(channelID, threadTS)
}

// closeGoneThread closes the open thread when its fetch said Slack has
// no such thread (m.Gone), and says whether it did. It is the close the
// delete's own event makes (reduceSend's WSMessageDeletedMsg), for a
// delete slk did not hear of: one made while slk was not running, so a
// saved place that names the thread comes back in its conversation with
// no thread open.
func (a *App) closeGoneThread(m ThreadRepliesLoadedMsg) bool {
	if !m.Gone {
		return false
	}
	a.cancelEdit()
	if a.compose.Uploading() || a.threadCompose.Uploading() {
		a.threadCloseAfterUpload = true
	} else {
		a.CloseThread()
	}
	return true
}

// markThreadReadLocally clears one thread's local unread state everywhere
// it is shown: the threads-list row, the sidebar's threads badge, and the
// agent-sidebar row. Every path that decides a thread has been read
// funnels here so a new one can't update two of the three and leave the
// herdr row claiming unread replies the user has already seen. It runs
// before the mark goes to Slack, so the badge may move ahead of Slack's
// count (adjustThreadsBadge).
func (a *App) markThreadReadLocally(channelID, threadTS string) {
	if a.threadsView.MarkByThreadTSRead(channelID, threadTS) {
		a.adjustThreadsBadge(-1)
	}
	a.markAgentThreadRead(a.activeTeamID, channelID, threadTS)
}

// threadMarkedRemoteFork is the fork's half of the ThreadMarkedRemoteMsg
// arm; true means the message is fully handled.
//
// The agent thread row is served here for every workspace, from m.Read:
// it has no threads-list summary to derive read state from. A mark from
// a background workspace (see NewMessageMsg.TeamID) goes no further.
//
// A read mark never moves the open panel's "── new ──" landmark, whoever
// issued it: marks land while the user is watching the thread, and
// yanking the landmark mid-read would hide which replies were new. It
// takes the self-echo route — list state only — and consumes any
// self-mark record so a stale one can't shield a later unread mark.
// Unread marks fall through to upstream's applyThreadMarkEcho.
func (a *App) threadMarkedRemoteFork(m ThreadMarkedRemoteMsg) bool {
	teamID := m.TeamID
	if teamID == "" {
		teamID = a.activeTeamID
	}
	if m.Read {
		a.markAgentThreadRead(teamID, m.ChannelID, m.ThreadTS)
	} else {
		a.markAgentThreadUnread(teamID, m.ChannelID, m.ThreadTS, m.LastRead)
	}
	if teamID != a.activeTeamID {
		return true
	}
	if !m.Read {
		return false
	}
	a.selfThreadMarks.consume(selfMarkKey{channelID: m.ChannelID, threadTS: m.ThreadTS, ts: m.LastRead})
	a.applyThreadMarkListState(m.ChannelID, m.ThreadTS, m.LastRead)
	return true
}
