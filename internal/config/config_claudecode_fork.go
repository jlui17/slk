package config

import (
	"fmt"
	"strings"
)

// ClaudeCode is how the page starts a Claude Code session on a pinned
// thread: the claude host on the Mac runs the command's words in the
// folder (docs/fork.md, "The Claude Code session panel (P3)"). A follow
// ("Follow this thread") starts with the first message as the
// session's first prompt; a session the reader starts with his own
// first message needs none. No key has a default: with the folder or
// the command unset, slk starts nothing, and with the first message
// unset, no follow.
type ClaudeCode struct {
	// Folder is where the session runs: an absolute path on the host.
	Folder string `toml:"folder"`
	// Command starts the session, split into words with no shell, e.g.
	// "claude" or "claude --model opus".
	Command string `toml:"command"`
	// FirstMessage is a follow's first prompt, with {link} replaced by
	// Slack's permalink of the thread, e.g.
	// "/follow-slack-thread {link}". Without one that holds {link}, slk
	// starts no follow.
	FirstMessage string `toml:"first_message"`
	// Model, Effort and PermissionMode are the session's options for a
	// thread the reader chose none for, by the names the page's menus
	// offer (internal/claudesession/options.go): e.g. "opus", "high",
	// "acceptEdits". Unset: Claude Code's model and effort, in auto mode.
	Model          string `toml:"model"`
	Effort         string `toml:"effort"`
	PermissionMode string `toml:"permission_mode"`
	// Worktree starts a thread's session in a new git worktree of Folder
	// (Claude Code's --worktree, under Folder/.claude/worktrees), named
	// for the thread, unless the reader chose otherwise. false: in Folder.
	Worktree bool `toml:"worktree"`
	// Chrome turns Claude in Chrome on or off for a thread with no
	// choice of the reader's; unset, it is on where the claude host finds
	// the extension on the Mac. false turns it off for every thread.
	Chrome *bool `toml:"chrome"`
	// ContinueMessage is the prompt that continues a session that stopped
	// in the middle of a turn, from the panel's Continue or from slk itself
	// (ContinueAfterRestart); unset, slk's own careful wording
	// (cmd/slk/claudehost_wiring.go). One that stopped between turns gets
	// none and waits for the reader's.
	ContinueMessage string `toml:"continue_message"`
	// ContinueAfterRestart says slk continues by itself a session whose
	// turn was cut off when its process went (the claude host stopped, the
	// Mac restarted), by sending it ContinueMessage, or that then ran work
	// in the background, by its own words for that (internal/ui,
	// continueBetweenTurns); unset, true. false: such a session reads
	// Halted until the reader continues it.
	ContinueAfterRestart *bool `toml:"continue_after_restart"`
}

// Configured says slk can run a session: an absolute folder and a
// command are set. Whether it can start a follow is the first message's
// to say (internal/ui, followConfigured).
func (c ClaudeCode) Configured() bool {
	return strings.HasPrefix(c.Folder, "/") && strings.TrimSpace(c.Command) != ""
}

// CommandError says why Command holds a word slk does not take, nil when
// it holds none. It may hold the program, "claude" (the claude host runs
// its own claude executable), and --model, --effort and -w/--worktree,
// which slk takes as the options' defaults; every other word could loosen
// what the permission mode means (a plugin's hooks, other settings
// sources, another folder), so none is passed on.
func (c ClaudeCode) CommandError() error {
	words := strings.Fields(c.Command)
	if len(words) == 0 {
		return nil
	}
	refuse := func(w string) error {
		return fmt.Errorf("[claude_code] command may hold only \"claude\" (with --model, --effort, --worktree or --chrome): %q is not allowed. Set model, effort, permission_mode, worktree and chrome in [claude_code], or choose them in the session panel", w)
	}
	if words[0] != "claude" {
		return refuse(words[0])
	}
	for i := 1; i < len(words); i++ {
		w := words[i]
		name, _, eq := strings.Cut(w, "=")
		switch {
		case (name == "--model" || name == "--effort") && eq:
		case name == "--worktree" && eq:
		case w == "--model" || w == "--effort":
			i++ // its value
		case w == "--chrome" || w == "--no-chrome":
		case w == "--worktree" || w == "-w":
			if i+1 < len(words) && !strings.HasPrefix(words[i+1], "-") {
				i++ // its name, which slk drops
			}
		default:
			return refuse(w)
		}
	}
	return nil
}
