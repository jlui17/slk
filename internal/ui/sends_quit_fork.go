package ui

import (
	"slices"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/ui/messages"
)

// The text of a failed send that stands in a box is saved as a draft
// when he quits, and a slk started later does not know the send failed:
// nothing takes the text out of the box then, also when the message is
// right there in the conversation. Slack took the message in the case
// this is about (its answer was lost), so Enter on that draft sends it
// a second time.
//
// So at quit, once the drafts are saved, slk asks Slack for his
// messages in the conversation of each such send, newer than the send
// (draftSend.since), and takes the text of a send out of its box when
// one of them reads as the send does: the same rule as for a message
// slk shows (sends_shown_fork.go). The drafts that changed are saved
// again, without that text. A send slk cannot say Slack's time of is
// not asked about, and its text stays.
//
// The drafts are saved first, with the text in them, and the reads have
// one short time limit for all of them. A read that fails or is late
// changes nothing: the text stays in the draft. Losing his words is
// worse than offering them once more.
//
// A draft another device sent, whose text stands in a box with what he
// typed after it, is asked about in the same way: one slk knows of
// already, and one the save at quit found sent (DraftsSentBeforeQuit).
//
// Not done: writing the failed sends down for the next slk. The cache
// holds no unsent text, and the read at quit needs no state that
// outlives slk.

// DraftsSentBeforeQuit runs at quit, before DraftsLessSentText: the
// save at quit found the draft of each of keys sent from another
// device, and made a new draft of what its box holds. The text slk knew
// the sent draft to hold is looked for among his messages as a failed
// send's is (drafts_sentelsewhere_fork.go).
func (a *App) DraftsSentBeforeQuit(keys []core.DraftKey) {
	for _, key := range keys {
		if gone, ok := a.goneDraftOf(key); ok {
			gone.savedAgain = true
			a.goneDraftStands(gone)
		}
	}
}

// HisMessagesSince reads from Slack his own messages of key's
// conversation, or of its thread when key names one, that are newer
// than the ts since.
type HisMessagesSince func(key core.DraftKey, since string) ([]messages.MessageItem, error)

// DraftsLessSentText runs at quit, after the drafts were saved
// (UnsyncedDrafts). It reads his messages since each failed send whose
// text stands in a box, for at most within in all, takes out of the
// boxes the text of the sends Slack turns out to have, and returns the
// drafts that changed by it, to be saved again.
func (a *App) DraftsLessSentText(within time.Duration, read HisMessagesSince) []core.DraftChange {
	type asked struct {
		key   core.DraftKey
		since string
	}
	var ask []asked
	for _, f := range a.draftSends.failed {
		if f.put == "" || f.since == "" {
			continue
		}
		i := slices.IndexFunc(ask, func(q asked) bool { return q.key == f.key })
		switch {
		case i < 0:
			ask = append(ask, asked{f.key, f.since})
		case compareTS(f.since, ask[i].since) < 0:
			ask[i].since = f.since
		}
	}
	if len(ask) == 0 {
		return nil
	}
	// The save at quit made a draft of each of these boxes, the text of
	// the send in it, and slk hears no answer to it. So what Slack holds
	// of the conversation is not known, and a box this empties is
	// discarded there: without that a draft sent from another device
	// (failedSend.gone) left the draft the save just made at Slack, for
	// the next slk to offer again.
	saved := a.UnsyncedDrafts()
	for _, c := range saved {
		if slices.ContainsFunc(ask, func(q asked) bool { return q.key == c.Key }) {
			a.drafts.synced[c.Key] = draftAtSlackUnknown
		}
	}

	// The reads run on their own goroutine: a call to Slack may not end
	// when its time is up, and quit does not wait for it.
	type answer struct {
		key core.DraftKey
		his []messages.MessageItem
	}
	answers := make(chan answer, len(ask))
	go func() {
		defer close(answers)
		for _, q := range ask {
			his, err := read(q.key, q.since)
			if err != nil {
				debuglog.General("compose: quit could not ask Slack for his messages in %v since %s: %v; the text of the failed send stays in its draft", q.key, q.since, err)
				continue
			}
			answers <- answer{q.key, his}
		}
	}()
	late := time.After(within)
	for waiting := true; waiting; {
		select {
		case ans, ok := <-answers:
			if !ok {
				waiting = false
				break
			}
			slices.SortFunc(ans.his, func(x, y messages.MessageItem) int { return compareTS(x.TS, y.TS) })
			own := func(messages.MessageItem) bool { return true }
			a.failedSendsLanded(func(failed failedSend) (messages.MessageItem, bool) {
				if failed.key != ans.key {
					return messages.MessageItem{}, false
				}
				return a.echoAmong(failed.draftSend, [][]messages.MessageItem{ans.his}, own)
			})
		case <-late:
			debuglog.General("compose: quit waited %s for Slack to say which failed sends it has; the text of the rest stays in their drafts", within)
			waiting = false
		}
	}

	var changed []core.DraftChange
	for _, c := range a.UnsyncedDrafts() {
		if !slices.ContainsFunc(saved, func(was core.DraftChange) bool { return was.Key == c.Key && was.Text == c.Text }) {
			changed = append(changed, c)
		}
	}
	return changed
}
