package gui

// ActionDelete deletes the message the action names. The page asks
// first, in place; the action comes only after the user confirmed.
const ActionDelete = "delete"

// Delete is a delete's own fields: none, the target is enough.
type Delete struct{}

const partGone = "gone"

// SetGone renders the gone part: gone says the thread the page showed was
// deleted with its first message, and slk closed it, as Slack deletes the
// whole thread with its first message. It holds until slk opens a thread.
func (s *Store) SetGone(gone bool) {
	emptied := s.since()
	s.keep(emptied, s.render(partGone, "the deleted thread", func() (string, map[string]imageRef) { return renderGone(gone), nil }))
}

// renderGone is the gone part: what the page shows in place of "No thread
// is open" when the thread was deleted, or nothing.
func renderGone(gone bool) string {
	if !gone {
		return `<div></div>`
	}
	return `<div><p class="empty gone"><strong>This thread was deleted.</strong> Its first message was deleted, which deletes the whole thread. Open another thread in slk and it shows here.</p></div>`
}
