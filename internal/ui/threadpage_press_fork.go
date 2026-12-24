package ui

import (
	"fmt"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pagePress is a click on a message's button in the terminal
// (pressButtonAt), for a press the page asked for: the same button, by
// the same ids, through buttonAction and pressAction, so Slack gets the
// same call. A button that asks first was asked on the page; slk never
// opens its own dialog for a press from the page. The button must still
// be the one the page drew: the same place among the message's buttons,
// the same ids, and none of the message's buttons changed since.
func (a *App) pagePress(act gui.Action) (tea.Cmd, pageOutcome) {
	pr := act.Args.(*gui.Press)
	msg, ok := a.pageMessage(act.Target)
	if !ok {
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so nothing was pressed.")
	}
	if gui.ButtonsDrawn(msg) != pr.Drawn {
		return nil, refused("The buttons on this message changed since the page drew them, so nothing was pressed. Look at them again.")
	}
	all := messages.ButtonActions(msg)
	if pr.Index < 0 || pr.Index >= len(all) || !samePageButton(all[pr.Index], pr) {
		return nil, refused("slk has no such button on this message, so nothing was pressed.")
	}
	ba := all[pr.Index]
	switch {
	case ba.URL() != "":
		return nil, refused("That button is a link; the page opens it, so nothing was pressed.")
	case ba.Confirm() != nil && !pr.Confirmed:
		return nil, refused("That button asks first, and the page did not ask, so nothing was pressed.")
	}
	ref := actionPromptRef{channelID: act.ChannelID, ts: msg.TS, threadTS: act.ThreadTS}
	press := a.buttonAction(ref, ba, msg.BotID)
	a.notePageFormAsk(act.ID, a.activeTeamID, act.ChannelID, msg.TS)
	key := act.ID
	return func() tea.Msg {
		answer := press()
		// The answer goes to slk's own reducer, which toasts it as it
		// toasts a press in the terminal, and to the page.
		return tea.BatchMsg{
			func() tea.Msg { return answer },
			func() tea.Msg { return pagePressedMsg{key: key, answer: answer} },
		}
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// samePageButton reports whether ba is the button pr names.
func samePageButton(ba messages.ButtonAction, pr *gui.Press) bool {
	if ba.Block != nil {
		return ba.BlockID == pr.Block && ba.Block.ActionID == pr.Action
	}
	id := ba.Action.ID
	if id == "" {
		id = ba.Action.Name
	}
	return pr.Block == "" && id == pr.Action
}

// pagePressedMsg is Slack's answer to a press from the page.
type pagePressedMsg struct {
	key    string
	answer tea.Msg // the press's actionPressedMsg
}

// settlePress ends a press's outcome from Slack's answer. A form the
// app opens in answer opens on the page (threadpage_forms_fork.go).
func (p *threadPage) settlePress(msg tea.Msg) {
	if m, ok := msg.(pagePressedMsg); ok {
		failed := ""
		if ans, ok := m.answer.(actionPressedMsg); ok && ans.err != nil {
			failed = fmt.Sprintf("Slack did not take the press of %s (%s).", ans.label, slackSaid(ans.err))
		}
		p.settleOutcome(m.key, failed)
	}
}
