package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// Thread groups in the pinned sidebar (docs/fork.md, "Thread groups"):
// the reader's named sets of pinned threads. slk draws each group's
// members in the list as one block under a header, at the place slk's
// order gives its first member; a row on a shelf names its group on its
// top line. Whether a group is folded is the page's own (pinned.js).

// The actions on thread groups. set-thread-group and new-thread-group
// name a pinned thread in their Target; edit-thread-group and
// ungroup-threads name only the workspace, and the group in their own
// fields.
const (
	ActionSetThreadGroup  = "set-thread-group"
	ActionNewThreadGroup  = "new-thread-group"
	ActionEditThreadGroup = "edit-thread-group"
	ActionUngroupThreads  = "ungroup-threads"
)

// PinnedGroupMenu is the row menu's item that opens the group menu.
const PinnedGroupMenu = "group"

// SetThreadGroup is set-thread-group's own field: the group the thread
// goes in, 0 for out of its group.
type SetThreadGroup struct {
	Group int64 `json:"group"`
}

// NewThreadGroup is new-thread-group's own field: the name the reader
// typed, as typed.
type NewThreadGroup struct {
	Name string `json:"name"`
}

// EditThreadGroup is edit-thread-group's own fields: the group, and its
// new name or icon; one left out stays as it is.
type EditThreadGroup struct {
	Group int64   `json:"group"`
	Name  *string `json:"name"`
	Icon  *string `json:"icon"`
}

// UngroupThreads is ungroup-threads' own field: the group.
type UngroupThreads struct {
	Group int64 `json:"group"`
}

// pinnedGroupMembers is how many pinned threads each group holds, on
// the list and on the shelves.
func pinnedGroupMembers(v PinnedSidebar) map[int64]int {
	n := map[int64]int{}
	parts := [][]PinnedRow{v.Top, v.ListWorking, v.QuietBelow}
	for _, s := range v.Shelves {
		parts = append(parts, s.Rows)
	}
	for _, rows := range parts {
		for _, r := range rows {
			n[r.ThreadGroup.ID]++
		}
	}
	return n
}

// pinnedListHTML is rows of the list, each group's members (which slk
// put together) in one block under its header; members is how many
// threads each group holds in all.
func pinnedListHTML(rows []PinnedRow, open string, members map[int64]int) string {
	var b strings.Builder
	for len(rows) > 0 {
		g := rows[0].ThreadGroup
		n := 1
		for g.ID != 0 && n < len(rows) && rows[n].ThreadGroup.ID == g.ID {
			n++
		}
		if g.ID == 0 {
			b.WriteString(pinnedRowHTML(rows[0], open, false))
		} else {
			b.WriteString(pinnedGroupHTML(g, rows[:n], open, members[g.ID]))
		}
		rows = rows[n:]
	}
	return b.String()
}

// pinnedGroupRanks is how loud a rank is, loudest last.
var pinnedGroupRanks = map[string]int{"shelf": 1, "quiet": 2, "news": 3, "needs": 4}

// pinnedGroupMenuIcons is the icon of each item of a group's menu, as a
// thread's menu has one for each of its items. Each is its item's own:
// Rename's pencil is not New thread's pen on a sheet, and Ungroup's two
// boxes apart are not "Add to group"'s one box.
var pinnedGroupMenuIcons = map[string]string{
	"rename":        "pencil",
	"icon":          "face",
	PinnedOrderMenu: "order",
	"ungroup":       "ungroup",
}

// pinnedGroupHTML is one group's block: its header (chevron, icon,
// name, the count of its rows here, and the word of its loudest member,
// which shows while it is folded), the header's menu items and the
// Ungroup question, which counts all its threads (members), then its
// rows. Of members equally loud the header speaks for the first that
// needs him, as slk orders those, and else for the one with the newest
// activity, which the place he gave a row by hand does not change.
func pinnedGroupHTML(g pinned.ThreadGroup, rows []PinnedRow, open string, members int) string {
	var b strings.Builder
	loud := rows[0]
	for _, r := range rows[1:] {
		rank, top := pinnedGroupRanks[r.Rank], pinnedGroupRanks[loud.Rank]
		if rank > top || rank == top && r.Rank != "needs" && r.ActivityAt.After(loud.ActivityAt) {
			loud = r
		}
	}
	threads := "threads"
	if members == 1 {
		threads = "thread"
	}
	fmt.Fprintf(&b, `<section class="pn-group" data-group="%d"><div class="pn-ghead pn-stop" role="button" data-key="group:%d" data-group="%d" data-rank="%s" aria-expanded="true" title="%s">`,
		g.ID, g.ID, g.ID, esc(loud.Rank), esc(g.Name))
	b.WriteString(pinnedIcon("chevron", "chev") + pinnedGroupMark(g))
	fmt.Fprintf(&b, `<span class="pn-count">%d</span>%s`, len(rows), pinnedWordHTML(loud.Word))
	b.WriteString(`<button type="button" class="pn-more" tabindex="-1" aria-label="More for this group" title="Rename, icon, ungroup">` + pinnedIcon("more", "") + `</button>`)
	b.WriteString(`<span class="pn-rowmenu" hidden>`)
	items := [][2]string{{"rename", "Rename…"}, {"icon", "Icon…"}}
	if !g.PlaceAt.IsZero() {
		items = append(items, [2]string{PinnedOrderMenu, PinnedOrderMenuLabel}) // pinnedplace.go
	}
	for _, it := range append(items, [2]string{"ungroup", "Ungroup…"}) {
		fmt.Fprintf(&b, `<span class="pn-ri" role="menuitem" data-action="%s">%s<span class="nm">%s</span></span>`, it[0], pinnedIcon(pinnedGroupMenuIcons[it[0]], ""), it[1])
	}
	fmt.Fprintf(&b, `</span><span class="pn-gask" hidden>Ungroup <bdi>%s</bdi>? Its %d %s stay pinned.</span></div><div class="pn-grows">`, esc(g.Name), members, threads)
	for _, r := range rows {
		b.WriteString(pinnedRowHTML(r, open, false))
	}
	b.WriteString(`</div></section>`)
	return b.String()
}

// pinnedGroupMark is a group's icon and name, the name isolated so a
// right-to-left name keeps its place.
func pinnedGroupMark(g pinned.ThreadGroup) string {
	icon := ""
	if g.Icon != "" {
		icon = `<span class="gi">` + esc(g.Icon) + `</span>`
	}
	return icon + `<span class="nm"><bdi>` + esc(g.Name) + `</bdi></span>`
}

// pinnedGroupsHTML is every group of the workspace that holds a pinned
// thread, for the group menu (pinned.js), which lists them.
func pinnedGroupsHTML(gs []pinned.ThreadGroup) string {
	var b strings.Builder
	b.WriteString(`<div class="pn-groups" hidden>`)
	for _, g := range gs {
		fmt.Fprintf(&b, `<span class="pn-gi" role="menuitem" data-group="%d" data-name="%s" data-icon="%s">%s</span>`, g.ID, esc(g.Name), esc(g.Icon), pinnedGroupMark(g))
	}
	b.WriteString(`</div>`)
	return b.String()
}
