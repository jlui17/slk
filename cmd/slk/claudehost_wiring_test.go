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

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui"
)

// [claude_code]'s command reaches the host as words; with any key unset
// nothing does.
func TestSessionConfig(t *testing.T) {
	cc := config.ClaudeCode{Folder: "/src/kiosk", Command: " claude  --model opus ", FirstMessage: "/follow-slack-thread {link}"}
	got := sessionConfig(cc)
	want := ui.SessionConfig{Argv: []string{"claude", "--model", "opus"}, Folder: "/src/kiosk", FirstMessage: "/follow-slack-thread {link}"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%+v; want %+v", got, want)
	}
	cc.Folder = "src/kiosk"
	if got := sessionConfig(cc); !reflect.DeepEqual(got, ui.SessionConfig{}) {
		t.Errorf("a relative folder: %+v; want none", got)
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
}

// hostOnce is a claude host that takes one connection at a time: it
// checks the token, answers every request ok, and sends one event after
// each start.
func hostOnce(t *testing.T, ln net.Listener, token string, conns chan<- net.Conn) {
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
				out, _ := json.Marshal(map[string]any{"reply": req["id"], "ok": true})
				c.Write(append(out, '\n'))
				if req["op"] == "start" {
					ev, _ := json.Marshal(map[string]any{"key": req["key"], "seq": 1, "started": map[string]any{"folder": req["folder"]}})
					c.Write(append(ev, '\n'))
				}
			}
		}()
	}
}

// slk connects on its first request, sends the host's events to the
// program, says when the connection is lost, and connects again on the
// next request.
func TestClaudeHost_ConnectsOnDemandAndAgainAfterALoss(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	conns := make(chan net.Conn, 4)
	go hostOnce(t, ln, "tok", conns)
	sent := make(chan tea.Msg, 8)
	h := &claudeHost{addr: ln.Addr().String(), token: "tok", send: func(m tea.Msg) { sent <- m }}
	defer h.close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	select {
	case <-conns:
		t.Fatal("connected before any request")
	case <-time.After(50 * time.Millisecond):
	}
	if err := h.Start(ctx, "T1/C1/1.2", []string{"claude"}, "/src", "hi"); err != nil {
		t.Fatalf("start: %v", err)
	}
	first := <-conns
	if m, ok := (<-sent).(ui.ClaudeEventMsg); !ok || m.Event.Started == nil || m.Event.Key != "T1/C1/1.2" {
		t.Errorf("event %+v", m)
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
}

// With no host in the launch's environment, slk installs none.
func TestWireClaudeHost_NothingWithoutTheBridge(t *testing.T) {
	for _, env := range []map[string]string{{}, {"SLK_CLAUDE_HOST_ADDR": "host.docker.internal:1"}, {"SLK_CLAUDE_HOST_TOKEN": "x"}} {
		closeHost := wireClaudeHost(nil, config.ClaudeCode{}, func(k string) string { return env[k] }, func(tea.Msg) {})
		closeHost()
	}
}
