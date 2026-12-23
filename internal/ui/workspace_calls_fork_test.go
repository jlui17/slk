package ui

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/channelfinder"
	"github.com/gammons/slk/internal/ui/messages"
)

// A send, a reply, an edit and a delete go to the workspace their
// message names, whatever workspace slk shows when the message is taken
// and whatever happens between then and the moment the call runs.
func TestCallsNameTheWorkspaceHeIsIn(t *testing.T) {
	a := newTestApp(t, withActiveTeam("T1"), withActiveChannel("C1"))
	var calls []string
	a.messageSvc = core.NewMessageService(core.MessageServiceFuncs{
		SendIn: func(team string, ch ids.ChannelID, text string) core.Msg {
			calls = append(calls, "send "+team+"/"+string(ch)+" "+text)
			return nil
		},
		EditIn: func(team string, ch ids.ChannelID, ts ids.MessageTS, text string) core.Msg {
			calls = append(calls, "edit "+team+"/"+string(ch)+"/"+string(ts)+" "+text)
			return nil
		},
		DeleteIn: func(team string, ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			calls = append(calls, "delete "+team+"/"+string(ch)+"/"+string(ts))
			return nil
		},
	})
	a.threads = core.NewThreadService(core.ThreadServiceFuncs{
		SendReplyIn: func(team string, ch ids.ChannelID, thread ids.ThreadTS, text string, _ bool) core.Msg {
			calls = append(calls, "reply "+team+"/"+string(ch)+"/"+string(thread)+" "+text)
			return nil
		},
	})
	// Each message was made at a key pressed in T1. The first four reach
	// the update loop after a switch to T2 has; the last names no
	// workspace and is of the one slk shows when it is taken.
	a.activeTeamID = "T2"
	var cmds []func()
	for _, msg := range []any{
		SendMessageMsg{TeamID: "T1", ChannelID: "C1", Text: "hello"},
		SendThreadReplyMsg{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Text: "a reply"},
		EditMessageMsg{TeamID: "T1", ChannelID: "C1", TS: "2.0", NewText: "changed"},
		DeleteMessageMsg{TeamID: "T1", ChannelID: "C1", TS: "3.0"},
		DeleteMessageMsg{ChannelID: "C1", TS: "4.0"},
	} {
		_, cmd := a.Update(msg)
		cmds = append(cmds, func() { drainBatch(cmd) })
	}
	// The call runs later, off the loop: by then slk shows T3.
	a.activeTeamID = "T3"
	for _, run := range cmds {
		run()
	}
	want := []string{"send T1/C1 hello", "reply T1/C1/1.0 a reply", "edit T1/C1/2.0 changed", "delete T1/C1/3.0", "delete T2/C1/4.0"}
	if strings.Join(calls, "; ") != strings.Join(want, "; ") {
		t.Errorf("the calls were\n  %s\nwant each in the workspace its message names:\n  %s", strings.Join(calls, "\n  "), strings.Join(want, "\n  "))
	}
}

// The delete's workspace is the one of the key that opened the prompt,
// where the message was picked: a switch that reaches slk while the
// prompt is up, or between the confirming key and its message, does not
// move the delete. (The walk makes no delete; it holds the same for a
// send, a reply and an edit.)
func TestDeleteNamesTheWorkspaceOfTheKeyThatPickedTheMessage(t *testing.T) {
	a := newTestApp(t, withActiveTeam("T1"), withActiveChannel("C1"))
	a.SetCurrentUserID("U_ME")
	a.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserID: "U_ME", Text: "hi"}})
	a.focusedPanel = PanelMessages
	a.beginDeleteOfSelected()
	a.activeTeamID = "T2"
	cmd := a.handleConfirmMode(tea.KeyPressMsg{Code: 'y', Text: "y"})
	if cmd == nil {
		t.Fatal("the confirming key made no command")
	}
	a.activeTeamID = "T3"
	got, ok := cmd().(DeleteMessageMsg)
	if want := (DeleteMessageMsg{TeamID: "T1", ChannelID: "C1", TS: "1.0"}); !ok || got != want {
		t.Errorf("the confirmed delete is %+v, want %+v: he picked the message in T1", got, want)
	}
}

// A send with files is uploaded to the workspace slk shows at Enter,
// whatever it shows when the upload runs.
func TestUploadNamesTheWorkspaceHeIsIn(t *testing.T) {
	a := newTestApp(t, withActiveTeam("T1"), withActiveChannel("C1"))
	var calls []string
	a.SetFileService(core.NewFileService(func(channelID, _, caption string, _ []core.PendingAttachment) core.Cmd {
		return func() core.Msg {
			calls = append(calls, "upload to "+channelID+" in no workspace: "+caption)
			return UploadResultMsg{}
		}
	}, nil))
	a.SetUploadIn(func(teamID, channelID, _, caption string, _ []core.PendingAttachment) core.Cmd {
		return func() core.Msg {
			calls = append(calls, "upload to "+teamID+"/"+channelID+": "+caption)
			return UploadResultMsg{}
		}
	})
	a.focusedPanel = PanelMessages
	a.SetMode(ModeInsert)
	a.compose.AddAttachment(core.PendingAttachment{Filename: "a.png", Bytes: []byte("png"), Size: 3})
	a.compose.SetValue("look")
	_, cmd := a.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
	a.activeTeamID = "T2"
	drainBatch(cmd)
	if want := "upload to T1/C1: look"; len(calls) != 1 || calls[0] != want {
		t.Errorf("the calls were %q, want [%q]: he pressed Enter in T1", calls, want)
	}
}

// The message a key makes is taken one update later, so the key reads
// the workspace and the message carries it: every send, reply, edit and
// delete made in internal/ui names its workspace.
func TestMessagesOfTheFourCallsNameTheirWorkspace(t *testing.T) {
	four := map[string]bool{"SendMessageMsg": true, "SendThreadReplyMsg": true, "EditMessageMsg": true, "DeleteMessageMsg": true}
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	seen := map[string]int{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".go") || strings.HasSuffix(e.Name(), "_test.go") {
			continue
		}
		file, err := parser.ParseFile(fset, e.Name(), nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(file, func(n ast.Node) bool {
			lit, ok := n.(*ast.CompositeLit)
			if !ok {
				return true
			}
			name, ok := lit.Type.(*ast.Ident)
			if !ok || !four[name.Name] {
				return true
			}
			seen[name.Name]++
			for _, el := range lit.Elts {
				if kv, ok := el.(*ast.KeyValueExpr); ok {
					if k, ok := kv.Key.(*ast.Ident); ok && k.Name == "TeamID" {
						return true
					}
				}
			}
			t.Errorf("%s: this %s names no workspace, so its call goes to the one slk shows an update later, after a switch could have landed. Read a.activeTeamID at the key, beside the conversation, and set TeamID (internal/ui/workspace_calls_fork.go).", fset.Position(lit.Pos()), name.Name)
			return true
		})
	}
	// One made at a key and one made by the page, of each.
	for name := range four {
		if seen[name] != 2 {
			t.Errorf("internal/ui makes %s in %d places, and this test knows of 2: if a place went, this test may look for a name that is gone", name, seen[name])
		}
	}
}

// The calls that name their workspace are made on a service bound to
// it: messageServiceOf and threadServiceOf for what he typed, and
// reactionsHere and the rest for the other calls that change something
// at Slack. One made on the App's own service as it stands names none:
// a send in cmd/slk then reaches no closure at all, and the others
// reach upstream's, which asks the router when the call runs.
func TestCallsThatNameTheirWorkspaceAreBound(t *testing.T) {
	bound := map[string]string{
		"messageSvc.Send": "messageServiceOf", "messageSvc.Edit": "messageServiceOf", "messageSvc.Delete": "messageServiceOf",
		"threads.SendReply": "threadServiceOf",
		"reactions.Add":     "reactionsHere", "reactions.Remove": "reactionsHere",
		"channels.MarkRead": "channelsHere", "channels.Join": "channelsHere",
		"homeChannels.MarkRead":     "channelsOf", // an app's Home names its workspace
		"messageSvc.MarkUnread":     "marksUnreadIn",
		"svc.PressAttachmentAction": "interactionsHere",
	}
	binders := map[string]bool{}
	for _, binder := range bound {
		binders[binder] = true
	}
	// onTheApp is the same calls written on the App's field itself
	// (a.threads.Mark), which no variable stands between.
	onTheApp := map[string]string{
		"messageSvc.Send": "messageServiceOf", "messageSvc.Edit": "messageServiceOf", "messageSvc.Delete": "messageServiceOf",
		"threads.SendReply": "threadServiceOf", "threads.Mark": "threadsHere",
		"reactions.Add": "reactionsHere", "reactions.Remove": "reactionsHere",
		"channels.MarkRead": "channelsHere", "channels.Join": "channelsHere",
		"messageSvc.MarkUnread":              "marksUnreadIn",
		"interactions.PressAttachmentAction": "interactionsHere",
	}
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	seen := map[string]bool{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".go") || strings.HasSuffix(e.Name(), "_test.go") {
			continue
		}
		file, err := parser.ParseFile(fset, e.Name(), nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		// binds is, per variable, the positions where it is given a
		// service bound to the workspace.
		binds := map[string][]token.Pos{}
		ast.Inspect(file, func(n ast.Node) bool {
			as, ok := n.(*ast.AssignStmt)
			if !ok || len(as.Lhs) != 1 || len(as.Rhs) != 1 {
				return true
			}
			v, ok := as.Lhs[0].(*ast.Ident)
			call, isCall := as.Rhs[0].(*ast.CallExpr)
			if !ok || !isCall {
				return true
			}
			if sel, ok := call.Fun.(*ast.SelectorExpr); ok && binders[sel.Sel.Name] {
				binds[v.Name+" "+sel.Sel.Name] = append(binds[v.Name+" "+sel.Sel.Name], as.Pos())
			}
			return true
		})
		ast.Inspect(file, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			sel, ok := call.Fun.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			if field, ok := sel.X.(*ast.SelectorExpr); ok {
				if app, ok := field.X.(*ast.Ident); ok && app.Name == "a" {
					if here, ok := onTheApp[field.Sel.Name+"."+sel.Sel.Name]; ok {
						t.Errorf("%s: a.%s.%s is called on the App's service, which names no workspace. Call it on a.%s, taken on the update loop, so the call goes to the workspace of the key (internal/ui/workspace_calls_fork.go).", fset.Position(call.Pos()), field.Sel.Name, sel.Sel.Name, here)
					}
				}
				return true
			}
			x, ok := sel.X.(*ast.Ident)
			if !ok {
				return true
			}
			name := x.Name + "." + sel.Sel.Name
			here, ok := bound[name]
			if !ok {
				return true
			}
			seen[name] = true
			// The nearest assignment of the variable above the call
			// must be the bound service, within forty lines.
			near := false
			for _, pos := range binds[x.Name+" "+here] {
				if d := fset.Position(call.Pos()).Line - fset.Position(pos).Line; d > 0 && d < 40 {
					near = true
				}
			}
			if !near {
				t.Errorf("%s: %s is called on a service that names no workspace. Give the variable a.%s on the update loop first, so the call goes to the workspace of the key (internal/ui/workspace_calls_fork.go).", fset.Position(call.Pos()), name, here)
			}
			return true
		})
	}
	for name := range bound {
		if !seen[name] {
			t.Errorf("no file of internal/ui calls %s any more: this test looks for it by that name, so give it the new one", name)
		}
	}
}

// callsInRecorded is a core.CallsIn that writes down each call with the
// workspace it was made in.
func callsInRecorded(calls *[]string) core.CallsIn {
	say := func(format string, args ...any) { *calls = append(*calls, fmt.Sprintf(format, args...)) }
	return core.CallsIn{
		AddReaction: func(team string, ch ids.ChannelID, ts ids.MessageTS, emoji string) error {
			say("react %s/%s/%s %s", team, ch, ts, emoji)
			return nil
		},
		RemoveReaction: func(team string, ch ids.ChannelID, ts ids.MessageTS, emoji string) error {
			say("unreact %s/%s/%s %s", team, ch, ts, emoji)
			return nil
		},
		SetCustomStatus: func(team, text, emoji string, _ int64) { say("status %s %s %s", team, emoji, text) },
		PressAttachmentAction: func(team string, ch ids.ChannelID, ts ids.MessageTS, _ int, _, _ string, action blocks.LegacyAction, _ bool) error {
			say("press %s/%s/%s %s", team, ch, ts, action.Text)
			return nil
		},
		Join: func(team string, ch ids.ChannelID, name string) core.Msg {
			say("join %s/%s %s", team, ch, name)
			return nil
		},
		MarkRead: func(team string, ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			say("read %s/%s/%s", team, ch, ts)
			return nil
		},
		MarkUnread: func(team string, ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, _ int) core.Msg {
			say("unread %s/%s/%s from %s", team, ch, thread, boundary)
			return nil
		},
		MarkThread: func(team string, ch ids.ChannelID, thread ids.ThreadTS, ts ids.MessageTS) core.Cmd {
			say("thread read asked in %s", team)
			return func() core.Msg {
				say("thread read %s/%s/%s/%s", team, ch, thread, ts)
				return nil
			}
		},
	}
}

// noWorkspaceServices gives a the services upstream's closures stand
// behind: each call that reaches one names no workspace, and is written
// down as that.
func noWorkspaceServices(a *App, calls *[]string) {
	say := func(what string) { *calls = append(*calls, what+" in no workspace") }
	a.SetReactionService(core.NewReactionService(
		func(ids.ChannelID, ids.MessageTS, string) error { say("react"); return nil },
		func(ids.ChannelID, ids.MessageTS, string) error { say("unreact"); return nil },
		func(int) []core.EmojiEntry { return []core.EmojiEntry{{Name: "tada"}} }, func(string) {},
	))
	a.SetPresenceService(core.NewPresenceService(
		func(core.PresenceAction, int) {}, func(string) {},
		func(string, string, int64) { say("status") },
		func(string) ([]core.RecentStatus, error) { return nil, nil },
	))
	a.SetInteractionService(core.NewInteractionService(core.InteractionServiceFuncs{
		PressAttachmentAction: func(ids.ChannelID, ids.MessageTS, int, string, string, blocks.LegacyAction, bool) error {
			say("press")
			return nil
		},
	}))
	a.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		Join:     func(ids.ChannelID, string) core.Msg { say("join"); return nil },
		MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { say("read"); return nil },
	}))
	a.messageSvc = core.NewMessageService(core.MessageServiceFuncs{
		MarkUnread: func(ids.ChannelID, ids.ThreadTS, ids.MessageTS, int) core.Msg { say("unread"); return nil },
	})
	a.threads = core.NewThreadService(core.ThreadServiceFuncs{
		Mark: func(ids.ChannelID, ids.ThreadTS, ids.MessageTS) core.Cmd {
			return func() core.Msg { say("thread read"); return nil }
		},
	})
}

// A reaction, a status text, a press of a button on an attachment, a
// join, and a mark as read or unread go to the workspace slk shows at
// the key, whatever it shows when the call runs: each is asked for in
// T1 and runs once slk shows T2.
func TestCallsThatChangeSlackNameTheWorkspaceOfTheKey(t *testing.T) {
	for _, c := range []struct {
		name string
		key  func(a *App) tea.Cmd
		want string
	}{
		{"a reaction put on a message", func(a *App) tea.Cmd {
			return a.toggleReactionOnMessageItem("C1", messages.MessageItem{TS: "1.0"}, "tada")
		}, "react T1/C1/1.0 tada"},
		{"a reaction taken off a message", func(a *App) tea.Cmd {
			msg := messages.MessageItem{TS: "1.0", Reactions: []messages.ReactionItem{{Emoji: "tada", HasReacted: true}}}
			return a.toggleReactionOnMessageItem("C1", msg, "tada")
		}, "unreact T1/C1/1.0 tada"},
		{"a reaction chosen in the picker", func(a *App) tea.Cmd {
			a.openReactionPicker(a.messagepane, a.activeChannelID)
			return handleReactionPickerMode(a, tea.KeyPressMsg{Code: tea.KeyEnter})
		}, "react T1/C1/1.0 tada"},
		{"a status text", func(a *App) tea.Cmd {
			a.presenceSvc.SetCustomStatus("at lunch", ":bento:", 0)
			return nil
		}, "status T1 :bento: at lunch"},
		{"a press of a button on an attachment", func(a *App) tea.Cmd {
			press := a.pressAction(actionPromptRef{channelID: "C1", ts: "2.0"}, messages.ButtonAction{Action: blocks.LegacyAction{Text: "Approve"}}, "B1")
			return func() tea.Msg { return press() }
		}, "press T1/C1/2.0 Approve"},
		{"a join", func(a *App) tea.Cmd {
			return a.openChannel(channelfinder.ChannelResult{ID: "C9", Name: "random"})
		}, "join T1/C9 random"},
		{"a conversation marked as read", func(a *App) tea.Cmd {
			a.pendingChannelMark = pendingChannelMarkState{channelID: "C1", ts: "5.0"}
			return a.flushPendingMarks()
		}, "read T1/C1/5.0"},
		{"a thread marked as read when its mark is flushed", func(a *App) tea.Cmd {
			a.pendingThreadMark = pendingThreadMarkState{channelID: "C1", threadTS: "1.0", ts: "6.0"}
			return a.flushPendingMarks()
		}, "thread read asked in T1; thread read T1/C1/1.0/6.0"},
		{"an open thread marked as read", func(a *App) tea.Cmd {
			return a.markOpenThreadRead("C1", "1.0", []messages.MessageItem{{TS: "7.0", UserID: "U2"}})
		}, "thread read asked in T1; thread read T1/C1/1.0/7.0"},
		{"a mark as unread", func(a *App) tea.Cmd {
			a.focusedPanel = PanelMessages
			a.messagepane.SelectByIndex(0)
			return a.markUnreadOfSelected()
		}, "unread T1/C1/ from 0"},
		{"a mark as unread from the page", func(a *App) tea.Cmd {
			m, _ := a.markUnreadFrom(gui.Target{ChannelID: "C1", MessageTS: "1.0"})
			return func() tea.Msg { return m }
		}, "unread T1/C1/ from 0"},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := newTestApp(t, withActiveTeam("T1"), withActiveChannel("C1"), withMessages(messages.MessageItem{TS: "1.0", UserID: "U2", Text: "hello"}))
			var calls []string
			noWorkspaceServices(a, &calls)
			a.SetCallsIn(callsInRecorded(&calls))
			cmd := c.key(a)
			// The call runs later, off the loop: by then slk shows T2.
			a.activeTeamID = "T2"
			for cmds := []tea.Cmd{cmd}; len(cmds) > 0; cmds = cmds[1:] {
				for _, msg := range drainBatch(cmds[0]) {
					if m, ok := msg.(MarkUnreadMsg); ok {
						_, taken := a.Update(m)
						cmds = append(cmds, taken)
					}
				}
			}
			got := strings.Join(calls, "; ")
			if !strings.HasPrefix(got, c.want) || strings.Contains(got, "no workspace") {
				t.Errorf("the calls were %q, want %q: asked for in T1, it goes to T1 whatever slk shows when it runs (internal/ui/workspace_calls_fork.go)", got, c.want)
			}
		})
	}
}
