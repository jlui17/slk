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

// sessionTurnsOf gives v its lines of work (gui/sessionturns.go) for the
// items it shows, the transcript's from the index from on. A line is a
// stretch's: what the session did between one of the reader's messages
// and his next, or the turn's end. A stretch starts under his message,
// under a line that says background work ended (which sets the session
// working as his message does), and at the first item of a turn Claude
// Code started by itself; it ends at the next of those, at the turn's
// end and where slk lost the session. Each has one line where it began,
// and its end's item, if it has one, keeps its place with no words.
// What comes outside a turn with nothing that started it (a background
// agent's lines between turns) is no stretch and has no line. A turn
// slk took up after a restart goes on in the stretch slk kept of it.
//
// The stretch that runs says how long it has worked, in whole seconds
// of the clock as the page counts them on (session.js, countTurn): a
// turn's first from when the turn started, or that it works when slk
// did not see it start; a later one from his message. While the session
// waits for the reader the line stands still at how long it had worked
// when it came to ask: the header's word and the ask's card say that it
// waits. One that ended says how long it worked: a turn of one stretch
// the time Claude Code gave, with how the turn ended; a stretch his
// next message ended the time between the two messages; a turn's last
// of several the time from his message to the turn's end. One whose end
// slk did not see says "Worked" and no time. Each line knows where its
// stretch ends, whether it runs and how its turn ended: the line folds
// the stretch's work (gui/sessionturns.go).
func sessionTurnsOf(v gui.SessionPanel, t *claudesession.Transcript, from int, now time.Time) gui.SessionPanel {
	items := t.Items[from:]
	// The turns slk saw start: begins[i] says one's first item is i,
	// within[i] that i is an item of one.
	begins, within := make([]bool, len(items)+1), make([]bool, len(items)+1)
	turn := func(start, end int) {
		begins[min(max(start, 0), len(items))] = true
		for i := max(start, 0); i < end; i++ {
			within[i] = true
		}
	}
	for i, it := range items {
		if it.Kind == claudesession.ItemTurnEnd && it.Span > 0 {
			turn(i-it.Span, i)
		}
	}
	at, since, live := t.Turn()
	if live {
		turn(at-from, len(items))
	}
	// st is the stretch being read: from the item at, under it when that
	// item started it; first is its first item.
	type stretch struct {
		at    int
		under bool
	}
	st := stretch{}
	first := func() int {
		if st.under {
			return st.at + 1
		}
		return st.at
	}
	// closeAt ends st before the item end: by is the item that ended it,
	// nil for a turn that begins there and for the transcript's end
	// (last).
	closeAt := func(end int, by *claudesession.Item, last bool) {
		running := live && last
		ended := by != nil && by.Kind == claudesession.ItemTurnEnd
		has := first() < end
		if !st.under && !ended && !running && !(has && within[first()]) {
			return
		}
		began := time.Time{} // when the stretch started
		if st.at < len(items) {
			began = items[st.at].At
		}
		took := func(to time.Time) (time.Duration, bool) {
			return to.Sub(began), !began.IsZero() && !to.IsZero()
		}
		line := gui.SessionTurn{At: st.at, Under: st.under, End: end, Key: t.Dropped + from + st.at, Text: "Worked"}
		switch {
		case running:
			line.Live = true
			if st.at <= max(at-from, 0) {
				began = since // the turn's first stretch: from when the turn started
			}
			switch {
			case began.IsZero():
				line.Text = "Working"
			case t.State == pinned.StateAsks:
				line.Text = "Working for " + claudesession.Took(time.Duration(t.Since.Unix()-began.Unix())*time.Second)
			default:
				line.Text, line.Took, line.Since, line.Now = "Working for", claudesession.Took(time.Duration(now.Unix()-began.Unix())*time.Second), began.Unix(), now.Unix()
			}
		case ended:
			line.Stopped, line.Failed = claudesession.Interrupted(*by), claudesession.TurnFailed(*by)
			if by.Text != "" { // "" for a turn too short to time
				line.Text = by.Text
			}
			if d, ok := took(by.At); ok && by.Span > 0 && end-by.Span < st.at {
				line.Text = claudesession.TurnEndAfter(*by, d) // the turn's last stretch of several
			}
			v.Items[end].Text = ""
		case by != nil && within[end] && !begins[end]:
			if d, ok := took(by.At); ok { // his message, or a background end, while the turn ran
				line.Text = "Worked for " + claudesession.Took(d)
			}
		}
		v.Turns = append(v.Turns, line)
	}
	for i := 0; i <= len(items); i++ {
		switch {
		case i == len(items) || (items[i].Kind != claudesession.ItemTurnEnd && items[i].Kind != claudesession.ItemLost && items[i].Kind != claudesession.ItemPrompt && items[i].Kind != claudesession.ItemWorkEnd):
			// A turn Claude Code started by itself begins here, after
			// what the stretch has. One slk took up without seeing it
			// start (after a restart) began before here: the stretch
			// slk kept goes on.
			if begins[i] && i > first() && !(live && since.IsZero() && i == at-from) {
				closeAt(i, nil, false)
				st = stretch{at: i}
			}
		case items[i].Kind == claudesession.ItemTurnEnd || items[i].Kind == claudesession.ItemLost:
			closeAt(i, &items[i], false)
			st = stretch{at: i + 1}
		default:
			closeAt(i, &items[i], false)
			st = stretch{at: i, under: true}
		}
	}
	closeAt(len(items), nil, true)
	return v
}
