package main

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"reflect"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui"
)

var chromeOff = false

// [claude_code]'s command reaches the host as words, its --model and
// --effort as the options' defaults; with any key unset nothing does.
func TestSessionConfig(t *testing.T) {
	cc := config.ClaudeCode{Folder: "/src/kiosk", Command: " claude  --model opus ", FirstMessage: "/follow-slack-thread {link}"}
	got := sessionConfig(cc)
	want := ui.SessionConfig{Argv: []string{"claude"}, Folder: "/src/kiosk", FirstMessage: "/follow-slack-thread {link}", Defaults: claudesession.Options{Model: "opus"},
		ContinueMessage: defaultContinueMessage, ContinueAfterRestart: true}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%+v; want %+v", got, want)
	}
	// continue_after_restart = false turns slk's own continue off; unset
	// and true leave it on.
	off, on := false, true
	for _, c := range []struct {
		set  *bool
		want bool
	}{{nil, true}, {&on, true}, {&off, false}} {
		cc.ContinueAfterRestart = c.set
		if got := sessionConfig(cc).ContinueAfterRestart; got != c.want {
			t.Errorf("continue_after_restart %v: %t, want %t", c.set, got, c.want)
		}
	}
	cc.ContinueAfterRestart = nil
	// continue_message, when set, is Continue's prompt.
	cc.ContinueMessage = " Go on where you stopped. "
	if got := sessionConfig(cc); got.ContinueMessage != "Go on where you stopped." {
		t.Errorf("continue_message: %q", got.ContinueMessage)
	}
	cc.ContinueMessage = ""
	for _, c := range []struct {
		cc   config.ClaudeCode
		argv []string
		want claudesession.Options
	}{
		{config.ClaudeCode{Command: "claude --model=sonnet --effort max"}, []string{"claude"}, claudesession.Options{Model: "sonnet", Effort: "max"}},
		{config.ClaudeCode{Command: "claude --effort=low"}, []string{"claude"}, claudesession.Options{Effort: "low"}},
		// The keys win over the command's words, which still go.
		{config.ClaudeCode{Command: "claude --model opus", Model: "haiku", Effort: "high", PermissionMode: "acceptEdits"}, []string{"claude"}, claudesession.Options{Model: "haiku", Effort: "high", Mode: "acceptEdits"}},
		// A value slk does not offer stays a default, which the start refuses.
		{config.ClaudeCode{Command: "claude --model claude-opus-4-6", PermissionMode: "bypassPermissions"}, []string{"claude"}, claudesession.Options{Model: "claude-opus-4-6", Mode: "bypassPermissions"}},
		// A last --model with no value is dropped.
		{config.ClaudeCode{Command: "claude --model"}, []string{"claude"}, claudesession.Options{}},
		// A worktree, by key or in the command, its name dropped.
		{config.ClaudeCode{Command: "claude", Worktree: true}, []string{"claude"}, claudesession.Options{Where: "worktree"}},
		{config.ClaudeCode{Command: "claude -w mine"}, []string{"claude"}, claudesession.Options{Where: "worktree"}},
		{config.ClaudeCode{Command: "claude --worktree --model opus"}, []string{"claude"}, claudesession.Options{Model: "opus", Where: "worktree"}},
		{config.ClaudeCode{Command: "claude --worktree=../../x"}, []string{"claude"}, claudesession.Options{Where: "worktree"}},
		// Chrome: the key wins; else the command's --chrome or --no-chrome.
		{config.ClaudeCode{Command: "claude --chrome"}, []string{"claude"}, claudesession.Options{Chrome: "on"}},
		{config.ClaudeCode{Command: "claude --no-chrome"}, []string{"claude"}, claudesession.Options{Chrome: "off"}},
		{config.ClaudeCode{Command: "claude --chrome", Chrome: &chromeOff}, []string{"claude"}, claudesession.Options{Chrome: "off"}},
	} {
		c.cc.Folder, c.cc.FirstMessage = "/src", "{link}"
		got := sessionConfig(c.cc)
		if !reflect.DeepEqual(got.Argv, c.argv) || got.Defaults != c.want {
			t.Errorf("%+v: argv %q defaults %+v; want %q %+v", c.cc, got.Argv, got.Defaults, c.argv, c.want)
		}
	}
	// No first_message: slk runs a session the reader starts with his own
	// first message, and the config says a follow has no prompt.
	plain := config.ClaudeCode{Folder: "/src/kiosk", Command: "claude --model opus"}
	if got := sessionConfig(plain); !reflect.DeepEqual(got.Argv, []string{"claude"}) || got.Folder != "/src/kiosk" || got.FirstMessage != "" || got.Defaults.Model != "opus" {
		t.Errorf("no first_message: %+v; want the command, the folder, the model and no first message", got)
	}
	cc.Folder = "src/kiosk"
	if got := sessionConfig(cc); !reflect.DeepEqual(got, ui.SessionConfig{}) {
		t.Errorf("a relative folder: %+v; want none", got)
	}
	// A word the host would refuse (a try launch's environment does not
	// pass config.Load): no session config at all.
	cc.Folder, cc.Command = "/src/kiosk", "claude --add-dir /"
	if got := sessionConfig(cc); !reflect.DeepEqual(got, ui.SessionConfig{}) {
		t.Errorf("a command with --add-dir: %+v; want none", got)
	}
}

// A try launch's environment stands in for [claude_code] only when
// config.toml sets none of its keys.
func TestClaudeCodeOrTry(t *testing.T) {
	env := map[string]string{"SLK_CLAUDE_CODE_FOLDER": "/scratch/try", "SLK_CLAUDE_CODE_COMMAND": "claude", "SLK_CLAUDE_CODE_FIRST_MESSAGE": "/follow-slack-thread {link}"}
	getenv := func(k string) string { return env[k] }
	try := config.ClaudeCode{Folder: "/scratch/try", Command: "claude", FirstMessage: "/follow-slack-thread {link}"}
	if got := claudeCodeOrTry(config.ClaudeCode{}, getenv); got != try {
		t.Errorf("no [claude_code]: %+v; want the environment's %+v", got, try)
	}
	for _, cc := range []config.ClaudeCode{
		{Folder: "/src/kiosk", Command: "claude", FirstMessage: "/follow-slack-thread {link}"},
		{Folder: "/src/kiosk"}, // set in part: not configured, and not the environment's either
	} {
		if got := claudeCodeOrTry(cc, getenv); got != cc {
			t.Errorf("config %+v: got %+v; want the config's", cc, got)
		}
	}
	if got := claudeCodeOrTry(config.ClaudeCode{}, func(string) string { return "" }); got != (config.ClaudeCode{}) || sessionConfig(got).Folder != "" {
		t.Errorf("neither: %+v; want nothing", got)
	}
	// continue_message alone leaves the try launch's keys, and stays.
	try.ContinueMessage = "Go on."
	if got := claudeCodeOrTry(config.ClaudeCode{ContinueMessage: "Go on."}, getenv); got != try {
		t.Errorf("continue_message alone: %+v; want %+v", got, try)
	}
}

// hostOnce is a claude host that takes one connection at a time: it
// checks the token, answers a hello with a welcome and every other
// request ok, sends one event after each start, and passes each
// connection's hello on.
func hostOnce(t *testing.T, ln net.Listener, token string, conns chan<- net.Conn, hellos chan<- string) {
	for {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		conns <- c
		go func() {
			r := bufio.NewReader(c)
			line, _ := r.ReadBytes('\n')
			var hello map[string]string
			if json.Unmarshal(line, &hello) != nil || hello["token"] != token {
				c.Close()
				return
			}
			for {
				line, err := r.ReadBytes('\n')
				if err != nil {
					return
				}
				var req map[string]any
				json.Unmarshal(line, &req)
				reply := map[string]any{"reply": req["id"], "ok": true}
				if req["op"] == "hello" {
					since, _ := json.Marshal(req["since"])
					hellos <- string(since)
					reply["host_id"] = "h1"
				}
				out, _ := json.Marshal(reply)
				c.Write(append(out, '\n'))
				if req["op"] == "start" {
					ev, _ := json.Marshal(map[string]any{"key": req["key"], "seq": 1, "n": 1, "started": map[string]any{"folder": req["folder"]}})
					c.Write(append(ev, '\n'))
				}
			}
		}()
	}
}

// slk connects when asked or on its first request, says hello with what
// it has, sends the welcome and then the host's events to the program,
// says when the connection is lost, and connects (and says hello) again
// on the next request.
func TestClaudeHost_SaysHelloAndConnectsAgainAfterALoss(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	conns, hellos := make(chan net.Conn, 4), make(chan string, 4)
	go hostOnce(t, ln, "tok", conns, hellos)
	sent := make(chan tea.Msg, 8)
	h := &claudeHost{addr: ln.Addr().String(), token: "tok", send: func(m tea.Msg) { sent <- m }}
	defer h.close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	select {
	case <-conns:
		t.Fatal("connected before slk asked")
	case <-time.After(50 * time.Millisecond):
	}
	since := map[string]claudesession.Since{"T1/C1/1.2": {Run: "r1", N: 4}}
	if err := h.Connect(ctx, since); err != nil {
		t.Fatalf("connect: %v", err)
	}
	first := <-conns
	if got := <-hellos; got != `{"T1/C1/1.2":{"n":4,"run":"r1"}}` {
		t.Errorf("hello %s", got)
	}
	if m, ok := (<-sent).(ui.ClaudeWelcomeMsg); !ok || m.Welcome.HostID != "h1" {
		t.Errorf("first message %+v; want the welcome", m)
	}
	if err := h.Start(ctx, "T1/C1/1.2", []string{"claude"}, "/src", "hi", claudesession.DefaultOptions, "", claudesession.NewSessionID()); err != nil {
		t.Fatalf("start: %v", err)
	}
	if m, ok := (<-sent).(ui.ClaudeEventMsg); !ok || m.Event.Started == nil || m.Event.Key != "T1/C1/1.2" {
		t.Errorf("event %+v", m)
	}
	// Connect while connected says hello again on the same connection;
	// its welcome comes among the events.
	if err := h.Connect(ctx, map[string]claudesession.Since{}); err != nil {
		t.Fatalf("connect again: %v", err)
	}
	if got := <-hellos; got != `{}` {
		t.Errorf("the second hello %s", got)
	}
	if m, ok := (<-sent).(ui.ClaudeWelcomeMsg); !ok || m.Welcome.HostID != "h1" {
		t.Errorf("after the second hello %+v; want its welcome", m)
	}
	select {
	case <-conns:
		t.Error("a second connection for the second hello")
	default:
	}
	first.Close()
	if _, ok := (<-sent).(ui.ClaudeHostLostMsg); !ok {
		t.Error("no loss sent")
	}
	if err := h.Send(ctx, "T1/C1/1.2", "again"); err != nil {
		t.Errorf("send after the loss: %v", err)
	}
	select {
	case <-conns:
	case <-time.After(2 * time.Second):
		t.Error("no new connection after the loss")
	}
	if got := <-hellos; got != `{}` {
		t.Errorf("the new connection's hello %s, want the last Connect's", got)
	}
}

// With no host in the launch's environment, slk installs none.
func TestWireClaudeHost_NothingWithoutTheBridge(t *testing.T) {
	for _, env := range []map[string]string{{}, {"SLK_CLAUDE_HOST_ADDR": "host.docker.internal:1"}, {"SLK_CLAUDE_HOST_TOKEN": "x"}} {
		closeHost := wireClaudeHost(nil, config.ClaudeCode{}, nil, func(k string) string { return env[k] }, func(tea.Msg) {})
		closeHost()
	}
}
