package ui

import (
	"encoding/json"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
)

var writeFixtures = flag.Bool("write-fixtures", false, "write tools/pagetest/fixture/keys")

// hiddenPaneFixture is the terminal's rule for a view over the messages
// pane, for the page's browser check (tools/pagetest/targets.mjs): the
// keys that act on the selected message (messageActingKeys), in the
// page's names, and the ones each view keeps for itself. The page presses
// every one of them under every view, and holds its views' own keys to
// these lists, so the page and the terminal cannot drift apart.
type hiddenPaneFixture struct {
	MessageActing []string            `json:"messageActing"`
	Keeps         map[string][]string `json:"keeps"`
}

// pageKeyName is a terminal key's name as the page names it.
func pageKeyName(k string) string {
	mod, rest, ok := strings.Cut(k, "+")
	if !ok {
		return k
	}
	return strings.ToUpper(mod[:1]) + mod[1:] + "+" + strings.ToUpper(rest)
}

// terminalKey is the key press of a terminal key name.
func terminalKey(k string) tea.KeyPressMsg {
	if mod, rest, ok := strings.Cut(k, "+"); ok {
		m := tea.ModAlt
		if mod == "ctrl" {
			m = tea.ModCtrl
		}
		return tea.KeyPressMsg{Code: rune(rest[0]), Mod: m}
	}
	return tea.KeyPressMsg{Code: rune(k[0]), Text: k}
}

func hiddenPaneRule(t *testing.T) hiddenPaneFixture {
	var names []string
	for _, b := range messageActingKeys(DefaultKeyMap()) {
		names = append(names, b.Keys()...)
	}
	f := hiddenPaneFixture{Keeps: map[string][]string{}}
	for _, k := range names {
		f.MessageActing = append(f.MessageActing, pageKeyName(k))
	}
	for name, view := range map[string]View{"drafts": ViewDrafts, "threads": ViewThreads, "activity": ViewActivity} {
		a, _ := hiddenPaneApp(t, view)
		a.threadVisible = true // Threads keeps i only with a thread open
		keeps := []string{}
		for _, k := range names {
			if a.viewOwnsKey(terminalKey(k)) {
				keeps = append(keeps, pageKeyName(k))
			}
		}
		f.Keeps[name] = keeps
	}
	// The Home reads o and O for its own link buttons ahead of
	// homeSwallows (appHomeKey); every other message key it swallows.
	f.Keeps["apphome"] = []string{"o", "O"}
	return f
}

// TestPageHiddenPaneKeysFixture writes the fixture with
//
//	tools/go.sh test ./internal/ui -run TestPageHiddenPaneKeysFixture -args -write-fixtures
//
// and fails when the one in the tree no longer says what the terminal does.
func TestPageHiddenPaneKeysFixture(t *testing.T) {
	want, err := json.MarshalIndent(hiddenPaneRule(t), "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, '\n')
	path := filepath.Join("..", "..", "tools", "pagetest", "fixture", "keys", "hidden-pane.json")
	if *writeFixtures {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, want, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(path)
	if err != nil || string(got) != string(want) {
		t.Errorf("%s is not the terminal's rule (err %v); write it again with -write-fixtures:\n%s", path, err, want)
	}
}
