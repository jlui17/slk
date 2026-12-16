package config

import (
	"os"
	"path/filepath"
	"testing"
)

// Every key must be set, the folder absolute and the first message
// holding {link}; nothing has a default.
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
		{"no {link}", ClaudeCode{Folder: set.Folder, Command: set.Command, FirstMessage: "follow"}, false},
	} {
		if got := c.cc.Configured(); got != c.want {
			t.Errorf("%s: Configured = %v, want %v", c.name, got, c.want)
		}
	}
}

// The section loads from config.toml, and with none every key is empty.
func TestClaudeCodeLoads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	body := "[claude_code]\nfolder = \"/src/kiosk\"\ncommand = \"echo\"\nfirst_message = \"follow {link}\"\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if want := (ClaudeCode{Folder: "/src/kiosk", Command: "echo", FirstMessage: "follow {link}"}); cfg.ClaudeCode != want {
		t.Errorf("loaded %+v, want %+v", cfg.ClaudeCode, want)
	}
	if (Default().ClaudeCode != ClaudeCode{}) {
		t.Errorf("default %+v, want every key empty", Default().ClaudeCode)
	}
}
