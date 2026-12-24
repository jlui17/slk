package ui

import (
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// A mention of a channel slk has no name for, clicked on the page.
//
// slk has no name of its own for a channel the user is not in unless
// Slack told it one, and a mention's label is not that: its author
// wrote it. The page's join question names the channel by slk's name
// alone, so for such a mention it could only say slk does not know the
// channel. slk asks Slack what the channel is called when the reader
// acts on the mention, and only then: one conversations.info for the
// click, none for a mention that is merely loaded (upstream asks for a
// mention with no label, and no other). The outcome is Pending while
// Slack is asked. Its answer is the join question with the name in it
// (gui.MentionJoinAskNamed), so the first Join carries Slack's name;
// when Slack gives none, slk says so and asks for no yes.

// SetChannelNameAtSlack gives slk the way to ask Slack what a channel of
// a workspace is called, for a mention the reader acted on.
func (a *App) SetChannelNameAtSlack(ask func(teamID, channelID string) (string, error)) {
	a.channelNameAtSlack = ask
}

// pageMentionNamedMsg is Slack's answer to pageAskMentionName: the
// name of channel id in the workspace of at, the message the click was
// on, or why there is none.
type pageMentionNamedMsg struct {
	at       gui.Target
	id, name string
	err      error
}

// mentionNameKey is what a mention's open awaits while Slack is asked
// for the channel's name: the workspace with the channel, since two
// workspaces of one organization can hold the same channel id.
func mentionNameKey(teamID, channelID string) string { return "name " + teamID + " " + channelID }

// pageAskMentionName asks Slack what channel id is called, for a click
// on the message at; the open's outcome waits on the answer
// (reducePageMentionNamed).
func (a *App) pageAskMentionName(at gui.Target, id string) (tea.Cmd, pageOutcome) {
	ask := a.channelNameAtSlack
	return func() tea.Msg {
		name, err := ask(at.TeamID, id)
		return pageMentionNamedMsg{at: at, id: id, name: name, err: err}
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: mentionNameKey(at.TeamID, id)}
}

// reducePageMentionNamed ends the open that waited on Slack's name for
// the channel. With a name, slk learns it as it learns a resolved
// mention's (ChannelResolvedMsg), and refuses the open with the join
// question naming the channel by slk's name for it. With none, the open
// fails saying so. When slk no longer shows the message the click was
// on (another workspace or conversation, the thread closed), the open
// fails too: no question follows the reader to where he went.
func (a *App) reducePageMentionNamed(m pageMentionNamedMsg) tea.Cmd {
	p := &a.threadPage
	key := mentionNameKey(m.at.TeamID, m.id)
	if m.err != nil || m.name == "" {
		why := "Slack did not tell slk that channel's name. Nothing was joined."
		if m.err != nil {
			why = "Slack did not tell slk that channel's name (" + strings.TrimSpace(slackSaid(m.err)) + "). Nothing was joined."
		}
		p.settleOutcome(key, why)
		return nil
	}
	reduceWorkspace(a, ChannelResolvedMsg{TeamID: m.at.TeamID, ChannelID: m.id, Name: m.name})
	if a.refusePageTarget(m.at, threadOrChannelTargets) != "" {
		p.settleOutcome(key, "slk no longer shows that message, so nothing was asked and nothing was joined.")
		return nil
	}
	it, _ := a.findChannelByID(m.id)
	local, _, _ := a.channels.Lookup(ids.ChannelID(m.id))
	if i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.awaits == key && o.State == gui.Pending }); i >= 0 {
		p.outcomes[i].State, p.outcomes[i].Reason = gui.Refused, gui.MentionJoinAskNamed(mentionJoinName(it.Name, local, a.channelNames[m.id]))
		p.outcomesGen++
	}
	return nil
}
