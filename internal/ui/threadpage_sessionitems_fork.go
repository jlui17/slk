package ui

import (
	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
)

// sessionItemOf is a transcript item as the session part draws it.
func sessionItemOf(it claudesession.Item) gui.SessionItem {
	out := gui.SessionItem{Kind: sessionItemKind[it.Kind], Text: it.Text, Tool: it.Tool, Detail: it.Detail, Failed: it.Failed,
		Output: it.Output, HasOutput: it.HasOutput, Added: it.Added, Removed: it.Removed, Diff: it.Diff}
	if it.Todos != nil {
		out.Todos = []gui.SessionTodo{}
		for _, t := range it.Todos {
			out.Todos = append(out.Todos, gui.SessionTodo{Text: t.Text, Status: t.Status})
		}
	}
	return out
}
