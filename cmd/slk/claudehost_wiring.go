package main

import (
	"context"
	"strings"
	"sync"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui"
)

// claudeHostDialTimeout bounds reaching the claude host through the
// launch's bridge.
const claudeHostDialTimeout = 5 * time.Second

// wireClaudeHost gives app the claude host the launch's bridge started
// on the Mac (SLK_CLAUDE_HOST_ADDR, SLK_CLAUDE_HOST_TOKEN; none outside
// tools/run-docker.sh) and [claude_code]. slk connects on its first
// request and sends the host's events to the program; a lost connection
// is ui.ClaudeHostLostMsg, and the next request connects again. The
// returned func closes the connection, which stops every session.
func wireClaudeHost(app *ui.App, cc config.ClaudeCode, getenv func(string) string, send func(tea.Msg)) (closeHost func()) {
	addr, token := getenv("SLK_CLAUDE_HOST_ADDR"), getenv("SLK_CLAUDE_HOST_TOKEN")
	if addr == "" || token == "" {
		return func() {}
	}
	h := &claudeHost{addr: addr, token: token, send: send}
	app.SetSessionHost(h, sessionConfig(claudeCodeOrTry(cc, getenv)))
	return h.close
}

// claudeCodeOrTry is [claude_code], or, when config.toml sets none of
// its keys, the try launch's (SLK_CLAUDE_CODE_FOLDER,
// SLK_CLAUDE_CODE_COMMAND, SLK_CLAUDE_CODE_FIRST_MESSAGE, which
// tools/run-docker.sh passes in): a launch that tries the panel on a
// scratch folder needs no edit of a config.toml. The page never reaches
// either.
func claudeCodeOrTry(cc config.ClaudeCode, getenv func(string) string) config.ClaudeCode {
	if cc != (config.ClaudeCode{}) {
		return cc
	}
	return config.ClaudeCode{Folder: getenv("SLK_CLAUDE_CODE_FOLDER"), Command: getenv("SLK_CLAUDE_CODE_COMMAND"), FirstMessage: getenv("SLK_CLAUDE_CODE_FIRST_MESSAGE")}
}

// sessionConfig is [claude_code] as the session host takes it: the
// command split into words (no shell reads it; quotes are not
// understood). The zero value when it is not configured.
func sessionConfig(cc config.ClaudeCode) ui.SessionConfig {
	if !cc.Configured() {
		return ui.SessionConfig{}
	}
	return ui.SessionConfig{Argv: strings.Fields(cc.Command), Folder: cc.Folder, FirstMessage: cc.FirstMessage}
}

// claudeHost is one connection to the host at a time, made on demand.
type claudeHost struct {
	addr, token string
	send        func(tea.Msg)
	mu          sync.Mutex
	c           *claudesession.Client
	closed      bool
}

// client is the live connection, made if there is none.
func (h *claudeHost) client() (*claudesession.Client, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil, claudesession.ErrClosed
	}
	if h.c != nil {
		return h.c, nil
	}
	c, err := claudesession.Dial(h.addr, h.token, claudeHostDialTimeout)
	if err != nil {
		return nil, err
	}
	h.c = c
	go h.pump(c)
	return c, nil
}

// pump sends c's events to the program until c ends.
func (h *claudeHost) pump(c *claudesession.Client) {
	for e := range c.Events() {
		h.send(ui.ClaudeEventMsg{Event: e})
	}
	h.mu.Lock()
	if h.c == c {
		h.c = nil
	}
	h.mu.Unlock()
	h.send(ui.ClaudeHostLostMsg{})
}

func (h *claudeHost) close() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	if h.c != nil {
		h.c.Close()
	}
}

func (h *claudeHost) Start(ctx context.Context, key string, argv []string, folder, first string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Start(ctx, key, argv, folder, first)
}

func (h *claudeHost) Send(ctx context.Context, key, text string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Send(ctx, key, text)
}

func (h *claudeHost) Interrupt(ctx context.Context, key string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Interrupt(ctx, key)
}

func (h *claudeHost) Answer(ctx context.Context, key, requestID string, allow bool, text string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Answer(ctx, key, requestID, allow, text)
}

func (h *claudeHost) Stop(ctx context.Context, key string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Stop(ctx, key)
}
