package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// pageView is a view slk shows in its messages pane in place of a
// conversation, which the page draws in its channel column. One state:
// the page shows the view slk shows, and choosing a view on the page
// chooses it in slk through slk's own path. Another view (an app's
// Home, pins) is a row here, a feeder in threadPageParts that feeds its
// part only while shownPageView is its row, and its part in
// internal/gui.
type pageView struct {
	view View
	// name is the page's name for it: gui.OpenView names it so, and its
	// part is "view-<name>".
	name  string
	title string
	// open is Enter on the view's row in slk's sidebar: the sidebar's
	// cursor goes to the row and the view's own activation message goes
	// into its reducer, keeping slk's focus where it is.
	open func(a *App) tea.Cmd
	// off, when set, says why slk cannot show the view now, as the
	// terminal's toast says it, or "".
	off func(a *App) string
}

// pageViews is every view the page draws.
var pageViews = []pageView{
	{ViewThreads, "threads", "Threads", func(a *App) tea.Cmd {
		a.sidebar.SelectThreadsRow()
		cmd, _ := reduceThreads(a, ThreadsViewActivatedMsg{KeepFocus: true})
		return cmd
	}, nil},
	{ViewDrafts, "drafts", "Drafts", func(a *App) tea.Cmd {
		a.sidebar.SelectDraftsRow()
		cmd, _ := reduceDrafts(a, DraftsViewActivatedMsg{KeepFocus: true})
		return cmd
	}, func(a *App) string {
		if a.draftSvc == nil {
			return "slk does not sync drafts ([compose] sync_drafts is off), so it has no Drafts view."
		}
		return ""
	}},
	{ViewActivity, "activity", "Activity", func(a *App) tea.Cmd {
		a.sidebar.SelectActivityRow()
		cmd, _ := reduceActivity(a, ActivityViewActivatedMsg{KeepFocus: true})
		return cmd
	}, nil},
	// An app's Home tab (threadpage_apphome_fork.go): the page shows it
	// while slk does; its tabs, not the list, switch to it.
	{ViewAppHome, "apphome", "Home", (*App).showHomeTab, pageAppHomeOff},
}

// shownPageView is the view slk shows in place of a conversation, when
// the page draws it, else nil. Search results cover any view.
func (a *App) shownPageView() *pageView {
	if a.mode == ModeWorkspaceSearch {
		return nil
	}
	for i := range pageViews {
		if pageViews[i].view == a.view {
			return &pageViews[i]
		}
	}
	return nil
}

// pageViewNamed is the view the page names, or nil.
func pageViewNamed(name string) *pageView {
	for i := range pageViews {
		if pageViews[i].name == name {
			return &pageViews[i]
		}
	}
	return nil
}

// pageOpenView is a click on a view's row in the page's list, or Enter
// on it: the view's open, in the step that checked the terminal is not
// busy. Choosing a view moves what slk shows, as opening a conversation
// does, so it is refused while slk is busy in the terminal
// (pageTerminalBusy): the switch hides the box being written in, and
// the Threads view opens its selected thread in the thread panel.
func (a *App) pageOpenView(act gui.Action) (tea.Cmd, pageOutcome) {
	v := pageViewNamed(act.Args.(*gui.OpenView).View)
	if v == nil {
		return nil, refused("slk has no such view, so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	if v.off != nil {
		if why := v.off(a); why != "" {
			return nil, refused(why)
		}
	}
	return v.open(a), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// refuseWorkspaceTarget says why slk will not act on t, an action on a
// view, or "" when t's workspace is the active one: the check of an
// action on workspaceTargets. Each view's action checks that slk shows
// its view (refuseView) and what it names.
func (a *App) refuseWorkspaceTarget(t gui.Target) string {
	if t.TeamID != a.activeTeamID {
		return "slk has switched to another workspace, so nothing was done."
	}
	return ""
}

// refuseView says why slk will not act in the view named name, or ""
// when slk shows it.
func (a *App) refuseView(name string) string {
	if v := a.shownPageView(); v == nil || v.name != name {
		return "slk no longer shows " + pageViewNamed(name).title + ", so nothing was done."
	}
	return ""
}

// pageListViews is the sidebar's Threads, Drafts and Activity rows as the
// page's list shows them: each count as the sidebar draws it, and the
// row of the view slk shows marked.
func pageListViews(v sidebar.PageViews) []gui.ListView {
	return []gui.ListView{
		{Name: "threads", Label: "Threads", Count: v.Threads, Current: v.Active == "threads"},
		{Name: "drafts", Label: "Drafts", Count: v.Drafts, Quiet: true, Current: v.Active == "drafts"},
		{Name: "activity", Label: "Activity", Count: v.Activity, Addressed: true, Current: v.Active == "activity"},
	}
}
