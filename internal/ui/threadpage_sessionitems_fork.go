package ui

import (
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// sessionItemOf is a transcript item as the session part draws it.
func sessionItemOf(it claudesession.Item) gui.SessionItem {
	out := gui.SessionItem{Kind: sessionItemKind[it.Kind], Text: it.Text, Tool: it.Tool, Detail: it.Detail, Failed: it.Failed, Stopped: it.Stopped, WorkKind: string(it.WorkKind), BySlk: it.BySlk,
		Coming: it.Coming,
		Output: it.Output, HasOutput: it.HasOutput, Added: it.Added, Removed: it.Removed, Diff: it.Diff, Note: it.Note, WorkUnknown: it.WorkUnknown, Whole: it.Whole}
	for _, w := range it.Work {
		out.Work = append(out.Work, gui.SessionWork{Kind: string(w.Kind), What: w.What})
	}
	if it.Todos != nil {
		out.Todos = []gui.SessionTodo{}
		for _, t := range it.Todos {
			out.Todos = append(out.Todos, gui.SessionTodo{Text: t.Text, Status: t.Status})
		}
	}
	return out
}

// sessionTurnsOf gives v its turns' lines (gui/sessionturns.go) for the
// items it shows, the transcript's from the index from on. A turn's end
// that knows where its turn began (Item.Span) is drawn there, under the
// prompt the turn answers or above its first item, and no longer where
// it stands: its item keeps its place with no words. A turn that began
// above what the panel shows has its line first. The turn that runs has
// its line the same way: how long it has worked, in whole seconds of the
// clock as the page counts them on (session.js, countTurn), or that it
// works when slk did not see it start. While it waits for the reader
// its line stands still at how long it had worked when it came to ask:
// the header's word and the ask's card say that it waits.
func sessionTurnsOf(v gui.SessionPanel, t *claudesession.Transcript, from int, now time.Time) gui.SessionPanel {
	items := t.Items[from:]
	place := func(at int, turn gui.SessionTurn) {
		turn.At = max(at, 0)
		turn.Under = at >= 0 && at < len(items) && items[at].Kind == claudesession.ItemPrompt
		v.Turns = append(v.Turns, turn)
	}
	for i, it := range items {
		if it.Kind == claudesession.ItemTurnEnd && it.Span > 0 {
			place(i-it.Span, gui.SessionTurn{Text: it.Text})
			v.Items[i].Text = ""
		}
	}
	at, since, ok := t.Turn()
	switch {
	case !ok:
	case since.IsZero():
		place(at-from, gui.SessionTurn{Text: "Working"})
	case t.State == pinned.StateAsks:
		place(at-from, gui.SessionTurn{Text: "Working for " + claudesession.Took(time.Duration(t.Since.Unix()-since.Unix())*time.Second)})
	default:
		place(at-from, gui.SessionTurn{Text: "Working for", Took: claudesession.Took(time.Duration(now.Unix()-since.Unix()) * time.Second), Since: since.Unix(), Now: now.Unix()})
	}
	return v
}
