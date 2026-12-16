package draftsview

import "github.com/gammons/slk/internal/ui/draftlist"

// What slk's web page reads of the Drafts view, and the moves it makes
// in it (internal/ui/threadpage_draftsview_fork.go).

// Rows is the drafts as the view draws them, in its order. The slice is
// the view's own; the caller must not change it.
func (m *Model) Rows() []draftlist.Row { return m.rows }

// Select moves the selection to row i, as a click on it does.
func (m *Model) Select(i int) {
	if i >= 0 && i < len(m.rows) && m.selected != i {
		m.selected = i
		m.dirty()
	}
}
