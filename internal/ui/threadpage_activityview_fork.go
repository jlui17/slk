package ui

import (
	"slices"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/activityview"
	"github.com/gammons/slk/internal/ui/messages"
)

// activityViewFed is what the Activity view's part last fed.
type activityViewFed struct {
	shown      bool
	teamID     string
	version    int64 // the view's Version: a cursor move in slk's view moves it too
	unreadOnly bool
	today      int
}

// activityViewPart feeds slk's Activity view while slk shows it. As the
// Threads view's part, when only the view's Version moved it compares
// the rows it last fed with the view's and returns when they are the
// same: a cursor move renders nothing. The feed holds at most
// activityFeedPageLimit items, so the page shows them all.
type activityViewPart struct {
	fed  activityViewFed
	rows []activityview.PageRow
}

func (p *activityViewPart) forget() { p.fed = activityViewFed{} }

func (p *activityViewPart) feed(a *App) {
	v := a.shownPageView()
	fed := activityViewFed{shown: v != nil && v.view == ViewActivity, teamID: a.activeTeamID}
	if fed.shown {
		fed.version, fed.unreadOnly, fed.today = a.activityView.Version(), a.activityView.UnreadOnly(), a.threadPage.day
	}
	if fed == p.fed {
		return
	}
	var rows []activityview.PageRow
	if fed.shown {
		rows = a.activityView.PageRows()
	}
	moved := p.fed
	moved.version = fed.version
	if fed.shown && moved == fed && slices.Equal(rows, p.rows) {
		p.fed = fed // only slk's cursor moved
		return
	}
	p.fed, p.rows = fed, rows
	store := a.threadPage.store
	if !fed.shown {
		store.SetActivityView(gui.ActivityView{})
		return
	}
	items := make([]gui.ActivityRow, len(rows))
	for i, r := range rows {
		it := r.Item
		items[i] = gui.ActivityRow{
			Key: it.Key, Kind: it.Type, Who: r.Author, WhoID: r.AuthorID, What: r.Context, When: it.FeedTS,
			Reaction: it.Reaction, Text: r.Text, Yours: r.Yours, Unread: it.IsUnread, Openable: it.ChannelID != "",
		}
	}
	store.SetActivityView(gui.ActivityView{
		TeamID:       fed.teamID,
		Items:        items,
		UnreadOnly:   fed.unreadOnly,
		UserNames:    a.threadPanel.UserNames(),
		ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups:   a.userGroups,
		EmojiCustoms: a.emojiCustoms,
		Now:          time.Now(),
		Clock24:      messages.Clock24(),
		SelfID:       a.currentUserID,
	})
}

// pageActivityItem is the item of slk's Activity view the page names by
// key, or why slk will not act on it.
func (a *App) pageActivityItem(key string) (core.ActivityItem, string) {
	if why := a.refuseView("activity"); why != "" {
		return core.ActivityItem{}, why
	}
	items := a.activityView.Items()
	if i := slices.IndexFunc(items, func(it core.ActivityItem) bool { return it.Key == key }); i >= 0 {
		return items[i], ""
	}
	return core.ActivityItem{}, "That item is no longer in slk's Activity view, so nothing was done."
}

// pageActivityOpen is Enter on an item of slk's Activity view
// (handleEnter), for the item the page names: the view's cursor goes to
// the item, and the same
// ActivitySelectedMsg into the same reducer, in the step that checked
// the terminal is not busy, which opens its thread or moves slk to its
// message, or marks an item with nothing to open read. slk's focus stays
// where it is, as for the page's other opens (pageOpenLink).
func (a *App) pageActivityOpen(act gui.Action) (tea.Cmd, pageOutcome) {
	it, why := a.pageActivityItem(act.Args.(*gui.ActivityOpen).Key)
	if why != "" {
		return nil, refused(why)
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	a.activityView.SelectByKey(it.Key)
	nav, focus := a.pendingLinkNav, a.focusedPanel
	cmd, _ := reduceActivity(a, ActivitySelectedMsg{TeamID: a.activeTeamID, Item: it})
	if focus != PanelThread || a.threadVisible {
		a.focusedPanel = focus
	}
	if a.pendingLinkNav != nil && a.pendingLinkNav != nav {
		a.threadPage.linkNav = a.pendingLinkNav
	}
	return landsLater(act, cmd)
}

// pageActivityRead is U on an item of slk's Activity view
// (setActivityItemRead), for the item the page names, toward the state
// the page asks for: an item already in that state is left as it is, so
// a page that had not caught up does not undo what it showed. slk marks
// the item at once and asks Slack; the outcome is Pending until Slack
// answers, and a refusal there puts the item back, as in the terminal.
func (a *App) pageActivityRead(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.ActivityRead)
	it, why := a.pageActivityItem(args.Key)
	if why != "" {
		return nil, refused(why)
	}
	if it.IsUnread != args.Read {
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	return a.setActivityItemRead(it, args.Read), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: activityReadAwaits(a.activeTeamID, it.Key)}
}

func activityReadAwaits(teamID, key string) string {
	return "activity-read\x00" + teamID + "\x00" + key
}

// settleActivityRead ends a mark's outcome with Slack's answer.
func (p *threadPage) settleActivityRead(msg tea.Msg) {
	if m, ok := msg.(ActivityReadSetMsg); ok {
		failed := ""
		if m.Err != nil {
			failed = "Slack did not mark it: " + slackSaid(m.Err)
		}
		p.settleOutcome(activityReadAwaits(m.TeamID, m.Key), failed)
	}
}

// pageActivityUnreadOnly is u in slk's Activity view (the same
// ActivityToggleUnreadMsg into the same reducer, which asks Slack for the
// feed again), toward the filter the page asks for: a filter already so
// is left as it is.
func (a *App) pageActivityUnreadOnly(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.refuseView("activity"); why != "" {
		return nil, refused(why)
	}
	if a.activityView.UnreadOnly() == act.Args.(*gui.ActivityUnreadOnly).On {
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	cmd, _ := reduceActivity(a, ActivityToggleUnreadMsg{})
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}
