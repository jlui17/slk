package channelfinder

import (
	"slices"

	"github.com/gammons/slk/internal/core"
)

// RankForwarding is the finder's list once query is typed into it as F
// opens it for a forward (OpenForForwarding): only the conversations the
// user is in, no view rows, and no direct message Slack takes nothing in.
// It changes nothing in m, so any number of goroutines may rank one copy
// at once, as Rank.
func (m Model) RankForwarding(query string) []core.ChannelFinderItem {
	c := Model{items: slices.Clone(m.items), deactivated: m.deactivated, unsendable: m.unsendable, unread: m.unread, forwarding: true}
	c.query = query
	c.filter()
	return c.FilteredItems()
}

// ForwardDestination is the conversation id as the finder holds it, when
// a forward may go there: the finder lists it for a forward with nothing
// typed. A deactivated user's direct message, which a forward never
// offers, is not one.
func (m *Model) ForwardDestination(id string) (core.ChannelFinderItem, bool) {
	c := Model{items: m.items, deactivated: m.deactivated, unsendable: m.unsendable, forwarding: true}
	c.filter()
	for _, idx := range c.filtered {
		if c.items[idx].ID == id {
			return c.items[idx], true
		}
	}
	return core.ChannelFinderItem{}, false
}
