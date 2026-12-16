package config

import "strings"

// ClaudeCode is how the page's "Follow with Claude Code" starts a Claude
// Code session that follows a pinned thread: the claude host on the Mac
// runs the command's words in the folder, with the first message as the
// session's first prompt (docs/fork.md, "The Claude Code session panel
// (P3)"). No key has a default: with any of them unset, slk starts
// nothing.
type ClaudeCode struct {
	// Folder is where the session runs: an absolute path on the host.
	Folder string `toml:"folder"`
	// Command starts the session, split into words with no shell, e.g.
	// "claude" or "claude --model opus".
	Command string `toml:"command"`
	// FirstMessage is the session's first prompt, with {link} replaced
	// by Slack's permalink of the thread, e.g.
	// "/follow-slack-thread {link}".
	FirstMessage string `toml:"first_message"`
}

// Configured says every key is set: an absolute folder, a command, and
// a first message that holds {link}.
func (c ClaudeCode) Configured() bool {
	return strings.HasPrefix(c.Folder, "/") && strings.TrimSpace(c.Command) != "" &&
		strings.Contains(c.FirstMessage, "{link}")
}
