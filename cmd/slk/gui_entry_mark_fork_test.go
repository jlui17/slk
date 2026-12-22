package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"testing"

	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
)

// The fetch of a conversation marks it read as it is entered, except the
// conversation slk gui entered by itself (the one it comes back to at a
// start, say): no page asked for it, so no one has seen it. A fetch that
// brought nothing marks nothing.
func TestEntryMayMark_NotAConversationSlkGUIEnteredByItself(t *testing.T) {
	fetched := []messages.MessageItem{{TS: "100.0"}, {TS: "200.0"}}
	enter := func(gui bool) *ui.App {
		app := ui.NewApp()
		if gui {
			app.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
		}
		app.Update(ui.ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
		return app
	}

	if !entryMayMark(enter(false), "C1", fetched) {
		t.Error("a terminal slk's fetch may not mark the conversation it entered; want it marked, as upstream")
	}
	if entryMayMark(enter(false), "C1", nil) {
		t.Error("a fetch that brought nothing may mark")
	}
	if entryMayMark(enter(true), "C1", fetched) {
		t.Error("the fetch of a conversation slk gui entered by itself may mark it read")
	}
}

// main.go's fetch of a conversation sends its entry mark only where
// entryMayMark said it may. The fetch is a closure in run() that no test
// runs, so this reads the source: a merge that takes upstream's line back
// (`if len(msgItems) > 0 {`) drops the gate with every other test green.
func TestTheFetchsEntryMarkAsksEntryMayMark(t *testing.T) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "main.go", nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatalf("parsing main.go: %v", err)
	}
	calls := func(n ast.Node, name string) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return false
		}
		fn, ok := call.Fun.(*ast.Ident)
		return ok && fn.Name == name
	}
	// The entry mark is the markChannelReadAsync call that sends
	// markedTS, the timestamp the fetch reports back as marked.
	marks, gated := 0, 0
	ast.Inspect(f, func(n ast.Node) bool {
		if calls(n, "markChannelReadAsync") {
			args := n.(*ast.CallExpr).Args
			if ts, ok := args[len(args)-1].(*ast.Ident); ok && ts.Name == "markedTS" {
				marks++
			}
		}
		branch, ok := n.(*ast.IfStmt)
		if !ok || !calls(branch.Cond, "entryMayMark") {
			return true
		}
		for _, stmt := range branch.Body.List {
			if expr, ok := stmt.(*ast.ExprStmt); ok && calls(expr.X, "markChannelReadAsync") {
				gated++
			}
		}
		return true
	})
	if marks != 1 || gated != 1 {
		t.Errorf("main.go sends the fetch's entry mark %d times, %d of them under `if entryMayMark(...)`; want one, under it", marks, gated)
	}
}
