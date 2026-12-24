package ui

import (
	"fmt"
	"reflect"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/emoji"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageReact is a click on a reaction in slk (toggleReactionOnMessageItem)
// for a reaction the page asked for: the reader's reaction with the
// emoji goes on the message when they have none, and comes off when
// they have one. slk shows the change at once and takes it back when
// Slack refuses it, and the page shows both as it shows the thread. A
// name slk knows no emoji by is refused first, so it never reaches the
// message or the emoji history: the page offers only emoji slk knows
// (emoji.Known) and the reactions already on the message, which may be
// another workspace's custom emoji in a shared channel.
func (a *App) pageReact(act gui.Action) (tea.Cmd, pageOutcome) {
	name := act.Args.(*gui.React).Emoji
	msg, ok := a.pageMessage(act.Target)
	switch {
	case !ok:
		return nil, refused("Pick a message to react to.")
	case strings.HasPrefix(msg.TS, "local:"): // a placeholder (NextLocalTS)
		return nil, refused("This message is still being sent. React once it has been sent.")
	case msg.Ephemeral: // the terminal's ephemeralGuard
		return nil, refused("Only you can see this message, so it takes no reactions.")
	case name == "":
		return nil, refused("Pick an emoji to react with.")
	case !emoji.Known(name, a.emojiCustoms) && !slices.ContainsFunc(msg.Reactions, func(r messages.ReactionItem) bool { return r.Emoji == name }):
		return nil, refused(fmt.Sprintf("slk knows no emoji named :%s:, so nothing was sent.", name))
	}
	remove := slices.ContainsFunc(msg.Reactions, func(r messages.ReactionItem) bool { return r.Emoji == name && r.HasReacted })
	cmd := a.toggleReactionOnMessageItem(act.ChannelID, msg, name)
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: reactionKey(act.ChannelID, msg.TS, name, remove)}
}

// reactionKey is what a reaction's outcome awaits: the ReactionSentMsg
// with these fields.
func reactionKey(channelID, ts, emoji string, remove bool) string {
	return fmt.Sprintf("reaction %s %s %s %t", channelID, ts, emoji, remove)
}

// settleReact ends a reaction's outcome from Slack's answer to it.
func (p *threadPage) settleReact(msg tea.Msg) {
	m, ok := msg.(ReactionSentMsg)
	if !ok {
		return
	}
	failed := ""
	switch {
	case m.Err != nil && m.Remove:
		failed = fmt.Sprintf("Slack did not take the reaction off (%s).", slackSaid(m.Err))
	case m.Err != nil:
		failed = fmt.Sprintf("Slack did not take the reaction (%s).", slackSaid(m.Err))
	}
	p.settleOutcome(reactionKey(m.ChannelID, m.MessageTS, m.Emoji, m.Remove), failed)
}

// pageEmojiList has the emoji part feed the picker's list: the page asks
// each time its picker opens, so the user's emoji history is read again
// then, as the terminal's picker reads it each time it opens.
func (a *App) pageEmojiList(gui.Action) (tea.Cmd, pageOutcome) {
	if e := partOf[*emojiPart](&a.threadPage); e != nil {
		e.asked++
	}
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// emojiFed is what the emoji part last fed.
type emojiFed struct {
	asked   uint64  // the page's emoji-list actions
	customs uintptr // the workspace's custom emoji map: slk publishes a new one for every change
}

// emojiPart feeds the list the page's emoji picker searches, once a
// page has asked for it: nothing is read or sent before a picker first
// opens.
type emojiPart struct {
	asked uint64 // the pages' emoji-list actions
	fed   emojiFed
}

// forget keeps asked: a second page joining must not stop the feed of a
// picker the first one opened. A page that joins an emptied store after
// one asked is fed the list at once.
func (e *emojiPart) forget() { e.fed = emojiFed{} }

func (e *emojiPart) feed(a *App) {
	if e.asked == 0 {
		return
	}
	fed := emojiFed{asked: e.asked, customs: reflect.ValueOf(a.emojiCustoms).Pointer()}
	if fed == e.fed {
		return
	}
	e.fed = fed
	entries := a.reactions.LoadFrecent(frecentEmojiLimit)
	used := make([]string, len(entries))
	for i, en := range entries {
		used[i] = en.Name
	}
	a.threadPage.store.SetEmoji(gui.EmojiList{Customs: a.emojiCustoms, Used: used})
}
