package ui

import (
	"errors"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// An arrival someone saw stages a read mark that goes out after the
// wait. A mark unread inside the wait, of the conversation or of the
// thread, drops the mark staged for it, from the press on: the tick
// sends nothing for it, whether it fires before Slack answers the mark
// unread or after, in the terminal and from the page. An arrival while
// Slack's answer is on its way stages nothing: the hold begins at the
// press (markunread_hold_fork.go). The other
// one's staged mark still goes out.
func TestMarkUnreadDropsTheStagedReadMark(t *testing.T) {
	start := func(t *testing.T) (*App, *[]string) {
		app, calls, _ := lookApp(t)
		app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
			MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
				return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n}
			},
		}))
		return app, calls
	}
	arrive := func(app *App, thread, ts string) tea.Cmd {
		_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: ts, ThreadTS: thread, UserID: "U2", UserName: "Nadia", Text: "one more"}})
		return cmd
	}
	// asked hands slk the mark unread that cmd carries, and returns the
	// call to Slack it starts, not yet run.
	asked := func(t *testing.T, app *App, cmd tea.Cmd) tea.Cmd {
		t.Helper()
		for _, m := range drainCmds(cmd) {
			if m, ok := m.(MarkUnreadMsg); ok {
				_, call := app.Update(m)
				return call
			}
		}
		t.Fatal("nothing asked for a mark unread")
		return nil
	}
	// pressU is U on the conversation's newest message, or on the
	// thread's newest reply.
	pressU := func(t *testing.T, app *App, thread bool) tea.Cmd {
		t.Helper()
		if thread {
			app.focusedPanel = PanelThread
			app.threadPanel.SelectByIndex(len(app.threadPanel.Replies()) - 1)
		} else {
			app.focusedPanel = PanelMessages
			if !app.messagepane.SelectByTS("9.0") {
				t.Fatal("the arrival is not in the pane")
			}
		}
		_, cmd := app.Update(keyPress('U'))
		return asked(t, app, cmd)
	}

	for _, c := range []struct {
		name, thread string
	}{{"the conversation", ""}, {"the thread", "1.0"}} {
		t.Run(c.name+", the tick before Slack's answer", func(t *testing.T) {
			app, calls := start(t)
			app.Update(tea.FocusMsg{})
			tick := arrive(app, c.thread, "9.0")
			call := pressU(t, app, c.thread != "")
			feed(t, app, tick, 0)
			wantMarks(t, calls)
			runUnread(app, call)
			wantMarks(t, calls)
		})
		t.Run(c.name+", the tick after Slack's answer", func(t *testing.T) {
			app, calls := start(t)
			app.Update(tea.FocusMsg{})
			tick := arrive(app, c.thread, "9.0")
			runUnread(app, pressU(t, app, c.thread != ""))
			feed(t, app, tick, 0)
			wantMarks(t, calls)
		})
		t.Run(c.name+", from the page", func(t *testing.T) {
			app, calls := start(t)
			report(t, app, look("p1", "C1/", "C1/1.0"))
			tick := arrive(app, c.thread, "9.0")
			_, act := app.Update(pageActionMsg(app, markUnreadOf(c.thread, "9.0")))
			call := asked(t, app, act)
			feed(t, app, tick, 0)
			wantMarks(t, calls)
			runUnread(app, call)
			wantMarks(t, calls)
		})
		t.Run(c.name+", an arrival while Slack's answer is on its way", func(t *testing.T) {
			app, calls := start(t)
			app.Update(tea.FocusMsg{})
			tick := arrive(app, c.thread, "9.0")
			call := pressU(t, app, c.thread != "")
			arrive(app, c.thread, "10.0")
			runUnread(app, call)
			feed(t, app, tick, 0)
			wantMarks(t, calls)
		})
	}

	t.Run("the thread's mark unread leaves the conversation's mark", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		tick := arrive(app, "", "9.0")
		arrive(app, "1.0", "9.5")
		runUnread(app, pressU(t, app, true))
		feed(t, app, tick, 0)
		wantMarks(t, calls, "ch:C1/9.0")
	})
	t.Run("the conversation's mark unread leaves the thread's mark", func(t *testing.T) {
		app, calls := start(t)
		app.Update(tea.FocusMsg{})
		tick := arrive(app, "", "9.0")
		arrive(app, "1.0", "9.5")
		runUnread(app, pressU(t, app, false))
		feed(t, app, tick, 0)
		wantMarks(t, calls, "th:C1/1.0/9.5")
	})
}

// A mark unread Slack refuses has still dropped the staged mark, so
// Slack holds the conversation unread with what arrived: its dot shows,
// in the page's list and the terminal's, where the seen arrival drew
// none.
func TestMarkUnreadRefusedShowsTheDot(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{}}
	app, _ := listApp(t, reads, listItems...)
	app.markFlushDebounce = time.Millisecond
	marks := 0
	setChannelFuncsForTest(app, core.ChannelServiceFuncs{
		MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { marks++; return nil },
	})
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
			return MessageMarkedUnreadMsg{ChannelID: string(ch), BoundaryTS: string(boundary), UnreadCount: n, Err: errors.New("ratelimited")}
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
	reads.state["C1"] = core.ReadState{HasUnread: true} // what the socket's handler writes first
	_, tick := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
	if page, terminal := dots(); page || terminal {
		t.Fatalf("an arrival the focus saw drew its dot: the page's %v, the terminal's %v", page, terminal)
	}
	_, call := app.Update(MarkUnreadMsg{TeamID: "T1", ChannelID: "C1", BoundaryTS: "0", UnreadCount: 1})
	runUnread(app, call)
	feed(t, app, tick, 0)
	if page, terminal := dots(); marks != 0 || !page || !terminal {
		t.Errorf("after a mark unread Slack refused: %d marks, the page's dot %v, the terminal's %v; want no mark and the dot", marks, page, terminal)
	}
}

// The same for a thread. A reply seen arriving left the thread's row in
// Threads read, its mark on its way. The mark unread drops that mark,
// so Slack holds the thread unread whether or not it takes the mark
// unread: the row turns unread at the press, and stays so when Slack
// refuses.
func TestMarkUnreadRefusedTurnsTheThreadsRowUnread(t *testing.T) {
	app, calls, _ := lookApp(t)
	app.markFlushDebounce = time.Millisecond
	app.Update(tea.FocusMsg{})
	app.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ReplyCount: 1, LastReplyTS: "2.0"}})
	app.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{
		Mark: func(channelID ids.ChannelID, threadTS ids.ThreadTS, ts ids.MessageTS) core.Cmd {
			*calls = append(*calls, "th:"+string(channelID)+"/"+string(threadTS)+"/"+string(ts))
			return nil
		},
		ThreadLastRead: func(ids.ChannelID, ids.ThreadTS) string { return "2.0" }, // the reply the row holds is read
	}))
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
			return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n, Err: errors.New("ratelimited")}
		},
	}))
	rowUnread := func() bool { return app.threadsView.Summaries()[0].Unread }

	_, tick := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", ThreadTS: "1.0", UserID: "U2", UserName: "Nadia", Text: "one more"}})
	if rowUnread() {
		t.Fatal("a reply the focus saw turned its row unread")
	}
	_, call := app.Update(MarkUnreadMsg{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", BoundaryTS: "2.0", UnreadCount: 1})
	runUnread(app, call)
	feed(t, app, tick, 0)
	wantMarks(t, calls)
	if !rowUnread() {
		t.Error("after a mark unread Slack refused, the thread's row in Threads is read, and Slack holds the thread unread with the reply")
	}
}
