package sidebar

import (
	"time"

	"github.com/gammons/slk/internal/core"
	emojiutil "github.com/gammons/slk/internal/emoji"
	"github.com/gammons/slk/internal/ui/peerstatus"
)

// The page's channel list shows what this sidebar shows: the same
// conversations, in the same sections and order, under the same hidden,
// stale and muted rules. PageList hands them over without read state, so
// a feeder can compare them after any change to the sidebar, a cursor
// move included, without reading the database; read state is added only
// when something the list shows has changed.

// PageSection is a section of the sidebar as the page's list shows it.
type PageSection struct {
	// Key is the sidebar's key for the section: its Slack ID, or its
	// name in config mode.
	Key  string
	Name string
	// Emoji is the section's emoji as a glyph, "" for none or for one the
	// terminal draws as ":code:" text.
	Emoji string
	// Folded is slk's own collapse state, where the page's fold starts.
	Folded bool
	// Sort is the order of the Direct Messages section, which its header
	// lets one switch: "recent" or "az"; "" for any other section.
	Sort string
}

// PageRow is a conversation of the sidebar as the page's list shows it.
type PageRow struct {
	Section int // index into the sections PageList returns
	ID      string
	Name    string
	Type    string // channel, private, dm, group_dm, app
	// Presence is a direct message's peer: "active", "away", or "dnd"
	// while do not disturb is on, as the terminal's row glyph shows.
	Presence string
	// Status is the glyph the terminal's row draws after a direct
	// message's name (its peer's huddle or status emoji), and the words
	// it stands for (peerstatus.PageWords).
	Status, StatusWords string
	Muted               bool
	// Open is the conversation the message pane shows, as the terminal
	// marks it.
	Open bool
	// Shown is the part of the collapse rule that needs no read state:
	// the row stays in a folded section (the active conversation, one
	// the cursor revealed, every row under a name filter).
	Shown bool
}

// PageList is every section the sidebar draws and every conversation in
// them, in the sidebar's order, including the rows a collapsed section
// hides (the page folds on its own). It reuses the backing arrays of
// sections and rows.
//
// It runs after every change to the sidebar while a page reads, a cursor
// move included, so it asks the sections provider for its sections once
// (pageSections) where sectionFor and modelOrderedSections ask once for
// every conversation; TestPageListMatchesTheSidebar holds the two to the
// same answer.
func (m *Model) PageList(sections []PageSection, rows []PageRow) ([]PageSection, []PageRow) {
	sections, rows = sections[:0], rows[:0]
	keys, sectionOf := m.pageSections()
	index := make(map[string]int, len(keys))
	for i, k := range keys {
		sections = append(sections, PageSection{Key: k.key, Name: k.name, Emoji: sectionGlyph(k.emoji), Folded: m.IsCollapsed(k.key), Sort: m.pageSort(k.dm)})
		index[k.key] = i
	}
	now := time.Now()
	for _, idx := range m.filtered {
		item := m.items[idx]
		si, ok := index[sectionOf(item)]
		if !ok {
			continue // buildCache skips it too
		}
		presence, status, words := "", "", ""
		if item.Type == "dm" {
			status, words = item.Status.Glyph(now), peerstatus.PageWords(item.Status, now)
			presence = "away"
			switch {
			case item.Status.InDND(now):
				presence = "dnd"
			case item.Presence == "active":
				presence = "active"
			}
		}
		rows = append(rows, PageRow{
			Section:  si,
			ID:       item.ID,
			Name:     item.Name,
			Type:     item.Type,
			Presence: presence,
			Status:   status, StatusWords: words,
			Muted: item.IsMuted,
			Open:  m.activeView == viewNone && item.ID == m.activeID,
			Shown: m.filter != "" || item.ID == m.activeID || item.ID == m.revealID,
		})
	}
	return sections, rows
}

// pageSectionKey is a section as PageList draws it.
type pageSectionKey struct {
	key, name, emoji string
	dm               bool // the Direct Messages section (isDMSection)
}

// pageSections is modelOrderedSections with each section's name and
// emoji (sectionDisplayMeta), and sectionFor, from one read of the
// sections provider.
func (m *Model) pageSections() ([]pageSectionKey, func(ChannelItem) string) {
	if !m.useSlackSections() {
		var keys []pageSectionKey
		for _, name := range orderedSectionsLegacy(m.items, m.filtered, m.sectionDefaults) {
			keys = append(keys, pageSectionKey{key: name, name: name, dm: name == defaultDMSection})
		}
		return keys, sectionForLegacy
	}
	metas := m.sectionsProvider.OrderedSlackSections()
	defaults := map[string]string{}
	for _, meta := range metas {
		if _, ok := defaults[meta.Type]; !ok {
			defaults[meta.Type] = meta.ID
		}
	}
	sectionOf := func(item ChannelItem) string {
		switch {
		case item.Section != "":
			return item.Section
		case item.Type == "app" && defaults["recent_apps"] != "":
			return defaults["recent_apps"]
		case (item.Type == "dm" || item.Type == "group_dm") && defaults["direct_messages"] != "":
			return defaults["direct_messages"]
		}
		return defaults["channels"]
	}
	hasItem := map[string]bool{}
	for _, idx := range m.filtered {
		hasItem[sectionOf(m.items[idx])] = true
	}
	var keys []pageSectionKey
	for _, meta := range metas {
		if (meta.Type == "standard" && m.filter == "") || hasItem[meta.ID] {
			name := meta.Name
			if name == "" {
				name = "(unnamed)"
				if meta.Type == "stars" {
					name = "Starred"
				}
			}
			keys = append(keys, pageSectionKey{key: meta.ID, name: name, emoji: meta.Emoji, dm: meta.Type == "direct_messages"})
		}
	}
	return keys, sectionOf
}

// sectionGlyph is a section's emoji as the terminal draws it when it
// draws no image: the glyph of a single codepoint, else "" (the terminal
// writes ":code:", which the page leaves out).
func sectionGlyph(code string) string {
	if code == "" {
		return ""
	}
	if g := emojiutil.CodeMap()[":"+emojiutil.StripSkinTone(code)+":"]; emojiutil.ShouldRenderUnicode(g) {
		return g
	}
	return ""
}

// PageKeepsFolded reports whether row stays in its section while the
// section is folded, as hiddenByCollapse decides for a collapsed one.
func (m *Model) PageKeepsFolded(row PageRow, state core.ReadState) bool {
	if row.Shown {
		return true
	}
	item := ChannelItem{IsMuted: row.Muted}
	return m.showUnreadInCollapsed && (item.IsVisiblyUnread(state) || item.MentionBadge(state) > 0)
}

// pageSort is a section's Sort: the order the Direct Messages header's
// control shows, and switches.
func (m *Model) pageSort(dm bool) string {
	switch {
	case !dm:
		return ""
	case m.sortDMsByRecency:
		return "recent"
	}
	return "az"
}
