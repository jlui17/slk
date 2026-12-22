package repocheck

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// `make lint` runs the golangci-lint that CI's lint job runs, so a tree
// that is clean here is clean there. CI's version is the one Renovate
// moves; the Makefile follows it.
func TestMakefileLintVersionIsCIs(t *testing.T) {
	find := func(file, pattern string) string {
		src, err := os.ReadFile(filepath.Join("..", "..", filepath.FromSlash(file)))
		if err != nil {
			t.Fatal(err)
		}
		m := regexp.MustCompile(pattern).FindSubmatch(src)
		if m == nil {
			t.Fatalf("%s has no line matching %s", file, pattern)
		}
		return string(m[1])
	}
	ci := find(".github/workflows/ci.yml", `(?m)^\s*GOLANGCI_LINT_VERSION:\s*(v[0-9.]+)\s*$`)
	makefile := find("Makefile", `golangci-lint/v2/cmd/golangci-lint@(v[0-9.]+) `)
	if makefile != ci {
		t.Errorf("the Makefile's lint target runs golangci-lint %s and CI runs %s: set the Makefile's version to %s (GOLANGCI_LINT_VERSION in .github/workflows/ci.yml)", makefile, ci, ci)
	}
}
