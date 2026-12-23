package ui

import (
	"errors"
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A page action that writes the pinned threads' store answers once the
// store answered the write (docs/fork.md, "Writes in order"). The write
// is queued (pinnedWriter), so as the action's do returns nothing is
// stored yet: its outcome is Pending until every write it queued was
// made, then Done, and the first write the store refuses makes it
// Failed, with the reason, and takes down the notice the action showed.
// The page is never told done for a write that was not made.

// pagePinnedWrites counts the writes to the pinned threads' store that
// a page action's do queues, while that do runs.
type pagePinnedWrites struct {
	action string // the id of the action whose do is running; "" for none
	queued int
}

// queue counts one more write of the action whose do is running, and
// answers that action's id, "" when none runs.
func (w *pagePinnedWrites) queue() string {
	if w.action != "" {
		w.queued++
	}
	return w.action
}

// pinnedWroteMsg says the store took a write that the page action
// action queued.
type pinnedWroteMsg struct{ action string }

// pinnedWritesKey is what the outcome of the action id awaits while its
// writes to the pinned threads' store are queued.
func pinnedWritesKey(id string) string { return "pinned writes of " + id }

// doPageAction runs act's do. When the do answered Done and queued
// writes to the pinned threads' store (pinnedWrite), the outcome is
// Pending until the store answered each of them (pinnedWriteEnded),
// and keeps the notice of the move the do made: the one shown while it
// ran whose ID a move's record has. Another notice shown then is not
// the action's (a rename's do ends another thread's Auto rename, which
// says so). A do that answers Pending waits for its own answer, and one
// that answers Refused did nothing: their writes, if any, settle
// nothing.
func (a *App) doPageAction(h pageAction, act gui.Action) (tea.Cmd, pageOutcome) {
	w, shown := &a.threadPage.pinnedWrites, &a.threadPage.pinned
	if !h.quiet {
		w.action = act.ID
	}
	noticeGen := shown.noticeGen
	cmd, out := h.do(a, act)
	queued := w.queued
	*w = pagePinnedWrites{}
	if queued > 0 && out.State == gui.Done {
		out.State, out.awaits, out.writes = gui.Pending, pinnedWritesKey(act.ID), queued
		if n := shown.notice; n != nil && shown.noticeGen != noticeGen &&
			slices.ContainsFunc(a.pinnedThreads.moves, func(r pinnedMoveRecord) bool { return r.id == n.ID }) {
			out.notice = n.ID
		}
	}
	return cmd, out
}

// pinnedWriteEnded takes the store's answer to a write the page action
// action queued: its outcome is Failed at the first write the store
// refused (err), and Done once the store took them all, with what the
// do said it did (the reason ":agent" answers with), which a refusal
// replaces. A refused write takes down the notice of the action's move,
// while it is still the one shown: it confirms a move that was not
// made, and its Undo would take back nothing.
func (p *threadPage) pinnedWriteEnded(action string, err error) {
	key := pinnedWritesKey(action)
	i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.awaits == key && o.State == gui.Pending })
	switch {
	case action == "" || i < 0:
	case err != nil:
		if n := p.pinned.notice; n != nil && n.ID != 0 && n.ID == p.outcomes[i].notice {
			p.pinned.notice = nil
			p.pinned.noticeGen++
		}
		p.settleOutcome(key, sentence(pinnedWriteFailure(err)))
	default:
		if p.outcomes[i].writes--; p.outcomes[i].writes == 0 {
			said := p.outcomes[i].Reason
			p.settleOutcome(key, "") // the outcome at i: no other awaits key
			p.outcomes[i].Reason = said
		}
	}
}

// pinnedWriteFailure is slk's words for err, the store's refusal of a
// write: the terminal's toast, and the reason the page's action fails
// with. A group that is gone is the one refusal he can meet in normal
// use (another slk ungrouped it a moment ago), and is said plainly, in
// the words of the move where the write gave them (groupGoneSays). Any
// other is said with the store's reason, which he sees nowhere else.
func pinnedWriteFailure(err error) string {
	var said groupGoneSaid
	switch {
	case errors.As(err, &said):
		return pinnedRefusal(said.error)
	case errors.Is(err, pinned.ErrThreadGroupGone):
		return refuseGroupGone
	}
	return "slk could not save that change to a pinned thread: " + err.Error()
}

// groupGoneSaid is the store's refusal of a group that is gone, in the
// words of the move whose write it refused.
type groupGoneSaid struct{ error }

// groupGoneSays is err, the store's answer to a write, with why in its
// place when the store refused the write for a group that is gone.
func groupGoneSays(err, why error) error {
	if errors.Is(err, pinned.ErrThreadGroupGone) {
		return groupGoneSaid{why}
	}
	return err
}
