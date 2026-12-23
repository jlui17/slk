package main

import (
	"context"
	"slices"

	slackclient "github.com/gammons/slk/internal/slack"
)

// A draft that changed at Slack since slk last heard of it, sent from
// here as the older text.
//
// He typed on a draft in another slk, or in the Slack app, and that
// device saved it. This slk still shows the older text, and he presses
// Enter on it. The post names the draft and the stamp slk holds of it,
// and Slack refuses those fields, since the draft is newer
// (draft_has_conflict: from Slack's public chat.postMessage docs, never
// captured; the engine's tests assume nothing is posted then). Upstream
// posts the message without them and deletes the draft, as it does for
// a draft that is gone: the words typed on the other device were then
// in no message and no draft, and that device's box was emptied by its
// next list.
//
// The message still goes out, since he pressed Enter on text he could
// see, and the draft now stays (deleteUnlessChanged). The engine forgets
// it, so a later save from here meets it as another device's draft and
// says so when it writes over it. The draft keeps the words that went
// out beside the ones that did not: he sees them at its start and can
// cut them, which costs less than words that vanish.
//
// The engine forgets the draft as soon as its fields are refused,
// before the post without them (forgetChanged), and not only when that
// post is answered. Where the post's answer was lost the text is back
// in his box, the message's echo then empties the box, and the tick
// discards the conversation's draft: an engine that still knew this
// one deleted it by its id, with the other device's words.
//
// One change is slk's own: a save of the draft whose answer never came.
// Slack took it, slk holds the stamp from before, and the same refusal
// follows. The draft then holds text slk wrote, all of it text of the
// box he has just sent or made that message from, and left at Slack it
// would come back into the box at the next list. So the engine
// remembers the text of each update that went unanswered
// (unansweredUpdates), and when the post is refused after one it lists
// the drafts and deletes the draft when it reads as one of them. A list
// that fails leaves the draft.

// unansweredUpdatesKept bounds the texts kept for one conversation.
const unansweredUpdatesKept = 256

// noteUpdateAnswer runs on Slack's answer to an update of dest's draft
// with w, under e.mu. An answer without an error settles what the draft
// holds; a refusal changed nothing; any other error leaves open whether
// the draft holds w now.
func (e *draftEngine) noteUpdateAnswer(dest draftDest, w slackclient.DraftWrite, err error) {
	if err == nil {
		delete(e.unansweredUpdates, dest)
		return
	}
	if slackclient.DraftRejectionCode(err) != "" {
		return
	}
	if e.unansweredUpdates == nil {
		e.unansweredUpdates = map[draftDest][]string{}
	}
	texts := e.unansweredUpdates[dest]
	if reads := draftReadsAs(w.Text); !slices.Contains(texts, reads) {
		texts = append(texts, reads)
	}
	if len(texts) > unansweredUpdatesKept {
		texts = slices.Delete(texts, 0, len(texts)-unansweredUpdatesKept)
	}
	e.unansweredUpdates[dest] = texts
}

// forgetChanged runs when Slack refused the draft's fields of a post
// from dest (refusal is its code), before the message goes out without
// them: a draft that changed is another device's from here on, and the
// engine knows none in dest. The caller holds dest's lock.
func (e *draftEngine) forgetChanged(dest draftDest, refusal string) {
	if refusal == "draft_has_conflict" {
		e.drop(dest)
	}
}

// deleteUnlessChanged runs when Slack refused the draft's fields of a
// post (refusal is its code) and the message then went out without
// them. A draft that is gone or sent is deleted, as upstream does. One
// that changed is deleted only when the change was a save of slk's
// own. The caller holds dest's lock.
func (e *draftEngine) deleteUnlessChanged(ctx context.Context, dest draftDest, id, refusal string) {
	if refusal != "draft_has_conflict" {
		// Best-effort, as upstream wrote it: a delete that fails leaves
		// the draft to the next save or list.
		_ = e.api.DeleteDraft(ctx, id)
		return
	}
	e.mu.Lock()
	texts := e.unansweredUpdates[dest]
	delete(e.unansweredUpdates, dest)
	e.mu.Unlock()
	if len(texts) == 0 {
		return
	}
	drafts, err := e.reload(ctx, &dest)
	if err != nil {
		return
	}
	slks := slices.ContainsFunc(drafts, func(d slackclient.Draft) bool {
		return d.ID == id && d.Attached() && !d.IsDeleted && !d.IsSent && slices.Contains(texts, coreDraft(e.teamID, d).Text)
	})
	if slks {
		_ = e.api.DeleteDraft(ctx, id)
	}
}
