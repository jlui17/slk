package ui

import tea "charm.land/bubbletea/v2"

// keepCursorInInsertBox runs after every Update. In insert mode his
// keys go to the box of the pane that has the focus (focusedCompose),
// and a box takes keys only while it has the cursor. A click that opens
// or closes a thread while he types, or one on the other pane, moves
// the focus and left the cursor where it was, or in no box: slk stayed
// in insert mode and dropped what he typed until he pressed Esc.
//
// The cursor now follows the focus, here rather than at each of those
// clicks, so the rule is in one place: in insert mode the box his keys
// go to has the cursor, and the other does not. Slack does the same
// when a thread opens: the cursor is in the thread's box. When the box
// in front is the conversation's and he may not post there, slk leaves
// insert mode and says why, as it does when a box turns read-only
// under him (dropInsertIfComposeDisabled).
func (a *App) keepCursorInInsertBox(cmd tea.Cmd) tea.Cmd {
	if a.mode != ModeInsert {
		return cmd
	}
	box, other := a.focusedCompose(), &a.threadCompose
	if box == other {
		other = &a.compose
	}
	if box.Focused() && !other.Focused() {
		return cmd
	}
	other.Blur()
	if drop := a.dropInsertIfComposeDisabled(); drop != nil {
		return tea.Batch(cmd, drop)
	}
	return tea.Batch(cmd, box.Focus())
}
