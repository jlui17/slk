package ui

import tea "charm.land/bubbletea/v2"

// sendStep runs before each update, for what the fork must note of a
// send before slk's reducers take the message.
func (a *App) sendStep(msg tea.Msg) {
	msg = terminalCausedInner(pageCausedInner(msg))
	a.draftSendStep(msg)
	a.sentOnceStep(msg)
}
