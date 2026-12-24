package ui

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// holdApp is lookApp with a Slack that accepts every mark unread.
func holdApp(t *testing.T) (*App, *[]string) {
	t.Helper()
	app, calls, _ := lookApp(t)
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
			return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n}
		},
	}))
	return app, calls
}

// arriveIn is someone else's message arriving in channel, or in its
// thread; the cmd is the tick it arms, if any.
func arriveIn(app *App, channel, thread, ts string) tea.Cmd {
	_, cmd := app.Update(NewMessageMsg{ChannelID: channel, Message: messages.MessageItem{TS: ts, ThreadTS: thread, UserID: "U2", UserName: "Nadia", Text: "one more"}})
	return cmd
}

// markUnreadByKey is U, run to Slack's answer, on message 3.0 of the
// conversation slk shows, or on the newest reply of its open thread.
func markUnreadByKey(t *testing.T, app *App, thread bool) {
	t.Helper()
	if thread {
		app.focusedPanel = PanelThread
		app.threadPanel.SelectByIndex(len(app.threadPanel.Replies()) - 1)
	} else {
		app.focusedPanel = PanelMessages
		if !app.messagepane.SelectByTS("3.0") {
			t.Fatal("no message 3.0 in the pane")
		}
	}
	_, cmd := app.Update(keyPress('U'))
	runUnread(app, cmd)
}

// pageMarksUnread is the page's mark unread from message ts of the
// conversation, or of its thread, run to Slack's answer. Only the mark
// unread it asks for is run on: the page's listener, which the action's
// commands also hold, waits for the page's next action.
func pageMarksUnread(t *testing.T, app *App, thread, ts string) {
	t.Helper()
	_, act := app.Update(pageActionMsg(app, markUnreadOf(thread, ts)))
	for _, m := range drainCmds(act) {
		if m, ok := m.(MarkUnreadMsg); ok {
			_, call := app.Update(m)
			runUnread(app, call)
			return
		}
	}
	t.Fatal("the page's action asked for no mark unread")
}

// After a mark unread, slk stages no read mark for that conversation or
// thread while the user stays in it, as the Slack app keeps a
// conversation marked unread while it stays open: an arrival someone
// sees there sends no mark, from the terminal's focus or from a page
// someone looks at, and neither does a fetch of the open thread that slk
// makes on its own. What was not marked unread marks as before.
func TestMarkedUnreadStaysUnreadWhileHeStays(t *testing.T) {
	t.Run("the conversation, seen by the terminal's focus", func(t *testing.T) {
		app, calls := holdApp(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		feed(t, app, arriveIn(app, "C1", "", "9.0"), 0)
		wantMarks(t, calls)
		// Its thread was not marked unread: a reply seen there is marked.
		feed(t, app, arriveIn(app, "C1", "1.0", "9.5"), 0)
		wantMarks(t, calls, "th:C1/1.0/9.5")
	})
	t.Run("the conversation, seen on a page someone looks at", func(t *testing.T) {
		app, calls := holdApp(t)
		report(t, app, look("p1", "C1/", "C1/1.0"))
		pageMarksUnread(t, app, "", "3.0")
		feed(t, app, arriveIn(app, "C1", "", "9.0"), 0)
		wantMarks(t, calls)
	})
	t.Run("the thread, seen by the terminal's focus", func(t *testing.T) {
		app, calls := holdApp(t)
		app.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ReplyCount: 1, LastReplyTS: "2.0"}})
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, true)
		feed(t, app, arriveIn(app, "C1", "1.0", "9.0"), 0)
		wantMarks(t, calls)
		if rows := app.threadsView.Summaries(); !rows[0].Unread {
			t.Error("the thread's row in Threads is read after a reply arrived in the thread he marked unread")
		}
		// A fetch of the open thread that slk makes on its own (a
		// reconnect's) marks nothing either.
		_, cmd := app.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.0", Replies: []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserID: "U2"}, {TS: "9.0", ThreadTS: "1.0", UserID: "U2"}}})
		feed(t, app, cmd, 0)
		wantMarks(t, calls)
		// Its conversation was not marked unread: an arrival seen there
		// is marked.
		feed(t, app, arriveIn(app, "C1", "", "9.5"), 0)
		wantMarks(t, calls, "ch:C1/9.5")
	})
	t.Run("the thread, seen on a page someone looks at", func(t *testing.T) {
		app, calls := holdApp(t)
		report(t, app, look("p1", "C1/", "C1/1.0"))
		pageMarksUnread(t, app, "1.0", "2.0")
		feed(t, app, arriveIn(app, "C1", "1.0", "9.0"), 0)
		wantMarks(t, calls)
	})
	t.Run("the thread, when Slack refuses the mark unread", func(t *testing.T) {
		// The refused answer turns no row unread, so the row is the
		// arrival's own: slk did not count it as seen.
		app, calls := holdApp(t)
		app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
			MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
				return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n, Err: errors.New("ratelimited")}
			},
		}))
		app.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ReplyCount: 1, LastReplyTS: "2.0"}})
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, true)
		if rows := app.threadsView.Summaries(); rows[0].Unread {
			t.Fatal("the refused mark unread turned the thread's row unread by itself")
		}
		feed(t, app, arriveIn(app, "C1", "1.0", "9.0"), 0)
		wantMarks(t, calls)
		if rows := app.threadsView.Summaries(); !rows[0].Unread {
			t.Error("the thread's row in Threads is read after a reply arrived in the thread he marked unread")
		}
	})
	t.Run("a send of his that failed leaves the hold", func(t *testing.T) {
		app, calls := holdApp(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		_, cmd := app.Update(MessageSendFailedMsg{ChannelID: "C1", LocalTS: "local:1", Reason: "channel_not_found"})
		feed(t, app, cmd, 0)
		feed(t, app, arriveIn(app, "C1", "", "9.0"), 0)
		wantMarks(t, calls)
	})
}

// The conversation he marked unread keeps its unread dot when a message
// arrives there under his eyes, in the terminal's list and the page's,
// and no mark goes out. A mark unread Slack refused holds the same: with
// nothing written by its answer, the dot is the arrival's own, which
// slk did not count as seen.
func TestMarkedUnreadKeepsItsDotWhenAMessageArrives(t *testing.T) {
	for name, refused := range map[string]bool{"Slack takes the mark unread": false, "Slack refuses the mark unread": true} {
		t.Run(name, func(t *testing.T) {
			reads := &listReads{state: map[string]core.ReadState{}}
			app, _ := listApp(t, reads, listItems...)
			app.markFlushDebounce = time.Millisecond
			marks := 0
			setChannelFuncsForTest(app, core.ChannelServiceFuncs{
				MarkRead: func(ch ids.ChannelID, _ ids.MessageTS) core.Msg {
					marks++
					delete(reads.state, string(ch))
					return ChannelMarkedReadMsg{ChannelID: string(ch)}
				},
			})
			app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
				MarkUnread: func(ch ids.ChannelID, _ ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
					if refused {
						return MessageMarkedUnreadMsg{ChannelID: string(ch), BoundaryTS: string(boundary), UnreadCount: n, Err: errors.New("ratelimited")}
					}
					reads.state[string(ch)] = core.ReadState{HasUnread: true} // as cmd/slk writes it
					return MessageMarkedUnreadMsg{ChannelID: string(ch), BoundaryTS: string(boundary), UnreadCount: n}
				},
			}))
			dots := func() (page, terminal bool) {
				html, _ := pageListHTML(t, app)
				for _, line := range strings.Split(screenText(app), "\n") {
					if at := strings.Index(line, "kiosk-app"); at >= 0 {
						terminal = terminal || strings.Contains(line[at:min(len(line), at+40)], "●")
					}
				}
				return c1Unread(html), terminal
			}
			app.Update(tea.FocusMsg{})
			_, call := app.Update(MarkUnreadMsg{TeamID: "T1", ChannelID: "C1", BoundaryTS: "0", UnreadCount: 1})
			runUnread(app, call)
			reads.state["C1"] = core.ReadState{HasUnread: true} // what the socket's handler writes ahead of the arrival
			_, tick := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
			feed(t, app, tick, 0)
			if page, terminal := dots(); marks != 0 || !page || !terminal {
				t.Errorf("after an arrival in the conversation he marked unread: %d marks, the page's dot %v, the terminal's %v; want no mark and the dot", marks, page, terminal)
			}
		})
	}
}

// The hold ends when he leaves and enters again: the conversation when
// it is entered, the thread when the thread panel comes to show it.
// From then on it marks as any other does. A second conversation was
// never held.
func TestMarkedUnreadMarksAgainOnceEnteredAgain(t *testing.T) {
	t.Run("the conversation", func(t *testing.T) {
		app, calls := holdApp(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		feed(t, app, arriveIn(app, "C1", "", "8.0"), 0)
		wantMarks(t, calls) // held while he stays
		app.Update(ChannelSelectedMsg{ID: "C2", Name: "kiosk", Type: "channel"})
		feed(t, app, arriveIn(app, "C2", "", "9.0"), 0)
		wantMarks(t, calls, "ch:C2/9.0") // the second conversation marks as ever
		app.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
		feed(t, app, arriveIn(app, "C1", "", "10.0"), 0)
		wantMarks(t, calls, "ch:C2/9.0", "ch:C1/10.0")
	})
	t.Run("the thread", func(t *testing.T) {
		app, calls := holdApp(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, true)
		feed(t, app, arriveIn(app, "C1", "1.0", "8.0"), 0)
		wantMarks(t, calls) // held while he stays
		app.CloseThread()
		feed(t, app, app.openThreadPanel(channelMessages()[0], "C1", "1.0"), 0)
		// The entry's own fetch marks the thread read, as any open does.
		_, cmd := app.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.0", Replies: []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserID: "U2"}}})
		feed(t, app, cmd, 0)
		wantMarks(t, calls, "th:C1/1.0/2.0")
		feed(t, app, arriveIn(app, "C1", "1.0", "9.0"), 0)
		wantMarks(t, calls, "th:C1/1.0/2.0", "th:C1/1.0/9.0")
	})
}

// His own message sent into what he marked unread ends the hold, as
// entering it again does: he answered, so he has read it. Its read mark
// is staged at his message and goes out by the usual rule, and arrivals
// after it mark as usual. Another person's arrival before it still sends
// nothing. A reply ends its thread's hold and a message its
// conversation's; a reply also sent to the channel ends both.
func TestHisOwnSendEndsTheMarkUnreadHold(t *testing.T) {
	sent := func(ts string) MessageSentMsg {
		return MessageSentMsg{ChannelID: "C1", Message: messages.MessageItem{TS: ts, UserID: "USELF", Text: "on it"}}
	}
	replied := func(ts string, broadcast bool) ThreadReplySentMsg {
		return ThreadReplySentMsg{ChannelID: "C1", ThreadTS: "1.0", Broadcast: broadcast, Message: messages.MessageItem{TS: ts, ThreadTS: "1.0", UserID: "USELF", Text: "on it"}}
	}
	send := func(t *testing.T, app *App, msg tea.Msg) {
		t.Helper()
		_, cmd := app.Update(msg)
		feed(t, app, cmd, 0)
	}
	start := func(t *testing.T) (*App, *[]string) {
		app, calls := holdApp(t)
		app.currentUserID = "USELF"
		return app, calls
	}

	t.Run("a message into the conversation", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		feed(t, app, arriveIn(app, "C1", "", "8.0"), 0)
		wantMarks(t, calls) // another person's arrival: still held
		send(t, app, sent("9.0"))
		wantMarks(t, calls, "ch:C1/9.0")
		feed(t, app, arriveIn(app, "C1", "", "10.0"), 0)
		wantMarks(t, calls, "ch:C1/9.0", "ch:C1/10.0")
	})
	t.Run("a message sent from the page", func(t *testing.T) {
		app, calls := start(t)
		report(t, app, look("p1", "C1/", "C1/1.0"))
		pageMarksUnread(t, app, "", "3.0")
		send(t, app, sent("9.0")) // the page's send is answered by the same message
		wantMarks(t, calls, "ch:C1/9.0")
	})
	t.Run("a reply into the thread", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		markUnreadByKey(t, app, true)
		feed(t, app, arriveIn(app, "C1", "1.0", "8.0"), 0)
		wantMarks(t, calls) // another person's reply: still held
		send(t, app, replied("9.0", false))
		wantMarks(t, calls, "th:C1/1.0/9.0")
		feed(t, app, arriveIn(app, "C1", "1.0", "10.0"), 0)
		wantMarks(t, calls, "th:C1/1.0/9.0", "th:C1/1.0/10.0")
		// The reply did not end the conversation's hold.
		feed(t, app, arriveIn(app, "C1", "", "11.0"), 0)
		wantMarks(t, calls, "th:C1/1.0/9.0", "th:C1/1.0/10.0")
	})
	t.Run("a reply also sent to the channel", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		markUnreadByKey(t, app, true)
		send(t, app, replied("9.0", true))
		wantMarks(t, calls, "th:C1/1.0/9.0", "ch:C1/9.0")
	})
	t.Run("a reply also sent to the channel, from where slk does not show that conversation", func(t *testing.T) {
		// He left C1, which he had marked unread, and answers its
		// thread from another conversation: what arrived in C1
		// meanwhile he has not seen, so its hold stays and nothing is
		// staged for it.
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		app.Update(ChannelSelectedMsg{ID: "C2", Name: "kiosk", Type: "channel"})
		feed(t, app, app.openThreadPanel(channelMessages()[0], "C1", "1.0"), 0)
		*calls = nil
		send(t, app, replied("9.0", true))
		wantMarks(t, calls)
		if !app.unreadHeld("C1", "") {
			t.Error("the reply ended the hold of a conversation slk does not show")
		}
	})
	t.Run("a reply also sent to the channel, with the thread over the whole window", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		markUnreadByKey(t, app, false)
		app.ToggleThreadFullscreen()
		if channel, _ := app.contentPanesDrawn(); channel {
			t.Fatal("the zoomed thread left the conversation drawn")
		}
		send(t, app, replied("9.0", true))
		wantMarks(t, calls)
		if !app.unreadHeld("C1", "") {
			t.Error("the reply ended the hold of a conversation slk does not draw")
		}
	})
	t.Run("a message into a conversation not held stages nothing, as before", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		send(t, app, sent("9.0"))
		wantMarks(t, calls)
	})
}

// The hold is kept in no file: a slk started again knows nothing of it.
// It enters the conversation as a fresh open does, and an arrival seen
// there is marked. The test can only show that a new App has no hold;
// that nothing writes the hold anywhere is known by reading
// markunread_hold_fork.go, not by a test of what slk saves.
func TestARestartForgetsWhatWasMarkedUnread(t *testing.T) {
	app, calls := holdApp(t)
	app.Update(tea.FocusMsg{})
	markUnreadByKey(t, app, false)
	feed(t, app, arriveIn(app, "C1", "", "9.0"), 0)
	wantMarks(t, calls)

	again, calls := holdApp(t) // slk started again, in the same conversation
	again.Update(tea.FocusMsg{})
	feed(t, again, arriveIn(again, "C1", "", "10.0"), 0)
	wantMarks(t, calls, "ch:C1/10.0")
}

// An app's Messages tab coming in front is an entry of its DM, and marks
// it read as one: it ends the hold of a mark unread made there, so the
// next arrival is marked as before.
func TestAppMessagesTabShownEndsTheMarkUnreadHold(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	a.markFlushDebounce = time.Millisecond
	marks := marksOf(a)
	selectColony(a)
	homeKey(a, "m")
	if a.view != ViewChannels {
		t.Fatalf("m left view %v, want the Messages tab", a.view)
	}
	sendAll(a, MarkUnreadMsg{TeamID: "T1", ChannelID: "D1", BoundaryTS: "0", UnreadCount: 1})
	*marks = nil
	arrivesBehindHome(a, svc, "1700000100.000200") // the Messages tab is in front
	if len(*marks) != 0 || a.pendingChannelMark.ts != "" {
		t.Fatalf("an arrival in the DM he marked unread: marks %v, staged %q; want none", *marks, a.pendingChannelMark.ts)
	}
	homeKey(a, "m") // to the Home
	homeKey(a, "m") // and back: the DM is entered again, and marked
	*marks = nil
	arrivesBehindHome(a, svc, "1700000200.000200")
	if want := []string{"T1 D1 1700000200.000200"}; !slices.Equal(*marks, want) {
		t.Errorf("marks after an arrival once the Messages tab came in front again = %v, want %v", *marks, want)
	}
}
