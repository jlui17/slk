package activityview

import (
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// PageRow is one item of the feed in the words renderCard heads its card
// with, for slk's web page (internal/ui/threadpage_activityview_fork.go).
type PageRow struct {
	Item core.ActivityItem
	// Author is who the card is headed by, as renderCard resolves it;
	// AuthorID is that person's user ID, "" when Author is a direct
	// message's name.
	Author, AuthorID string
	// Context is what happened and where, renderCard's contextLabel
	// without its styles: "Mention in #general", "Reacted in DM".
	Context string
	// Text is the hydrated message's text, "" until it arrives; Yours
	// says the reader wrote the latest message of a direct message, which
	// the card leads with "You: ".
	Text  string
	Yours bool
}

// PageRows is every item of the feed, in the view's order, as its cards
// head them.
func (m *Model) PageRows() []PageRow {
	rows := make([]PageRow, len(m.items))
	for i, it := range m.items {
		body := m.bodies[core.ActivityMsgKey(it.ChannelID, it.TS)]
		row := PageRow{Item: it, AuthorID: it.AuthorID, Context: m.contextWords(it), Text: body.Text}
		if row.AuthorID == "" {
			row.AuthorID = body.UserID
		}
		row.Author = m.resolveUser(row.AuthorID)
		if isDMItem(it.Type) {
			if name := m.channelNames[it.ChannelID]; name != "" {
				row.Author, row.AuthorID = name, ""
			}
			row.Yours = body.Text != "" && m.selfUserID != "" && body.UserID == m.selfUserID
		}
		rows[i] = row
	}
	return rows
}

// contextWords is contextLabel's words, unstyled.
func (m *Model) contextWords(it core.ActivityItem) string {
	verb := contextVerb(it.Type)
	if verb == "" {
		verb = fallbackVerb(it.Type)
	}
	if isDMItem(it.Type) {
		return verb
	}
	ch := m.resolveChannel(it.ChannelID)
	if ch == "" {
		return verb
	}
	switch chType := m.channelTypes[it.ChannelID]; chType {
	case "dm":
		return verb + " in DM"
	case "private", "group_dm":
		return verb + " in " + messages.ChannelGlyph(chType) + " " + ch
	default:
		return verb + " in #" + ch
	}
}

// SelectByKey moves the selection to the item keyed key, as a click on
// it does, and reports whether the feed has it.
func (m *Model) SelectByKey(key string) bool {
	for i, it := range m.items {
		if it.Key == key {
			if m.selected != i {
				m.selected = i
				m.dirty()
			}
			return true
		}
	}
	return false
}
