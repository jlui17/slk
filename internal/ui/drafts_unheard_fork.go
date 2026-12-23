package ui

import "github.com/gammons/slk/internal/core"

// draftSaveFailed runs when a save of key's draft came back with an
// error. The save may have reached Slack all the same (the answer was
// lost on the way), so where slk knew of no draft there it now does not
// know: the tick then discards at Slack when he empties the box, and a
// list of the drafts does not put that text back meanwhile. cmd/slk's
// engine lists the drafts before that discard, or before a send from
// there, to find the draft (drafts_unheard_fork.go there).
func (a *App) draftSaveFailed(key core.DraftKey) {
	if _, known := a.drafts.synced[key]; !known {
		a.drafts.synced[key] = draftAtSlackUnknown
	}
}
