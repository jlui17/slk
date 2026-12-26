package repocheck

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Files that nearly every branch edited, so branches waited for each other
// there, and that are folders now. Each stays at most lines long (0: it is
// gone), so what a feature adds goes in the folder. docs/fork.md has its
// own test, TestForkDocTakesNoDesign.
var nowFolders = []struct {
	file   string
	lines  int
	folder string
	where  string
}{
	{"internal/gui/assets/page.js", 0, "internal/gui/assets/page", "its README.md says which part"},
	{"internal/gui/assets/session.js", 0, "internal/gui/assets/session", "its README.md says which part"},
	{"tools/pagetest/static.mjs", 20, "tools/pagetest/static", "a file for each group of rules"},
}

func TestAFileThatIsAFolderNowStaysOne(t *testing.T) {
	for _, f := range nowFolders {
		if d, err := os.Stat(filepath.Join("..", "..", filepath.FromSlash(f.folder))); err != nil || !d.IsDir() {
			t.Errorf("%s is no folder: take its row out of nowFolders", f.folder)
		}
		src, err := os.ReadFile(filepath.Join("..", "..", filepath.FromSlash(f.file)))
		if n := strings.Count(string(src), "\n"); err == nil && (f.lines == 0 || n > f.lines) {
			t.Errorf("%s has %d lines, want at most %d (0: no such file): put what you add in %s, %s", f.file, n, f.lines, f.folder, f.where)
		}
	}
}
