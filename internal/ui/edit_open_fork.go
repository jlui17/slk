package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/statusbar"
)

// An edit stays open while its box holds text Slack has not taken.
//
// Enter in the edit box sends the save and leaves the edit open until
// Slack answers. slk closed the edit on any answer and put the draft
// that was put aside back in the box: when Slack refused the save, the
// text he typed was gone, and so was anything he typed between Enter
// and the answer. The fork closes the edit only when the answer says
// Slack took a save, no other save of that message is still on its way
// (answers name the message, not the save), no save of the message was
// answered with an error since his last Enter in the edit, and the box
// still holds the text of this edit's last save. Otherwise the edit
// stays as it is, with the failure's toast when there was one: Enter
// saves again, Esc gives the text up.
//
// The error since the last Enter matters with two saves on their way:
// Slack takes the first and refuses the second, and the refusal is
// heard first. The first save's answer then comes with no other on its
// way and the box as the last save left it, and that save is the one
// Slack refused.

// editedMessage names a message a save is of.
type editedMessage struct{ channelID, ts string }

// editSaves is the terminal's saves of edits that Slack has yet to
// answer, and the last save of the edit that is open.
type editSaves struct {
	// onTheirWay counts the saves of each message not answered yet.
	onTheirWay map[editedMessage]int
	// open is the edit saved and text are of: the one open when the
	// last message came in, zero when none was.
	open editedMessage
	// saved reports whether the open edit sent a save, and text is its
	// last save's text as it went to Slack.
	saved bool
	text  string
	// refused reports whether a save of the open edit's message was
	// answered with an error since the last Enter in the edit.
	refused bool
}

// editSaveStep runs before each update (sendStep). It forgets the last
// save when the edit it was of is no longer the one open, and notes a
// save on its way to the reducer that calls Slack.
func (a *App) editSaveStep(msg tea.Msg) {
	s := &a.editSaves
	var open editedMessage
	if a.editing.IsActive() {
		open = editedMessage{a.editing.ChannelID(), a.editing.TS()}
	}
	if open != s.open {
		s.open, s.saved, s.text, s.refused = open, false, "", false
	}
	m, ok := msg.(EditMessageMsg)
	if !ok {
		return
	}
	if s.onTheirWay == nil {
		s.onTheirWay = map[editedMessage]int{}
	}
	of := editedMessage{m.ChannelID, m.TS}
	s.onTheirWay[of]++
	if of == s.open {
		s.saved, s.text, s.refused = true, m.NewText, false
	}
}

// editStaysOpen runs on Slack's answer to a save of the terminal's. It
// reports whether the edit of that message stays open, and then cmd is
// what the answer shows: the failure's toast, or nothing.
func (a *App) editStaysOpen(m MessageEditedMsg) (cmd tea.Cmd, stays bool) {
	s := &a.editSaves
	of := editedMessage{m.ChannelID, m.TS}
	left := s.onTheirWay[of] - 1
	switch {
	case left < 0:
		return nil, false // not a save this file saw begin
	case left == 0:
		delete(s.onTheirWay, of)
	default:
		s.onTheirWay[of] = left
	}
	if !a.editing.Matches(m.ChannelID, m.TS) {
		return nil, false
	}
	box := &a.compose
	if a.editing.Panel() == PanelThread {
		box = &a.threadCompose
	}
	if m.Err == nil && left == 0 && s.saved && !s.refused && box.TranslateMentionsForSend(box.Value()) == s.text {
		return nil, false // Slack has what the box holds
	}
	if m.Err == nil {
		return nil, true
	}
	s.refused = true
	reason := m.Err.Error()
	return func() tea.Msg { return statusbar.EditFailedMsg{Reason: reason} }, true
}
