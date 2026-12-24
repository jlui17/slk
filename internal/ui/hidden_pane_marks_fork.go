package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ids"
)

// conversationSelections counts the selections reduceChannelSelected has
// made. hiddenPanes reads it before an update and enterPanesDrawnAgain
// after it: a difference says a selection ran in that update, whatever
// message carried it (a key's answer held as terminalCausedMsg, a page
// command's as pageCausedMsg, the page's click inside its own action).
type conversationSelections int

// A read mark goes out only for what is drawn. Upstream's
// contentPanesDrawn takes what the layout hides (full screen, the
// stacked layout) and an app's Home; it takes the other views that are
// drawn where the conversation's messages were as the conversation
// itself, so an arrival under one of them was marked read after the
// wait, unseen.
//
// What arrives in a pane that is not drawn stages nothing
// (reduceNewMessage), and a thread fetched there is not marked
// (markFetchedThreadRead). A pane that comes to be drawn again is
// entered (enterPanesDrawnAgain): Slack marks a conversation read when
// the reader comes back to it.

// withoutCoveredPanes is the frame f for contentPanesDrawn: a pane this
// frame draws something else in place of has no width in it. The
// conversation's messages are drawn in ViewChannels alone: every other
// view (Threads, Drafts, Activity, an app's Home) is drawn in their
// place, beside the open thread, which stays drawn. A picture opened
// full screen is drawn in place of both panes. In slk gui the frame it
// starts from has both panes (withoutGUIStacking): the layout of a
// terminal nobody looks at hides nothing, and only what is drawn in a
// pane's place does.
//
// The conversation stays slk's active one under all of them, and a key
// that only goes back (ctrl+a in Activity, Esc on a picture) selects
// nothing: enterPanesDrawnAgain is its entry.
func (a *App) withoutCoveredPanes(f panelLayoutFrame) panelLayoutFrame {
	f = a.withoutGUIStacking(f) // gui_fork.go
	if a.view != ViewChannels || a.preview.Active() {
		f.MsgWidth = 0
	}
	if a.preview.Active() {
		f.ThreadWidth = 0
	}
	return f
}

// hiddenPanes names the conversation and the open thread whose pane is
// not drawn, for one update: App.Update reads it before the update and
// hands it to enterPanesDrawnAgain after. An app's Home is left out: its
// Messages tab marks the DM itself when it comes in front
// (markAppMessagesRead).
type hiddenPanes struct {
	team, channel         string
	threadChannel, thread string
	selections            conversationSelections
}

func (a *App) hiddenPanes() hiddenPanes {
	h := hiddenPanes{team: a.activeTeamID, selections: a.selections}
	channelDrawn, threadDrawn := a.contentPanesDrawn()
	if !channelDrawn && a.view != ViewAppHome {
		h.channel = a.activeChannelID
	}
	if a.threadVisible && !threadDrawn {
		h.threadChannel, h.thread = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	}
	return h
}

// enterPanesDrawnAgain is the entry of a pane that was not drawn before
// this update (was) and is drawn after it, the same conversation or
// thread in it: a view or a picture that covered it went away, or the
// layout brought it back in front. It stages a read mark at the newest
// message the pane holds, when that is past the stored read cursor, and
// the mark goes out as an arrival's does: after the wait with the
// terminal's focus, else when the focus is back or a page someone looks
// at shows it (scheduleMarkFlush). With nothing new underneath it sends
// nothing.
//
// A conversation selected in this update is entered by
// reduceChannelSelected, whose own mark waits for the pane's messages to
// be the fetched ones; this one would be staged from the cache the
// selection drew and go out behind the fetch's.
func (a *App) enterPanesDrawnAgain(was hiddenPanes, cmd tea.Cmd) tea.Cmd {
	if was.channel == "" && was.thread == "" || was.team != a.activeTeamID {
		return cmd
	}
	channelDrawn, threadDrawn := a.contentPanesDrawn()
	staged := false
	if selected := a.selections != was.selections; channelDrawn && !selected && was.channel != "" && was.channel == a.activeChannelID {
		lastRead := ""
		if a.readStateReader != nil {
			lastRead = a.readStateReader()[was.channel].LastReadTS
		}
		if ts := newestMarkableTS(a.messagepane.Messages()); ts > lastRead {
			a.recordChannelMark(was.channel, ts)
			staged = true
		}
	}
	if threadDrawn && was.thread != "" && was.thread == a.threadPanel.ThreadTS() && was.threadChannel == a.threadPanel.ChannelID() {
		lastRead := a.threads.ThreadLastRead(ids.ChannelID(was.threadChannel), ids.ThreadTS(was.thread))
		if ts := newestMarkableReplyTS(a.threadPanel.Replies()); ts > lastRead {
			a.recordThreadMark(was.threadChannel, was.thread, ts)
			staged = true
		}
	}
	if !staged {
		return cmd
	}
	return tea.Batch(cmd, a.scheduleMarkFlush())
}

// dropMarksBehindTheReadCursor empties a staged slot whose mark is
// behind the read cursor slk has stored for its conversation or thread,
// ahead of flushPendingMarks, the one place staged marks go out: sent,
// it would move Slack's cursor back. A mark staged before its pane was
// covered stays in its slot while what arrives underneath no longer
// advances it, and the cursor can pass it meanwhile: he reads further on
// another client, or an entry's fetch marks the newest message. A mark at
// the cursor goes out as before. Whatever moved the cursor re-read read
// state, so nothing is re-read here.
func (a *App) dropMarksBehindTheReadCursor() {
	if pc := a.pendingChannelMark; pc.ts != "" && a.readStateReader != nil && pc.ts < a.readStateReader()[pc.channelID].LastReadTS {
		a.pendingChannelMark = pendingChannelMarkState{}
	}
	if pt := a.pendingThreadMark; pt.ts != "" && pt.ts < a.threads.ThreadLastRead(ids.ChannelID(pt.channelID), ids.ThreadTS(pt.threadTS)) {
		a.pendingThreadMark = pendingThreadMarkState{}
	}
}
