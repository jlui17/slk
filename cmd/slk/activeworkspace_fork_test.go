package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"sort"
	"testing"
)

// A call that carries what he typed must go to the workspace he was in
// when he pressed the key. cmd/slk's switch names the new workspace in
// the router before slk's App hears of it, so a closure that reads
// router.Active() when the call starts sends through the workspace
// being switched to. Forward and RemoveAttachment take the workspace as
// an argument (router.ByID), and so do the calls slk's App makes for a
// send, an edit, a delete, a reply and a send with files
// (workspace_calls_fork.go). The ones below do not yet.

// callsThatReadTheActiveWorkspace is the closures of the message and
// thread services that slk's App reaches and that read router.Active()
// today. MarkUnread and Mark change something at Slack; the rest read.
// The list may only shrink.
var callsThatReadTheActiveWorkspace = []string{
	"MessageServiceFuncs.MarkUnread", "ThreadServiceFuncs.Mark",
	"MessageServiceFuncs.Permalink", "ThreadServiceFuncs.CacheRead", "ThreadServiceFuncs.Fetch", "ThreadServiceFuncs.ThreadLastRead",
}

// callsMadeInTheirWorkspace is upstream's closures that read
// router.Active() and that slk's App no longer reaches, each beside what
// main.go sets in its place: a field of the same literal, or for the
// upload a setter of the App's, called after SetFileService, whose
// service it wraps. With one of those missing the call reaches
// upstream's closure again.
var callsMadeInTheirWorkspace = map[string]string{
	"MessageServiceFuncs.Send":     "MessageServiceFuncs.SendIn",
	"MessageServiceFuncs.Edit":     "MessageServiceFuncs.EditIn",
	"MessageServiceFuncs.Delete":   "MessageServiceFuncs.DeleteIn",
	"ThreadServiceFuncs.SendReply": "ThreadServiceFuncs.SendReplyIn",
	"upload":                       "app.SetUploadIn",
}

// mainGoClosures is what main.go holds of the calls: the fields of its
// core.MessageServiceFuncs and core.ThreadServiceFuncs literals and its
// upload closure, by name; the App's setters it calls are in set too.
func mainGoClosures(t *testing.T) (closures map[string]ast.Expr, set map[string]bool, fset *token.FileSet) {
	t.Helper()
	fset = token.NewFileSet()
	file, err := parser.ParseFile(fset, "main.go", nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	closures, set = map[string]ast.Expr{}, map[string]bool{}
	ast.Inspect(file, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.CompositeLit:
			sel, ok := n.Type.(*ast.SelectorExpr)
			if !ok || (sel.Sel.Name != "MessageServiceFuncs" && sel.Sel.Name != "ThreadServiceFuncs") {
				return true
			}
			for _, elt := range n.Elts {
				if kv, ok := elt.(*ast.KeyValueExpr); ok {
					name := sel.Sel.Name + "." + kv.Key.(*ast.Ident).Name
					closures[name], set[name] = kv.Value, true
				}
			}
		case *ast.AssignStmt:
			if v, ok := n.Lhs[0].(*ast.Ident); ok && v.Name == "upload" && n.Tok == token.DEFINE {
				closures["upload"] = n.Rhs[0]
			}
		case *ast.CallExpr:
			if s, ok := n.Fun.(*ast.SelectorExpr); ok {
				if x, ok := s.X.(*ast.Ident); ok && x.Name == "app" {
					// SetUploadIn wraps the service SetFileService set.
					set["app."+s.Sel.Name] = s.Sel.Name != "SetUploadIn" || set["app.SetFileService"]
				}
			}
		}
		return true
	})
	return closures, set, fset
}

// callsRouter says whether n calls router's method.
func callsRouter(n ast.Node, method string) (calls bool) {
	ast.Inspect(n, func(n ast.Node) bool {
		if call, ok := n.(*ast.CallExpr); ok {
			if s, ok := call.Fun.(*ast.SelectorExpr); ok && s.Sel.Name == method {
				if x, ok := s.X.(*ast.Ident); ok && x.Name == "router" {
					calls = true
				}
			}
		}
		return true
	})
	return calls
}

func TestCallsNameTheirWorkspace(t *testing.T) {
	closures, set, _ := mainGoClosures(t)
	known := map[string]bool{}
	for _, name := range callsThatReadTheActiveWorkspace {
		known[name] = true
	}
	var names []string
	for name := range closures {
		names = append(names, name)
	}
	sort.Strings(names)
	found := map[string]bool{}
	for _, name := range names {
		if !callsRouter(closures[name], "Active") {
			continue
		}
		found[name] = true
		if in, replaced := callsMadeInTheirWorkspace[name]; replaced {
			if !set[in] {
				t.Errorf("cmd/slk/main.go: %s reads router.Active() when the call starts, and main.go does not set %s, so slk's App reaches it: a call made while a workspace switch is on its way goes to the workspace being switched to.\nSet %s from cmd/slk/workspace_calls_fork.go, which takes the workspace he was in as an argument and asks router.ByID.", name, in, in)
			}
			continue
		}
		if !known[name] {
			t.Errorf("cmd/slk/main.go: %s reads router.Active() when the call starts, so a call made while a workspace switch is on its way goes to the workspace being switched to.\nGive the call the workspace he was in as an argument and use router.ByID, as MessageServiceFuncs.Forward does. Do not add it to callsThatReadTheActiveWorkspace (cmd/slk/activeworkspace_fork_test.go): that list only shrinks.", name)
		}
	}
	for name := range known {
		if !found[name] {
			t.Errorf("%s no longer reads router.Active(): take it out of callsThatReadTheActiveWorkspace (cmd/slk/activeworkspace_fork_test.go).", name)
		}
	}
	for name, in := range callsMadeInTheirWorkspace {
		if !set[in] {
			t.Errorf("cmd/slk/main.go does not set %s. slk's App makes the call of %s through it (internal/core/workspace_calls_fork.go): without it the call names no workspace.", in, name)
		}
	}

	// What main.go sets in their place asks router.ByID and never
	// router.Active.
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "workspace_calls_fork.go", nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	asks := map[string]bool{}
	for _, d := range file.Decls {
		fn, ok := d.(*ast.FuncDecl)
		if !ok {
			continue
		}
		if callsRouter(fn, "Active") {
			t.Errorf("cmd/slk/workspace_calls_fork.go: %s reads router.Active(). Its caller names the workspace: ask router.ByID.", fn.Name.Name)
		}
		asks[fn.Name.Name] = callsRouter(fn, "ByID")
	}
	for _, name := range []string{"postIn", "editIn", "deleteIn", "uploadIn"} {
		if !asks[name] {
			t.Errorf("cmd/slk/workspace_calls_fork.go: %s does not ask router.ByID for the workspace its caller names (or is gone: this test looks for it by that name)", name)
		}
	}
}

// workspace_calls_fork.go was written from upstream's closures, which
// stay in main.go as upstream wrote them so a merge cannot conflict
// there, and which slk no longer calls. A change upstream makes to one
// reaches nobody until it is carried over.
func TestUpstreamsClosuresAreAsWorkspaceCallsForkCopiedThem(t *testing.T) {
	copied := map[string]string{
		"MessageServiceFuncs.Send":     "e67228aff15abc90",
		"MessageServiceFuncs.Edit":     "b7cf8edfec864d01",
		"MessageServiceFuncs.Delete":   "6799ffa203e7c610",
		"ThreadServiceFuncs.SendReply": "d913bc395fd42bfb",
		"upload":                       "60dc56808faa3399",
	}
	closures, _, fset := mainGoClosures(t)
	for name, want := range copied {
		node, ok := closures[name]
		if !ok {
			t.Errorf("cmd/slk/main.go has no %s any more: if upstream took it out, take it out of this test and of callsMadeInTheirWorkspace", name)
			continue
		}
		var text bytes.Buffer
		if err := printer.Fprint(&text, fset, node); err != nil {
			t.Fatal(err)
		}
		if got := fmt.Sprintf("%x", sha256.Sum256(text.Bytes()))[:16]; got != want {
			t.Errorf("cmd/slk/main.go: %s is not as it was when cmd/slk/workspace_calls_fork.go was written from it. slk does not call it: read what changed (git log -p on main.go), carry it over to workspace_calls_fork.go, and put %q in this test.", name, got)
		}
	}
}
