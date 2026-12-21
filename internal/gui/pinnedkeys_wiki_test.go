package gui

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The wiki's key table has a row for each of the pinned threads' keys
// (slk.pinned.keys in look-t3-pinned.js, the one place they are set):
// a row in T3Slack's part of the table that names the key.
func TestKeybindingsWiki_NamesEveryPinnedThreadKey(t *testing.T) {
	js, err := os.ReadFile(filepath.Join("assets", "look-t3-pinned.js"))
	if err != nil {
		t.Fatal(err)
	}
	block := regexp.MustCompile(`(?s)keys: \{(.*?)\n  \}`).FindSubmatch(js)
	if block == nil {
		t.Fatal("no slk.pinned.keys in look-t3-pinned.js")
	}
	keys := regexp.MustCompile(`(\w+): '([^']+)'`).FindAllSubmatch(block[1], -1)
	if len(keys) < 8 {
		t.Fatalf("read %d keys from slk.pinned.keys", len(keys))
	}
	wiki, err := os.ReadFile(filepath.Join("..", "..", "wiki", "Keybindings.md"))
	if err != nil {
		t.Fatal(err)
	}
	var rows []string
	for _, line := range strings.Split(string(wiki), "\n") {
		cells := strings.Split(line, "|")
		if len(cells) > 3 && strings.Contains(cells[2], "T3") {
			rows = append(rows, cells[1])
		}
	}
	for _, k := range keys {
		named := false
		for _, keysCell := range rows {
			named = named || strings.Contains(keysCell, "`"+string(k[2])+"`")
		}
		if !named {
			t.Errorf("wiki/Keybindings.md has no T3 row naming %s's key `%s`", k[1], k[2])
		}
	}
}
