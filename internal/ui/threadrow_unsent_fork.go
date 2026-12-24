package ui

import (
	"slices"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
)

// A reply someone saw arrive in the open thread leaves the thread's row
// in Threads read (applyThreadsReply), because its mark goes out after
// the wait. When the mark does not go out, Slack holds the thread unread
// and the row says so, by the rule the conversation's unread dot follows
// in the same two places: stored read state is read again. The mark is
// kept, with nobody there when the wait ends (sendPageSeenMarks), or
// dropped, its pane not drawn when the focus returns
// (dropMarksForHiddenPanes).

// showUnsentThreadMarkUnread turns the Threads row of mark's thread
// unread when the mark is past the thread's stored read cursor. A mark
// staged for a thread already read that far (a fetch with no focus,
// markFetchedThreadRead) leaves its row as it is, and so does one whose
// row holds the user's own reply as its newest: his own reply turns no
// row unread (applyThreadsReply). The Threads badge is Slack's own count
// and is not touched.
func (a *App) showUnsentThreadMarkUnread(mark pendingThreadMarkState) {
	if mark.ts <= a.threads.ThreadLastRead(ids.ChannelID(mark.channelID), ids.ThreadTS(mark.threadTS)) {
		return
	}
	rows := a.threadsView.Summaries()
	i := slices.IndexFunc(rows, func(s core.ThreadSummary) bool {
		return s.ChannelID == mark.channelID && s.ThreadTS == mark.threadTS
	})
	if i >= 0 && rows[i].LastReplyBy != a.currentUserID {
		a.threadsView.MarkByThreadTSUnread(mark.channelID, mark.threadTS)
	}
}
