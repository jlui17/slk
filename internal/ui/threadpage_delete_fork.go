package ui

import (
	"fmt"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// pageDelete is the confirmed delete of slk's D key
// (beginDeleteOfSelected, then its prompt's yes) for the page: the same
// ownership check and the same DeleteMessageMsg into the same reducer,
// which calls Slack. The page asked the user first, in place; slk's own
// prompt never opens. The message leaves when Slack's echo of the delete
// arrives, as in the terminal, and the delete stays Pending until then.
func (a *App) pageDelete(act gui.Action) (tea.Cmd, pageOutcome) {
	msg, why := a.pageOwnMessage(act.Target, "delete")
	if why != "" {
		return nil, refused(why)
	}
	cmd, _ := reduceSend(a, DeleteMessageMsg{TeamID: a.activeTeamID, ChannelID: act.ChannelID, TS: msg.TS})
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: messageAwaits(gui.ActionDelete, act.ChannelID, msg.TS, act.ID)}
}

// settleDelete ends a delete's outcome: Failed when Slack refused it,
// Done when Slack's echo of the delete arrives. An echo that deletes the
// first message of the thread the page shows also tells the page the
// thread is gone: slk closes it then (reduceSend's WSMessageDeletedMsg).
func (p *threadPage) settleDelete(msg tea.Msg) {
	switch m := msg.(type) {
	case MessageDeletedMsg:
		if m.Err != nil {
			p.settleMessage(gui.ActionDelete, m.ChannelID, m.TS, fmt.Sprintf("Slack did not delete the message (%s).", slackSaid(m.Err)))
		}
	case WSMessageDeletedMsg:
		p.settleMessage(gui.ActionDelete, m.ChannelID, m.TS, "")
		if g := partOf[*gonePart](p); g.shown.threadTS != "" && g.shown.channelID == m.ChannelID && g.shown.threadTS == m.TS && (m.TeamID == "" || m.TeamID == g.shown.teamID) {
			g.gone = g.shown
		}
	}
}

// shownThread is a thread the page showed.
type shownThread struct{ teamID, channelID, threadTS string }

// gonePart feeds the gone part: whether the thread the page showed was
// deleted with its first message, until slk opens another thread.
type gonePart struct {
	// shown is the thread the page showed at the last feed, none while
	// no page reads.
	shown shownThread
	// gone is the thread deleted with its first message, none when slk
	// has opened another since.
	gone shownThread
	fed  struct{ set, gone bool }
}

func (g *gonePart) forget() { g.shown, g.fed.set = shownThread{}, false }

func (g *gonePart) feed(a *App) {
	if a.threadVisible && !a.threadPanel.IsEmpty() {
		g.shown = shownThread{a.activeTeamID, a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()}
		if g.shown != g.gone {
			g.gone = shownThread{}
		}
	}
	gone := g.gone != shownThread{}
	if g.fed.set && g.fed.gone == gone {
		return
	}
	g.fed.set, g.fed.gone = true, gone
	a.threadPage.store.SetGone(gone)
}

// messageAwaits is what a Pending action on one message waits on: its
// kind, the message, and its own id, so two actions on one message wait
// apart.
func messageAwaits(kind, channelID, ts, id string) string {
	return kind + " " + channelID + " " + ts + " " + id
}

// settleMessage settles every Pending action of kind on the message
// channelID/ts, as settleOutcome does: Slack answers for the message,
// not for the action.
func (p *threadPage) settleMessage(kind, channelID, ts, failed string) {
	prefix := messageAwaits(kind, channelID, ts, "")
	for _, o := range p.outcomes {
		if o.State == gui.Pending && strings.HasPrefix(o.awaits, prefix) {
			p.settleOutcome(o.awaits, failed)
		}
	}
}
