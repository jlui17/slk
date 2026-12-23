package ui

import (
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// A thread opened from the Threads view builds its first message from
// the list's summary, which has the text and no edited stamp. Once the
// replies are fetched, that message takes the stamp of its cached row,
// as it takes the time: "(edited)" shows however the thread was opened.
func TestThreadsViewOpen_FirstMessageTakesTheEditedStamp(t *testing.T) {
	a := newWideTestApp(t)
	_, _ = a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	a.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{
		CacheRead: func(ids.ChannelID, ids.ThreadTS) []messages.MessageItem {
			return []messages.MessageItem{{TS: "1.0", ThreadTS: "1.0", UserID: "U1", Text: "first, reworded", Timestamp: "1:00 PM", IsEdited: true}}
		},
	}))
	a.threadVisible = true
	a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", ThreadTS: "1.0", UserID: "U1", Text: "first, reworded"}, nil, "C1", "1.0")

	reply := messages.MessageItem{TS: "1.5", ThreadTS: "1.0", UserID: "U2", Text: "note", Timestamp: "1:02 PM"}
	_, _ = a.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.0", Replies: []messages.MessageItem{reply}})
	if p := a.threadPanel.ParentMsg(); p.Timestamp != "1:00 PM" || !p.IsEdited {
		t.Errorf("after the replies loaded: first message time %q, edited %v; want 1:00 PM and edited", p.Timestamp, p.IsEdited)
	}
}
