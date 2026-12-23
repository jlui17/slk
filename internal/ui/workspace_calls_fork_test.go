package ui

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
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

// The calls that name their workspace are made through messageServiceOf
// and threadServiceOf. One made on a.messageSvc or a.threads as it stands
// names none, and in cmd/slk reaches no closure at all.
func TestCallsThatNameTheirWorkspaceAreBound(t *testing.T) {
	bound := map[string]string{
		"messageSvc.Send": "messageServiceOf", "messageSvc.Edit": "messageServiceOf", "messageSvc.Delete": "messageServiceOf",
		"threads.SendReply": "threadServiceOf",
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
			if sel, ok := call.Fun.(*ast.SelectorExpr); ok && (sel.Sel.Name == "messageServiceOf" || sel.Sel.Name == "threadServiceOf") {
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
				t.Errorf("%s: %s is called on a service that names no workspace. Give the variable a.%s(m.TeamID) on the update loop first, so the call goes to the workspace he typed it in (internal/ui/workspace_calls_fork.go).", fset.Position(call.Pos()), name, here)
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
