package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// columnsApp is an App in team T1, signed in as U1, showing #general (C1)
// in its messages pane with the thread C1/1.0 open beside it, and the
// page reading both. Each column holds a message of the user's own and
// an app's card with buttons: in the channel 5.0 and 6.0, in the thread
// 2.0 and 3.0; 1.0 is someone else's, in both. Every reaction, edit,
// delete, press and reply goes to a fake that records it as a line.
func columnsApp(t *testing.T) (app *App, calls *[]string, pageURL string) {
	t.Helper()
	parent := messages.MessageItem{TS: "1.0", UserID: "U9", UserName: "Nadia", Text: "the receipt total is wrong", ReplyCount: 2}
	app = newTestApp(t, withSize(160, 40), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(
		parent,
		messages.MessageItem{TS: "5.0", UserID: "U1", UserName: "Owen", Text: "shipping the fix today"},
		messages.MessageItem{TS: "6.0", UserName: "followup-bot", BotID: "B01", Text: "open cards", Blocks: cardRow("*2. refund the order*", "card2")},
	))
	pane := installThreadPagePane(t, app)
	app.SetCurrentUserID("U1")
	showChannel(app, "general", "Receipts and refunds", "channel")
	app.threadPanel.SetThread(parent, []messages.MessageItem{
		{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "looking"},
		{TS: "3.0", ThreadTS: "1.0", UserName: "followup-bot", BotID: "B01", Text: "open cards", Blocks: cardRow("*1. fix the receipt total*", "card1")},
	}, "C1", "1.0")
	app.threadVisible = true
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	calls = &[]string{}
	note := func(format string, args ...any) { *calls = append(*calls, fmt.Sprintf(format, args...)) }
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		Edit: func(ch ids.ChannelID, ts ids.MessageTS, text string) core.Msg {
			note("edit %s %s %s", ch, ts, text)
			return MessageEditedMsg{ChannelID: string(ch), TS: string(ts)}
		},
		Delete: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			note("delete %s %s", ch, ts)
			return MessageDeletedMsg{ChannelID: string(ch), TS: string(ts)}
		},
	}))
	app.SetReactionService(core.NewReactionService(
		func(ch ids.ChannelID, ts ids.MessageTS, e string) error {
			note("react %s %s %s", ch, ts, e)
			return nil
		},
		func(ch ids.ChannelID, ts ids.MessageTS, e string) error {
			note("unreact %s %s %s", ch, ts, e)
			return nil
		},
		func(int) []core.EmojiEntry { return nil },
		func(string) {},
	))
	app.SetInteractionService(core.NewInteractionService(core.InteractionServiceFuncs{
		PressBlockAction: func(_ string, ch ids.ChannelID, ts ids.MessageTS, _, blockID string, act blocks.ActionElement) error {
			note("press %s %s %s %s", ch, ts, blockID, act.ActionID)
			return nil
		},
	}))
	app.threads = core.NewThreadService(core.ThreadServiceFuncs{
		SendReply: func(ch ids.ChannelID, ts ids.ThreadTS, text string, _ bool) core.Msg {
			note("reply %s %s %s", ch, ts, text)
			return ThreadReplySentMsg{ChannelID: string(ch), ThreadTS: string(ts), Message: messages.MessageItem{TS: "9.0", ThreadTS: string(ts), Text: text}}
		},
	})
	app.focusedPanel = PanelMessages
	pressKey(t, app, keyPress('W'))
	pageURL = pane.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, calls, pageURL
}

// pageColumn is one of the page's two columns as an action names it:
// the thread (thread "1.0") or the channel (no thread), with the ts of
// the user's own message in it, of the app's card in it, and of a message
// that is only in the other column.
type pageColumn struct{ name, thread, own, card, elsewhere string }

var pageColumns = []pageColumn{
	{name: "thread", thread: "1.0", own: "2.0", card: "3.0", elsewhere: "5.0"},
	{name: "conversation", thread: "", own: "5.0", card: "6.0", elsewhere: "2.0"},
}

// on is an action of typ, with args, on message ts of column c.
func (c pageColumn) on(typ, id, ts string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: c.thread, MessageTS: ts}, Args: args}
}

// columnMessage is message ts as slk holds it in column c.
func columnMessage(t *testing.T, app *App, c pageColumn, ts string) messages.MessageItem {
	t.Helper()
	m, ok := app.pageMessage(gui.Target{ThreadTS: c.thread, MessageTS: ts})
	if !ok {
		t.Fatalf("no message %s in the %s", ts, c.name)
	}
	return m
}

// columnPress is the page's press of the first button of message ts in
// column c.
func columnPress(t *testing.T, app *App, c pageColumn, id, ts string) gui.Action {
	msg := columnMessage(t, app, c, ts)
	b := gui.Buttons(msg)[0]
	return c.on(gui.ActionPress, id, ts, &gui.Press{Index: 0, Block: b.Block, Action: b.Action, Drawn: gui.ButtonsDrawn(msg)})
}

// Every action on a message works on a message in the channel as on one
// in the thread: slk's fake gets the same call, for the message the page
// named in that column, and the terminal's mode and focus stay as they
// were.
func TestPageMessageActionsWorkInBothColumns(t *testing.T) {
	const link = "https://acme.slack.com/archives/C2/p1700000000000100"
	for _, c := range pageColumns {
		for _, tc := range []struct {
			name string
			act  func(*testing.T, *App) gui.Action
			call string // what the fake heard, "" for an action that calls none
			want string // the outcome once the commands ran
		}{
			{"react", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionReact, "a1", "1.0", &gui.React{Emoji: "eyes"})
			}, "react C1 1.0 eyes", "pending "},
			{"emoji list", func(*testing.T, *App) gui.Action { return c.on(gui.ActionEmojiList, "a1", "1.0", &struct{}{}) }, "", "done "},
			{"begin edit", func(*testing.T, *App) gui.Action { return c.on(gui.ActionBeginEdit, "a1", c.own, &gui.BeginEdit{}) }, "", "done "},
			{"edit", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionEdit, "a1", c.own, &gui.Edit{Text: "new words"})
			}, "edit C1 " + c.own + " new words", "pending "},
			{"delete", func(*testing.T, *App) gui.Action { return c.on(gui.ActionDelete, "a1", c.own, &gui.Delete{}) }, "delete C1 " + c.own, "pending "},
			{"press", func(t *testing.T, app *App) gui.Action { return columnPress(t, app, c, "a1", c.card) }, "press C1 " + c.card + " card" + map[string]string{"thread": "1", "conversation": "2"}[c.name] + " verify", "pending "},
			{"open link", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionOpenLink, "a1", "1.0", &gui.OpenLink{URL: link})
			}, "", "done "},
			// Slack hears it once slk's reducer takes the MarkUnreadMsg
			// (threadpage_unread_fork_test.go).
			{"mark unread", func(*testing.T, *App) gui.Action { return c.on(gui.ActionMarkUnread, "a1", c.own, &gui.MarkUnread{}) }, "", "pending "},
			// The More menu (threadpage_more_fork_test.go has the rest).
			{"message more", func(*testing.T, *App) gui.Action { return c.on(gui.ActionMessageMore, "a1", "1.0", &gui.MessageMore{}) }, "", "done "},
			{"copy", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionCopy, "a1", "1.0", &gui.Copy{What: gui.CopyText})
			}, "", "pending "},
			// The person's card (threadpage_people_fork_test.go has the rest).
			{"profile", func(*testing.T, *App) gui.Action { return c.on(gui.ActionProfile, "a1", "1.0", &gui.ProfileOf{}) }, "", "done "},
		} {
			t.Run(c.name+"/"+tc.name, func(t *testing.T) {
				app, calls, pageURL := columnsApp(t)
				var browsed []string
				app.browserOpener = func(url string) tea.Cmd {
					browsed = append(browsed, url)
					return nil
				}
				mode, focus := app.mode, app.focusedPanel
				pageAct(t, app, tc.act(t, app))
				if got := strings.Join(*calls, "; "); got != tc.call {
					t.Errorf("the fake heard %q, want %q", got, tc.call)
				}
				if got := pageOutcomeOf(t, pageURL, "a1"); got != tc.want {
					t.Errorf("outcome %q, want %q", got, tc.want)
				}
				if tc.name == "open link" && !slices.Equal(browsed, []string{link}) {
					t.Errorf("the link did not go to slk's own open, which hands a conversation it does not know to the browser: %v", browsed)
				}
				if tc.name == "begin edit" && !strings.Contains(fetchPart(t, pageURL, "edit"), map[string]string{"thread": "looking", "conversation": "shipping the fix today"}[c.name]) {
					t.Errorf("the edit part does not start from the message's text: %s", fetchPart(t, pageURL, "edit"))
				}
				if app.mode != mode || app.focusedPanel != focus {
					t.Errorf("mode %v focus %v, want %v %v", app.mode, app.focusedPanel, mode, focus)
				}
			})
		}
	}
}

// An action on a message that is not in the column the page names is
// refused there, with the column's word for it, and nothing is called.
func TestPageMessageActionsRefuseAMessageNotInTheirColumn(t *testing.T) {
	for _, c := range pageColumns {
		for _, tc := range []struct {
			name string
			act  func(*testing.T, *App) gui.Action
		}{
			{"react", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionReact, "a1", c.elsewhere, &gui.React{Emoji: "eyes"})
			}},
			{"emoji list", func(*testing.T, *App) gui.Action { return c.on(gui.ActionEmojiList, "a1", c.elsewhere, &struct{}{}) }},
			{"begin edit", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionBeginEdit, "a1", c.elsewhere, &gui.BeginEdit{})
			}},
			{"edit", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionEdit, "a1", c.elsewhere, &gui.Edit{Text: "new words"})
			}},
			{"delete", func(*testing.T, *App) gui.Action { return c.on(gui.ActionDelete, "a1", c.elsewhere, &gui.Delete{}) }},
			{"press", func(t *testing.T, app *App) gui.Action {
				other := pageColumns[0]
				if c.name == other.name {
					other = pageColumns[1]
				}
				act := columnPress(t, app, other, "a1", other.card) // a card the other column holds
				act.ThreadTS = c.thread
				return act
			}},
			{"open link", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionOpenLink, "a1", c.elsewhere, &gui.OpenLink{URL: "https://acme.slack.com/archives/C2"})
			}},
			{"mark unread", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionMarkUnread, "a1", c.elsewhere, &gui.MarkUnread{})
			}},
			{"message more", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionMessageMore, "a1", c.elsewhere, &gui.MessageMore{})
			}},
			{"copy", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionCopy, "a1", c.elsewhere, &gui.Copy{What: gui.CopyText})
			}},
			{"profile", func(*testing.T, *App) gui.Action {
				return c.on(gui.ActionProfile, "a1", c.elsewhere, &gui.ProfileOf{})
			}},
		} {
			t.Run(c.name+"/"+tc.name, func(t *testing.T) {
				app, calls, pageURL := columnsApp(t)
				msgs := pageAct(t, app, tc.act(t, app))
				if len(*calls) != 0 || len(msgs) != 0 {
					t.Errorf("a refused action called %v and sent %v", *calls, msgs)
				}
				want := "refused That message is no longer in the " + c.name + ", so nothing was sent."
				if got := pageOutcomeOf(t, pageURL, "a1"); got != want {
					t.Errorf("outcome %q, want %q", got, want)
				}
			})
		}
	}
}

// The reply box answers the thread and the channel's message line opens a
// thread: each in its own column, and each refused in the other one.
func TestPageReplyAndOpenThreadKeepToTheirColumns(t *testing.T) {
	thread, channel := pageColumns[0], pageColumns[1]
	t.Run("reply in the thread", func(t *testing.T) {
		app, calls, pageURL := columnsApp(t)
		update(app, pageAct(t, app, thread.on(gui.ActionReply, "a1", "", &gui.Reply{Text: "on it"})))
		if got := strings.Join(*calls, "; "); got != "reply C1 1.0 on it" {
			t.Errorf("the fake heard %q", got)
		}
		if got := pageOutcomeOf(t, pageURL, "a1"); got != "done " {
			t.Errorf("outcome %q", got)
		}
	})
	t.Run("reply with no thread", func(t *testing.T) {
		app, calls, pageURL := columnsApp(t)
		pageAct(t, app, channel.on(gui.ActionReply, "a1", "", &gui.Reply{Text: "on it"}))
		if len(*calls) != 0 || pageOutcomeOf(t, pageURL, "a1") != "refused This thread is no longer open in slk, so nothing was sent." {
			t.Errorf("called %v, outcome %q", *calls, pageOutcomeOf(t, pageURL, "a1"))
		}
	})
	t.Run("open thread from the channel", func(t *testing.T) {
		app, _, pageURL := columnsApp(t)
		app.closeThreadByUser()
		update(app, pageAct(t, app, channel.on(gui.ActionOpenThread, "a1", "1.0", &gui.OpenThread{})))
		if !app.threadVisible || app.threadPanel.ThreadTS() != "1.0" || app.focusedPanel != PanelMessages {
			t.Errorf("thread open %v on %q, focus %v", app.threadVisible, app.threadPanel.ThreadTS(), app.focusedPanel)
		}
		if got := pageOutcomeOf(t, pageURL, "a1"); got != "done " {
			t.Errorf("outcome %q", got)
		}
	})
	t.Run("open thread from the thread", func(t *testing.T) {
		app, _, pageURL := columnsApp(t)
		pageAct(t, app, thread.on(gui.ActionOpenThread, "a1", "2.0", &gui.OpenThread{}))
		if got := pageOutcomeOf(t, pageURL, "a1"); got != "refused That is not in the conversation slk shows, so nothing was sent." {
			t.Errorf("outcome %q", got)
		}
	})
}
