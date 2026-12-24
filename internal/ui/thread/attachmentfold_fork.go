package thread

import (
	"slices"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// redraw runs View at the size it last drew when the cache is stale.
// Events drop the cache between draws, and the cache is built inside
// View; a key or a click that lands before the next draw must still find
// the fold rows.
func (m *Model) redraw() {
	if m.chromeWidth > 0 && (m.cache == nil || m.cacheReplyLen != len(m.replies)) {
		m.View(m.list.Height()+m.chromeHeight, m.chromeWidth)
	}
}

// ShownButtonActions is the buttons of msg this pane draws
// (messages.ShownButtonActions).
func (m *Model) ShownButtonActions(msg messages.MessageItem) []messages.ButtonAction {
	return messages.ShownButtonActions(m.expandedAttachments, msg)
}

// ToggleAttachmentFold is z on the selected reply, or on the parent when
// it is selected: it opens every card, plan and container of it that
// folds when any is shut, and folds them all when every one is open
// (messages.TurnFolds). It reports false, and does nothing, when that
// message has nothing that folds.
func (m *Model) ToggleAttachmentFold() bool {
	m.redraw()
	msg := m.SelectedReply()
	if msg == nil {
		return false
	}
	entry := &m.parentEntry
	if m.selected != parentSelected {
		if m.selected >= len(m.cache) {
			return false
		}
		entry = &m.cache[m.selected]
	}
	return m.turnFolds(func() bool {
		return messages.TurnFolds(m.expandedAttachments, *msg, entry.AttachmentFoldRows)
	})
}

// turnFolds runs turn on the pane's fold state and, when it changed a
// fold, draws the thread again.
func (m *Model) turnFolds(turn func() bool) bool {
	if m.expandedAttachments == nil {
		m.expandedAttachments = map[string]bool{}
	}
	if !turn() {
		return false
	}
	// The message changes height: the next View brings it back into view.
	m.list.ResetSnap()
	m.InvalidateCache()
	return true
}

// ToggleAttachmentFoldAt handles a click at pane-local row y, the frame
// ClickAt takes: on a fold row it selects that message and turns the
// fold the row is of (messages.TurnFoldAt).
func (m *Model) ToggleAttachmentFoldAt(y int) bool {
	if y < m.chromeHeight {
		return false
	}
	m.redraw()
	line := y - m.chromeHeight + m.list.YOffset()
	e, start, payload, ok := m.forkEntryAt(line)
	if !ok {
		return false
	}
	at := slices.IndexFunc(payload.AttachmentFoldRows, func(r blockkit.FoldRow) bool { return r.Row == line-start })
	if at < 0 {
		return false
	}
	row := payload.AttachmentFoldRows[at]
	// The message is the clicked entry's, not the selection's: the click
	// selects it too, where the pane lets a click select.
	msg := &m.parent
	if payload != &m.parentEntry {
		if e.Ref >= len(m.replies) {
			return false
		}
		msg = &m.replies[e.Ref]
	}
	m.ClickAt(y)
	return m.turnFolds(func() bool {
		messages.TurnFoldAt(m.expandedAttachments, *msg, row)
		return true
	})
}
