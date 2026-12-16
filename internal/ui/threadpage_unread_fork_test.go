package ui

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// unreadApp is columnsApp with a fake MarkUnread that records each call
// as "unread <channel> <thread> <boundary> <count>" and answers as Slack
// does, or with err.
func unreadApp(t *testing.T, err error) (app *App, calls *[]string, pageURL string) {
	t.Helper()
	app, _, pageURL = columnsApp(t)
	calls = &[]string{}
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		MarkUnread: func(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
			*calls = append(*calls, fmt.Sprintf("unread %s %s %s %d", ch, thread, boundary, n))
			return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n, Err: err}
		},
	}))
	return app, calls, pageURL
}

// pageActAll is pageAct with what its commands answer run back through
// slk, as the program would (runUnread).
func pageActAll(t *testing.T, app *App, act gui.Action) {
	t.Helper()
	for _, m := range pageAct(t, app, act) {
		_, cmd := app.Update(m)
		runUnread(app, cmd)
	}
}

// runUnread runs cmd and hands what it answers back to app, to the end,
// as feed does, but leaves unrun the timer that clears the terminal's
// "Marked unread" toast: it would only wait.
func runUnread(app *App, cmd tea.Cmd) {
	for _, m := range drainCmds(cmd) {
		_, next := app.Update(m)
		switch m.(type) {
		case statusbar.MarkedUnreadMsg, statusbar.MarkUnreadFailedMsg:
			continue
		}
		runUnread(app, next)
	}
}

func markUnreadOf(thread, ts string) gui.Action {
	return gui.Action{Type: gui.ActionMarkUnread, ID: "u1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: thread, MessageTS: ts}, Args: &gui.MarkUnread{}}
}

// unreadState is what a mark unread leaves: what Slack was asked, and
// where slk's unread lines in the messages pane and the thread now are.
type unreadState struct {
	calls                string
	channelLine, thrLine string
}

func unreadStateOf(app *App, calls *[]string) unreadState {
	return unreadState{strings.Join(*calls, "; "), app.messagepane.LastReadTS(), app.threadPanel.LastReadTS()}
}

// Mark unread from the page asks Slack what U on the same message asks,
// and leaves slk's unread lines where U leaves them, for each message of
// the channel and each reply of the thread.
func TestPageMarkUnreadMatchesTheUKey(t *testing.T) {
	for _, tc := range []struct {
		name, thread, ts string
		reply            int // the reply's index in the thread panel, for the key
	}{
		{"the conversation's first message", "", "1.0", 0},
		{"a message in the conversation", "", "5.0", 0},
		{"the conversation's last message", "", "6.0", 0},
		{"the first reply", "1.0", "2.0", 0},
		{"a later reply", "1.0", "3.0", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			keyApp, keyCalls, _ := unreadApp(t, nil)
			if tc.thread == "" {
				keyApp.focusedPanel = PanelMessages
				if !keyApp.messagepane.SelectByTS(tc.ts) {
					t.Fatalf("no message %s in the pane", tc.ts)
				}
			} else {
				keyApp.focusedPanel = PanelThread
				keyApp.threadPanel.SelectByIndex(tc.reply)
			}
			_, cmd := keyApp.Update(keyPress('U'))
			runUnread(keyApp, cmd)

			pageApp, pageCalls, pageURL := unreadApp(t, nil)
			before := terminalOf(pageApp)
			pageActAll(t, pageApp, markUnreadOf(tc.thread, tc.ts))

			key, page := unreadStateOf(keyApp, keyCalls), unreadStateOf(pageApp, pageCalls)
			if key.calls == "" {
				t.Fatal("U called nothing: the key path did not run")
			}
			if page != key {
				t.Errorf("the page left %+v, U left %+v", page, key)
			}
			if got := pageOutcomeOf(t, pageURL, "u1"); got != "done " {
				t.Errorf("outcome %q, want done", got)
			}
			if after := terminalOf(pageApp); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// A thread's first message has no mark unread in the thread, as in slk,
// whose thread panel cannot select it; a placeholder is still being sent.
// Nothing is asked of Slack for either.
func TestPageMarkUnreadRefuses(t *testing.T) {
	for _, tc := range []struct {
		name string
		act  gui.Action
		want string
	}{
		{"the thread's first message", markUnreadOf("1.0", "1.0"), "refused slk marks a thread unread from a reply, not from its first message."},
		{"another workspace", func() gui.Action { a := markUnreadOf("", "5.0"); a.TeamID = "T2"; return a }(), "refused slk has switched to another workspace, so nothing was sent."},
		{"a thread slk closed", markUnreadOf("9.0", "2.0"), "refused This thread is no longer open in slk, so nothing was sent."},
		{"another conversation", func() gui.Action { a := markUnreadOf("", "5.0"); a.ChannelID = "C2"; return a }(), ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, calls, pageURL := unreadApp(t, nil)
			pageActAll(t, app, tc.act)
			if len(*calls) != 0 {
				t.Errorf("a refused mark unread called %v", *calls)
			}
			got := pageOutcomeOf(t, pageURL, "u1")
			if !strings.HasPrefix(got, "refused ") || (tc.want != "" && got != tc.want) {
				t.Errorf("outcome %q, want %q", got, tc.want)
			}
		})
	}
}

// A placeholder slk is still sending has no mark unread.
func TestPageMarkUnreadRefusesAMessageBeingSent(t *testing.T) {
	app, calls, pageURL := unreadApp(t, nil)
	app.focusedPanel = PanelMessages
	update(app, pageAct(t, app, chanSend("one more")))
	i := slices.IndexFunc(app.messagepane.Messages(), func(m core.MessageItem) bool { return strings.HasPrefix(m.TS, "local:") })
	if i < 0 {
		t.Skip("the send left no placeholder to mark from")
	}
	pageActAll(t, app, markUnreadOf("", app.messagepane.Messages()[i].TS))
	if len(*calls) != 0 {
		t.Errorf("called %v", *calls)
	}
	if got := pageOutcomeOf(t, pageURL, "u1"); got != "refused This message is still being sent. Mark unread once it has been sent." {
		t.Errorf("outcome %q", got)
	}
}

// Slack refusing the mark shows its reason on the page, and slk's unread
// lines stay where they were.
func TestPageMarkUnreadFailureShowsWhy(t *testing.T) {
	app, calls, pageURL := unreadApp(t, errors.New("channel_not_found"))
	line := app.messagepane.LastReadTS()
	pageActAll(t, app, markUnreadOf("", "5.0"))
	if len(*calls) != 1 {
		t.Fatalf("calls %v, want one", *calls)
	}
	if got := pageOutcomeOf(t, pageURL, "u1"); got != "failed Slack did not mark it unread (channel_not_found)." {
		t.Errorf("outcome %q", got)
	}
	if app.messagepane.LastReadTS() != line {
		t.Errorf("unread line moved to %q on a failure", app.messagepane.LastReadTS())
	}
}

// Mark unread acts while slk is busy in the terminal: it undoes nothing
// there, as U would not, and the text typed there stays.
func TestPageMarkUnreadWhileTheTerminalIsWriting(t *testing.T) {
	app, calls, pageURL := unreadApp(t, nil)
	app.focusedPanel = PanelMessages
	app.mode = ModeInsert
	app.compose.SetValue("half a thought")
	before := terminalOf(app)
	pageActAll(t, app, markUnreadOf("1.0", "3.0"))
	if len(*calls) != 1 || pageOutcomeOf(t, pageURL, "u1") != "done " {
		t.Errorf("calls %v, outcome %q", *calls, pageOutcomeOf(t, pageURL, "u1"))
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
}

// A mark unread from the page moves the "New" line where U moves slk's:
// before the message it was marked from.
func TestPageMarkUnreadMovesTheNewLine(t *testing.T) {
	app, _, _ := unreadApp(t, nil)
	app.messagepane.SetLastReadTS("6.0")
	pageActAll(t, app, markUnreadOf("", "5.0"))
	html, _, _ := app.threadPage.store.Part("channel")
	if !strings.Contains(html, `<div class="newline" id="c-new">New</div><article class="msg own" id="c-5.0">`) {
		t.Errorf("the New line is not before 5.0 after marking unread from it:\n%s", html)
	}
}
