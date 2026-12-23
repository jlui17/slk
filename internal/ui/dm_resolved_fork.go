package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/wintree"
)

// shownDMResolved takes a DM's peer resolving while the DM is on screen.
// slk opens a DM it has not read the peer of under the peer's user id,
// as a person's (a first run, where a link on the command line opens it
// before anyone is read); upstream then renames only its row in the
// channel list. Every window that shows the DM follows the row: its
// header and its record take the name, and the status bar and the
// message box too when it is the conversation in front.
//
// A peer that resolves as an app turns the conversation into the app's,
// as a select of the app's row would: its kind, the probe of whether
// the app takes messages, and its Home, read behind the messages, which
// stay on screen as for a link into the DM.
func (a *App) shownDMResolved(m DMNameResolvedMsg) tea.Cmd {
	for _, id := range a.wins.Leaves() {
		if ch, ok := a.wins.Channel(id); ok && ch.ID == m.ChannelID {
			if m.IsBot && ch.Type == "dm" {
				ch.Type = "app"
			}
			a.wins.SetChannel(id, wintree.Channel{ID: ch.ID, Name: m.DisplayName, Type: ch.Type})
		}
	}
	inFront := m.ChannelID == a.activeChannelID
	becameApp := inFront && m.IsBot && a.messagepane.ChannelType() == "dm"
	for _, mm := range a.modelsForChannel(m.ChannelID) {
		a.presence.setChannelHeader(a, mm, m.DisplayName, m.ChannelID)
		if m.IsBot && mm.ChannelType() == "dm" {
			mm.SetChannelType("app")
		}
	}
	if !inFront {
		return nil
	}
	a.statusbar.SetChannel(m.DisplayName)
	a.compose.SetChannel(m.DisplayName)
	if !becameApp {
		return nil
	}
	a.statusbar.SetChannelType("app")
	return tea.Batch(teaCmd(a.channels.MessagingCapability(ids.ChannelID(m.ChannelID))), a.openAppDM(m.ChannelID, m.DisplayName, false))
}

// selectionAsListed is m with the name and kind its conversation's row
// in the channel list has now. A selection carries a copy of both, made
// when it was asked for (a link taken, a key on the row), and lands an
// update or more later. A peer that resolved in between renamed the
// row, and turned an app's, while shownDMResolved found no window to
// turn: the conversation then opened under the peer's user id, as a
// person's, and stayed so, since a peer resolves once.
//
// The row is read here, on the update loop, where the resolve wrote it:
// a.channels.Lookup answers from cmd/slk's own list, which a resolve
// reaches at another time. A conversation with no row, and a row that
// names nothing, leave m as it came.
func (a *App) selectionAsListed(m ChannelSelectedMsg) ChannelSelectedMsg {
	for _, row := range a.sidebar.Items() {
		if row.ID != m.ID {
			continue
		}
		if row.Name != "" {
			m.Name = row.Name
		}
		if row.Type != "" {
			m.Type = row.Type
		}
		break
	}
	return m
}
