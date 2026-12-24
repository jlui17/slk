package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
)

// The page's boxes and slk's boxes are one text per thread and
// conversation: slk's slot for it (compose.Slots), which the draft tick
// saves to Slack. The terminal writes the slot as it always did. The page
// writes it with draft actions, and reads it back from its box part.
//
// The rule that keeps both writers' text: slk takes a page's write when
// its slot still holds the text the write was made from (Base). When the
// slot changed since, because the terminal or another page wrote first,
// slk merges the two changes (compose.MergeText): changes to different
// parts both apply, and changes to the same part leave the slot holding
// both texts, one under the other. Nothing either side typed goes away
// without showing in both boxes.
//
// A page writes at most every few hundred milliseconds while it types
// and never waits for an answer. Its box follows the slot only while it
// has no text slk has not taken, so a late part (one rendered before the
// page's last write landed) never replaces what it typed since; each
// page counts its writes (Seq) and the part says which slk took.

// draftAcksKept is how many pages' writes into how many boxes slk keeps
// track of: a page that reloads is a new page, and the box written
// longest ago is forgotten first.
const draftAcksKept = 16

// pageDrafts is where the pages' draft writes stand, per page and box.
type pageDrafts struct {
	acks []draftAck // most recently written last
	gen  uint64     // moves with every write taken
	// held is the last write of a page that went away while slk held its
	// box back, by box: applied when the hold ends (applyHeldDrafts).
	held map[core.DraftKey]gui.Draft
}

// draftAck is where one page's writes into one box stand. A page counts
// its writes into each box apart, so a write into one never stands in
// for a write into another.
type draftAck struct {
	key core.DraftKey
	gui.DraftAck
	// early is a leaving write (Gone) that came before the write it
	// follows (its After is past Taken): it travels on a request of its
	// own and may reach slk first. It is taken when that write has come,
	// and gives way to any newer write taken meanwhile. Any other write
	// that names one slk has not seen is taken and not applied, so the
	// ack has the page write its text again (slk forgot the page).
	early *gui.Draft
}

// ack is page's entry for key, made when it first writes there.
func (d *pageDrafts) ack(page string, key core.DraftKey) *draftAck {
	i := slices.IndexFunc(d.acks, func(a draftAck) bool { return a.Page == page && a.key == key })
	a := draftAck{key: key, DraftAck: gui.DraftAck{Page: page}}
	if i >= 0 {
		a = d.acks[i]
		d.acks = slices.Delete(d.acks, i, i+1)
	} else if len(d.acks) == draftAcksKept {
		d.acks = slices.Delete(d.acks, 0, 1)
	}
	d.acks = append(d.acks, a)
	return &d.acks[len(d.acks)-1]
}

// acksFor is where every page's writes into key's box stand, for its
// box part.
func (d *pageDrafts) acksFor(key core.DraftKey) []gui.DraftAck {
	var out []gui.DraftAck
	for _, a := range d.acks {
		if a.key == key {
			out = append(out, a.DraftAck)
		}
	}
	return out
}

// maxDraftPage is the longest page name slk takes.
const maxDraftPage = 64

// pageDraft writes the page's box into slk's slot for the thread or
// conversation the action names, wherever slk is: a write the page made
// just before it switched conversations still lands in the one it was
// typed for. It is never refused as an outcome: where it stands goes
// back in the box parts' acks, and a write slk does not apply leaves the
// page holding its text, to write again.
func (a *App) pageDraft(act gui.Action) (tea.Cmd, pageOutcome) {
	w := act.Args.(*gui.Draft)
	d := &a.threadPage.drafts
	if w.Page == "" || len(w.Page) > maxDraftPage || act.ChannelID == "" {
		return nil, pageOutcome{}
	}
	key := core.DraftKey{TeamID: act.TeamID, ChannelID: act.ChannelID, ThreadTS: act.ThreadTS}
	ack := d.ack(w.Page, key)
	if w.Seq <= ack.Taken {
		return nil, pageOutcome{} // a write slk took already
	}
	if w.Gone && w.After > ack.Taken {
		if ack.early == nil || w.Seq > ack.early.Seq {
			early := *w
			ack.early = &early
		}
		return nil, pageOutcome{}
	}
	a.takePageDraft(key, ack, w)
	if early := ack.early; early != nil && early.After <= ack.Taken {
		ack.early = nil
		if early.Seq > ack.Taken {
			a.takePageDraft(key, ack, early)
		}
	}
	return nil, pageOutcome{}
}

// takePageDraft takes w, the next write of ack's page into key's box,
// and applies it when it was made from the last write slk applied.
func (a *App) takePageDraft(key core.DraftKey, ack *draftAck, w *gui.Draft) {
	d := &a.threadPage.drafts
	ack.Taken = w.Seq
	d.gen++
	if a.pageDraftHold(key) != "" && w.Gone {
		if d.held == nil {
			d.held = map[core.DraftKey]gui.Draft{}
		}
		d.held[key] = *w
	}
	if (w.After != 0 && w.After != ack.Applied) || a.pageDraftHold(key) != "" {
		return
	}
	now, _ := a.pageDraftText(key)
	text := w.Text
	if now != w.Base {
		text = compose.MergeText(w.Base, now, w.Text)
	}
	a.putPageDraft(key, text)
	ack.Applied = w.Seq
	// Typing in the page is typing in the conversation, as a key press in
	// slk's box is: one throttle for both, so Slack hears at most one
	// "typing" every few seconds from either. Only a write the user typed
	// that changed the text tells it, and only for the active workspace,
	// whose connection typingOut sends on.
	if w.Typed && text != now && key.TeamID == a.activeTeamID {
		a.typingOut.MaybeSend(key.ChannelID)
	}
}

// applyHeldDrafts writes into slk's box what a page that went away
// typed there while slk held the box back, once the hold ends.
func (a *App) applyHeldDrafts() {
	for key, w := range a.threadPage.drafts.held {
		if a.pageDraftHold(key) != "" {
			continue
		}
		delete(a.threadPage.drafts.held, key)
		if now, _ := a.pageDraftText(key); now != w.Base {
			w.Text = compose.MergeText(w.Base, now, w.Text)
		}
		a.putPageDraft(key, w.Text)
	}
}

// pageDraftText is the text slk's slot for key holds, and whether it is
// the one its box shows: while the terminal edits a message in that box,
// the draft it put aside (as the draft tick reads it, eachDraftSlot).
func (a *App) pageDraftText(key core.DraftKey) (text string, visible bool) {
	text, visible = a.composerFor(key.ThreadTS).SlotText(key.TeamID, key.ChannelID, key.ThreadTS)
	if visible && a.editingIn(key) {
		text = a.editing.StashedDraft()
	}
	return text, visible
}

// putPageDraft makes text slk's slot for key: the draft put aside while
// the terminal edits a message in that box, which goes back in the box
// when the edit ends.
func (a *App) putPageDraft(key core.DraftKey, text string) {
	c := a.composerFor(key.ThreadTS)
	if _, visible := c.SlotText(key.TeamID, key.ChannelID, key.ThreadTS); visible && a.editingIn(key) {
		a.editing.stashedDraft = text
		return
	}
	c.PutSlotText(key.TeamID, key.ChannelID, key.ThreadTS, text)
}

// editingIn reports whether the terminal edits a message in the box
// key's slot is in.
func (a *App) editingIn(key core.DraftKey) bool {
	return a.editing.IsActive() && (key.ThreadTS != "") == (a.editing.Panel() == PanelThread)
}

// pageDraftHold says why slk takes no writes into key's slot from the
// page now, "" when it does: the terminal hands the box's text to
// something that writes it back over anything written meanwhile.
func (a *App) pageDraftHold(key core.DraftKey) string {
	c := a.composerFor(key.ThreadTS)
	if _, visible := c.SlotText(key.TeamID, key.ChannelID, key.ThreadTS); !visible {
		return ""
	}
	switch {
	case c.Uploading():
		return "slk is sending a file from this box. What you type here goes in when it is done."
	case c.EditingExternally():
		return "slk has this box open in an editor. What you type here goes in when the editor closes."
	}
	return ""
}

// pageDraftFed is what a box part's draft fields are drawn from, for its
// feeder's key: the box's version moves with every change to its text.
type pageDraftFed struct {
	version   int64
	editing   bool
	acks      uint64
	uploading bool
	external  bool
	files     uint64 // the upload's count (threadpage_files_fork.go)
}

func (a *App) pageDraftFed(c *compose.Model) pageDraftFed {
	return pageDraftFed{c.Version(), a.editing.IsActive(), a.threadPage.drafts.gen, c.Uploading(), c.EditingExternally(), a.threadPage.files.gen}
}
