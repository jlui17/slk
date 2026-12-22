package gui

// The actions that give a row of the sidebar a place by hand (docs/fork.md,
// "Thread groups"). The page never sends a time: it names the two rows the
// drop landed between, as the sidebar drew them, and slk refuses a drop
// whose two rows are no longer neighbours.
const (
	// ActionPlaceThread names a pinned thread in its Target.
	ActionPlaceThread = "place-thread"
	// ActionPlaceThreadGroup names only the workspace, and the group in
	// its own fields.
	ActionPlaceThreadGroup = "place-thread-group"
)

// PinnedGroupKey is how the page names a group's block among the list's
// rows, where a thread's row is named by PinnedKey.
const PinnedGroupKey = "group:"

// PinnedOrderMenu is the menu item of a row, or of a group, that holds a
// place given by hand: it gives the place up (Auto), so the row sorts by
// its newest activity again.
const (
	PinnedOrderMenu      = "order-auto"
	PinnedOrderMenuLabel = "Put back in activity order"
)

// PlaceThread is place-thread's own fields: the group the thread is
// dropped in (0 for none) and the rows over and under the drop, each a
// PinnedKey, or a PinnedGroupKey and the group's id for a group's block;
// "" where the drop has no row on that side. A group with neither is a
// drop on the group's header: the top of its rows. Auto alone gives up
// the place the thread holds and leaves it in its group.
type PlaceThread struct {
	Group int64  `json:"group"`
	Above string `json:"above"`
	Below string `json:"below"`
	Auto  bool   `json:"auto"`
}

// PlaceThreadGroup is place-thread-group's own fields: the group, and
// the rows over and under the drop as in PlaceThread, or Auto to give up
// the group's place.
type PlaceThreadGroup struct {
	Group int64  `json:"group"`
	Above string `json:"above"`
	Below string `json:"below"`
	Auto  bool   `json:"auto"`
}
