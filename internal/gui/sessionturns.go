package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// A line of work (docs/fork.md, "The session panel's turns"), where T3
// Code has it: one quiet line with a rule under the message that set
// the work going. The work is a stretch: what the session did between
// one of the reader's messages and his next, or the turn's end; a line
// that says background work ended starts one as his message does. Each
// stretch has one line, directly under what started it. While it runs
// the line says how long it has worked, and the page counts on from
// there each second (session.js); once it ended it says how long it
// worked or how it ended, in the same place. A stretch that waits on
// the reader's answer says how long it had worked when it came to ask,
// and counts nothing: the header's word and the ask's card say it
// waits.
//
// The line is also the fold of the stretch's work (docs/fork.md, "A
// turn's work folds under its line"), as T3 Code's "Worked for 12s" row
// is: everything the stretch did but its reply stands under the line in
// one box (sp-turnwork), open while it runs and shut once it ended, so
// an ended stretch reads as the message, the line and the reply. The
// reply is the texts at the stretch's end; they stand after the fold
// from the moment they come, so nothing changes its place when the
// stretch ends. Calls that failed under a shut line are a count on it
// ("1 failed"), the token a row of calls has; a failed turn's line is
// the failure's amber already and counts none. A stretch that was
// interrupted and is the transcript's last is drawn open.
//
// Why a turn failed is said once, on its line, which keeps its reason
// open and shut: an error under the line that says no more than that
// reason is not drawn (sessionSaidByLine).
//
// A line that takes no press, one that runs or one drawn gone, is no
// Tab stop (sessionNoTabStop): it joins the tab order when it becomes a
// line that opens.
//
// A line with nothing under it goes when its stretch ends: slk draws
// it gone (data-gone, not shown), and the page folds away the line the
// stretch had while it ran. One that failed or was interrupted stays,
// with no chevron: it says how the turn ended. The page keeps each
// fold as the reader has it and folds a stretch's work when it ends
// (session.js).

// SessionTurn is one stretch's line. It stands above the item At of
// Items, or under it with Under (the message or the background end that
// started the stretch); At is len(Items) for a stretch that has no item
// yet.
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
	// End is the index in Items after the stretch's last item (what
	// ended it, or len(Items) while it runs): what the line folds is
	// from the line to there.
	End int
	// Live says the stretch runs; Stopped that its turn was interrupted;
	// Failed that it failed.
	Live, Stopped, Failed bool
	// Key is the place of the stretch's first item in the whole
	// transcript, which a redraw keeps: its fold's key.
	Key int
}

// sessionNoTabStop is on a line that takes no press.
const sessionNoTabStop = ` tabindex="-1"`

// sessionSaidByLine marks the errors a failed stretch's line says
// already: an error whose words after its colon are the line's reason
// ("Claude Code reported an error: the rate limit was reached" under
// "Failed after 1 min 2 s: the rate limit was reached"). An error that
// says anything else is drawn, and so is every error under a line that
// gives no reason.
func sessionSaidByLine(v SessionPanel, items []SessionItem) []bool {
	said := make([]bool, len(items))
	for _, t := range v.Turns {
		_, why, _ := strings.Cut(t.Text, ": ")
		if !t.Failed || why == "" {
			continue
		}
		for i := min(max(t.At, 0), len(items)); i < min(t.End, len(items)); i++ {
			if _, says, _ := strings.Cut(items[i].Text, ": "); items[i].Kind == SessionItemError && says == why {
				said[i] = true
			}
		}
	}
	return said
}

// sessionTurnFoldOf is what t's line folds of items, from..to: from the
// line to the stretch's reply (the texts at its end). runs says the
// transcript's last item is a call that runs now: it is the line of
// what runs now, after the fold. ok is false for a stretch with nothing
// to fold: none of its items but those its line says already (said).
func sessionTurnFoldOf(t SessionTurn, items []SessionItem, said []bool, runs bool) (from, to int, ok bool) {
	from = min(max(t.At, 0), len(items))
	if t.Under && from < len(items) {
		from++
	}
	to = min(t.End, len(items))
	if runs && to == len(items) {
		to--
	}
	for to > from && items[to-1].Kind == SessionItemText {
		to--
	}
	for i := from; i < to; i++ {
		if !said[i] {
			return from, to, true
		}
	}
	return from, to, false
}

// sessionTurnsAt is the stretches' lines by where they stand: above[i]
// before the item i, under[i] after it, above[len(Items)] after the
// last; and shut[i], what ends a fold before the item i. folded[i]
// says the item i stands in a fold that an item before it opened.
func sessionTurnsAt(v SessionPanel, items []SessionItem, said []bool, runs bool) (above, under, shut []string, folded []bool) {
	above, under, shut = make([]string, len(items)+1), make([]string, len(items)+1), make([]string, len(items)+1)
	folded = make([]bool, len(items)+1)
	for n, t := range v.Turns {
		at := min(max(t.At, 0), len(items))
		var line string
		switch from, to, ok := sessionTurnFoldOf(t, items, said, runs); {
		case ok:
			failed := 0
			for _, it := range items[from:to] {
				if it.Kind == SessionItemTool && it.Failed && !it.denied {
					failed++
				}
			}
			line = sessionTurnFoldHTML(t, n == len(v.Turns)-1, failed)
			shut[to] += `</div></details>`
			for i := at + 1; i < to; i++ {
				folded[i] = true
			}
		case t.Live:
			// A running stretch has its fold from its first moment,
			// empty: its line is one element for as long as it runs.
			line = sessionTurnFoldHTML(t, false, 0) + `</div></details>`
		case t.Failed || t.Stopped:
			line = `<p class="sp-turn">` + sessionTurnWords(t) + `</p>`
		default:
			line = fmt.Sprintf(`<details class="sp-turnfold" data-fold="t%d" data-gone="true"><summary class="sp-turn"%s>%s</summary><div class="sp-turnwork"></div></details>`, t.Key, sessionNoTabStop, sessionTurnWords(t))
		}
		if t.Under && at < len(items) {
			under[at] += line
		} else {
			above[at] += line
		}
	}
	return above, under, shut, folded
}

// sessionTurnWords is the line's words, in one element: the page keeps
// a fold's line through a draw and sets its elements anew (session.js,
// turnHolds), and words that were no element would not be set.
//
// A turn that failed has the failure's mark, as a failed call has: the
// triangle and its words in the failure's amber. The line cuts the
// words at its end, and its title holds them whole.
func sessionTurnWords(t SessionTurn) string {
	if t.Failed {
		return `<span class="sp-failed" title="` + esc(t.Text) + `">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>` + esc(t.Text) + `</span></span>`
	}
	if t.Took == "" {
		return `<span>` + esc(t.Text) + `</span>`
	}
	return fmt.Sprintf(`<span>%s <span class="sp-took" data-since="%d" data-now="%d">%s</span></span>`, esc(t.Text), t.Since, t.Now, esc(t.Took))
}

// sessionTurnFoldHTML opens a stretch's fold: its line as the fold's
// summary, then the box its work stands in. A stretch that runs is open
// and has no chevron: it does not fold, and is no Tab stop. One that
// was interrupted is open while it is the transcript's last (last), as
// T3 Code keeps a stopped run itemized until a newer one starts. failed
// is how many of its calls failed: an ended stretch's line counts them,
// as a row of calls does, but for a failed turn's, which is the
// failure's amber already.
func sessionTurnFoldHTML(t SessionTurn, last bool, failed int) string {
	attrs, stop, chevron, count := "", "", sessionChevron, ""
	switch {
	case t.Live:
		attrs, stop, chevron = ` data-live="true" open`, sessionNoTabStop, ""
	case t.Stopped && last:
		attrs = ` data-stopped="true" open`
	}
	if failed > 0 && !t.Live && !t.Failed {
		count = `<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + fmt.Sprintf("%d failed", failed) + `</span>`
	}
	return fmt.Sprintf(`<details class="sp-turnfold" data-fold="t%d"%s><summary class="sp-turn"%s>%s%s%s</summary><div class="sp-turnwork">`, t.Key, attrs, stop, sessionTurnWords(t), count, chevron)
}
