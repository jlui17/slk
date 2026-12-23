package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/messages"
)

// A message he sent shows as a placeholder until Slack's answer swaps
// the message in. slk drops the socket's echo of it while the send is
// on its way, but only for selfSendPendingLimit: an answer slower than
// that finds the echo already in the pane, and swapping the placeholder
// for the same message showed it twice. sentOnceStep runs before the
// answer's reducer (sendStep) and takes the placeholder out when the
// message is already there, so the reducer finds no placeholder and
// replaces the echo by its ts instead.
func (a *App) sentOnceStep(msg tea.Msg) {
	shown := func(list []messages.MessageItem, ts string) bool {
		return ts != "" && slices.ContainsFunc(list, func(m messages.MessageItem) bool { return m.TS == ts })
	}
	inChannel := func(channelID, localTS, ts string) {
		for _, mm := range a.modelsForChannel(channelID) {
			if shown(mm.Messages(), ts) {
				mm.RemoveLocalSent(localTS)
			}
		}
	}
	switch m := msg.(type) {
	case MessageSentMsg:
		inChannel(m.ChannelID, m.LocalTS, m.Message.TS)
	case ThreadReplySentMsg:
		if shown(a.threadPanel.Replies(), m.Message.TS) {
			a.threadPanel.RemoveLocalSentReply(m.LocalTS)
		}
		if m.Broadcast {
			inChannel(m.ChannelID, m.LocalTS, m.Message.TS)
		}
	}
}
