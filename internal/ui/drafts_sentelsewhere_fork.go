package ui

import (
	"errors"
	"fmt"
	"slices"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
)

// A draft sent from another device, and typed on here.
//
// The box of a draft slk listed holds the draft's text and what he
// typed after it. When another slk or the Slack app sends that draft,
// the box no longer holds what Slack last held, so no list of the
// drafts empties it (drafts_gone_fork.go), and the tick saved all of
// it as a new draft: the sent text was a draft again, here and on every
// device that listed it, and Enter sent it a second time.
//
// slk learns that the draft is gone in one of two ways. Its next save
// is refused because the draft was sent (core.ErrDraftSent; cmd/slk's
// engine then makes no draft), or a list of the drafts no longer shows
// it. Neither says what went out: the other device may have sent the
// draft's text as slk knew it, or have written its own text over the
// draft first, and then the text in this box was never sent. A list
// does not even say whether the draft was sent or deleted.
//
// So the text slk knew the draft to hold is treated as the text of a
// send whose answer was lost (failedSend, sends_landed_fork.go): it
// stays in the box, and leaves it when a message of his that reads as
// it does comes in on the socket, shows in the conversation or its
// thread, or is read at quit (sends_shown_fork.go, sends_quit_fork.go).
// What he typed after it stays. The message must be newer than Slack's
// last change of the draft that slk knew of, so an older message of his
// with the same words is not taken for it. Where no such message turns
// up the box keeps all it holds, and the next save makes a new draft of
// it, as before: losing his words is worse than offering them once
// more.
//
// The other device usually sends the draft while this slk shows the
// conversation, so the message is on screen by the time the save is
// refused, and the text leaves the box in the same update: the new
// draft never holds it.
//
// Not covered: a draft he typed on here and saved, sent from a device
// that still showed its older text. Slack marks the whole draft sent,
// the box here holds exactly what Slack last held, and the next list
// empties it, with the words that were in no message (sendWalkKnown).

// draftSentElsewhere is the save reducer's case for a save Slack
// refused because the draft was sent, and reports whether m is one.
// Slack has no draft of slk's there now, so the next tick saves what
// the box holds as a new one.
func (a *App) draftSentElsewhere(m draftSavedMsg) bool {
	if !errors.Is(m.err, core.ErrDraftSent) {
		return false
	}
	d := a.drafts
	if gone, ok := a.goneDraftOf(m.key); ok {
		a.goneDraftStands(gone)
	}
	delete(d.synced, m.key)
	delete(d.retry, m.key)
	d.removeRowsFor(m.key)
	d.touch(m.key)
	a.draftRowsChanged()
	return true
}

// goneDraftOf is the draft of key slk knows Slack to hold, as a send of
// its text whose answer was lost, and whether slk knows one: its text,
// and the time of Slack's last change of it. The message that sent it
// is newer than that.
func (a *App) goneDraftOf(key core.DraftKey) (failedSend, bool) {
	d := a.drafts
	held := d.synced[key]
	rows := d.rows[key.TeamID]
	i := slices.IndexFunc(rows, func(r core.Draft) bool { return r.Writable() && r.Key == key })
	if held == "" || held == draftAtSlackUnknown || i < 0 || rows[i].Updated.IsZero() {
		return failedSend{}, false
	}
	// A message reads as the text does in the form it goes to Slack in.
	// The names to write that with are the workspace's he is in; text
	// of another workspace is compared as it stands.
	text := held
	if key.TeamID == a.activeTeamID {
		text = a.composerFor(key.ThreadTS).TranslateMentionsForSend(held)
	}
	a.draftSends.goneDrafts++
	return failedSend{
		draftSend: draftSend{
			key:     key,
			localTS: fmt.Sprintf("draft:%d", a.draftSends.goneDrafts),
			text:    text,
			since:   fmt.Sprintf("%d.%06d", rows[i].Updated.Unix(), rows[i].Updated.Nanosecond()/1000),
		},
		put:  held,
		gone: true,
	}, true
}

// goneDraftsListed runs as a list of the drafts lands, before its
// reducer: it keeps the drafts slk knew of that the list no longer
// shows (draftSends.gone), in the conversations the list is newer than
// slk's last change of. A draft is told by its id: the conversation may
// have a new draft by now, made on the device that sent the old one.
// goneDraftStep looks at them once the reducer has emptied the boxes it
// empties.
//
// A conversation whose save is on its way is among them, though the
// reducer leaves its box to that save's answer. The list takes the
// draft's row away, and with it what slk tells the sent text by
// (goneDraftOf): the answer, that the draft was sent, then started no
// watch, and the sent text stayed in the box to be saved as a new
// draft.
func (a *App) goneDraftsListed(m draftsLoadedMsg) {
	d := a.drafts
	if m.err != nil || m.ordinal < d.lastLoadApplied[m.teamID] {
		return
	}
	for key := range d.synced {
		if key.TeamID != m.teamID || d.touched[key] > m.issued {
			continue
		}
		i := slices.IndexFunc(d.rows[key.TeamID], func(r core.Draft) bool { return r.Writable() && r.Key == key })
		if i < 0 {
			continue
		}
		id := d.rows[key.TeamID][i].ID
		if slices.ContainsFunc(m.drafts, func(dr core.Draft) bool { return dr.ID == id }) {
			continue
		}
		if gone, ok := a.goneDraftOf(key); ok {
			a.draftSends.gone = append(a.draftSends.gone, gone)
		}
	}
}

// goneDraftSavedAgain runs as the answer to a save lands, before its
// reducer. Once Slack took a save of the box, its draft of the
// conversation is one this slk wrote, with the text of a gone draft
// that still stands in the box in it: when that text leaves the box,
// the tick writes the draft again without it (takeOutPutBack).
func (a *App) goneDraftSavedAgain(m draftSavedMsg) {
	if m.err != nil || m.text == "" || m.gen != a.drafts.genPtr(m.key).Load() {
		return
	}
	for i := range a.draftSends.failed {
		if f := &a.draftSends.failed[i]; f.gone && f.key == m.key {
			f.savedAgain = true
		}
	}
}

// goneDraftStep runs after each update, for the drafts a list that
// landed in it no longer shows.
func (a *App) goneDraftStep() {
	gone := a.draftSends.gone
	a.draftSends.gone = nil
	for _, g := range gone {
		a.goneDraftStands(g)
	}
}

// goneDraftStands keeps gone, a draft that is gone from Slack, when its
// text still stands in its box: from now on a message of his that reads
// as it does takes it out.
func (a *App) goneDraftStands(gone failedSend) {
	s := &a.draftSends
	now, _ := a.pageDraftText(gone.key)
	if _, stands := withoutSent(now, gone.put); !stands {
		return
	}
	if slices.ContainsFunc(s.failed, func(f failedSend) bool { return f.key == gone.key && f.put == gone.put }) {
		return
	}
	debuglog.General("drafts: the draft of %v is gone from Slack with its text still in the box: a message of his since %s that reads as it does takes it out", gone.key, gone.since)
	s.failed = append(s.failed, gone)
	if len(s.failed) > failedSendsKept {
		s.failed = slices.Delete(s.failed, 0, len(s.failed)-failedSendsKept)
	}
}
