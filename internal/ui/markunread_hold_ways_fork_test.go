package ui

import (
	"errors"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/wintree"
)

// heldConversation is holdApp with the terminal's focus and C1, the
// conversation slk shows, marked unread.
func heldConversation(t *testing.T) (*App, *[]string) {
	t.Helper()
	app, calls := holdApp(t)
	app.currentUserID = "USELF"
	app.Update(tea.FocusMsg{})
	markUnreadByKey(t, app, false)
	return app, calls
}

// Coming back to the held conversation from another view or window is
// entering it, though no conversation is selected on the way: the
// Activity toggle's return, by the key and from the page, a jump that
// lands in it while slk still holds it as its conversation, and ctrl+w
// back to the window that shows it. An arrival seen after that is
// marked.
func TestComingBackToAConversationMarkedUnreadEndsTheHold(t *testing.T) {
	toActivity := func(t *testing.T, app *App) {
		t.Helper()
		_, cmd := app.Update(keyMod('a', tea.ModCtrl))
		update(app, drainCmds(cmd))
		if app.view != ViewActivity {
			t.Fatalf("ctrl+a left view %v, want Activity", app.view)
		}
	}
	for _, way := range []struct {
		name       string
		away, back func(t *testing.T, app *App)
	}{
		{"ctrl+a out of the Activity view", toActivity, func(t *testing.T, app *App) {
			_, cmd := app.Update(keyMod('a', tea.ModCtrl))
			feed(t, app, cmd, 0) // the return's own mark, staged by enterPanesDrawnAgain, goes out on its tick
		}},
		{"the page's ctrl+a out of the Activity view", toActivity, func(t *testing.T, app *App) {
			update(app, pageAct(t, app, gui.Action{Type: gui.ActionToggleActivity, ID: "t1", Target: gui.Target{TeamID: "T1"}, Args: &gui.ToggleActivity{}}))
		}},
		{"a jump from the Threads view to one of its messages", func(t *testing.T, app *App) {
			app.view = ViewThreads
		}, func(t *testing.T, app *App) {
			app.setChannelLookupFuncForTest(func(ids.ChannelID) (string, string, bool) { return "general", "channel", true })
			cmd, took := app.applyLinkNav(&pendingLinkNav{Location: Location{TeamID: "T1", ChannelID: "C1", MessageTS: "3.0"}}, false)
			if !took {
				t.Fatal("slk did not take the jump")
			}
			feed(t, app, cmd, 0)
		}},
		{"ctrl+w back to the window that shows it", func(t *testing.T, app *App) {
			app.setFocusedWindowChannel("C1", "general", "channel") // as its selection records it
			app.CloseThread()                                       // room for a second window
			first := app.focusedWin
			feed(t, app, app.splitWindow(wintree.SplitSideBySide), 0)
			if app.focusedWin == first {
				t.Fatal("slk made no second window")
			}
			app.Update(ChannelSelectedMsg{ID: "C2", Name: "kiosk", Type: "channel"})
		}, func(t *testing.T, app *App) {
			feed(t, app, app.focusWindow(app.wins.Cycle(app.focusedWin, 1)), 0)
		}},
	} {
		t.Run(way.name, func(t *testing.T) {
			app, calls := heldConversation(t)
			way.away(t, app)
			way.back(t, app)
			if app.view != ViewChannels || app.activeChannelID != "C1" {
				t.Fatalf("back in view %v, conversation %s; want C1 shown", app.view, app.activeChannelID)
			}
			*calls = nil
			feed(t, app, arriveIn(app, "C1", "", "10.0"), 0)
			wantMarks(t, calls, "ch:C1/10.0")
		})
	}
}

// The fetch that enters a conversation marks it read when it returns,
// off the update loop (cmd/slk's Fetch asks EntryMarkAllowed). A mark
// unread pressed between the entry and the fetch's return holds that
// mark too; entering the conversation again lets its fetch mark.
func TestTheEntryFetchDoesNotMarkWhatWasMarkedUnreadSinceTheEntry(t *testing.T) {
	app, _ := holdApp(t)
	app.Update(ChannelSelectedMsg{ID: "C2", Name: "kiosk", Type: "channel"}) // its fetch is on its way
	app.Update(MarkUnreadMsg{TeamID: "T1", ChannelID: "C2", BoundaryTS: "0", UnreadCount: 1})
	if app.EntryMarkAllowed("C2") {
		t.Error("the fetch that entered the conversation may mark it read after he marked it unread")
	}
	if !app.EntryMarkAllowed("C1") {
		t.Error("the fetch of a conversation he did not mark unread may not mark it")
	}
	app.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	app.Update(ChannelSelectedMsg{ID: "C2", Name: "kiosk", Type: "channel"})
	if !app.EntryMarkAllowed("C2") {
		t.Error("the fetch may not mark the conversation once he entered it again")
	}
}

// Two more of his own sends end the hold of what they went into: a
// message with a file, whose answer names no message, and a forward
// into the conversation. Neither stages a mark (the upload's answer has
// no ts to stage at); the next arrival seen is marked as usual. A file
// that failed to send leaves the hold.
func TestHisOwnFileOrForwardEndsTheMarkUnreadHold(t *testing.T) {
	t.Run("a message with a file", func(t *testing.T) {
		app, calls := heldConversation(t)
		app.compose.SetUploading(true)
		_, cmd := app.Update(UploadResultMsg{})
		feed(t, app, cmd, 0)
		wantMarks(t, calls)
		feed(t, app, arriveIn(app, "C1", "", "10.0"), 0)
		wantMarks(t, calls, "ch:C1/10.0")
	})
	t.Run("a reply with a file", func(t *testing.T) {
		app, calls := heldConversation(t)
		markUnreadByKey(t, app, true)
		app.threadCompose.SetUploading(true)
		_, cmd := app.Update(UploadResultMsg{})
		feed(t, app, cmd, 0)
		wantMarks(t, calls)
		feed(t, app, arriveIn(app, "C1", "1.0", "10.0"), 0)
		wantMarks(t, calls, "th:C1/1.0/10.0")
		if !app.unreadHeld("C1", "") {
			t.Error("a reply with a file ended the hold of its conversation")
		}
	})
	t.Run("a file that failed to send", func(t *testing.T) {
		app, calls := heldConversation(t)
		app.compose.SetUploading(true)
		_, cmd := app.Update(UploadResultMsg{Err: errors.New("file too large")})
		feed(t, app, cmd, 0)
		feed(t, app, arriveIn(app, "C1", "", "10.0"), 0)
		wantMarks(t, calls)
	})
	t.Run("a forward into the conversation", func(t *testing.T) {
		app, calls := heldConversation(t)
		_, cmd := app.Update(messageForwardedMsg{teamID: "T1", channelID: "C1", destination: "#general",
			message: messages.MessageItem{TS: "9.0", UserID: "USELF", Text: "see this"}})
		feed(t, app, cmd, 0)
		wantMarks(t, calls)
		feed(t, app, arriveIn(app, "C1", "", "10.0"), 0)
		wantMarks(t, calls, "ch:C1/10.0")
	})
}
