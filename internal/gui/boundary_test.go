package gui

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// internal/gui holds the page and no terminal code, so a program with no
// terminal interface could feed the same Store: its non-test files import
// nothing of the terminal interface (internal/ui, internal/bubbles) and
// nothing of the libraries that draw one. Tests may: they compare the
// page's output with the terminal's.
var terminalTrees = []string{
	"github.com/gammons/slk/internal/ui",
	"github.com/gammons/slk/internal/bubbles",
	"charm.land",
	"github.com/charmbracelet",
}

// sharedWithTerminal is the one way past the rule: a function that returns
// the words both sides draw, taken by name from the package that owns
// them, so the page cannot drift from the terminal. Each row is a file,
// the package it imports and the only names it may use from it.
var sharedWithTerminal = map[string]map[string][]string{
	// The text of a <!date^...> token. Its formatter is upstream's, in
	// internal/ui/messages/datetoken.go; moving it to a package of its own
	// would rewrite an upstream file on every merge.
	"mrkdwn.go": {"github.com/gammons/slk/internal/ui/messages": {"DateTokenIn"}},
}

func TestPageHoldsNoTerminalCode(t *testing.T) {
	for _, problem := range terminalCodeIn(t, ".", sharedWithTerminal) {
		t.Error(problem)
	}
}

// TestPageHoldsNoTerminalCode_SeesABreach runs the rule over files that
// break it each way, so the rule above is known to fail when it should.
func TestPageHoldsNoTerminalCode_SeesABreach(t *testing.T) {
	dir := t.TempDir()
	write := func(name, src string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(src), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("draws.go", "package gui\nimport \"charm.land/lipgloss/v2\"\nvar _ = lipgloss.NewStyle\n")
	write("model.go", "package gui\nimport \"github.com/gammons/slk/internal/ui/messages\"\nvar _ = messages.New\n")
	write("mrkdwn.go", "package gui\nimport m \"github.com/gammons/slk/internal/ui/messages\"\nvar _, _ = m.DateTokenIn, m.New\n")
	write("fine.go", "package gui\nimport \"github.com/gammons/slk/internal/core\"\nvar _ = core.Message{}\n")
	write("draws_test.go", "package gui\nimport \"charm.land/lipgloss/v2\"\nvar _ = lipgloss.NewStyle\n")

	got := terminalCodeIn(t, dir, sharedWithTerminal)
	want := []string{
		"draws.go imports charm.land/lipgloss/v2",
		"model.go imports github.com/gammons/slk/internal/ui/messages",
		"mrkdwn.go uses messages.New",
	}
	if len(got) != len(want) {
		t.Fatalf("got %d problems, want %d:\n%s", len(got), len(want), strings.Join(got, "\n"))
	}
	for i := range want {
		if !strings.Contains(got[i], want[i]) {
			t.Errorf("problem %d is %q, want it to contain %q", i, got[i], want[i])
		}
	}
}

// terminalCodeIn lists, sorted, each import of the terminal's code in a
// non-test file of dir that shared has no row for, and each name used
// through an allowed import that the row does not list.
func terminalCodeIn(t *testing.T, dir string, shared map[string]map[string][]string) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(dir, "*.go"))
	if err != nil {
		t.Fatal(err)
	}
	var problems []string
	fset := token.NewFileSet()
	for _, path := range files {
		file := filepath.Base(path)
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(fset, path, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		for _, imp := range f.Imports {
			pkg, _ := strconv.Unquote(imp.Path.Value)
			if !inTerminalTree(pkg) {
				continue
			}
			names, ok := shared[file][pkg]
			if !ok {
				problems = append(problems, "internal/gui/"+file+" imports "+pkg+
					": the page holds no terminal code. Code that draws in the terminal belongs in internal/ui;"+
					" for words both sides draw, export one function there and give it a row in sharedWithTerminal (internal/gui/boundary_test.go)")
				continue
			}
			local := pkg[strings.LastIndex(pkg, "/")+1:]
			if imp.Name != nil {
				local = imp.Name.Name
			}
			ast.Inspect(f, func(n ast.Node) bool {
				sel, ok := n.(*ast.SelectorExpr)
				if !ok {
					return true
				}
				if x, ok := sel.X.(*ast.Ident); !ok || x.Name != local {
					return true
				}
				for _, name := range names {
					if sel.Sel.Name == name {
						return true
					}
				}
				problems = append(problems, "internal/gui/"+file+" uses "+pkg[strings.LastIndex(pkg, "/")+1:]+"."+sel.Sel.Name+
					": its row in sharedWithTerminal (internal/gui/boundary_test.go) allows only "+strings.Join(names, ", ")+" from "+pkg)
				return true
			})
		}
	}
	sort.Strings(problems)
	return problems
}

func inTerminalTree(pkg string) bool {
	for _, tree := range terminalTrees {
		if pkg == tree || strings.HasPrefix(pkg, tree+"/") {
			return true
		}
	}
	return false
}
