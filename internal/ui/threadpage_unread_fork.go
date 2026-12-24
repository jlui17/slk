package ui

import (
	"fmt"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// pageMarkUnread is U on the message the page names: the
// MarkUnreadMsg markUnreadOfSelected sends for that message selected in
// its pane, into the same reducer, so Slack gets the same call and slk
// moves its unread line, its sidebar and the page as for the key. Held to
// the key by TestPageMarkUnreadMatchesTheUKey.
func (a *App) pageMarkUnread(act gui.Action) (tea.Cmd, pageOutcome) {
	if _, ok := a.pageMessage(act.Target); !ok {
		return nil, refused("Pick a message to mark unread from.")
	}
	if strings.HasPrefix(act.MessageTS, "local:") { // a placeholder (NextLocalTS)
		return nil, refused("This message is still being sent. Mark unread once it has been sent.")
	}
	m, ok := a.markUnreadFrom(act.Target)
	if !ok {
		return nil, refused("slk marks a thread unread from a reply, not from its first message.")
	}
	return func() tea.Msg { return m }, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: markUnreadKey(m.ChannelID, m.ThreadTS, m.BoundaryTS)}
}

// markUnreadFrom is markUnreadOfSelected's message for t's message: the
// read watermark goes to the message before it in its pane, the focused
// messages pane's for a conversation, the thread panel's replies for a
// thread. A thread's first message is in no reply list, so it has none.
func (a *App) markUnreadFrom(t gui.Target) (MarkUnreadMsg, bool) {
	at := func(m core.MessageItem) bool { return m.TS == t.MessageTS }
	if t.ThreadTS == "" {
		msgs := a.messagepane.Messages()
		i := slices.IndexFunc(msgs, at)
		if i < 0 {
			return MarkUnreadMsg{}, false
		}
		boundary := "0"
		if i > 0 {
			boundary = msgs[i-1].TS
		}
		return MarkUnreadMsg{TeamID: a.activeTeamID, ChannelID: t.ChannelID, BoundaryTS: boundary, UnreadCount: len(msgs) - i}, true
	}
	replies := a.threadPanel.Replies()
	i := slices.IndexFunc(replies, at)
	if i < 0 {
		return MarkUnreadMsg{}, false
	}
	boundary := t.ThreadTS
	if i > 0 {
		boundary = replies[i-1].TS
	}
	return MarkUnreadMsg{TeamID: a.activeTeamID, ChannelID: t.ChannelID, ThreadTS: t.ThreadTS, BoundaryTS: boundary}, true
}

// markUnreadKey is what a mark unread's outcome awaits: the
// MessageMarkedUnreadMsg with these fields.
func markUnreadKey(channelID, threadTS, boundaryTS string) string {
	return fmt.Sprintf("unread %s %s %s", channelID, threadTS, boundaryTS)
}

// settleMarkUnread ends a mark unread's outcome from Slack's answer.
func (p *threadPage) settleMarkUnread(msg tea.Msg) {
	m, ok := msg.(MessageMarkedUnreadMsg)
	if !ok {
		return
	}
	failed := ""
	if m.Err != nil {
		failed = fmt.Sprintf("Slack did not mark it unread (%s).", slackSaid(m.Err))
	}
	p.settleOutcome(markUnreadKey(m.ChannelID, m.ThreadTS, m.BoundaryTS), failed)
}
