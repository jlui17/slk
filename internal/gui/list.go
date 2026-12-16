package gui

import (
	"fmt"
	"strings"
)

// List is the channel list: slk's sidebar for the workspace slk shows,
// section by section, in the sidebar's order. The zero List draws
// nothing, and the list's slot takes no space.
type List struct {
	TeamID string
	// Workspace is the workspace's name, the list's title.
	Workspace string
	// Views are the rows above the sections: Threads, Drafts, Activity
	// (views.go).
	Views    []ListView
	Sections []ListSection
}

// ListSection is one of the sidebar's sections.
type ListSection struct {
	// Key names the section to the page, which keeps its own fold by it.
	Key   string
	Name  string
	Emoji string // a glyph before the name, "" for none
	// Folded is slk's own collapse state for the section: the page's
	// fold starts from it.
	Folded bool
	Sort   string // the Direct Messages' order, "recent" or "az" (listsort.go); "" elsewhere
	Rows   []ListRow
}

// ListRow is one conversation in the list.
type ListRow struct {
	ID   string
	Name string
	// Type is slk's: channel, private, dm, group_dm or app. It picks the
	// row's shape.
	Type string
	// Presence is a direct message's peer: active, away or dnd.
	Presence string
	// Status is what slk draws after a direct message's name
	// (status.go).
	Status PersonStatus
	// People is how many others a group direct message has, the number
	// in its shape.
	People int
	// Unread is the sidebar's unread dot: unread and not muted.
	Unread bool
	// Mentions is the sidebar's mention badge: mentions of the reader
	// and unread direct messages, muted or not.
	Mentions int
	Muted    bool
	// Open is the conversation slk shows.
	Open bool
	// KeepFolded keeps the row in its section while the section is
	// folded, as slk's sidebar keeps it in a collapsed one.
	KeepFolded bool
}

const partList = "list"

// SetList renders l into the list part and keeps it when it differs from
// the one held.
func (s *Store) SetList(l List) {
	emptied := s.since()
	s.keep(emptied, s.render(partList, "the channel list", func() (string, map[string]imageRef) { return renderList(l), nil }))
	s.keepFilterList(l)
}

// The list's shapes, drawn in a 16px box. Presence is a shape in a
// neutral colour, never a colour: filled is active, a ring is away, a
// ring with a slash is do not disturb.
const (
	svgOpen     = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">`
	svgChevron  = svgOpen + `<path d="m4.5 6 3.5 3.5L11.5 6"/></svg>`
	svgLock     = svgOpen + `<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7"/></svg>`
	svgApp      = svgOpen + `<rect x="3" y="3" width="10" height="10" rx="3"/></svg>`
	svgMuted    = svgOpen + `<path d="M6.5 13h3M4.5 10.5V7.5a3.5 3.5 0 0 1 6.3-2.1M11.5 7.5v3l1 1H4"/><path d="m2.5 2.5 11 11"/></svg>`
	svgActive   = svgOpen + `<circle cx="8" cy="8" r="3.5" class="fill"/></svg>`
	svgAway     = svgOpen + `<circle cx="8" cy="8" r="3.25"/></svg>`
	svgNotDistb = svgOpen + `<circle cx="8" cy="8" r="3.25"/><path d="m5.7 10.3 4.6-4.6"/></svg>`
)

// renderList is the list part. The page folds sections on its own,
// starting from data-folded, and keeps rows with data-keep in a folded
// one.
func renderList(l List) string {
	if l.TeamID == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="ls" data-team="%s"><h2 class="ws">%s</h2>`, esc(l.TeamID), esc(l.Workspace))
	writeListViews(&b, l.Views)
	for _, sec := range l.Sections {
		writeListSection(&b, sec)
	}
	b.WriteString(`</div>`)
	return b.String()
}

func writeListSection(b *strings.Builder, sec ListSection) {
	folded := ""
	if sec.Folded {
		folded = " data-folded"
	}
	unread, mentions, allMuted := 0, 0, true
	for _, r := range sec.Rows {
		mentions += r.Mentions
		if r.Mentions > 0 && !r.Muted {
			allMuted = false
		}
		if r.Unread {
			unread++
		}
	}
	name := esc(sec.Name)
	if sec.Emoji != "" {
		name = esc(sec.Emoji) + " " + name
	}
	fmt.Fprintf(b, `<section class="lsec" data-key="%s"%s><button type="button" class="lhead" tabindex="-1">%s<span class="lname">%s</span>`, esc(sec.Key), folded, svgChevron, name)
	// What a folded section holds, on its header: the amber count when
	// anything is addressed to the reader, else a dot and the number of
	// unread conversations. As in slk's sidebar, the count is quiet when
	// only muted conversations hold it.
	switch {
	case mentions > 0:
		fmt.Fprintf(b, `<span class="agg"><span class="pill%s" aria-label="%s">%s</span></span>`, quiet(allMuted), mentionWords(mentions), mentionCount(mentions))
	case unread > 0:
		fmt.Fprintf(b, `<span class="agg" aria-label="%d unread"><span class="dot"></span>%d</span>`, unread, unread)
	}
	b.WriteString(`</button>`)
	writeListSort(b, sec.Sort)
	for _, r := range sec.Rows {
		writeListRow(b, r)
	}
	b.WriteString(`</section>`)
}

func writeListRow(b *strings.Builder, r ListRow) {
	class := "lrow"
	switch {
	case r.Muted:
		class += " muted"
	case r.Unread:
		class += " unread"
	}
	attrs := ""
	if r.Open {
		attrs += ` aria-current="page"`
	}
	if r.KeepFolded {
		attrs += " data-keep"
	}
	fmt.Fprintf(b, `<button type="button" class="%s" tabindex="-1" data-id="%s"%s>%s<span class="nm">%s</span>`, class, esc(r.ID), attrs, rowShape(r), esc(r.Name))
	b.WriteString(statusMark(r.Status)) // status.go
	// A mention count says more than the dot, and pierces mute as in
	// slk's sidebar; a muted row has the crossed bell instead of a dot.
	switch {
	case r.Mentions > 0:
		fmt.Fprintf(b, `<span class="pill%s" aria-label="%s">%s</span>`, quiet(r.Muted), mentionWords(r.Mentions), mentionCount(r.Mentions))
	case r.Muted:
		fmt.Fprintf(b, `<span class="end" role="img" aria-label="muted">%s</span>`, svgMuted)
	case r.Unread:
		b.WriteString(`<span class="dot" role="img" aria-label="unread"></span>`)
	}
	b.WriteString(`</button>`)
}

// rowShape is the shape before a row's name, which says what kind of
// conversation it is, with its spoken label.
func rowShape(r ListRow) string {
	switch r.Type {
	case "private":
		return `<span class="g" role="img" aria-label="private channel">` + svgLock + `</span>`
	case "dm":
		shape, label := svgAway, "away"
		switch r.Presence {
		case "active":
			shape, label = svgActive, "active"
		case "dnd":
			shape, label = svgNotDistb, "do not disturb"
		}
		return `<span class="g" role="img" aria-label="` + label + `">` + shape + `</span>`
	case "group_dm":
		return fmt.Sprintf(`<span class="g" role="img" aria-label="group of %d"><span class="grp">%d</span></span>`, r.People, r.People)
	case "app":
		return `<span class="g" role="img" aria-label="app">` + svgApp + `</span>`
	}
	return `<span class="g" aria-hidden="true">#</span>`
}

// mentionCount is a mention count as Slack writes it: 99 at most, then
// "99+".
func mentionCount(n int) string {
	if n > 99 {
		return "99+"
	}
	return fmt.Sprint(n)
}

// quiet is the class of a mention count only muted conversations hold.
func quiet(muted bool) string {
	if muted {
		return " quiet"
	}
	return ""
}

func mentionWords(n int) string {
	if n == 1 {
		return "1 mention"
	}
	return fmt.Sprintf("%d mentions", n)
}
