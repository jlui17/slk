package ui

import (
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// pageOwnMessage is the message t names when the page may edit or delete
// it (verb), or why not: it must be the user's own (isOwnMessage, the
// check E and D make), sent, and not the one slk is editing in the
// terminal, whose edit box an edit or delete from the page would end.
func (a *App) pageOwnMessage(t gui.Target, verb string) (messages.MessageItem, string) {
	msg, ok := a.pageMessage(t)
	switch {
	case !ok:
		return msg, "That message is no longer in the " + pageWhere(t) + ", so nothing was sent."
	case !a.isOwnMessage(msg):
		return msg, "You can only " + verb + " your own messages."
	case strings.HasPrefix(msg.TS, "local:"):
		return msg, "That message is still being sent. Try again once it shows its time."
	case a.editing.Matches(t.ChannelID, msg.TS):
		return msg, "slk is editing this message. Finish or cancel the edit there first."
	case verb == "edit" && a.threadPage.noEdit[a.noEditKey(t.ChannelID, msg.TS)] != "":
		// Slack said so of an earlier save (settleEdit): it would say so
		// again, so slk does not ask it.
		return msg, a.threadPage.noEdit[a.noEditKey(t.ChannelID, msg.TS)]
	}
	return msg, ""
}

// noEditKey names a message in threadPage.noEdit.
func (a *App) noEditKey(channelID, ts string) string {
	return a.activeTeamID + "/" + channelID + "/" + ts
}

// pageBeginEdit is the E key's start of an edit (beginEditOfSelected)
// for the page: the same ownership check and the same starting text,
// served to the page in the edit part. It leaves slk's edit state, mode,
// focus and compose boxes alone: the page edits in a box of its own.
func (a *App) pageBeginEdit(act gui.Action) (tea.Cmd, pageOutcome) {
	msg, why := a.pageOwnMessage(act.Target, "edit")
	if why != "" {
		return nil, refused(why)
	}
	e := partOf[*editPart](&a.threadPage)
	e.source = gui.EditSource{ID: act.ID, MessageTS: msg.TS, Text: a.composerFor(act.ThreadTS).MentionsForEdit(messages.EditBoxSource(msg))}
	e.gen++
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageEdit is the Enter key's save of an edit (submitEdit) for the page:
// a text an edit of the message opens with now is done with nothing
// sent, as Enter in slk's edit left as it opened is
// (closesEditLeftAsOpened; the page's script closes an edit left with
// the text it opened with and asks nothing). slk keeps no opening text
// for the page: any number of pages edit at once, and one kept text
// answered for another page's change. Then the same rule for an empty text,
// the same mention translation, and the
// same EditMessageMsg into the same reducer, which calls Slack. The edit
// stays Pending until Slack answers this save, and the answer goes to
// the page under the action's id, so two saves of one message settle
// apart. The new text shows when Slack's echo of the change arrives, as
// in the terminal.
//
// The answer does not go to slk's MessageEditedMsg arm, which ends a
// terminal edit of the same message: the terminal may have begun one
// since the page saved, and its text would be lost. Of that arm, only
// its toast of a failure applies to the page's save, and the terminal
// gets it.
func (a *App) pageEdit(act gui.Action) (tea.Cmd, pageOutcome) {
	text := act.Args.(*gui.Edit).Text
	msg, why := a.pageOwnMessage(act.Target, "edit")
	switch {
	case why != "":
		return nil, refused(why)
	case a.compose.Uploading() || a.threadCompose.Uploading():
		// The terminal's Enter waits for an upload too
		// (handleInsertMode).
		return nil, refused("slk is uploading a file. Save again when it finishes.")
	case text == a.composerFor(act.ThreadTS).MentionsForEdit(messages.EditBoxSource(msg)):
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	case strings.TrimSpace(text) == "":
		return nil, refused("An edit needs some text. To remove the message, delete it.")
	}
	save, _ := reduceSend(a, EditMessageMsg{TeamID: a.activeTeamID, ChannelID: act.ChannelID, TS: msg.TS, NewText: a.composerFor(act.ThreadTS).TranslateMentionsForSend(text)})
	key, message := act.ID, a.noEditKey(act.ChannelID, msg.TS)
	return func() tea.Msg {
		answer := save()
		edited := func() tea.Msg { return pageEditedMsg{key: key, message: message, answer: answer} }
		if m, ok := answer.(MessageEditedMsg); ok && m.Err != nil {
			reason := m.Err.Error()
			return tea.BatchMsg{func() tea.Msg { return statusbar.EditFailedMsg{Reason: reason} }, edited}
		}
		return edited()
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// pageEditedMsg is Slack's answer to a save from the page.
type pageEditedMsg struct {
	key     string
	message string  // the message saved, as noEditKey names it
	answer  tea.Msg // the save's MessageEditedMsg
}

// settleEdit ends a save's outcome from Slack's answer to it: Failed when
// Slack refused it, Done otherwise. A refusal Slack would give every
// later edit of the message (editFailsAgain) marks the message for the
// session, as a refused send marks a read-only conversation
// (read_only.go): the outcome says so (Blocks), so the page turns Save
// off, and E and a save of it are refused in the same words with nothing
// asked of Slack (pageOwnMessage).
func (p *threadPage) settleEdit(msg tea.Msg) {
	m, ok := msg.(pageEditedMsg)
	if !ok {
		return
	}
	failed, again := "", false
	if ans, ok := m.answer.(MessageEditedMsg); ok && ans.Err != nil {
		failed = pageFailure("edit", ans.Err.Error(), ans.Err)
		again = editFailsAgain(slackSaid(ans.Err))
	}
	p.settleOutcome(m.key, failed)
	if !again {
		return
	}
	if p.noEdit == nil {
		p.noEdit = map[string]string{}
	}
	p.noEdit[m.message] = failed
	for i := range p.outcomes {
		if p.outcomes[i].awaits == m.key && p.outcomes[i].State == gui.Failed {
			p.outcomes[i].Blocks = true
		}
	}
}

// editPart feeds the edit part: the text the last edit the page began
// starts with.
type editPart struct {
	source gui.EditSource
	gen    uint64 // moves with source
	fed    uint64 // the gen it last fed, plus one; 0: none
}

func (e *editPart) forget() { e.fed = 0 }

func (e *editPart) feed(a *App) {
	if e.fed == e.gen+1 {
		return
	}
	e.fed = e.gen + 1
	a.threadPage.store.SetEditSource(e.source)
}
