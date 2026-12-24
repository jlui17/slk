package messages

import (
	"slices"
	"strings"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// oldestNonEphemeralTS is the ts of the oldest message of msgs that is
// not an ephemeral, "" when there is none. History paging anchors there:
// an ephemeral can be older than every loaded message, and anchoring on
// it would skip the history between the two.
func oldestNonEphemeralTS(msgs []MessageItem) string {
	for _, m := range msgs {
		if !m.Ephemeral {
			return m.TS
		}
	}
	return ""
}

// prependOlder puts older, a page of history older than the oldest
// message that is not an ephemeral, in front of the messages, with the
// ephemerals ahead of that message laid among older by ts. The
// selection stays on its message.
func (m *Model) prependOlder(older []MessageItem) {
	older = WithKnownNames(m.userNames, older) // knownnames_fork.go
	lead := slices.IndexFunc(m.messages, func(msg MessageItem) bool { return !msg.Ephemeral })
	if lead < 0 {
		lead = len(m.messages)
	}
	selectedTS := ""
	if m.selected >= 0 && m.selected < lead {
		selectedTS = m.messages[m.selected].TS
	}
	m.messages = append(older, m.messages...)
	slices.SortStableFunc(m.messages[:len(older)+lead], func(a, b MessageItem) int { return strings.Compare(a.TS, b.TS) })
	m.selected += len(older)
	if selectedTS != "" {
		m.selected = slices.IndexFunc(m.messages, func(msg MessageItem) bool { return msg.TS == selectedTS })
	}
}

// ReplaceEphemeral puts msg, an ephemeral its app replaced, in place of
// the message with its ts, whole, as the next reload lays it in: Slack
// marks no ephemeral edited. It reports whether the message was there.
func (m *Model) ReplaceEphemeral(msg MessageItem) bool {
	i := slices.IndexFunc(m.messages, func(old MessageItem) bool { return old.TS == msg.TS })
	if i < 0 {
		return false
	}
	m.messages[i] = msg
	m.cache = nil
	m.content++
	m.dirty()
	return true
}

// blockButtons is the Block Kit buttons of bs in the order drawn, each
// with what its row is about (Card): the section just above the row. A
// container is a card of its own. Inside one, a row with no section
// above it is about the container, by its title, and no section from
// outside reaches in; a section before a container is not the card of
// a row after it.
//
// open says whether the container that is the fold'th of blocks.Folds
// is open: the buttons inside a shut one are left out. A nil open leaves
// none out.
func blockButtons(bs []blockkit.Block, open func(fold int) bool) []ButtonAction {
	var out []ButtonAction
	fold := 0
	var walk func(bs []blockkit.Block, title string)
	walk = func(bs []blockkit.Block, title string) {
		card := title
		for _, b := range bs {
			switch v := b.(type) {
			case blockkit.SectionBlock:
				card = v.Text
			case blockkit.ActionsBlock:
				for i := range v.Elements {
					if v.Elements[i].Kind == "button" {
						out = append(out, ButtonAction{Block: &v.Elements[i], BlockID: v.BlockID, Card: card})
					}
				}
				card = title
			case blockkit.ContainerBlock:
				shut := false
				if v.Collapsible {
					shut = open != nil && !open(fold)
					fold++
				}
				if shut {
					fold += len(blocks.Folds(v.Children))
				} else {
					inner := blockkit.RichTextToDrawnMrkdwn(v.RichTitle)
					if inner == "" {
						inner = v.Title
					}
					walk(v.Children, inner)
				}
				card = title
			}
		}
	}
	walk(bs, "")
	return out
}
