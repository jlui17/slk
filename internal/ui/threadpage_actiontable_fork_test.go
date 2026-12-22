package ui

import (
	"go/ast"
	"go/parser"
	"go/token"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// The page's actions are listed twice: internal/gui's actionArgs says what
// the server lets in and how it decodes, and pageActions what slk does
// with it. A type in one and not the other is an action the server lets in
// and slk drops, or one slk handles that can never arrive.
//
// The two lists below are the types that are in one table on purpose.
var (
	onlyInActionArgs = map[string]string{
		"look": "the page's report of what the reader sees, which reducePageAction takes before it reads the table",
	}
	onlyInPageActions = map[string]string{
		"attach": "a file comes only by upload (gui.Server.upload), never as a JSON action",
	}
)

func TestPageActionsAndActionArgsHoldTheSameTypes(t *testing.T) {
	fset := token.NewFileSet()
	pkgs, err := parser.ParseDir(fset, "../gui", func(fi os.FileInfo) bool { return !strings.HasSuffix(fi.Name(), "_test.go") }, 0)
	if err != nil {
		t.Fatal(err)
	}
	consts := map[string]string{} // a string constant's name -> its value
	var keys []ast.Expr
	for _, pkg := range pkgs {
		for _, f := range pkg.Files {
			ast.Inspect(f, func(n ast.Node) bool {
				vs, ok := n.(*ast.ValueSpec)
				if !ok {
					return true
				}
				for i, name := range vs.Names {
					if i >= len(vs.Values) {
						break
					}
					switch v := vs.Values[i].(type) {
					case *ast.BasicLit:
						if v.Kind == token.STRING {
							consts[name.Name], _ = strconv.Unquote(v.Value)
						}
					case *ast.CompositeLit:
						if name.Name == "actionArgs" {
							for _, el := range v.Elts {
								keys = append(keys, el.(*ast.KeyValueExpr).Key)
							}
						}
					}
				}
				return true
			})
		}
	}
	var args []string
	for _, k := range keys {
		id, ok := k.(*ast.Ident)
		if !ok || consts[id.Name] == "" {
			t.Fatalf("a key of actionArgs (%s) is not one of internal/gui's string constants", fset.Position(k.Pos()))
		}
		args = append(args, consts[id.Name])
	}
	if len(args) == 0 {
		t.Fatal("found no actionArgs in " + filepath.Join("internal", "gui"))
	}
	for typ, why := range onlyInActionArgs {
		if _, ok := pageActions[typ]; ok || !slices.Contains(args, typ) {
			t.Errorf("onlyInActionArgs lists %q (%s), which is no longer in actionArgs alone: take it off the list", typ, why)
		}
	}
	for typ, why := range onlyInPageActions {
		if _, ok := pageActions[typ]; !ok || slices.Contains(args, typ) {
			t.Errorf("onlyInPageActions lists %q (%s), which is no longer in pageActions alone: take it off the list", typ, why)
		}
	}
	for _, typ := range args {
		if _, ok := pageActions[typ]; !ok && onlyInActionArgs[typ] == "" {
			t.Errorf("internal/gui's actionArgs lets in %q and pageActions has no row for it: add what slk does with it to pageActions (threadpage_actions_fork.go), or take it out of actionArgs (internal/gui/actions.go)", typ)
		}
	}
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		if !slices.Contains(args, typ) && onlyInPageActions[typ] == "" {
			t.Errorf("pageActions has a row for %q and internal/gui's actionArgs does not let it in: add its arguments to actionArgs (internal/gui/actions.go), or take the row out of pageActions (threadpage_actions_fork.go)", typ)
		}
	}
}

// slk tells the host's refusal of a session that already runs by how the
// refusal begins, so the words are the host's own.
func TestHostAlreadyRunsIsTheHostsWords(t *testing.T) {
	host, err := os.ReadFile(filepath.Join("..", "..", "tools", "claude-host", "host.py"))
	if err != nil {
		t.Fatal(err)
	}
	if want := `return "` + hostAlreadyRuns + `%s" % key`; !strings.Contains(string(host), want) {
		t.Errorf("tools/claude-host/host.py has no line %q: hostAlreadyRuns (threadpage_sessionrecord_fork.go) must begin the host's refusal as the host writes it", want)
	}
}
