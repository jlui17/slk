package ui

import (
	"slices"

	"github.com/gammons/slk/internal/ui/messages"
)

// shownButtons is the buttons b offers for ref's message: the ones the
// pane showing it draws (messages.ShownButtonActions), none inside a
// container shut there. The pane is found as findActionMessage finds the
// message, the focused window before any other on the channel.
func (a *App) shownButtons(ref actionPromptRef, msg messages.MessageItem) []messages.ButtonAction {
	threadShown := ref.threadTS != "" && a.threadVisible &&
		a.threadPanel.ChannelID() == ref.channelID && a.threadPanel.ThreadTS() == ref.threadTS
	if threadShown && (ref.threadTS != ref.ts || a.threadPanel.ParentMsg().TS == ref.ts) {
		return a.threadPanel.ShownButtonActions(msg)
	}
	holds := func(m *messages.Model) bool {
		return slices.ContainsFunc(m.Messages(), func(x messages.MessageItem) bool { return x.TS == ref.ts })
	}
	models := a.modelsForChannel(ref.channelID)
	if a.messagepane != nil && a.activeChannelID == ref.channelID {
		models = append([]*messages.Model{a.messagepane}, models...)
	}
	for _, m := range models {
		if holds(m) {
			return m.ShownButtonActions(msg)
		}
	}
	return messages.ButtonActions(msg)
}

// noButtonsText is what b says when it opens no dialog for the selected
// message: its buttons are all inside shut containers, or it has none.
func (a *App) noButtonsText(ref actionPromptRef, msg messages.MessageItem) string {
	if messages.HasButtonActions(msg) && len(a.shownButtons(ref, msg)) == 0 {
		return "Its buttons are in a collapsed container: z expands it"
	}
	return "No buttons on this message"
}
