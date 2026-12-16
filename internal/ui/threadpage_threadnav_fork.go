package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageOpenThread opens the thread of the channel message the page names,
// through what Enter on the message runs in slk
// (openThreadForSelectedMessage): a message only the reader sees and a
// system notice have none, a reply shown in the channel opens its
// parent's thread, and any other message opens its own in
// openThreadPanel. slk's focus stays where it was: the page moves what
// slk shows, never where its keys go. The message passed
// refusePageTarget: it is in the conversation slk's focused pane shows.
func (a *App) pageOpenThread(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageThreadBusy(); why != "" {
		return nil, refused(why)
	}
	msg, ok := a.pageMessage(act.Target)
	switch {
	case !ok:
		return nil, refused("Choose a message to open its thread.")
	case msg.Ephemeral:
		return nil, refused("Only you can see that message, so it has no thread.")
	case !messages.CanOpenThread(msg):
		return nil, refused("Can't reply to a system message.")
	}
	focus := a.focusedPanel
	var cmd tea.Cmd
	if msg.ThreadTS != "" && msg.ThreadTS != msg.TS {
		cmd = a.openThreadForPermalink(act.ChannelID, msg.ThreadTS, msg.TS)
	} else {
		cmd = a.openThreadPanel(msg, act.ChannelID, msg.TS)
	}
	a.focusedPanel = focus
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageCloseThread closes the thread the page names, as q does in slk
// (closeThreadByUser). It passed refusePageTarget: it is the one open.
// slk's focus leaves the thread only if it was there, since the thread
// is gone.
func (a *App) pageCloseThread(gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageThreadBusy(); why != "" {
		return nil, refused(why)
	}
	a.closeThreadByUser()
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageTerminalBusy says why the page may not move what slk shows now (open
// a conversation, or open or close a thread), or "". Each would undo
// something in the terminal: an upload (slk refuses to switch during
// one), an edit (a switch cancels it), text being typed where the switch
// moves it (writing: the caller says whether it does), or a prompt or
// picker (it acts on what slk showed).
func (a *App) pageTerminalBusy(writing bool) string {
	switch {
	case a.compose.Uploading() || a.threadCompose.Uploading():
		return "slk is uploading a file. Try again when it finishes."
	case a.editing.IsActive():
		return "slk is editing a message. Finish or cancel the edit there first."
	case a.mode == ModeInsert && writing:
		return "slk is writing a message in the terminal. Send it or press Esc there first."
	case a.mode != ModeNormal && a.mode != ModeInsert:
		return "slk has a prompt or picker open. Close it there first."
	}
	return ""
}

// pageThreadBusy says why the page may not open or close a thread now, or
// "": text being typed blocks it only in the thread box, whose text would
// move to another thread's slot under the typer.
func (a *App) pageThreadBusy() string {
	return a.pageTerminalBusy(a.focusedPanel == PanelThread && a.threadVisible)
}
