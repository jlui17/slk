package ui

// sidebarHalfPageRows is the most rows ctrl+u / ctrl+d move in the
// channel list. Half of a tall sidebar is too many channels to follow
// by eye.
const sidebarHalfPageRows = 6

// halfPageKeyStep returns how far ctrl+u / ctrl+d move the focused panel.
func (a *App) halfPageKeyStep() int {
	if a.focusedPanel == PanelSidebar {
		return min(a.halfPageSize(), sidebarHalfPageRows)
	}
	return a.halfPageSize()
}
