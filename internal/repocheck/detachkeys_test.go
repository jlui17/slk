package repocheck

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// Docker holds back each key that could begin an attached exec's detach
// sequence until the next key arrives, so a key slk uses must not be one
// of them. tools/host-bridge.py moves the sequence to four control keys
// (DETACH_KEYS); this fails when slk's code names one of them as a key.
//
// detachKeyNames is each of docker's names for a control key, and the
// names Bubble Tea gives the same byte as a terminal sends it.
var detachKeyNames = map[string][]string{
	"ctrl-@":  {"ctrl+@", "ctrl+space", "ctrl+2"},
	"ctrl-\\": {"ctrl+\\", "ctrl+4"},
	"ctrl-^":  {"ctrl+^", "ctrl+6"},
	"ctrl-_":  {"ctrl+_", "ctrl+/", "ctrl+7", "ctrl+-"},
}

func TestSlkBindsNoneOfDockersDetachKeys(t *testing.T) {
	root := filepath.Join("..", "..")
	bridge, err := os.ReadFile(filepath.Join(root, "tools", "host-bridge.py"))
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`(?m)^DETACH_KEYS = "(.*)"$`).FindSubmatch(bridge)
	if m == nil {
		t.Fatal(`tools/host-bridge.py has no DETACH_KEYS = "..." line`)
	}
	banned := map[string]string{} // Bubble Tea's name -> docker's
	for _, key := range strings.Split(strings.ReplaceAll(string(m[1]), `\\`, `\`), ",") {
		names, ok := detachKeyNames[key]
		if !ok {
			t.Fatalf("DETACH_KEYS names %q, which detachKeyNames (internal/repocheck/detachkeys_test.go) has no row for: add the names Bubble Tea gives that key", key)
		}
		for _, name := range names {
			banned[name] = key
		}
	}
	for _, problem := range keysNamedIn(t, root, banned) {
		t.Error(problem)
	}
}

// The test above is known to see a key: a file that binds ctrl+space and
// one that handles ctrl+^ are both found, and a test file is not read.
func TestSlkBindsNoneOfDockersDetachKeys_SeesOne(t *testing.T) {
	root := t.TempDir()
	for name, src := range map[string]string{
		"internal/ui/keys.go":      "package ui\nvar k = key.WithKeys(\"ctrl+space\")\n",
		"internal/ui/mode.go":      "package ui\nfunc f(s string) bool { return s == `ctrl+^` }\n",
		"internal/ui/fine.go":      "package ui\nvar k = key.WithKeys(\"ctrl+p\")\n",
		"internal/ui/mode_test.go": "package ui\nvar k = \"ctrl+_\"\n",
	} {
		p := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(src), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got := keysNamedIn(t, root, map[string]string{"ctrl+space": "ctrl-@", "ctrl+^": "ctrl-^", "ctrl+_": "ctrl-_"})
	if len(got) != 2 || !strings.Contains(got[0], "internal/ui/keys.go:2") || !strings.Contains(got[1], "internal/ui/mode.go:2") {
		t.Errorf("found %q, want internal/ui/keys.go:2 and internal/ui/mode.go:2", got)
	}
}

var keyLiteral = regexp.MustCompile("[\"`](ctrl\\+[^\"`]+)[\"`]")

// keysNamedIn lists each place a non-test Go file under root's cmd and
// internal names a banned key in a string.
func keysNamedIn(t *testing.T, root string, banned map[string]string) []string {
	t.Helper()
	var problems []string
	for _, top := range []string{"cmd", "internal"} {
		err := filepath.WalkDir(filepath.Join(root, top), func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				if os.IsNotExist(err) {
					return filepath.SkipDir
				}
				return err
			}
			if d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
				return nil
			}
			src, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			rel, _ := filepath.Rel(root, p)
			for i, line := range strings.Split(string(src), "\n") {
				for _, m := range keyLiteral.FindAllStringSubmatch(line, -1) {
					if docker, ok := banned[strings.ReplaceAll(m[1], `\\`, `\`)]; ok {
						problems = append(problems, filepath.ToSlash(rel)+":"+itoa(i+1)+": slk names the key "+m[1]+
							", which reaches it a key late or never: docker holds it back as the start of its detach sequence ("+docker+
							" in DETACH_KEYS, tools/host-bridge.py). Bind another key, or move the detach sequence off it there")
					}
				}
			}
			return nil
		})
		if err != nil && !os.IsNotExist(err) {
			t.Fatal(err)
		}
	}
	return problems
}
