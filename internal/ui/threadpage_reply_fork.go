package ui

import (
	"fmt"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
)

// pageReply is the Enter key's thread reply (handleInsertMode) for a
// reply the page asked for: the same checks, the same mention
// translation and draft bookkeeping, and the same SendThreadReplyMsg into
// the same reducer, which shows its placeholder and posts it. It leaves
// out exitInsertAfterSend and tryOpenActionPrompt, which move the
// terminal's mode and open dialogs in it: a page send leaves slk's mode
// and focus alone, and selects the new reply in slk's thread panel as
// slk's own send does. The thread the reply goes to passed
// refusePageTarget, the Enter key's first check.
//
// The reply goes through slk's own message box for the thread, which the
// page's box writes its text into before it sends (pageDraft): slk sends
// what its box holds, when that is the text the page sends, and empties
// the box and marks its draft sent, as the key path does.
func (a *App) pageReply(act gui.Action) (tea.Cmd, pageOutcome) {
	r := act.Args.(*gui.Reply)
	key := core.DraftKey{TeamID: a.activeTeamID, ChannelID: act.ChannelID, ThreadTS: act.ThreadTS}
	text, next, why := a.pageCompose(&a.threadCompose, PanelThread, key, a.sendBlockedReason(act.ChannelID), r.Text, r.Files)
	switch {
	case why != "":
		return nil, refused(why)
	case next == pageRunSlash:
		return a.pageSlash(act, PanelThread, &a.threadCompose, key)
	case next == pageUploadFiles:
		return a.pageUpload(&a.threadCompose, r.Broadcast)
	}
	a.draftSendBegan(key, text, true) // drafts_sending_fork.go
	cmd, _ := reduceThreads(a, SendThreadReplyMsg{TeamID: a.activeTeamID, ChannelID: act.ChannelID, ThreadTS: act.ThreadTS, Text: text, Broadcast: r.Broadcast})
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: a.selfSend.lastLocalTS()}
}

// pageNext is what a send from the page does once pageCompose passed it.
type pageNext int

const (
	pagePost        pageNext = iota // post the text pageCompose returns
	pageRunSlash                    // run the box's text as a slash command (pageSlash)
	pageUploadFiles                 // upload the box's files with its text (pageUpload)
)

// pageCompose is the Enter key's checks, in the page's order, on box,
// slk's own message box for key (the thread box, or the channel's for a
// key with no thread), for text the page sends with the files it showed
// in the box. blocked is why the conversation takes no message ("" when
// it does). When every check passes and the box holds no file it does
// what the key does with the box's text: translates its mentions,
// empties the box and marks its draft sent, and returns the text to
// post. Otherwise why says, in a sentence, why nothing was sent, and the
// box is left as it was. A slash command is neither sent nor refused,
// and files go with the text as the key sends them: next says which.
//
// slk sends only what its box holds: the page writes its text into the
// box before it sends, so the two differ only when the terminal or
// another page changed the box since. The page then shows what slk's
// box holds, both texts kept (pageDraft), to send again.
func (a *App) pageCompose(box *compose.Model, panel Panel, key core.DraftKey, blocked, text string, files []gui.BoxFile) (send string, next pageNext, why string) {
	where := "thread"
	if key.ThreadTS == "" {
		where = "conversation"
	}
	switch {
	case a.compose.Uploading() || a.threadCompose.Uploading():
		return "", pagePost, "slk is uploading a file. Send again when it finishes."
	case a.editing.IsActive() && a.editing.Panel() == panel:
		return "", pagePost, "slk is editing a message in this " + where + ". Finish or cancel the edit there first."
	case blocked != "":
		return "", pagePost, blocked + "."
	}
	slot, bound := box.SlotText(key.TeamID, key.ChannelID, key.ThreadTS)
	differ := pageFilesDiffer(box, files, where)
	switch {
	case !bound:
		return "", pagePost, "slk's message box is not on this " + where + ". Open the " + where + " in slk again."
	case slot != text:
		return "", pagePost, "slk's message box for this " + where + " changed as you sent. Look at the text and send it again."
	case differ != "":
		return "", pagePost, differ
	case text == "" && len(files) == 0:
		return "", pagePost, "There is nothing to send."
	}
	// The terminal's test for a slash command, which is run, never
	// posted as text, then its files, which go with the text.
	if pageSlashCommand(text) {
		return "", pageRunSlash, ""
	}
	if len(files) > 0 {
		return "", pageUploadFiles, ""
	}
	send = box.TranslateMentionsForSend(text)
	box.Reset()
	a.noteDraftSent(key)
	return send, pagePost, ""
}

// settleReply ends a reply's outcome from the answer to its post, found
// by its placeholder's ts; a reply slk refused has none.
func (p *threadPage) settleReply(msg tea.Msg) {
	switch m := msg.(type) {
	case ThreadReplySentMsg:
		p.settleOutcome(m.LocalTS, "")
	case ThreadReplySendFailedMsg:
		p.settleOutcome(m.LocalTS, pageFailure("reply", m.Reason, m.Err))
	}
}

// pageFailure is a failed post's reason as the page says it; what is
// what was posted ("reply", "message", "edit"). reason is the failure's
// text as the terminal's toast says it, and err the failure itself, nil
// when its text is all slk has. A code slk has plain words for is said
// in them, the same for a send and an edit's save; any other keeps
// Slack's code.
func pageFailure(what, reason string, err error) string {
	if isReadOnlySendError(reason) {
		return readOnlyToast + "."
	}
	if err != nil {
		reason = slackSaid(err)
	}
	switch {
	case strings.Contains(reason, "is_archived"):
		return "This conversation is archived."
	case strings.Contains(reason, "msg_too_long"):
		return "This text is too long for one message."
	case strings.Contains(reason, "edit_window_closed"):
		return "Slack no longer lets you edit this message."
	case strings.Contains(reason, "cant_update_message"):
		return "Slack does not let you edit this message."
	case strings.Contains(reason, "message_not_found"):
		return "This message is no longer in Slack."
	}
	return fmt.Sprintf("Slack did not take the %s (%s).", what, reason)
}

// editFailsAgain reports whether Slack's reason for refusing an edit
// holds for every later edit of the same message: the workspace's time
// to edit ran out, the message is not his to change, or it is gone.
func editFailsAgain(reason string) bool {
	for _, code := range []string{"edit_window_closed", "cant_update_message", "message_not_found"} {
		if strings.Contains(reason, code) {
			return true
		}
	}
	return false
}

// lastLocalTS is the placeholder ts NextLocalTS handed out last.
func (d *selfSendDedup) lastLocalTS() string {
	return fmt.Sprintf("local:%d", d.localTSCounter)
}

// boxFed is what the box part last fed.
type boxFed struct {
	open      bool
	teamID    string
	channelID string
	threadTS  string
	content   int64        // the panel's ContentVersion: Blocked is read again with each change
	draft     pageDraftFed // slk's thread box and the page's writes into it
	outcomes  uint64       // outcomesGen: a failed send can teach slk the conversation is read-only
}

// boxPart feeds the page's reply box: the thread a reply goes to, what
// slk's box holds for it, and why the conversation takes no message, if
// it does not.
type boxPart struct{ fed boxFed }

func (b *boxPart) forget() { b.fed = boxFed{} }

func (b *boxPart) feed(a *App) {
	channelID, threadTS := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	fed := boxFed{
		open:      a.threadVisible && !a.threadPanel.IsEmpty(),
		teamID:    a.activeTeamID,
		channelID: channelID,
		threadTS:  threadTS,
		content:   a.threadPanel.ContentVersion(),
		draft:     a.pageDraftFed(&a.threadCompose),
		outcomes:  a.threadPage.outcomesGen,
	}
	if fed == b.fed {
		return
	}
	b.fed = fed
	store := a.threadPage.store
	if !fed.open {
		store.SetBox(gui.Box{})
		return
	}
	channel := a.threadPanel.ChannelNames()[channelID]
	if channel == "" {
		channel = channelID
	}
	chType := a.threadPanel.ChannelType()
	key := core.DraftKey{TeamID: fed.teamID, ChannelID: channelID, ThreadTS: threadTS}
	draft, _ := a.pageDraftText(key)
	store.SetBox(gui.Box{
		TeamID:    fed.teamID,
		ChannelID: channelID,
		ThreadTS:  threadTS,
		Channel:   channel,
		Draft:     draft,
		Hold:      a.pageDraftHold(key),
		Acks:      a.threadPage.drafts.acksFor(key),
		// Read only when the thread changes or an action settles: a
		// blocked reason that changes alone shows with the next of
		// those, and slk refuses the send in any case.
		Blocked:       a.sendBlockedReason(channelID),
		DirectMessage: core.IsDirectMessage(chType),
		Files:         a.pageBoxFiles(&a.threadCompose, key),
	})
}
