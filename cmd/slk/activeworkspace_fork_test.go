package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"sort"
	"testing"
)

// A call that carries what he typed must go to the workspace he was in
// when he pressed the key. cmd/slk's switch names the new workspace in
// the router before slk's App hears of it, so a service closure that
// reads router.Active() when the call starts sends through the
// workspace being switched to. Forward and RemoveAttachment take the
// workspace as an argument (router.ByID). The ones below do not yet:
// internal/ui's send walk lists what that does as a known breach
// ("a workspace switch on its way moves a send").

// callsThatReadTheActiveWorkspace is the closures of the message and
// thread services that read router.Active() today. Send, Edit and
// SendReply carry what he typed; Delete, MarkUnread and Mark change
// something at Slack; the rest read. The list may only shrink.
var callsThatReadTheActiveWorkspace = []string{
	"MessageServiceFuncs.Send", "MessageServiceFuncs.Edit", "ThreadServiceFuncs.SendReply",
	"MessageServiceFuncs.Delete", "MessageServiceFuncs.MarkUnread", "ThreadServiceFuncs.Mark",
	"MessageServiceFuncs.Permalink", "ThreadServiceFuncs.CacheRead", "ThreadServiceFuncs.Fetch", "ThreadServiceFuncs.ThreadLastRead",
}

// activeWorkspaceReaders is the fields of main.go's
// core.MessageServiceFuncs and core.ThreadServiceFuncs literals whose
// closure calls router.Active().
func activeWorkspaceReaders(t *testing.T) []string {
	t.Helper()
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, "main.go", nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	ast.Inspect(file, func(n ast.Node) bool {
		lit, ok := n.(*ast.CompositeLit)
		if !ok {
			return true
		}
		sel, ok := lit.Type.(*ast.SelectorExpr)
		if !ok || (sel.Sel.Name != "MessageServiceFuncs" && sel.Sel.Name != "ThreadServiceFuncs") {
			return true
		}
		for _, elt := range lit.Elts {
			kv, ok := elt.(*ast.KeyValueExpr)
			if !ok {
				continue
			}
			reads := false
			ast.Inspect(kv.Value, func(n ast.Node) bool {
				if call, ok := n.(*ast.CallExpr); ok {
					if s, ok := call.Fun.(*ast.SelectorExpr); ok && s.Sel.Name == "Active" {
						if x, ok := s.X.(*ast.Ident); ok && x.Name == "router" {
							reads = true
						}
					}
				}
				return true
			})
			if reads {
				out = append(out, sel.Sel.Name+"."+kv.Key.(*ast.Ident).Name)
			}
		}
		return true
	})
	sort.Strings(out)
	return out
}

func TestCallsNameTheirWorkspace(t *testing.T) {
	known := map[string]bool{}
	for _, name := range callsThatReadTheActiveWorkspace {
		known[name] = true
	}
	found := map[string]bool{}
	for _, name := range activeWorkspaceReaders(t) {
		found[name] = true
		if !known[name] {
			t.Errorf("cmd/slk/main.go: the closure of core.%s reads router.Active() when the call starts, so a call made while a workspace switch is on its way goes to the workspace being switched to.\nGive the call the workspace he was in as an argument and use router.ByID, as MessageServiceFuncs.Forward does. Do not add it to callsThatReadTheActiveWorkspace (cmd/slk/activeworkspace_fork_test.go): that list only shrinks.", name)
		}
	}
	for name := range known {
		if !found[name] {
			t.Errorf("core.%s no longer reads router.Active(): take it out of callsThatReadTheActiveWorkspace (cmd/slk/activeworkspace_fork_test.go). When Send, Edit and SendReply are all out, take \"a workspace switch on its way moves a send\" out of sendWalkKnown (internal/ui/sendwalk_fork_test.go).", name)
		}
	}
}
