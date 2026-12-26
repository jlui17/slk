package ui

import tea "charm.land/bubbletea/v2"

// The open thread's parent deleted in Slack while slk uploads a file
// leaves the thread open until the upload ends (threadCloseAfterUpload).
// The upload's answer is the update of whoever sent the file: a page's
// reply, or Enter in the terminal. While a page reads, the close it
// asks for does not run in that update, which would name the sender as
// the author of a move Slack made: it runs as its own update, outside
// every chain of answers, so its commit is no one's. The put-off close
// (threadCloseAfterUpload) is part of slk's place (pagePlace), so it
// stays set until that update, which clears it: the sender's update
// moves nothing. With no page, it runs in the upload's answer, as
// upstream has it.

// threadClosedLaterMsg closes the thread Slack deleted the parent of,
// if slk still shows it.
type threadClosedLaterMsg struct{ channelID, threadTS string }

// closeThreadAfterUpload is the close the upload's answer runs once the
// upload ended (reducer_io.go).
func (a *App) closeThreadAfterUpload() {
	p := &a.threadPage
	if p.server == nil || !p.store.Reading() {
		a.CloseThread()
		return
	}
	p.closeLater = &threadClosedLaterMsg{channelID: a.threadPanel.ChannelID(), threadTS: a.threadPanel.ThreadTS()}
}

// reduceThreadClosedLater ends the put-off close: it closes the thread m
// names (CloseThread clears the close, or keeps it while another upload
// runs), and drops the close when slk shows another thread by now.
func (a *App) reduceThreadClosedLater(m threadClosedLaterMsg) {
	if a.threadVisible && a.threadPanel.ChannelID() == m.channelID && a.threadPanel.ThreadTS() == m.threadTS {
		a.CloseThread()
		return
	}
	a.threadCloseAfterUpload = false
}

// pageAnswers is cmd, the commands of the update that handled msg, as
// the page's commits need them: a terminal key's answers held as the
// key's (terminalCaused), a close the update put off
// (closeThreadAfterUpload) after them, held by no one, and the next step
// of a pin from a shell (cliDue). App.Update calls it.
func (a *App) pageAnswers(msg tea.Msg, cmd tea.Cmd) tea.Cmd {
	cmd = a.terminalCaused(msg, cmd)
	if listed := a.slackLinkLanded(); listed != nil { // threadpage_linklands_fork.go
		cmd = tea.Batch(cmd, listed)
	}
	if m := a.threadPage.closeLater; m != nil {
		a.threadPage.closeLater = nil
		later := *m
		cmd = tea.Batch(cmd, func() tea.Msg { return later })
	}
	return a.cliDue(cmd) // threadpage_cli_fork.go
}
