package ui

import (
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// The Threads row of a reply that arrives in the open thread is read
// only when someone is known to see the reply, by the rule that sends
// its mark (arrivalSeen): the terminal's focus where a mark goes out on
// it (inside tmux once tmux has reported one, and while slk's herdr tab
// is the one viewed), or a page someone looks at that shows the thread.
// Where no mark goes out on the terminal's focus, Slack holds the thread
// unread, and so does the row, from the arrival on; once the mark is
// sent the row is read.
func TestAReplyNobodyIsKnownToSeeTurnsTheThreadsRowUnread(t *testing.T) {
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
		app.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ReplyCount: 1, LastReplyTS: "2.0"}})
		return app, calls
	}
	reply := func(app *App) tea.Cmd {
		_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", ThreadTS: "1.0", UserID: "U2", UserName: "Nadia", Text: "one more"}})
		return cmd
	}

	for _, c := range []struct {
		name   string
		assume func(*App) // the terminal takes itself to have the focus, and no mark goes out on it
		prove  tea.Msg    // what lets the mark out
	}{
		{"tmux has reported no focus", func(app *App) {
			app.inTmux, app.focusEverReported, app.terminalFocused = true, false, true
		}, tea.FocusMsg{}},
		{"slk's herdr tab is not the one viewed", func(app *App) {
			app.Update(tea.FocusMsg{})
			app.Update(HerdrTabViewMsg{Viewed: false})
		}, HerdrTabViewMsg{Viewed: true}},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, calls := start(t)
			c.assume(app)
			tick := reply(app)
			if !rowUnread(app) {
				t.Error("the reply left the thread's row read, and no mark goes out for it")
			}
			feed(t, app, tick, 0)
			wantMarks(t, calls)
			if !rowUnread(app) {
				t.Error("after the wait the thread's row is read, and Slack holds the thread unread")
			}
			_, cmd := app.Update(c.prove)
			feed(t, app, cmd, 0)
			wantMarks(t, calls, "th:C1/1.0/5.0")
			if rowUnread(app) {
				t.Error("with the mark sent, the thread's row is still unread")
			}
		})
	}

	// The terminal has no focus and a page someone looks at shows the
	// thread: the reply is seen, its row stays read, and the page's tick
	// sends the mark.
	t.Run("a page someone looks at shows the thread", func(t *testing.T) {
		app, calls := start(t)
		report(t, app, look("p1", "C1/", "C1/1.0"))
		tick := reply(app)
		if rowUnread(app) {
			t.Error("a reply a looked-at page shows turned the thread's row unread")
		}
		feed(t, app, tick, 0)
		wantMarks(t, calls, "th:C1/1.0/5.0")
		if rowUnread(app) {
			t.Error("with the mark sent, the thread's row is unread")
		}
	})

	// The page's look ends inside the wait: the page's tick sends
	// nothing, the mark is kept, and the row turns unread.
	t.Run("the page's look ends inside the wait", func(t *testing.T) {
		app, calls := start(t)
		report(t, app, look("p1", "C1/", "C1/1.0"))
		tick := reply(app)
		report(t, app, look("p1"))
		feed(t, app, tick, 0)
		wantMarks(t, calls)
		if !rowUnread(app) {
			t.Error("after the wait the thread's row is read, and Slack holds the thread unread")
		}
	})
}
