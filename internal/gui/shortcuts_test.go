package gui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// shortcutsOf is an invented workspace's message shortcuts.
func shortcutsOf() Shortcuts {
	return Shortcuts{TeamID: "T1", State: "ready", Gen: 3, Rows: []Shortcut{
		{AppID: "A1", AppName: "Fixit", ActionID: "report", Name: "Report a broken kiosk"},
		{AppID: "A1", AppName: "Fixit", ActionID: "close", Name: "Close a report"},
		{AppID: "A2", AppName: "Ledger", ActionID: "log", Name: "Log as an expense"},
	}}
}

// The shortcuts part lists every shortcut with its app, and says what
// the terminal's menu says while it loads, when it failed and with none.
func TestRenderShortcuts(t *testing.T) {
	got := renderShortcuts(shortcutsOf())
	for _, want := range []string{
		`<div class="shortcuts" data-team="T1" data-state="ready" data-gen="3">`,
		`<button type="button" class="sc-row" role="menuitem" tabindex="-1" data-app="A1" data-action="report" data-app-name="Fixit"><span class="sc-name">Report a broken kiosk</span><span class="sc-app">Fixit</span></button>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("part lacks %q:\n%s", want, got)
		}
	}
	for state, want := range map[string]string{"loading": "Loading shortcuts…", "failed": "Could not load shortcuts", "ready": "No app shortcuts in this workspace"} {
		if got := renderShortcuts(Shortcuts{TeamID: "T1", State: state}); !strings.Contains(got, want) {
			t.Errorf("%s: %s", state, got)
		}
	}
	if got := renderShortcuts(Shortcuts{}); got != "" {
		t.Errorf("not asked: %q", got)
	}
}

// The shortcuts tools/pagetest/apps.mjs drives are what internal/gui
// renders.
//
//	tools/go.sh test ./internal/gui -run TestShortcutsFixtures -args -write-fixtures
func TestShortcutsFixtures(t *testing.T) {
	path := filepath.Join("..", "..", "tools", "pagetest", "fixture", "apps", "shortcuts.html")
	html := renderShortcuts(shortcutsOf())
	if *writeFixtures {
		if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	if got, err := os.ReadFile(path); err != nil || string(got) != html {
		t.Errorf("shortcuts.html is not what internal/gui renders (err %v); write it again with -write-fixtures", err)
	}
}
