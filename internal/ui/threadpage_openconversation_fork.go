package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// pageOpenConversation is Enter on a conversation's row in slk's sidebar
// (handleEnter), for a row the page's list was clicked or entered on: the
// sidebar's cursor goes to the row, and the same ChannelSelectedMsg goes
// into the same reducer, in the step that checked the terminal is not
// busy, so the terminal, herdr's tab title and the page move together. It keeps slk's focus where it is, as Enter does
// under [sidebar] enter_keeps_focus; switching conversations closes an
// open thread, as it does from the sidebar.
//
// It is refused while slk is in any mode but normal (pageTerminalBusy):
// a switch made while writing in the terminal carries the writing to the
// other conversation's box, and a picker or prompt open in the terminal
// belongs to the conversation it was opened in. It is refused during an
// upload, which slk's own switch refuses with a toast in the terminal.
func (a *App) pageOpenConversation(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	item, _ := a.sidebarItem(act.ChannelID)
	a.sidebar.SelectByID(item.ID)
	cmd, _ := reduceChannels(a, ChannelSelectedMsg{ID: item.ID, Name: item.Name, Type: item.Type, TeamID: a.activeTeamID, KeepFocus: true})
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// refuseConversationTarget says why slk will not open t's conversation,
// or "" when t's workspace is the active one and its sidebar has the
// conversation: the check of an action on conversationTargets.
func (a *App) refuseConversationTarget(t gui.Target) string {
	if t.TeamID != a.activeTeamID {
		return "slk has switched to another workspace, so nothing was opened."
	}
	if _, ok := a.sidebarItem(t.ChannelID); !ok {
		return "slk has no such conversation in this workspace, so nothing was opened."
	}
	return ""
}

// sidebarItem is the conversation id in slk's sidebar.
func (a *App) sidebarItem(id string) (sidebar.ChannelItem, bool) {
	for _, item := range a.sidebar.Items() {
		if item.ID == id {
			return item, true
		}
	}
	return sidebar.ChannelItem{}, false
}
