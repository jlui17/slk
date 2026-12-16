package ui

import (
	"slices"
	"strings"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// listPart feeds the channel list: slk's sidebar for the active
// workspace (sidebar.PageList), with each row's read state.
//
// The sidebar's Version moves on every change to it, a cursor move
// included, and its read state is a database read, so the key is two
// steps. While the Version, the read state's generation
// (threadPage.readStateGen, moved by notifyReadStateChanged), the
// workspace and its name are what it last fed, it returns at once. When
// only the Version moved, it takes the sidebar's rows again, which reads
// no database, and returns when they are the rows it last fed: a cursor
// move renders nothing. Read state is read, and the list rendered, only
// when the rows or the read state changed.
type listPart struct {
	fed       bool
	version   int64
	readGen   uint64
	team      string
	workspace string
	sections  []sidebar.PageSection
	rows      []sidebar.PageRow
	views     sidebar.PageViews // the Threads, Drafts and Activity rows (threadpage_views_fork.go)
	inbox     gui.ListView      // the Inbox's row (threadpage_inbox_fork.go)
	// next* are the buffers the sidebar's rows are taken into, swapped
	// with sections and rows when they differ.
	nextSections []sidebar.PageSection
	nextRows     []sidebar.PageRow
}

func (l *listPart) forget() { l.fed = false }

func (l *listPart) feed(a *App) {
	p := &a.threadPage
	version, workspace := a.sidebar.Version(), a.workspaceRail.NameByID(a.activeTeamID)
	inbox := inboxListView(p)
	same := l.fed && l.readGen == p.readStateGen && l.team == a.activeTeamID && l.workspace == workspace && l.inbox == inbox
	if same && l.version == version {
		return
	}
	l.version = version
	l.nextSections, l.nextRows = a.sidebar.PageList(l.nextSections, l.nextRows)
	views := a.sidebar.PageViews()
	if same && slices.Equal(l.nextSections, l.sections) && slices.Equal(l.nextRows, l.rows) && views == l.views {
		return
	}
	l.fed, l.readGen, l.team, l.workspace, l.views, l.inbox = true, p.readStateGen, a.activeTeamID, workspace, views, inbox
	l.sections, l.nextSections = l.nextSections, l.sections
	l.rows, l.nextRows = l.nextRows, l.rows
	list := a.pageList(l.sections, l.rows, workspace)
	if list.TeamID != "" {
		list.Views = append([]gui.ListView{inbox}, pageListViews(views)...)
	}
	p.store.SetList(list)
}

// pageList is the list as the page shows it: the sidebar's sections and
// rows with the read state the sidebar draws them with.
func (a *App) pageList(sections []sidebar.PageSection, rows []sidebar.PageRow, workspace string) gui.List {
	if a.activeTeamID == "" {
		return gui.List{}
	}
	var state map[string]core.ReadState
	if a.readStateReader != nil {
		state = a.readStateReader()
	}
	l := gui.List{TeamID: a.activeTeamID, Workspace: workspace, Sections: make([]gui.ListSection, len(sections))}
	for i, s := range sections {
		l.Sections[i] = gui.ListSection{Key: s.Key, Name: s.Name, Emoji: s.Emoji, Folded: s.Folded, Sort: s.Sort}
	}
	for _, r := range rows {
		st := state[r.ID]
		item := sidebar.ChannelItem{IsMuted: r.Muted}
		row := gui.ListRow{
			ID:         r.ID,
			Name:       r.Name,
			Type:       r.Type,
			Presence:   r.Presence,
			Status:     gui.PersonStatus{Glyph: r.Status, Words: r.StatusWords},
			Unread:     item.IsVisiblyUnread(st),
			Mentions:   item.MentionBadge(st),
			Muted:      r.Muted,
			Open:       r.Open,
			KeepFolded: a.sidebar.PageKeepsFolded(r, st),
		}
		if r.Type == "group_dm" {
			// slk names a group by the others in it, joined with ", "
			// (slackfmt.FormatMPDMName).
			row.People = strings.Count(r.Name, ", ") + 1
		}
		s := &l.Sections[r.Section]
		s.Rows = append(s.Rows, row)
	}
	return l
}
