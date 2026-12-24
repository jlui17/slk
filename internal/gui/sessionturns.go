package gui

import "fmt"

// A turn's line (docs/fork.md, "The session panel's turns"), where T3
// Code has it: one quiet line with a rule where the turn began, under
// the prompt it answers. While the turn runs it says how long it has
// worked, and the page counts on from there each second (session.js);
// once it ended it says how long it worked or how it ended, in the same
// place, so nothing moves when a turn ends. A turn that waits on the
// reader's answer says how long it had worked when it came to ask, and
// counts nothing: the header's word and the ask's card say it waits.

// SessionTurn is one turn's line. It stands above the item At of Items,
// or under it with Under (the prompt the turn answers); At is
// len(Items) for a turn that has no item yet.
type SessionTurn struct {
	At    int
	Under bool
	// Text is the line's words: "Worked for 12 s", "Working", and for a
	// turn that waits on the reader "Working for 10 s", standing still.
	// Took is how long a running turn has worked ("12 s"), after Text,
	// "" for a turn slk did not see start and one that waits;
	// Since and Now are then when it started and when slk drew this, in
	// Unix seconds: the page counts on only while its own clock agrees
	// with Now.
	Text, Took string
	Since, Now int64
}

// sessionTurnsAt is the turns' lines by where they stand: above[i]
// before the item i, under[i] after it, above[len(Items)] after the
// last.
func sessionTurnsAt(v SessionPanel) (above, under []string) {
	above, under = make([]string, len(v.Items)+1), make([]string, len(v.Items)+1)
	for _, t := range v.Turns {
		at := min(max(t.At, 0), len(v.Items))
		if t.Under && at < len(v.Items) {
			under[at] += sessionTurnHTML(t)
		} else {
			above[at] += sessionTurnHTML(t)
		}
	}
	return above, under
}

func sessionTurnHTML(t SessionTurn) string {
	if t.Took == "" {
		return `<p class="sp-turn">` + esc(t.Text) + `</p>`
	}
	return fmt.Sprintf(`<p class="sp-turn"><span>%s <span class="sp-took" data-since="%d" data-now="%d">%s</span></span></p>`, esc(t.Text), t.Since, t.Now, esc(t.Took))
}
