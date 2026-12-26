package gui

import (
	"cmp"
	"fmt"
	"strings"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// The pinned threads' sidebar (docs/fork.md, "Pinned threads"): the
// threads the user pinned in the active workspace, in the order and with
// the words internal/pinned gives them. The page draws it in the t3 look
// only. slk decides every order, word and time; pinned.js draws them and
// sends the actions below.

// The actions on a pinned thread. Each names the thread in its Target
// (team, channel, thread; no message), and slk refuses one for a thread
// that is not pinned in the active workspace, except undo-thread-move,
// whose thread may have just been unpinned. The page never sends a time.
const (
	ActionUnpinThread      = "unpin-thread"
	ActionSettleThread     = "settle-thread"
	ActionUnsettleThread   = "unsettle-thread"
	ActionSnoozeThread     = "snooze-thread"
	ActionWakeThread       = "wake-thread"
	ActionOpenPinnedThread = "open-pinned-thread"
	ActionUndoThreadMove   = "undo-thread-move"
)

// SnoozeThread is snooze-thread's own field: the snooze menu's item.
type SnoozeThread struct {
	Until pinned.SnoozeChoice `json:"until"`
}

// UndoThreadMove is undo-thread-move's own field: the ID of the notice
// whose Undo was pressed.
type UndoThreadMove struct {
	Move int `json:"move"`
}

// PinnedSidebar is the pinned part: everything the sidebar draws, each
// word and order already decided. The zero PinnedSidebar draws nothing.
type PinnedSidebar struct {
	TeamID    string
	Workspace string // the workspace's name
	// Offline is the status line: "", "Reconnecting. Rows show what slk
	// knew at 10:03 AM.", or a failed read of the pins.
	Offline string
	// Top is the rows that need the user, then the list. With
	// ListWorking (the pick "quiet threads below Working"), the Working
	// rows follow in the list under their label, then QuietBelow under
	// "Quiet", and Shelves holds no Working shelf.
	Top, QuietBelow []PinnedRow
	ListWorking     []PinnedRow
	Shelves         []PinnedShelf // Working, Snoozed, Settled; empty ones left out
	Empty           string        // PinnedFirstTime, PinnedAllParked or ""
	SlackCount      int           // the Slack row's grey count
	Sessions        PinnedSessions
	Notice          *PinnedNotice
	Titles          PinnedTitles
	Open            string // the open thread's PinnedKey, "" when none is open
	// Snooze is the snooze menu's items at the minute this was drawn.
	Snooze []pinned.SnoozeItem
	// ThreadGroups is every thread group that holds a row, by name, for
	// the group menu (pinnedgroups.go).
	ThreadGroups []pinned.ThreadGroup
	// Unpinned is the threads listed without a pin, above "Pinned"
	// (unpinned.go); Open names one of them as it names a pinned row.
	Unpinned []UnpinnedRow
}

// PinnedSessions is the sessions line at the sidebar's foot and the
// list it opens (spec 7.5): Line is "1 session", "3 sessions" or "1
// stopped session" ("" draws no line), Word the word of the session that
// needs him most, and Rows each session, the one that needs him most
// first.
type PinnedSessions struct {
	Line string
	Word pinned.Word
	Rows []PinnedSessionRow
}

// PinnedSessionRow is one session in the sessions list: its thread, the
// thread's title, its word, its folder and "started 3 h ago" ("" when
// slk does not know).
type PinnedSessionRow struct {
	Key                    pinned.Key
	Title, Folder, Started string
	Word                   pinned.Word
}

// The two texts a list with no row shows.
const (
	PinnedFirstTime = "first"  // nothing is pinned
	PinnedAllParked = "parked" // every pinned thread is on a shelf
)

// PinnedTitles is the browser tab's title in each of the page's views
// (pinned.TabTitle with that view's name): the page knows which view it
// shows, and slk does not.
type PinnedTitles struct {
	Thread, Slack, Pick string
}

// PinnedShelf is one folded shelf at the sidebar's foot.
type PinnedShelf struct {
	Group      pinned.Group // Working, Snoozed or Settled
	Name       string
	Rows       []PinnedRow
	NewReplies int // settled rows with unread replies: "N with new replies"
}

// PinnedRow is one row of the sidebar.
type PinnedRow struct {
	Key          pinned.Key
	Glyph        string // "hash", "lock", "person"
	Where, Title string
	Root         string // the root's line, the row's tooltip; "" when Title is it
	Word         pinned.Word
	Third        pinned.ThirdLine
	// Rank is how loud the row is: "needs", "news", "quiet" or
	// "shelf"; Halted adds the amber edge and bar.
	Rank   string
	Halted bool
	// ActivityAt is the thread's newest activity (pinned.ActivityAt): a
	// folded group's header shows the word of its newest member, wherever
	// he put its rows (pinnedGroupHTML).
	ActivityAt time.Time
	Menu       []PinnedMenuItem // the "…" menu's items that apply
	// ThreadGroup is the group the row is in, the zero ThreadGroup for
	// none: the list draws a group's rows under its header, a shelf names
	// it on the row.
	ThreadGroup pinned.ThreadGroup
	// Retitling says slk is asking the model for the thread's title
	// because the reader chose Auto rename: the row is busy and its slot
	// says "Naming…" beside an arc that turns, in its state's place,
	// until the title or the failure lands.
	Retitling bool
}

// PinnedMenuItem is one item of a row's "…" menu: the action it sends
// ("snooze" opens the snooze menu instead) and its words.
type PinnedMenuItem struct {
	Action, Label string
}

// PinnedSnoozeMenu is the row menu's item that opens the snooze menu.
const PinnedSnoozeMenu = "snooze"

// PinnedNotice confirms a move the user made: what happened, the
// thread's title, the row it rings, and whether Undo takes it back. ID
// is what undo-thread-move names.
type PinnedNotice struct {
	ID          int
	What, Title string
	// Group is the name of the ThreadGroup the move is about, "" for
	// none: it follows What on its line, and where the line is too narrow
	// for both the name is cut, never What.
	Group string
	Ring  string // the PinnedKey of the row to ring
	// RingGroup is the ThreadGroup the notice is about, when it is about
	// a whole group (he placed it): the page rings the group's block, and
	// Ring is its first row, where the keyboard goes.
	RingGroup int64
	Undo      bool
	// Tail ends the title's line, and a long title never pushes it out:
	// that the row or group now keeps the place he gave it by hand, or
	// that it still needs him (pinned.PlaceStaysTail and the tails beside
	// it).
	Tail string
}

// PinnedKey is k as the page names a pinned thread: its conversation
// and root, "C1/1700000000.000100", as a thread's data-thread reads.
// The list is one workspace's, so the team is left out.
func PinnedKey(k pinned.Key) string { return k.Channel + "/" + k.Thread }

const partPinned = "pinned"

// SetPinned renders v into the pinned part and keeps it when it differs
// from the one held. It reads v only during the call.
func (s *Store) SetPinned(v PinnedSidebar) {
	emptied := s.since()
	s.keepJumpPins(v)
	s.keep(emptied, s.render(partPinned, "the pinned threads", func() (string, map[string]imageRef) { return renderPinned(v), nil }))
}

// pinnedSettledFirst is how many settled rows show before "Show N more",
// and pinnedSettledMore how many each press adds.
const (
	pinnedSettledFirst = 10
	pinnedSettledMore  = 25
)

// The shapes beside the words and the glyphs beside the places, in a
// 16px box.
var pinnedShapes = map[string]string{
	"hash":                          `<path d="M6.5 2.5 5 13.5M11 2.5 9.5 13.5M2.5 6h11M2 10h11"/>`,
	"lock":                          `<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>`,
	"person":                        `<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.6-2.5 2.6-3.8 5-3.8s4.4 1.3 5 3.8"/>`,
	"pen":                           `<path d="M8.5 3h-4A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13h7a1.5 1.5 0 0 0 1.5-1.5v-4"/><path d="M11.8 2.6a1.3 1.3 0 0 1 1.8 1.8L8.5 9.5 6 10l.5-2.5z"/>`,
	"search":                        `<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>`,
	"slack":                         `<path d="M2.5 4A1.5 1.5 0 0 1 4 2.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7l-3 2.5V11A1.5 1.5 0 0 1 2.5 9.5z"/>`,
	"chevron":                       `<path d="m6 3.5 4.5 4.5L6 12.5"/>`,
	"group":                         `<rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M2.5 6.5h11"/>`,
	"order":                         `<path d="M2.5 4.5h7M2.5 8h5M2.5 11.5h3M12 3.5v9M9.8 10.3l2.2 2.2 2.2-2.2"/>`,
	"face":                          `<circle cx="8" cy="8" r="5.5"/><path d="M5.8 9.4c.5.9 1.3 1.3 2.2 1.3s1.7-.4 2.2-1.3M6.3 6.5v.1M9.7 6.5v.1"/>`,
	"pencil":                        `<path d="M11.2 2.6a1.5 1.5 0 0 1 2.2 2.2L5.5 12.7l-3 .8.8-3z"/><path d="m9.8 4 2.2 2.2"/>`,
	"ungroup":                       `<rect x="2.5" y="2.5" width="5" height="5" rx="1"/><rect x="8.5" y="8.5" width="5" height="5" rx="1"/><path d="M10.5 2.5h3v3M5.5 13.5h-3v-3"/>`,
	"shut":                          `<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6 2.5v11M10 6.5 8.5 8l1.5 1.5"/>`,
	"close":                         `<path d="m4 4 8 8M12 4l-8 8"/>`,
	"more":                          `<circle cx="3.5" cy="8" r="1" class="fill"/><circle cx="8" cy="8" r="1" class="fill"/><circle cx="12.5" cy="8" r="1" class="fill"/>`,
	"offline":                       `<path d="M2.5 6.5a8 8 0 0 1 11 0M4.7 9a5 5 0 0 1 6.6 0M8 12v.1M2.5 2.5l11 11"/>`,
	"wake":                          `<circle cx="8" cy="9" r="4.5"/><path d="M8 6.6V9l1.6 1.1M3 3.9 5 2.4M13 3.9 11 2.4"/>`,
	"unpin":                         `<path d="M9.6 2.4 13.6 6.4 11.2 7.3 9 10.6 5.4 7 8.7 4.8z"/><path d="M7.2 8.8 3 13M2.5 2.5l11 11"/>`,
	"claude":                        `<path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4"/>`,
	string(pinned.ShapeTriangle):    `<path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/>`,
	string(pinned.ShapePause):       `<path d="M6 4v8M10 4v8"/>`,
	string(pinned.ShapeAt):          `<circle cx="8" cy="8" r="2.4"/><path d="M10.4 5.6v3.3a1.5 1.5 0 0 0 3 0V8A5.5 5.5 0 1 0 11 12.6"/>`,
	string(pinned.ShapeDot):         `<circle cx="8" cy="8" r="3.2" class="fill"/>`,
	string(pinned.ShapeCheck):       `<path d="m3.5 8.5 3 3 6-7"/>`,
	string(pinned.ShapeAlarm):       `<circle cx="8" cy="9" r="4.5"/><path d="M8 6.6V9l1.6 1.1M3 3.9 5 2.4M13 3.9 11 2.4"/>`,
	string(pinned.ShapeArc):         `<path d="M8 2.5A5.5 5.5 0 1 0 13.5 8"/>`,
	string(pinned.ShapeRing):        `<circle cx="8" cy="8" r="4.6"/>`,
	string(pinned.ShapeSquare):      `<rect x="4" y="4" width="8" height="8" rx="1.5"/>`,
	string(pinned.ShapeDottedRing):  `<circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/>`,
	string(pinned.ShapeCheckCircle): `<circle cx="8" cy="8" r="5.5"/><path d="m5.6 8.2 1.7 1.7 3.2-3.5"/>`,
	string(pinned.ShapePin):         `<path d="M9.6 2.4 13.6 6.4 11.2 7.3 9 10.6 5.4 7 8.7 4.8z"/><path d="M7.2 8.8 3 13"/>`,
}

// pinnedIcon is shape's svg, with class cls beside the page's "i".
func pinnedIcon(shape, cls string) string {
	if cls != "" {
		cls = " " + cls
	}
	return `<svg class="i` + cls + `" viewBox="0 0 16 16" aria-hidden="true">` + pinnedShapes[shape] + `</svg>`
}

// renderPinned is the pinned part's HTML: the mark, the name and the workspace, the three nav
// rows, the "Pinned" label, the offline line, the list, and the foot
// (the shelves, the sessions line's slot), then the notice, which
// pinned.js shows as a toast in the window's corner, and the snooze
// menu's items, which it draws in its menu. The root carries the tab's
// title for each view and the open thread's key.
func renderPinned(v PinnedSidebar) string {
	if v.TeamID == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="pn" data-team="%s" data-open="%s" data-title-thread="%s" data-title-slack="%s" data-title-pick="%s">`,
		esc(v.TeamID), esc(v.Open), esc(v.Titles.Thread), esc(v.Titles.Slack), esc(v.Titles.Pick))
	// The sidebar's own button closes it, as the rail's opens it
	// (resize.js): the mouse's way to close it at every width.
	b.WriteString(`<div class="pn-ws">` + t3slackMark + `<span class="pn-app">T3Slack</span><span class="pn-wsn">` + esc(v.Workspace) + `</span>` +
		`<button type="button" class="pn-shut" tabindex="-1" aria-label="Close the sidebar" title="Close the sidebar">` + pinnedIcon("shut", "") + `</button></div>`)
	b.WriteString(`<nav class="pn-navs">`)
	b.WriteString(`<div class="pn-nav pn-stop" role="button" data-nav="new">` + pinnedIcon("pen", "") + `<span class="nm">New thread</span><span class="r"><kbd>n</kbd></span></div>`)
	b.WriteString(`<div class="pn-nav pn-stop jump" role="button" data-nav="jump">` + pinnedIcon("search", "") + `<span class="nm">Jump to…</span><span class="r"><kbd>Ctrl+P</kbd></span></div>`)
	b.WriteString(`<div class="pn-nav pn-stop" role="button" data-nav="slack" title="Read and write in Slack without pinning">` + pinnedIcon("slack", "") + `<span class="nm">Slack</span><span class="r">`)
	if v.SlackCount > 0 {
		fmt.Fprintf(&b, `<span class="pn-count" title="%d new in the Inbox">%d</span>`, v.SlackCount, v.SlackCount)
	}
	b.WriteString(`</span></div></nav>`)
	b.WriteString(unpinnedHTML(v.Unpinned, v.Open)) // unpinned.go
	b.WriteString(`<div class="pn-lab">Pinned</div>`)
	if v.Offline != "" {
		b.WriteString(`<p class="pn-conn" role="status">` + pinnedIcon("offline", "") + `<span>` + esc(v.Offline) + `</span></p>`)
	}
	b.WriteString(`<div class="pn-list">`)
	switch v.Empty {
	case PinnedFirstTime:
		b.WriteString(`<div class="pn-first"><h4>Nothing pinned yet</h4><p>Press <kbd>n</kbd> for New thread, move to a thread in Slack and press <kbd>↵</kbd>. It is pinned here and opens.</p><p>A pinned thread moves to the top of this list when it needs you.</p></div>`)
	case PinnedAllParked:
		b.WriteString(`<p class="pn-none">Nothing in your list needs a look. Working, snoozed and settled threads are below.</p>`)
	}
	members := pinnedGroupMembers(v) // pinnedgroups.go
	b.WriteString(pinnedListHTML(v.Top, v.Open, members))
	if len(v.ListWorking) > 0 {
		b.WriteString(`<div class="pn-glab">Working</div>`)
		b.WriteString(pinnedListHTML(v.ListWorking, v.Open, members))
	}
	if len(v.QuietBelow) > 0 {
		b.WriteString(`<div class="pn-glab">Quiet</div>`)
		b.WriteString(pinnedListHTML(v.QuietBelow, v.Open, members))
	}
	b.WriteString(`</div><div class="pn-foot">`)
	for _, s := range v.Shelves {
		b.WriteString(pinnedShelfHTML(s, v.Open))
	}
	b.WriteString(`<div class="pn-sessions" data-slot="sessions">` + pinnedSessionsHTML(v.Sessions) + `</div>`)
	b.WriteString(`</div>`)
	if n := v.Notice; n != nil {
		ch, th, _ := strings.Cut(n.Ring, "/")
		what, title := esc(n.What), esc(n.Title)
		if n.Group != "" {
			what = `<span>` + what + ` </span><bdi class="gn">` + esc(n.Group) + `</bdi>`
		}
		if n.Tail != "" {
			title = `<span class="nm">` + title + `</span><span class="tail">` + esc(n.Tail) + `</span>`
		}
		group := ""
		if n.RingGroup != 0 {
			group = fmt.Sprintf(` data-ring-group="%d"`, n.RingGroup)
		}
		fmt.Fprintf(&b, `<div class="pn-notice" role="status" data-id="%d" data-ring="%s"%s data-channel="%s" data-thread="%s" hidden><span class="t"><b>%s</b><span class="tt">%s</span></span>`,
			n.ID, esc(n.Ring), group, esc(ch), esc(th), what, title)
		if n.Undo {
			b.WriteString(`<button type="button" class="pn-undo" tabindex="-1">Undo</button>`)
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`<div class="pn-snooze" hidden><div class="lab">Snooze until</div>`)
	for _, it := range v.Snooze {
		fmt.Fprintf(&b, `<div class="pn-si" role="menuitem" data-until="%s">%s<span class="nm">%s</span>`, esc(string(it.Choice)), pinnedIcon("wake", ""), esc(it.Label))
		if it.At != "" {
			b.WriteString(`<span class="r">` + esc(it.At) + `</span>`)
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`<p class="fn">A question for you or a mention wakes it sooner. Other replies do not.</p></div>`)
	b.WriteString(pinnedGroupsHTML(v.ThreadGroups))
	b.WriteString(`</div>`)
	return b.String()
}

// pinnedRowHTML is one row: where it is (and with tag, its group) and
// its word, its title, and, for a row that needs the user, its third
// line; then its own buttons, its "…" button and that menu's items,
// which pinned.js draws in its menu.
func pinnedRowHTML(r PinnedRow, open string, tag bool) string {
	var b strings.Builder
	key := PinnedKey(r.Key)
	attrs := ""
	if r.Halted {
		attrs += ` data-halted`
	}
	if key == open {
		attrs += ` aria-current="true"`
	}
	if r.ThreadGroup.ID != 0 {
		attrs += fmt.Sprintf(` data-group="%d"`, r.ThreadGroup.ID)
	}
	if r.Retitling {
		attrs += ` aria-busy="true"`
	}
	fmt.Fprintf(&b, `<div class="pn-row pn-stop" role="button" data-key="%s" data-channel="%s" data-thread="%s" data-rank="%s" data-kind="%s"%s title="%s">`,
		esc(key), esc(r.Key.Channel), esc(r.Key.Thread), esc(r.Rank), esc(string(r.Word.Kind)), attrs, esc(cmp.Or(r.Root, r.Title)))
	gtag := ""
	if tag && r.ThreadGroup.ID != 0 {
		gtag = `<span class="pn-gtag">` + pinnedGroupMark(r.ThreadGroup) + `</span>`
	}
	b.WriteString(`<span class="top">` + pinnedIcon(r.Glyph, "g") + `<span class="ch">` + esc(r.Where) + `</span>` + gtag + pinnedRowSlotHTML(r) + `</span>`)
	b.WriteString(`<span class="ttl">` + esc(r.Title) + `</span>`)
	// A halted session's "Continue" is stage 3's (the session panel), as
	// is the row menu's "Continue its session": stage 1 has no session.
	if t := r.Third; t.Text != "" || t.Chip.Text != "" {
		fmt.Fprintf(&b, `<span class="why" data-lines="%d">`, t.Lines)
		if t.Chip.Text != "" {
			b.WriteString(pinnedChipHTML(t.Chip) + " ")
		}
		if t.By != "" {
			b.WriteString(`<b class="by">` + esc(t.By) + `</b> `)
		}
		b.WriteString(esc(t.Text) + `</span>`)
	}
	if len(r.Menu) > 0 {
		b.WriteString(pinnedRowActsHTML(r.Menu, pinnedWakeTip(r.Word)))
		b.WriteString(`<button type="button" class="pn-more" tabindex="-1" aria-label="More for this thread" title="Snooze, settle, unpin">` + pinnedIcon("more", "") + `</button>`)
		b.WriteString(`<span class="pn-rowmenu" hidden>`)
		for _, it := range r.Menu {
			icon := map[string]string{PinnedSnoozeMenu: "wake", ActionWakeThread: "wake", ActionSettleThread: string(pinned.ShapeCheckCircle), ActionUnsettleThread: string(pinned.ShapeCheckCircle), PinnedGroupMenu: "group", PinnedOrderMenu: "order", ActionUnpinThread: "unpin"}[it.Action]
			if icon == "" {
				icon = pinnedTitleIcons[it.Action] // pinnedtitles.go
			}
			fmt.Fprintf(&b, `<span class="pn-ri" role="menuitem" data-action="%s">%s<span class="nm">%s</span></span>`, esc(it.Action), pinnedIcon(icon, ""), esc(it.Label))
		}
		b.WriteString(`</span>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// pinnedRowActIcons is the menu's items a row also offers as buttons of
// its own, with the menu's icons: Snooze… (or Wake), then Settle (or
// Un-settle). Unpin stays in the menu only: it is the move that loses
// something.
var pinnedRowActIcons = map[string]string{
	PinnedSnoozeMenu:     "wake",
	ActionWakeThread:     "wake",
	ActionSettleThread:   string(pinned.ShapeCheckCircle),
	ActionUnsettleThread: string(pinned.ShapeCheckCircle),
}

// pinnedRowActsHTML is a row's own buttons, beside its "…" (as T3 Code's
// sidebar shows them on a hovered row): one per menu item in
// pinnedRowActIcons, in the menu's order, named with the item's words.
// Wake and Un-settle carry the icon of the move they take back, so they
// are drawn pressed (aria-pressed), as the open thread's header draws
// them. pinned.js adds its key to its name and sends what its menu item
// sends. A snoozed row's Wake carries wakeTip, which pinned.js adds to
// its name: the row's buttons hide the wake time its slot says at rest.
func pinnedRowActsHTML(menu []PinnedMenuItem, wakeTip string) string {
	var b strings.Builder
	b.WriteString(`<span class="pn-acts">`)
	for _, it := range menu {
		icon, ok := pinnedRowActIcons[it.Action]
		if !ok {
			continue
		}
		pressed := ""
		if it.Action == ActionWakeThread || it.Action == ActionUnsettleThread {
			pressed = ` aria-pressed="true"`
		}
		if it.Action == ActionWakeThread && wakeTip != "" {
			pressed += ` data-tip="` + esc(wakeTip) + `"`
		}
		fmt.Fprintf(&b, `<button type="button" class="pn-act" tabindex="-1" data-act="%s" aria-label="%s"%s>%s</button>`,
			esc(it.Action), esc(strings.TrimSuffix(it.Label, "…")), pressed, pinnedIcon(icon, ""))
	}
	b.WriteString(`</span>`)
	return b.String()
}

// pinnedWakeTip is what a snoozed row's Wake button says after its name:
// "snoozed until 1:02 PM", from the wake time in the row's slot
// (pinned.snoozeLabel's words, inside a sentence).
func pinnedWakeTip(w pinned.Word) string {
	if w.Kind != pinned.KindSnoozed {
		return ""
	}
	switch w.Text {
	case "Until you wake it":
		return "snoozed until you wake it"
	case "Tomorrow":
		return "snoozed until tomorrow"
	}
	return "snoozed until " + w.Text
}

// pinnedRowSlotHTML is a row's slot: its word, or "Naming…" while slk
// asks the model for its title. While the row shows its buttons the page
// hides the slot whole (pinned.css), but for a word that asks for the
// reader (the amber ones) and for "Naming…": those keep their icon alone
// (class keep), with the words as its tooltip.
func pinnedRowSlotHTML(r PinnedRow) string {
	slot, tip := pinnedWordHTML(r.Word), ""
	if r.Word.Tone == pinned.ToneAmber {
		tip = r.Word.Text
	}
	if r.Retitling {
		slot, tip = pinnedNamingHTML, "Naming…"
	}
	if tip == "" {
		return slot
	}
	return strings.Replace(slot, `<span class="st"`, `<span class="st keep" title="`+esc(tip)+`"`, 1)
}

// pinnedWordHTML is the row's one slot: the word with its shape (the
// halted chip, filled), or the time in grey.
func pinnedWordHTML(w pinned.Word) string {
	if w.Chip {
		return `<span class="st">` + pinnedChipHTML(w) + `</span>`
	}
	if w.Shape == pinned.ShapeNone {
		return `<span class="st time">` + esc(w.Text) + `</span>`
	}
	cls := ""
	if w.Shape == pinned.ShapeArc {
		cls = "spin"
	}
	return fmt.Sprintf(`<span class="st" data-tone="%s" data-weight="%d">%s%s</span>`, esc(string(w.Tone)), w.Weight, pinnedIcon(string(w.Shape), cls), esc(w.Text))
}

// pinnedNamingHTML stands in a row's slot while slk asks the model for
// its title (PinnedRow.Retitling): the arc that turns and "Naming…", in
// the state's place, so the title under it does not move.
var pinnedNamingHTML = `<span class="st" data-tone="grey" data-weight="500">` + pinnedIcon(string(pinned.ShapeArc), "spin") + `Naming…</span>`

// pinnedChipHTML is the halted chip: amber on amber wash, its triangle
// and its word.
func pinnedChipHTML(w pinned.Word) string {
	return `<span class="pn-chip">` + pinnedIcon(string(w.Shape), "") + esc(w.Text) + `</span>`
}

// pinnedShelfHTML is one shelf: its header (chevron, name, count, and
// for Settled the rows with new replies), then its rows, which the page
// shows when the shelf is open, and only the open thread's while it is
// folded. Settled's rows come in chunks behind "Show N more".
func pinnedShelfHTML(s PinnedShelf, open string) string {
	if len(s.Rows) == 0 {
		return ""
	}
	var b strings.Builder
	group := strings.ToLower(s.Name)
	fmt.Fprintf(&b, `<section class="pn-shelf" data-shelf="%s"><div class="pn-shead pn-stop" role="button" data-key="shelf:%s" aria-expanded="false">%s<span class="nm">%s</span><span class="pn-count">%d</span>`,
		esc(group), esc(group), pinnedIcon("chevron", "chev"), esc(s.Name), len(s.Rows))
	if s.NewReplies > 0 {
		fmt.Fprintf(&b, `<span class="pn-fresh">%s<span>%d<span class="lbl"> with</span> new<span class="lbl"> replies</span></span></span>`, pinnedIcon(string(pinned.ShapeDot), ""), s.NewReplies)
	}
	b.WriteString(`</div><div class="pn-srows">`)
	rows, chunk := s.Rows, 0
	for len(rows) > 0 {
		n := pinnedSettledMore
		if chunk == 0 {
			n = pinnedSettledFirst
		}
		if s.Group != pinned.Settled {
			n = len(rows)
		}
		n = min(n, len(rows))
		if chunk > 0 {
			fmt.Fprintf(&b, `<div class="pn-showmore" role="button" data-chunk="%d">Show %d more</div>`, chunk, n)
		}
		fmt.Fprintf(&b, `<div class="pn-chunk" data-chunk="%d">`, chunk)
		for _, r := range rows[:n] {
			b.WriteString(pinnedRowHTML(r, open, true))
		}
		b.WriteString(`</div>`)
		rows, chunk = rows[n:], chunk+1
	}
	b.WriteString(`</div></section>`)
	return b.String()
}

// pinnedSessionsHTML is the sessions line, a stop of the sidebar's
// keyboard: the mark, the count, the word of the session that needs him
// most (none when the count says it), and a chevron; then the sessions
// list's rows, which pinned.js draws in its menu. Nothing with no
// session.
func pinnedSessionsHTML(v PinnedSessions) string {
	if v.Line == "" {
		return ""
	}
	var b strings.Builder
	word := ""
	if v.Word.Text != "" {
		word = pinnedWordHTML(v.Word)
	}
	b.WriteString(`<div class="pn-sessline pn-stop" role="button" data-nav="sessions" title="Your Claude Code sessions on this Mac">` + pinnedIcon("claude", "cc") +
		`<span class="nm">` + esc(v.Line) + `</span>` + word + pinnedIcon("chevron", "go") + `</div>`)
	b.WriteString(`<div class="pn-sesslist" hidden><div class="lab">Claude Code sessions on this Mac</div>`)
	for _, r := range v.Rows {
		fmt.Fprintf(&b, `<div class="pn-sr" role="menuitem" data-key="%s" data-channel="%s" data-thread="%s"><span class="tt">%s</span>%s<span class="sub"><span class="mono">%s</span>`,
			esc(PinnedKey(r.Key)), esc(r.Key.Channel), esc(r.Key.Thread), esc(r.Title), pinnedWordHTML(r.Word), esc(r.Folder))
		if r.Started != "" {
			b.WriteString(`<span>· ` + esc(r.Started) + `</span>`)
		}
		b.WriteString(`</span></div>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}
