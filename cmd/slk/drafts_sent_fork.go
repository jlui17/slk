package main

import (
	"context"
	"errors"

	"github.com/gammons/slk/internal/core"
	slackclient "github.com/gammons/slk/internal/slack"
)

// A draft sent from another device is not made again with the text of
// this one's box.
//
// The box of a draft slk listed holds that draft's text, and what he
// typed after it. When another slk, or the Slack app, sends the draft,
// Slack refuses this slk's next write to it (draft_already_sent).
// Upstream made a new draft then, as for a draft deleted elsewhere,
// with all the box holds: the sent text was a draft again, every device
// that listed the drafts got it in a box, and Enter there sent it a
// second time.
//
// So the save ends there, with core.ErrDraftSent, and makes no draft.
// The App looks for the message the draft went out as and takes its
// text out of the box (internal/ui/drafts_sentelsewhere_fork.go); its
// next save, a tick later, makes the new draft, with what is left.
//
// The save at quit has no tick after it, and is the last chance the
// text has: it saves a second time at once, which makes the new draft
// with all the box holds (saveAtQuit), and the engine remembers the
// conversation. Quit then asks Slack for the message the draft went
// out as, with its other reads, and saves the draft again without that
// text (takeSentTextOutOfDrafts).

// createUnlessSent runs when Slack refused an update of dest's draft
// because the draft is gone (refusal), after the engine forgot it. A
// draft that was sent ends the save with core.ErrDraftSent. One that
// was deleted is made again, over the draft another device made since
// when there is one (mayAdopt).
//
// The update of a draft create has just listed (adoptedIn) keeps
// upstream's answer either way: that draft was another device's, and
// the box holds none of its text.
func (e *draftEngine) createUnlessSent(ctx context.Context, dest draftDest, w slackclient.DraftWrite, refusal error) (core.DraftSaveResult, error) {
	if slackclient.DraftRejectionCode(refusal) == "draft_already_sent" && mayAdopt(ctx) {
		return core.DraftSaveResult{}, core.ErrDraftSent
	}
	return e.create(ctx, dest, w, mayAdopt(ctx))
}

// saveAtQuit is the save of the flush at quit (flushDrafts).
func (e *draftEngine) saveAtQuit(ctx context.Context, dest draftDest, c core.DraftChange) error {
	_, err := e.Save(ctx, dest, c.Text, c.Edited, nil)
	if !errors.Is(err, core.ErrDraftSent) {
		return err
	}
	e.mu.Lock()
	e.sentAtQuit = append(e.sentAtQuit, dest)
	e.mu.Unlock()
	_, err = e.Save(ctx, dest, c.Text, c.Edited, nil)
	return err
}

// draftsSentAtQuit is the conversations whose draft the flush at quit
// found sent from another device, and saved again as a new draft.
func draftsSentAtQuit(router *workspaceRouter) (keys []core.DraftKey) {
	for _, w := range router.All() {
		if w.Drafts == nil {
			continue
		}
		w.Drafts.mu.Lock()
		for _, dest := range w.Drafts.sentAtQuit {
			keys = append(keys, core.DraftKey{TeamID: w.TeamID, ChannelID: dest.channelID, ThreadTS: dest.threadTS})
		}
		w.Drafts.sentAtQuit = nil
		w.Drafts.mu.Unlock()
	}
	return keys
}
