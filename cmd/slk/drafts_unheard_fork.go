package main

import (
	"context"
	"slices"

	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/slack-go/slack"
)

// A draft slk wrote and never heard of.
//
// The id of a new draft comes with Slack's answer to the create. When
// that answer is lost (a timeout, a dropped connection) Slack may hold
// the draft all the same, and the engine does not know it: a discard
// then deleted nothing and a send marked nothing sent, so the draft
// stayed at Slack and the next list put its text back in the box, text
// he had deleted or sent. A later save is safe already: Slack refuses a
// second draft, and create lists the drafts and writes over the first.
//
// The engine now remembers such a save, and lists the drafts before the
// conversation's next discard or send, so both act on the draft Slack
// holds.
//
// They act on it only when it is one slk wrote. The save may never have
// reached Slack, and the draft the list shows may be one he typed on
// another device, which slk has not shown him: deleting it, or marking
// it sent, would lose words he typed there. Two saves leave that open:
// a create, and the update of a draft the engine listed only to write
// over it (create's adopt). The update of a draft the engine knew
// before the save does not: that draft is the same one whatever the
// answer. A draft's id does not say who wrote it last, so the draft in
// question is known by its text: it is slk's when it reads as the text
// of a save of slk's that went unanswered since (unheardSaves.texts).
// Any other draft is left as it is and the engine acts on none; the
// next list of the drafts puts it in the box, as it does a draft from
// another device at any time.

// unheardSaves is a conversation with saves that went unanswered.
type unheardSaves struct {
	// texts is the text of each, as a draft holding it reads back
	// (draftReadsAs).
	texts []string
}

// unheardTextsKept bounds unheardSaves.texts. The newest stay: Slack
// holds what a later save wrote, when one reached it.
const unheardTextsKept = 256

// draftReadsAs is what a draft made from text reads back as: the text
// coreDraft gives the UI for it.
func draftReadsAs(text string) string {
	block := mrkdwn.Convert(text)
	if block == nil {
		return ""
	}
	return coreDraft("", slackclient.Draft{Blocks: slack.Blocks{BlockSet: []slack.Block{block}}}).Text
}

// noteSaveAnswer runs on Slack's answer to a create or an update of
// dest's draft with w. An answer without an error settles it: the
// engine knows the draft, and it holds w. A refusal changed nothing at
// Slack. Any other error leaves it open whether Slack's draft holds w.
// That opens the question when the engine did not know the draft before
// this save (opens: a create, or create's adopt); when the question is
// open already, w is one more text the draft may hold.
func (e *draftEngine) noteSaveAnswer(dest draftDest, w slackclient.DraftWrite, err error, opens bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if !opens || err == nil {
		e.noteUpdateAnswer(dest, w, err) // an update, or any save Slack answered: drafts_changed_fork.go
	}
	if err == nil {
		delete(e.unheardSaves, dest)
		return
	}
	u := e.unheardSaves[dest]
	if slackclient.DraftRejectionCode(err) != "" || (u == nil && !opens) {
		return
	}
	if u == nil {
		if e.unheardSaves == nil {
			e.unheardSaves = map[draftDest]*unheardSaves{}
		}
		u = &unheardSaves{}
		e.unheardSaves[dest] = u
	}
	if reads := draftReadsAs(w.Text); !slices.Contains(u.texts, reads) {
		u.texts = append(u.texts, reads)
	}
	if len(u.texts) > unheardTextsKept {
		u.texts = slices.Delete(u.texts, 0, len(u.texts)-unheardTextsKept)
	}
}

// listIfSaveUnheard lists the drafts when a save of dest's went
// unanswered. Afterwards the engine knows dest's draft when it is one
// slk wrote, and no draft there otherwise. The caller holds dest's
// lock. An error is the list's: the question stays open.
func (e *draftEngine) listIfSaveUnheard(ctx context.Context, dest draftDest) error {
	e.mu.Lock()
	u := e.unheardSaves[dest]
	e.mu.Unlock()
	if u == nil {
		return nil
	}
	drafts, err := e.reload(ctx, &dest)
	if err != nil {
		return err
	}
	slks := slices.ContainsFunc(drafts, func(d slackclient.Draft) bool {
		return d.Attached() && !d.IsDeleted && !d.IsSent && destOf(d) == dest && slices.Contains(u.texts, coreDraft(e.teamID, d).Text)
	})
	e.mu.Lock()
	delete(e.unheardSaves, dest)
	e.mu.Unlock()
	if !slks {
		e.drop(dest)
	}
	return nil
}
