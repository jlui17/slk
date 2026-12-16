package ui

import tea "charm.land/bubbletea/v2"

// openThreadPageInBrowser is the `w` key: slk's page (the pinned threads
// client in the t3 look) opens in the reader's own browser, through the
// opener links use (openURLCmd: $BROWSER, which in docker is the host
// bridge's spool, opened on the Mac). It needs no herdr: it starts the
// same server `W` does, at the same address with its token, and each `w`
// opens one more tab on it.
func (a *App) openThreadPageInBrowser() tea.Cmd {
	listen, err := a.startThreadPage()
	if err != nil {
		return toastCmd("Failed to start the thread page")
	}
	return tea.Batch(listen, a.openURLCmd(a.threadPage.server.URL()))
}
