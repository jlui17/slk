package ui

import tea "charm.land/bubbletea/v2"

// sendStep runs before each update, for what the fork must note of a
// send, of an edit's save or of a conversation's fetch before slk's
// reducers take the message. It returns the message the reducers take:
// msg, or the one a send's step heard in its place (draftSendStep).
func (a *App) sendStep(msg tea.Msg) tea.Msg {
	inner := terminalCausedInner(pageCausedInner(msg))
	if heardAs, replaced := a.draftSendStep(inner); replaced {
		inner = heardAs
		msg = withInner(msg, inner)
	}
	a.sentOnceStep(inner)
	a.editSaveStep(inner)
	a.fetchedEmptyStep(inner)
	return msg
}
