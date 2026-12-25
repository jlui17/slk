package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The folder and the command must be set, the folder absolute; neither
// has a default. The first message is a follow's alone: a session the
// reader starts with his own first message runs without one.
func TestClaudeCodeConfigured(t *testing.T) {
	set := ClaudeCode{Folder: "/src/kiosk", Command: "echo", FirstMessage: "follow {link}"}
	for _, c := range []struct {
		name string
		cc   ClaudeCode
		want bool
	}{
		{"every key", set, true},
		{"unset", ClaudeCode{}, false},
		{"no folder", ClaudeCode{Command: set.Command, FirstMessage: set.FirstMessage}, false},
		{"a relative folder", ClaudeCode{Folder: "~/src/kiosk", Command: set.Command, FirstMessage: set.FirstMessage}, false},
		{"no command", ClaudeCode{Folder: set.Folder, Command: "  ", FirstMessage: set.FirstMessage}, false},
		{"no {link}", ClaudeCode{Folder: set.Folder, Command: set.Command, FirstMessage: "follow"}, true},
		{"no first message", ClaudeCode{Folder: set.Folder, Command: set.Command}, true},
		{"a first message alone", ClaudeCode{FirstMessage: set.FirstMessage}, false},
	} {
		if got := c.cc.Configured(); got != c.want {
			t.Errorf("%s: Configured = %v, want %v", c.name, got, c.want)
		}
	}
}

// The section loads from config.toml, and with none every key is empty.
func TestClaudeCodeLoads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	body := "[claude_code]\nfolder = \"/src/kiosk\"\ncommand = \"claude\"\nfirst_message = \"follow {link}\"\nmodel = \"opus\"\neffort = \"high\"\npermission_mode = \"plan\"\nworktree = true\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if want := (ClaudeCode{Folder: "/src/kiosk", Command: "claude", FirstMessage: "follow {link}", Model: "opus", Effort: "high", PermissionMode: "plan", Worktree: true}); cfg.ClaudeCode != want {
		t.Errorf("loaded %+v, want %+v", cfg.ClaudeCode, want)
	}
	if (Default().ClaudeCode != ClaudeCode{}) {
		t.Errorf("default %+v, want every key empty", Default().ClaudeCode)
	}
}

// The command holds the program and the options' own flags, nothing
// else; the check names the word it refuses, and Load refuses it.
func TestClaudeCodeCommandError(t *testing.T) {
	for _, ok := range []string{"", "claude", "claude --model opus", "claude --effort=max -w", "claude --worktree mine --model=sonnet", "claude -w --effort low"} {
		if err := (ClaudeCode{Command: ok}).CommandError(); err != nil {
			t.Errorf("%q: %v", ok, err)
		}
	}
	for cmd, word := range map[string]string{
		"claude --add-dir /": "--add-dir", "claude --plugin-dir x": "--plugin-dir", "claude --setting-sources user": "--setting-sources",
		"claude --bare": "--bare", "claude --safe-mode": "--safe-mode", "claude -c": "-c", "claude purge": "purge",
		"bash -c x": "bash", "/usr/local/bin/claude": "/usr/local/bin/claude", "claude --name x": "--name",
		"claude --mcp-config x": "--mcp-config", "claude --dangerously-skip-permissions": "--dangerously-skip-permissions",
	} {
		err := (ClaudeCode{Command: cmd}).CommandError()
		if err == nil || !strings.Contains(err.Error(), `"`+word+`" is not allowed`) {
			t.Errorf("%q: %v", cmd, err)
		}
	}
	path := filepath.Join(t.TempDir(), "config.toml")
	if err := os.WriteFile(path, []byte("[claude_code]\nfolder = \"/src\"\ncommand = \"claude --add-dir /\"\nfirst_message = \"{link}\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(path); err == nil || !strings.Contains(err.Error(), "--add-dir") {
		t.Errorf("Load: %v", err)
	}
}
