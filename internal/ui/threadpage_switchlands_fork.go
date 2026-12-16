package ui

import (
	"time"

	tea "charm.land/bubbletea/v2"
)

// A conversation switch an action of the page's started may land a step
// or more after the action: a link's navigation, a walk through slk's
// history, a bookmark, a view's row, an open that waits for Slack. The
// action checked the busy rule (pageTerminalBusy) in its own step, but the
// terminal may have started writing, editing or a prompt since, so every
// such switch comes back as pageSwitchMsg (keepingFocus, keepingFocusAll,
// pageCommandSteps) and lands through landPageSwitch, which checks it
// again.

// pageSwitchMsg is a conversation switch the page started, landing, and
// the outcome that awaits it (landsLater), "" for none.
type pageSwitchMsg struct {
	ChannelSelectedMsg
	awaits string
}

// landPageSwitch switches to m's conversation, keeping slk's focus, when
// slk is not busy in the terminal; else it switches nothing, drops the
// link navigation waiting on the switch, as reduceChannelSelected drops it
// for a switch it refuses, and says why.
func (a *App) landPageSwitch(m ChannelSelectedMsg) (tea.Cmd, string) {
	if busy := a.pageTerminalBusy(true); busy != "" {
		if nav := a.pendingLinkNav; nav != nil && string(nav.ChannelID) == m.ID {
			a.pendingLinkNav = nil
		}
		if a.threadPage.linkNav != nil && string(a.threadPage.linkNav.ChannelID) == m.ID {
			a.threadPage.linkNav = nil
		}
		return nil, "slk did not switch to " + channelDisplayName(m.Name, m.Type) + ". " + busy
	}
	m.KeepFocus = true
	cmd, _ := reduceChannels(a, m)
	return cmd, ""
}

// reducePageSwitch lands a switch, and settles the outcome that awaits
// it in the same update (or, for a link's navigation, where it ends):
// failed with slk's reason when slk is busy in the terminal. A switch no
// outcome awaits tells a refusal as slk's toast (pageCaused).
func (a *App) reducePageSwitch(m pageSwitchMsg) tea.Cmd {
	cmd, why := a.landPageSwitch(m.ChannelSelectedMsg)
	a.settleLanding(m.awaits, why) // threadpage_lands_fork.go
	if why != "" {
		return toastWithClear(a, why, 4*time.Second)
	}
	return cmd
}
