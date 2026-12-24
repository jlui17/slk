package ui

import (
	"sync"

	tea "charm.land/bubbletea/v2"
)

// A mark unread holds. After it slk stages no read mark for that
// conversation or thread while the user stays in it, as the Slack app
// keeps a conversation marked unread for as long as it stays open: an
// arrival there is not seen as far as marks go (arrivalSeen), so its dot
// shows and its Threads row turns unread, nothing is staged for it
// (recordChannelMark, recordThreadMark), a fetch of the open thread
// that slk makes on its own marks nothing (markFetchedThreadRead), and
// neither does a fetch of the conversation that returns after the press
// (EntryMarkAllowed). The terminal's flush and the page's send only
// staged marks, so the hold is the same for both.
//
// The hold ends when he enters again what he marked unread. The thread:
// when the thread panel comes to show it (setThreadPanel). The
// conversation: when it is selected (reduceChannelSelected), when an
// app's Messages tab comes in front of its Home (showMessagesTab), and
// when he comes back to it with nothing selected: the Activity toggle's
// return (the key's in handleNormalMode, the page's in
// pageToggleActivity), a jump that lands in it while it is still slk's
// conversation (landPendingLinkNav), and the window that shows it
// taking the focus (focusWindow). That entry marks as any entry does.
// His own send into it ends the hold too (ownSendEndsUnreadHold,
// ownFileSentEndsUnreadHold, and the forward's arm). It is kept in
// memory alone, so a slk started again has none, and enters its
// conversation as a fresh open does.

// unreadHold names what the user marked unread and has not entered
// again: a conversation (threadTS "") or a thread.
type unreadHold struct{ channelID, threadTS string }

// unreadHolds is the holds. The update loop writes them, and the
// channel fetch reads them off it (EntryMarkAllowed), so they sit
// behind a lock.
type unreadHolds struct {
	mu   sync.Mutex
	held map[unreadHold]struct{}
}

// holdUnread begins the hold at the mark unread's press, ahead of the
// call to Slack, and drops the read mark already staged for what it
// names (dropStagedMarkOf).
func (a *App) holdUnread(channelID, threadTS string) {
	h := &a.unreadHolds
	h.mu.Lock()
	if h.held == nil {
		h.held = map[unreadHold]struct{}{}
	}
	h.held[unreadHold{channelID, threadTS}] = struct{}{}
	h.mu.Unlock()
	a.dropStagedMarkOf(channelID, threadTS)
}

// unreadHeld reports whether the conversation (threadTS "") or the
// thread is held unread. Safe off the update loop.
func (a *App) unreadHeld(channelID, threadTS string) bool {
	h := &a.unreadHolds
	h.mu.Lock()
	defer h.mu.Unlock()
	_, held := h.held[unreadHold{channelID, threadTS}]
	return held
}

// endUnreadHold ends the hold of the conversation (threadTS "") or the
// thread the user enters.
func (a *App) endUnreadHold(channelID, threadTS string) {
	h := &a.unreadHolds
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.held, unreadHold{channelID, threadTS})
}

// conversationShown reports whether slk shows channelID's conversation
// now: it is slk's conversation, in the channel view, and this frame
// draws its pane (contentPanesDrawn).
func (a *App) conversationShown(channelID string) bool {
	drawn, _ := a.contentPanesDrawn()
	return drawn && a.view == ViewChannels && channelID == a.activeChannelID
}

// ownSendEndsUnreadHold ends the hold of what the user's own message,
// sent from slk and answered by Slack with ts, went into: the thread
// for a reply, the conversation for a message, both for a reply also
// sent to the channel. He answered, so he has read it. As an entry
// does, the end marks what it ends read: the mark is staged at his
// message and goes out by the usual rule. A send into what is not held
// stages nothing, as before. That the Slack app does the same is slk's
// reading: nobody could check it without posting.
//
// A reply also sent to the channel ends its conversation's hold only
// where slk shows that conversation (conversationShown). Sent from the
// Threads view, from another conversation, or with the thread over the
// whole window, it says nothing of what arrived in the conversation
// behind: that hold stays and nothing is staged for it.
func (a *App) ownSendEndsUnreadHold(channelID, threadTS, ts string, alsoToChannel bool) tea.Cmd {
	ended := false
	if threadTS != "" && a.unreadHeld(channelID, threadTS) {
		a.endUnreadHold(channelID, threadTS)
		a.recordThreadMark(channelID, threadTS, ts)
		ended = true
	}
	if a.unreadHeld(channelID, "") && (threadTS == "" || (alsoToChannel && a.conversationShown(channelID))) {
		a.endUnreadHold(channelID, "")
		a.recordChannelMark(channelID, ts)
		ended = true
	}
	if !ended {
		return nil
	}
	return a.scheduleMarkFlush()
}

// ownFileSentEndsUnreadHold ends the hold of what the user's message
// with a file went into, once Slack took it: the conversation for the
// compose box's, the thread for the thread box's. The upload's answer
// names no message, so nothing is staged: the next arrival seen there
// is marked as usual. Neither can have changed since the send: slk
// refuses to leave a conversation while its upload runs, and keeps the
// thread open until it ends (closeThreadAfterUpload).
func (a *App) ownFileSentEndsUnreadHold(conversation, thread bool) {
	if conversation {
		a.endUnreadHold(a.activeChannelID, "")
	}
	if thread {
		a.endUnreadHold(a.threadPanel.ChannelID(), a.threadPanel.ThreadTS())
	}
}
