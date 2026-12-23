package ui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// A row made while its author's name was unknown carries the id as the
// name, and asks for the name. The answer can reach the App before the
// row does: the fetch that made the row is still writing the cache
// (with another connection writing it, in 20 of 20 fetches). The name
// then patched the rows the panes held, which were not these, and the
// rows arrived and kept the id for as long as they were shown.
//
// Each case is a way a row reaches a pane after its author's name did.
func TestNameArrivedBeforeItsRows(t *testing.T) {
	ben := func(ts, text string) messages.MessageItem {
		return messages.MessageItem{TS: ts, UserID: "U0BEN", UserName: "U0BEN", Text: text, Timestamp: "9:28 AM"}
	}
	cleo := func(ts, text string) messages.MessageItem {
		return messages.MessageItem{TS: ts, UserID: "U0CLEO", UserName: "cleo", Text: text, Timestamp: "9:29 AM"}
	}
	parent := cleo("1700000100.000100", "Who is on site to sign for the delivery?")
	parent.ThreadTS, parent.ReplyCount = parent.TS, 1

	for _, c := range []struct {
		how  string
		rows func(a *App)
	}{
		{"a conversation's history", func(a *App) {
			a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{ben("1700000050.000100", "The kiosk screens arrive on Thursday.")}})
		}},
		{"an older page of history", func(a *App) {
			a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{parent}})
			a.Update(OlderMessagesLoadedMsg{ChannelID: "C1", AnchorTS: parent.TS, Messages: []messages.MessageItem{ben("1700000050.000100", "The kiosk screens arrive on Thursday.")}})
		}},
		{"a message that arrives", func(a *App) {
			a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{parent}})
			a.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Message: ben("1700000200.000100", "The kiosk screens arrive on Thursday.")})
		}},
		{"a thread's replies", func(a *App) {
			a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{parent}})
			a.messagepane.SelectByTS(parent.TS)
			drainCmd(a.openThreadForSelectedMessage())
			reply := ben("1700000150.000100", "The kiosk screens arrive on Thursday.")
			reply.ThreadTS = parent.TS
			a.Update(ThreadRepliesLoadedMsg{ThreadTS: parent.TS, Replies: []messages.MessageItem{reply}})
		}},
		{"a reply that arrives in the open thread", func(a *App) {
			a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{parent}})
			a.messagepane.SelectByTS(parent.TS)
			drainCmd(a.openThreadForSelectedMessage())
			a.Update(ThreadRepliesLoadedMsg{ThreadTS: parent.TS})
			reply := ben("1700000150.000100", "The kiosk screens arrive on Thursday.")
			reply.ThreadTS = parent.TS
			a.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Message: reply})
		}},
	} {
		t.Run(c.how, func(t *testing.T) {
			a := newTestApp(t, withSize(160, 40), withActiveTeam("T1"), withActiveChannel("C1"))
			a.setThreadFetcherForTest(func(ids.ChannelID, ids.ThreadTS) core.Msg { return nil })
			a.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0BEN", DisplayName: "ben", Username: "ben"})
			c.rows(a)
			screen := screenText(a)
			if !strings.Contains(screen, "The kiosk screens arrive on Thursday.") {
				t.Fatalf("the message is not on screen:\n%s", screen)
			}
			if strings.Contains(screen, "U0BEN") || !strings.Contains(screen, "ben") {
				t.Errorf("the message's author is shown by id, with the name already known:\n%s", screen)
			}
		})
	}
}
