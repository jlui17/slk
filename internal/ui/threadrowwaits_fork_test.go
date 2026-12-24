package ui

import (
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// A reply the terminal's focus saw arrive in the open thread leaves the
// thread's row in Threads read, because its mark goes out after the
// wait. When the focus leaves inside the wait no mark goes out, and the
// row turns unread when the wait ends; the focus back sends the mark and
// the row is read again. The row turns unread too when the focus back
// drops the mark, its pane no longer drawn, and when the thread was
// closed meanwhile. A mark kept for his own reply, or staged by a fetch
// of a thread already read, leaves its row read.
func TestFocusLeavingInsideTheWaitTurnsTheThreadsRowUnread(t *testing.T) {
	rowUnread := func(app *App) bool {
		for _, s := range app.threadsView.Summaries() {
			if s.ChannelID == "C1" && s.ThreadTS == "1.0" {
				return s.Unread
			}
		}
		t.Fatal("no row for the thread")
		return false
	}
	start := func(t *testing.T) (*App, *[]string) {
		app, calls, _ := lookApp(t)
		app.markFlushDebounce = time.Millisecond
		app.Update(tea.FocusMsg{}) // the keyboard is in the terminal
		app.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ReplyCount: 1, LastReplyTS: "2.0"}})
		// The thread's stored read cursor: the reply the row holds is
		// read, and a mark sent moves the cursor, as cmd/slk's does.
		cursor := "2.0"
		app.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{
			Mark: func(channelID ids.ChannelID, threadTS ids.ThreadTS, ts ids.MessageTS) core.Cmd {
				*calls = append(*calls, "th:"+string(channelID)+"/"+string(threadTS)+"/"+string(ts))
				cursor = string(ts)
				return func() core.Msg {
					return ThreadMarkedLocalMsg{ChannelID: string(channelID), ThreadTS: string(threadTS), TS: string(ts)}
				}
			},
			ThreadLastRead: func(ids.ChannelID, ids.ThreadTS) string { return cursor },
		}))
		return app, calls
	}
	replyFrom := func(app *App, userID, ts string) tea.Cmd {
		_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: ts, ThreadTS: "1.0", UserID: userID, UserName: "Nadia", Text: "one more"}})
		return cmd
	}
	reply := func(app *App, ts string) tea.Cmd { return replyFrom(app, "U2", ts) }

	for _, c := range []struct {
		name        string
		leave, back tea.Msg
	}{
		{"a blur", tea.BlurMsg{}, tea.FocusMsg{}},
		{"slk's herdr tab is no longer the one viewed", HerdrTabViewMsg{Viewed: false}, HerdrTabViewMsg{Viewed: true}},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, calls := start(t)
			tick := reply(app, "5.0")
			if rowUnread(app) {
				t.Fatal("a reply the focus saw turned its row unread")
			}
			app.Update(c.leave)
			feed(t, app, tick, 0)
			wantMarks(t, calls)
			if !rowUnread(app) {
				t.Error("after the wait the thread's row is read, and Slack holds the thread unread")
			}
			_, cmd := app.Update(c.back)
			feed(t, app, cmd, 0)
			wantMarks(t, calls, "th:C1/1.0/5.0")
			if rowUnread(app) {
				t.Error("with the focus back and the mark sent, the thread's row is still unread")
			}
		})
	}

	// The focus leaves, the thread pane stops being drawn (a resize that
	// stacks the panes), and the focus returns, all inside the wait: the
	// focus back drops the mark of a pane that is not drawn, so no mark
	// goes out and the row turns unread, as the conversation's dot shows.
	t.Run("the thread pane is not drawn when the focus returns", func(t *testing.T) {
		app, calls := start(t)
		tick := reply(app, "5.0")
		app.Update(tea.BlurMsg{})
		for w := app.width; ; w -= 10 {
			if w < 40 {
				t.Fatal("no width leaves the open thread off screen")
			}
			app.Update(tea.WindowSizeMsg{Width: w, Height: 40})
			if _, threadDrawn := app.contentPanesDrawn(); !threadDrawn {
				break
			}
		}
		_, cmd := app.Update(tea.FocusMsg{})
		feed(t, app, cmd, 0)
		feed(t, app, tick, 0)
		wantMarks(t, calls)
		if !rowUnread(app) {
			t.Error("the mark was dropped with its pane off screen and the thread's row is read, and Slack holds the thread unread")
		}
	})

	// The thread is closed inside the wait, after the focus left: the
	// mark stays staged, and the row turns unread when the wait ends.
	t.Run("the thread is closed inside the wait", func(t *testing.T) {
		app, calls := start(t)
		tick := reply(app, "5.0")
		app.Update(tea.BlurMsg{})
		app.CloseThread()
		feed(t, app, tick, 0)
		wantMarks(t, calls)
		if !rowUnread(app) {
			t.Error("after the wait the closed thread's row is read, and Slack holds the thread unread")
		}
	})

	// His own reply never turns a row unread: its mark kept leaves the
	// row read, as its arrival did.
	t.Run("a reply of his own", func(t *testing.T) {
		app, calls := start(t)
		app.currentUserID = "USELF"
		tick := replyFrom(app, "USELF", "5.0")
		app.Update(tea.BlurMsg{})
		feed(t, app, tick, 0)
		wantMarks(t, calls)
		if rowUnread(app) {
			t.Error("his own reply, its mark kept, turned the thread's row unread")
		}
	})

	t.Run("a fetch of a thread already read", func(t *testing.T) {
		app, calls := start(t)
		// A reply the focus saw is marked read, in time.
		feed(t, app, reply(app, "5.0"), 0)
		wantMarks(t, calls, "th:C1/1.0/5.0")
		// A message in the conversation arms the terminal's tick; the
		// focus leaves, and a fetch of the thread (a reconnect's)
		// stages its mark again before the tick.
		_, tick := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "6.0", UserID: "U2"}})
		app.Update(tea.BlurMsg{})
		app.recordThreadMark("C1", "1.0", "5.0") // what markFetchedThreadRead stages with no focus
		feed(t, app, tick, 0)
		wantMarks(t, calls, "th:C1/1.0/5.0")
		if rowUnread(app) {
			t.Error("a mark kept for a thread already read turned its row unread")
		}
	})
}
