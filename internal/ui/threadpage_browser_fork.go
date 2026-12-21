package ui

import tea "charm.land/bubbletea/v2"

// openThreadPageInBrowser is the `w` key: the page of slk gui when it
// serves (gui_fork.go), else this slk's own page (openOwnThreadPage).
func (a *App) openThreadPageInBrowser() tea.Cmd { return a.openThreadPageOrGUI() }

// openOwnThreadPage opens this slk's page (the pinned threads client in
// the t3 look) in the reader's own browser, through the opener links use
// (openURLCmd: $BROWSER, which in docker is the host bridge's spool,
// opened on the Mac). It needs no herdr: it starts the same server `W`
// does, at the same address with its token, and each `w` opens one more
// tab on it.
func (a *App) openOwnThreadPage() tea.Cmd {
	listen, err := a.startThreadPage()
	if err != nil {
		return toastCmd("Failed to start the thread page")
	}
	return tea.Batch(listen, a.openURLCmd(a.threadPage.server.URL()))
}
