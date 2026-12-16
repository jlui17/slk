package ui

import (
	"errors"
	"fmt"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageRemovePreview is x on the message the page names, answered yes, for
// the preview the page's question named: x's checks, in x's words, then
// the RemovePreviewMsg its question sends into the same reducer
// (removePreview), which checks again and asks Slack. Slack cannot bring
// a removed preview back, so the page asks first, as x does. The outcome
// is Pending until Slack answers that removal (AttachmentRemovedMsg,
// under the removal's seq); the preview goes from the page when Slack's
// echo of the message arrives, as in the terminal.
//
// It undoes nothing in the terminal, so it is not refused while the
// terminal is busy: one removal per message at a time
// (previewRemovalState) covers an x answered there meanwhile.
func (a *App) pageRemovePreview(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.RemovePreview)
	msg, ok := a.pageMessage(act.Target)
	if !ok {
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so nothing was removed.")
	}
	previews := messages.RemovablePreviews(msg)
	switch {
	case !a.isOwnMessage(msg):
		return nil, refused("You can only remove previews from your own messages.")
	case len(previews) == 0:
		return nil, refused("This message has no link preview.")
	case !hasPreview(previews, args.Preview, args.URL):
		return nil, refused("That preview changed, so nothing was removed. Open the menu again.")
	case !a.previewCopiesAgree(act.ChannelID, msg.TS):
		return nil, refused("This message changed. Close and reopen the thread, then try again.")
	}
	if r, pending := a.previewRemovalState(act.ChannelID, msg.TS, previews); pending {
		return nil, refused(previewRemovalToast(r) + " Wait for it before you remove another.")
	}
	seq := a.previewRemovalSeq
	cmd := a.removePreview(RemovePreviewMsg{
		TeamID: a.activeTeamID, ChannelID: act.ChannelID, ThreadTS: act.ThreadTS, TS: msg.TS,
		AttachmentID: args.Preview, URL: args.URL,
	})
	if a.previewRemovalSeq == seq { // removePreview refused it, with a toast
		return cmd, refused("slk did not remove it. Check the message and try again.")
	}
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: removalKey(act.ChannelID, msg.TS, a.previewRemovalSeq)}
}

// removalKey is what a preview removal's outcome awaits: Slack's answer
// to that removal.
func removalKey(channelID, ts string, seq uint64) string {
	return fmt.Sprintf("preview %s %s %d", channelID, ts, seq)
}

// settleRemovePreview ends a removal's outcome from Slack's answer, in
// the words of the terminal's toasts for it.
func (p *threadPage) settleRemovePreview(msg tea.Msg) {
	m, ok := msg.(AttachmentRemovedMsg)
	if !ok {
		return
	}
	failed := ""
	var refusedErr *core.AttachmentRefusedError
	switch {
	case m.Err == nil:
	case errors.As(m.Err, &refusedErr):
		failed = "Slack did not remove the preview (" + refusedErr.Reason + ")."
	default:
		failed = "No clear answer from Slack. Check the message before you try again."
	}
	p.settleOutcome(removalKey(m.ChannelID, m.TS, m.Seq), failed)
}
