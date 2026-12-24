package ui

// dropStagedMarkOf drops the read mark staged for the conversation
// (threadTS "") or the thread that a mark unread names, so that no
// flush, the terminal's or the page's, marks it read again behind the
// user's mark unread. The press drops it, ahead of the call to Slack: a
// tick between the two would send the read mark after the mark unread.
// From the press on nothing more is staged for it (holdUnread).
//
// The conversation's read state is read again, as where a mark is
// dropped for a pane not drawn (dropMarksForHiddenPanes): the arrival
// drew no dot because its mark was on its way, and should Slack refuse
// the mark unread the conversation is unread all the same. For a
// thread, likewise, the row in Threads turns unread
// (showUnsentThreadMarkUnread): the reply left it read, its mark on its
// way.
func (a *App) dropStagedMarkOf(channelID, threadTS string) {
	if threadTS != "" {
		if p := a.pendingThreadMark; p.channelID == channelID && p.threadTS == threadTS {
			a.showUnsentThreadMarkUnread(p)
			a.pendingThreadMark = pendingThreadMarkState{}
		}
		return
	}
	if a.pendingChannelMark.channelID == channelID {
		a.pendingChannelMark = pendingChannelMarkState{}
		a.notifyReadStateChanged()
	}
}
