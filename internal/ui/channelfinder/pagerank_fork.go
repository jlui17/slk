package channelfinder

import (
	"slices"

	"github.com/gammons/slk/internal/core"
)

// PageCopy is the finder as it stands, for the thread page's Jump to rank
// with on another goroutine: its rows are copied, so nothing the App
// changes afterwards reaches the copy, and unread is the set the
// terminal's Ctrl+T hands the finder as it opens (SetUnread). The maps
// it keeps (unread, deactivated, unsendable) are ones the App publishes
// whole and never writes again.
func (m *Model) PageCopy(unread map[string]bool) Model {
	return Model{items: slices.Clone(m.items), deactivated: m.deactivated, unsendable: m.unsendable, unread: unread}
}

// Rank is the finder's list, in its order, once query is typed into it
// as Ctrl+T opens it: with remote, after the remote search for query
// answered browseable (SetBrowseable); without, over the non-joined rows
// the finder already holds, as the terminal shows them until that answer
// comes. It changes nothing in m, so any number of goroutines may rank
// one copy at once.
func (m Model) Rank(query string, browseable []core.ChannelFinderItem, remote bool) []core.ChannelFinderItem {
	c := Model{items: slices.Clone(m.items), deactivated: m.deactivated, unsendable: m.unsendable, unread: m.unread}
	if remote {
		c.SetBrowseable(browseable)
	}
	c.query = query
	c.filter()
	return c.FilteredItems()
}

// IsDeactivated reports whether item is a DM the finder offers only to a
// search, marked as a deactivated user's.
func (m Model) IsDeactivated(item core.ChannelFinderItem) bool { return m.isDeactivated(item) }

// Unread reports whether id leads the list typed nothing into, in its
// unread group.
func (m Model) Unread(id string) bool { return m.unread[id] }
