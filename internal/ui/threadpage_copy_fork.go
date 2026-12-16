package ui

import (
	"context"
	"log"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// pageCopy copies from the message the page names through slk's own
// copy, what the key copies for that message selected in its pane: its
// text (y, copyMessageText), its link (Y, as copyPermalinkOfSelected
// asks Slack for it), or one of its code blocks and links (c,
// copyCopyable). The page's browser has no clipboard on its plain-http
// origin, and slk's copy reaches the Mac's: pbcopy, or OSC 52 through
// the terminal. The outcome is Pending until slk's copy command ran, so
// the page says "Copied" only once slk wrote it; the terminal toasts as
// for the key.
func (a *App) pageCopy(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.Copy)
	msg, ok := a.pageMessage(act.Target)
	if !ok {
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so nothing was copied.")
	}
	if strings.HasPrefix(msg.TS, "local:") {
		return nil, refused("This message is still being sent. Copy it once it shows its time.")
	}
	var write tea.Cmd
	switch args.What {
	case gui.CopyText:
		text := messages.MessageCopyText(msg)
		if messages.DropZeroWidthSpaces(text) == "" {
			return nil, refused("This message has no text to copy.")
		}
		write = a.copyMessageText(text)
	case gui.CopyLink:
		return a.pageCopyLink(act, msg), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: copiedKey(act.ID)}
	case gui.CopyPiece:
		pieces := messages.Copyables(msg)
		if piecesDigest(pieces) != args.Pieces || args.Piece < 0 || args.Piece >= len(pieces) {
			return nil, refused("This message changed since the menu opened, so nothing was copied. Open it again.")
		}
		write = a.copyCopyable(pieces[args.Piece])
	default:
		return nil, refused("slk does not copy that.")
	}
	key := copiedKey(act.ID)
	return tea.Sequence(write, func() tea.Msg { return pageCopiedMsg{key: key} }),
		pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// pageCopyLink is copyPermalinkOfSelected for msg, the message the page
// names: the same question to Slack, with the thread a reply is in, and
// the same clipboard write and toasts, then the page's answer.
func (a *App) pageCopyLink(act gui.Action, msg messages.MessageItem) tea.Cmd {
	messageSvc := a.messageSvc
	cID, mTS := ids.ChannelID(act.ChannelID), ids.MessageTS(msg.TS)
	tTS := ids.ThreadTS(act.ThreadTS)
	if tTS == "" {
		tTS = ids.ThreadTS(msg.ThreadTS) // selectedThreadTS in the messages pane
	}
	write, key := a.clipboardWrite, copiedKey(act.ID)
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		url, err := messageSvc.Permalink(ctx, cID, mTS, tTS)
		if err != nil {
			log.Printf("copy permalink: %v", err)
			return tea.BatchMsg{
				func() tea.Msg { return statusbar.PermalinkCopyFailedMsg{} },
				func() tea.Msg {
					return pageCopiedMsg{key: key, failed: "Slack gave no link for this message (" + err.Error() + ")."}
				},
			}
		}
		if url == "" {
			return pageCopiedMsg{key: key, failed: "Slack gave no link for this message."}
		}
		return tea.Sequence(
			tea.Batch(write(url), func() tea.Msg { return statusbar.PermalinkCopiedMsg{} }),
			func() tea.Msg { return pageCopiedMsg{key: key} },
		)()
	}
}

// pageCopiedMsg says slk ran the copy of the page's action, or why it
// copied nothing.
type pageCopiedMsg struct {
	key    string
	failed string
}

// copiedKey is what a copy's outcome awaits.
func copiedKey(id string) string { return "copy " + id }

// settleCopy ends a copy's outcome once slk ran it.
func (p *threadPage) settleCopy(msg tea.Msg) {
	if m, ok := msg.(pageCopiedMsg); ok {
		p.settleOutcome(m.key, m.failed)
	}
}
