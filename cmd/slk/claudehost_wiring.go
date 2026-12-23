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

// sessionStore is where each pinned thread's session options and latest
// session are kept: *cache.DB.
type sessionStore interface {
	ui.SessionOptionsStore
	ui.SessionRecordStore
}

// wireClaudeHost gives app the role's claude host on the Mac, reached
// through the launch's bridge (SLK_CLAUDE_HOST_ADDR,
// SLK_CLAUDE_HOST_TOKEN; none outside tools/run-docker.sh), [claude_code]
// and store, where each thread's options and latest session are kept.
// slk connects when ui asks (Connect) or on a request, says hello, and
// sends the host's welcome and then its events to the program; a lost
// connection is ui.ClaudeHostLostMsg. The returned func closes the
// connection; the host's sessions run on.
func wireClaudeHost(app *ui.App, cc config.ClaudeCode, store sessionStore, getenv func(string) string, send func(tea.Msg)) (closeHost func()) {
	addr, token := getenv("SLK_CLAUDE_HOST_ADDR"), getenv("SLK_CLAUDE_HOST_TOKEN")
	if addr == "" || token == "" {
		return func() {}
	}
	h := &claudeHost{addr: addr, token: token, send: send}
	cfg := sessionConfig(claudeCodeOrTry(cc, getenv))
	app.SetSessionHost(h, cfg)
	app.SetSessionOptionsStore(store)
	app.SetSessionRecordStore(store)
	return h.close
}

// claudeCodeOrTry is [claude_code], or, when config.toml sets none of
// its keys, the try launch's (SLK_CLAUDE_CODE_FOLDER,
// SLK_CLAUDE_CODE_COMMAND, SLK_CLAUDE_CODE_FIRST_MESSAGE, which
// tools/run-docker.sh passes in): a launch that tries the panel on a
// scratch folder needs no edit of a config.toml. The page never reaches
// either.
func claudeCodeOrTry(cc config.ClaudeCode, getenv func(string) string) config.ClaudeCode {
	if (cc != config.ClaudeCode{ContinueMessage: cc.ContinueMessage, ContinueAfterRestart: cc.ContinueAfterRestart}) {
		return cc
	}
	return config.ClaudeCode{Folder: getenv("SLK_CLAUDE_CODE_FOLDER"), Command: getenv("SLK_CLAUDE_CODE_COMMAND"), FirstMessage: getenv("SLK_CLAUDE_CODE_FIRST_MESSAGE"),
		ContinueMessage: cc.ContinueMessage, ContinueAfterRestart: cc.ContinueAfterRestart}
}

// defaultContinueMessage is the prompt that continues a session cut off
// in the middle of a turn, T3 Code's wording (its RestartContinuation.ts,
// CONTINUE_PROMPT): what the turn started may have finished, may still
// run, or may not have happened, and only Claude Code can look.
const defaultContinueMessage = "Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it."

// sessionConfig is [claude_code] as the session host takes it: the
// command split into words (no shell reads it; quotes are not
// understood), and the options for a thread with no choice of the
// reader's. A --model or --effort in the command is taken out of its
// words and is that option's default, unless model or effort is set; a
// -w or --worktree (its name dropped: slk names each thread's worktree)
// makes a new worktree the default. The host takes them only as
// options. The zero value when it is not configured.
func sessionConfig(cc config.ClaudeCode) ui.SessionConfig {
	if !cc.Configured() || cc.CommandError() != nil {
		return ui.SessionConfig{}
	}
	argv, lifted := liftOptionFlags(strings.Fields(cc.Command))
	d := claudesession.Options{Model: cc.Model, Effort: cc.Effort, Mode: cc.PermissionMode}
	if d.Model == "" {
		d.Model = lifted[claudesession.OptionModel]
	}
	if d.Effort == "" {
		d.Effort = lifted[claudesession.OptionEffort]
	}
	if _, ok := lifted[claudesession.OptionWhere]; ok || cc.Worktree {
		d.Where = "worktree"
	}
	// Chrome: the key, else a --chrome or --no-chrome in the command,
	// else unset (on where the claude host finds it).
	switch {
	case cc.Chrome != nil && *cc.Chrome:
		d.Chrome = "on"
	case cc.Chrome != nil:
		d.Chrome = "off"
	default:
		d.Chrome = lifted[claudesession.OptionChrome]
	}
	cont := strings.TrimSpace(cc.ContinueMessage)
	if cont == "" {
		cont = defaultContinueMessage
	}
	return ui.SessionConfig{Argv: argv, Folder: cc.Folder, FirstMessage: cc.FirstMessage, Defaults: d, ContinueMessage: cont,
		ContinueAfterRestart: cc.ContinueAfterRestart == nil || *cc.ContinueAfterRestart}
}

// liftOptionFlags takes --model and --effort (each as two words or with
// "="), and -w or --worktree (with its name, if one follows), out of
// words, and says their values.
func liftOptionFlags(words []string) ([]string, map[claudesession.Option]string) {
	flags := map[string]claudesession.Option{"--model": claudesession.OptionModel, "--effort": claudesession.OptionEffort, "--worktree": claudesession.OptionWhere, "-w": claudesession.OptionWhere}
	out, lifted := []string{}, map[claudesession.Option]string{}
	for i := 0; i < len(words); i++ {
		if words[i] == "--chrome" || words[i] == "--no-chrome" {
			lifted[claudesession.OptionChrome] = map[string]string{"--chrome": "on", "--no-chrome": "off"}[words[i]]
			continue
		}
		name, value, eq := strings.Cut(words[i], "=")
		opt, ok := flags[name]
		switch {
		case !ok:
			out = append(out, words[i])
		case eq:
			lifted[opt] = value
		case opt == claudesession.OptionWhere && (i+1 == len(words) || strings.HasPrefix(words[i+1], "-")):
			lifted[opt] = "" // its name is optional
		case i+1 < len(words):
			lifted[opt] = words[i+1]
			i++
		}
	}
	return out, lifted
}

// claudeHost is one connection to the host at a time, made on demand.
type claudeHost struct {
	addr, token string
	send        func(tea.Msg)
	mu          sync.Mutex
	c           *claudesession.Client
	closed      bool
	// since is what slk had of each session at its last Connect: the
	// hello of a connection a request makes names it too (a transcript
	// skips an event it has).
	since map[string]claudesession.Since
}

// Connect says hello naming since: on a new connection if slk is not
// connected, else again on the live one, whose welcome and replay then
// come among its events.
func (h *claudeHost) Connect(ctx context.Context, since map[string]claudesession.Since) error {
	h.mu.Lock()
	h.since = since
	c := h.c
	h.mu.Unlock()
	if c != nil {
		_, err := c.Hello(ctx, since)
		return err
	}
	_, err := h.client()
	return err
}

// client is the live connection, made if there is none: dialed, and its
// hello answered before any request goes on it.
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
	ctx, cancel := context.WithTimeout(context.Background(), claudeHostDialTimeout)
	_, err = c.Hello(ctx, h.since)
	cancel()
	if err != nil {
		c.Close()
		return nil, err
	}
	h.c = c
	go h.pump(c)
	return c, nil
}

// pump sends c's welcomes and events to the program, in the order the
// host sent them, until c ends.
func (h *claudeHost) pump(c *claudesession.Client) {
	for e := range c.Events() {
		if e.Welcome != nil {
			h.send(ui.ClaudeWelcomeMsg{Welcome: *e.Welcome})
			continue
		}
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

func (h *claudeHost) Start(ctx context.Context, key string, argv []string, folder, first string, opts claudesession.Options, worktree, sessionID string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Start(ctx, key, argv, folder, first, opts, worktree, sessionID)
}

func (h *claudeHost) Resume(ctx context.Context, key string, argv []string, folder, message string, opts claudesession.Options, worktree, sessionID string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Resume(ctx, key, argv, folder, message, opts, worktree, sessionID)
}

func (h *claudeHost) About(ctx context.Context) (bool, claudesession.ModelList, error) {
	c, err := h.client()
	if err != nil {
		return false, nil, err
	}
	return c.About(ctx)
}

func (h *claudeHost) Set(ctx context.Context, key string, option claudesession.Option, name string) error {
	c, err := h.client()
	if err != nil {
		return err
	}
	return c.Set(ctx, key, option, name)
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
