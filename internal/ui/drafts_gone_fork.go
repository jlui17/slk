package ui

import (
	"slices"

	"github.com/gammons/slk/internal/core"
)

// A draft that is gone from Slack leaves the box on screen too.
//
// When a list of the drafts no longer shows a draft slk knew of, the
// draft was sent or deleted somewhere else: another slk, the Slack app,
// a phone. reduceDraftsLoaded empties the conversation's box then, but
// only a box that is not on screen: upstream never changes text on
// screen. The fork does, because the text left there is text Slack no
// longer holds as a draft, most often because it is now a message, and
// Enter on it sends it a second time (docs/fork.md, "Sends and drafts,
// checked by a walk").
//
// The box is emptied only when its text is exactly what slk last knew
// Slack to hold, so nothing typed since is lost, and only when he is not
// typing in it: a box that empties under the cursor takes the next key
// as the start of a new message. A box that holds more than the draft
// did, or that he is typing in, loses the draft's text once a message
// of his shows that it was sent (drafts_sentelsewhere_fork.go).

// emptyShownBoxesOfGoneDrafts runs when a list of the active
// workspace's drafts lands, after reduceDraftsLoaded has emptied the
// boxes that are not on screen.
func (a *App) emptyShownBoxesOfGoneDrafts(m draftsLoadedMsg) {
	d := a.drafts
	for key, synced := range d.synced {
		if key.TeamID != m.teamID || synced == "" || d.unknown[key] || d.touched[key] > m.issued {
			continue
		}
		if slices.ContainsFunc(m.drafts, func(dr core.Draft) bool { return dr.Key == key }) {
			continue
		}
		if _, busy := d.inflight[key]; busy {
			continue
		}
		cur, visible := a.pageDraftText(key)
		if !visible || draftText(cur) != synced || a.typingInBoxOf(key) || a.pageDraftHold(key) != "" {
			continue
		}
		a.putPageDraft(key, "")
		delete(d.synced, key)
		delete(d.observed, key)
		d.touch(key)
	}
}

// typingInBoxOf reports whether the keys he presses go into the draft
// of key: insert mode, the cursor in the box that shows it, and no edit
// of a message open there (the draft is put aside while one is).
func (a *App) typingInBoxOf(key core.DraftKey) bool {
	return a.mode == ModeInsert && a.focusedCompose() == a.composerFor(key.ThreadTS) && !a.editingIn(key)
}
