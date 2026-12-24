package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// pageSend is the Enter key's send in the channel box (handleInsertMode)
// for a message the page's channel box asked for: the same checks as the
// page's thread reply (pageCompose), with the channel box's own guard
// (composeDisabled, worded by composeBlockedText), the same mention
// translation and draft bookkeeping, and the same SendMessageMsg into the
// same reducer, which shows its placeholder in every window on the
// conversation and posts it. As pageReply, it leaves out
// exitInsertAfterSend and tryOpenActionPrompt: slk's mode and focus stay
// as they were. The conversation passed refusePageTarget: it is the one
// slk's focused pane shows.
func (a *App) pageSend(act gui.Action) (tea.Cmd, pageOutcome) {
	m := act.Args.(*gui.ChannelMessage)
	blocked := ""
	if a.composeDisabled {
		blocked = a.composeBlockedText()
	}
	key := core.DraftKey{TeamID: a.activeTeamID, ChannelID: act.ChannelID}
	text, next, why := a.pageCompose(&a.compose, PanelMessages, key, blocked, m.Text, m.Files)
	switch {
	case why != "":
		return nil, refused(why)
	case next == pageRunSlash:
		return a.pageSlash(act, PanelMessages, &a.compose, key)
	case next == pageUploadFiles:
		return a.pageUpload(&a.compose, false)
	}
	a.draftSendBegan(key, text, true) // drafts_sending_fork.go
	cmd, _ := reduceSend(a, SendMessageMsg{TeamID: a.activeTeamID, ChannelID: act.ChannelID, Text: text})
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: a.selfSend.lastLocalTS()}
}

// settleSend ends a channel message's outcome from the answer to its
// post, found by its placeholder's ts.
func (p *threadPage) settleSend(msg tea.Msg) {
	switch m := msg.(type) {
	case MessageSentMsg:
		p.settleOutcome(m.LocalTS, "")
	case MessageSendFailedMsg:
		p.settleOutcome(m.LocalTS, pageFailure("message", m.Reason, m.Err))
	}
}
