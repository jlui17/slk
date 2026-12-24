package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// pageOpenMentionedChannel is a click on a #channel mention in slk's
// terminal (openChannelLink, through openInternalLink), for a mention
// the page drew in the message it names: a channel the user is in opens
// in this step. One slk does not know them to be in may be joined, which
// other people see, so it is refused (gui.MentionJoinAsk) unless the
// page asked and the user confirmed (Join); the terminal's click joins
// without asking. Then it is joined first and opened. The outcome of a
// join is Pending
// until Slack answers it, as Jump's is, and goes the same way
// (pageJumpJoinedMsg, settleJump). slk's focus and mode stay where they
// are, and it is refused while slk is busy in the terminal
// (pageTerminalBusy), as opening a link is.
func (a *App) pageOpenMentionedChannel(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.OpenMentionedChannel)
	id := args.Channel
	msg, _ := a.pageMessage(act.Target) // refusePageTarget found it
	name, ok := gui.MentionedChannel(msg, a.channelNames, id)
	if !ok {
		return nil, refused("That message does not mention that channel, so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	// The page draws an unnamed mention under its id, where the
	// terminal's link carries no name; openChannelLink takes "unknown"
	// for no name too.
	if name == id || name == "unknown" {
		name = ""
	}
	it, inFinder := a.findChannelByID(id)
	localName, _, local := a.channels.Lookup(ids.ChannelID(id))
	if !inFinder && !local && name == "" && a.channelNames[id] == "" {
		// openChannelLink's toast: nothing to show while joining.
		return nil, refused("That channel isn't in this workspace, so nothing was opened.")
	}
	if inFinder && it.Joined {
		return a.pageOpenMention(id, name, true)
	}
	own := mentionJoinName(it.Name, localName, a.channelNames[id])
	if !args.Join {
		if own == "" && a.channelNameAtSlack != nil {
			return a.pageAskMentionName(act.Target, id) // threadpage_mentionname_fork.go
		}
		return nil, refused(gui.MentionJoinAsk)
	}
	// The user said yes to the name the question showed; slk joins only
	// the channel it still knows by that name.
	if own != args.Name {
		if args.Name == "" {
			return nil, refused(gui.MentionNowKnown(own))
		}
		if own == "" {
			return nil, refused("That mention calls the channel #" + args.Name + ", but slk does not know that channel's name yet. Nothing was joined.")
		}
		return nil, refused("That mention calls the channel #" + args.Name + ", but slk knows it as #" + own + ". Nothing was joined.")
	}
	// The channel is joined and listed under the name he said yes to,
	// slk's own; the mention's label is its author's text.
	if own != "" {
		name = own
	}
	return a.pageOpenMention(id, name, false)
}

// mentionJoinName is slk's own name for a channel a mention would join,
// in the order openChannelLink takes it: the finder's, the workspace's,
// then the name the mentions resolve to.
func mentionJoinName(finder, local, resolved string) string {
	for _, n := range []string{finder, local, resolved} {
		if n != "" {
			return n
		}
	}
	return ""
}

// pageOpenMention opens the mentioned channel through openChannelLink:
// in this step when the user is in it (joined), else once Slack has
// answered the join.
func (a *App) pageOpenMention(id, name string, joined bool) (tea.Cmd, pageOutcome) {
	open := a.openChannelLink(id, name)
	if joined {
		// openChannelLink's switch is a message it makes at once; it goes
		// into its reducer in this step, the one that checked slk is not
		// busy.
		m, _ := open().(ChannelSelectedMsg)
		m.KeepFocus = true
		cmd, _ := reduceChannels(a, m)
		return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	return func() tea.Msg {
		msg := open()
		if m, ok := msg.(ChannelJoinedMsg); ok {
			return pageJumpJoinedMsg{m}
		}
		return msg
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: joinKey(id)}
}
