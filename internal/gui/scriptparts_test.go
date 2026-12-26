package gui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// What the page gets as page.js and session.js is their parts in name order
// and nothing else. The parts are read from the disk here, so one the
// program leaves out (go:embed skips a name that starts with _ or a dot)
// fails, and so does any other file in a folder of parts.
func TestServerJoinsEveryPartOfAScript(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, name := range []string{"page", "session"} {
		dir := filepath.Join("assets", name)
		files, err := os.ReadDir(dir)
		if err != nil {
			t.Fatal(err)
		}
		var want strings.Builder
		for _, f := range files {
			if f.Name() == "README.md" {
				continue
			}
			if f.IsDir() || filepath.Ext(f.Name()) != ".js" {
				t.Errorf("internal/gui/%s holds %s, which is no part of %s.js", dir, f.Name(), name)
				continue
			}
			text, err := os.ReadFile(filepath.Join(dir, f.Name()))
			if err != nil {
				t.Fatal(err)
			}
			want.Write(text)
		}
		if _, got := get(t, srv.URL()+name+".js"); want.Len() == 0 || got != want.String() {
			t.Errorf("%s.js as the page gets it (%d bytes) is not its parts in name order (%d bytes)", name, len(got), want.Len())
		}
	}
}
