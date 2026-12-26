package ui

import (
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// The page's pinned threads' sidebar (docs/fork.md, "Pinned threads"):
// the pinned part and the actions on a pinned thread. The t3 look draws
// it; the slk look draws nothing of it. slk orders, words and times
// every row (internal/pinned); the page draws them and sends the actions.

// pagePinned is the pinned part's state that lives between feeds: the
// notice of the user's latest move, which the page shows for a few
// seconds from when it first sees it, and noticeGen, which moves with it.
type pagePinned struct {
	notice    *gui.PinnedNotice
	noticeGen uint64
}

// showPinnedNotice puts n in the sidebar's notice slot, in place of the
// one there: every move the user makes on a pinned thread from the page
// (the sidebar's, the picker's pin, the open thread's buttons) confirms
// itself here.
func (a *App) showPinnedNotice(n gui.PinnedNotice) {
	p := &a.threadPage.pinned
	p.notice = &n
	p.noticeGen++
}

// pinnedFed is what the pinned part was last fed from: the order's and
// the threads' generation, the minute (rows show their age), the notice,
// the Slack row's count, the open thread (the tab's title names it) and
// the workspace. A cursor move changes none of it.
type pinnedFed struct {
	team, workspace string
	gen             uint64
	minute          int64
	noticeGen       uint64
	slack           int
	offline         bool
	openCh, openTS  string
	failed          string // the failed read of the pins (pinnedInactiveSidebar)
}

// pinnedPart feeds the pinned part.
type pinnedPart struct {
	fed bool
	key pinnedFed
}

func (g *pinnedPart) forget() { g.fed = false }

func (g *pinnedPart) feed(a *App) {
	if !a.pinnedActive() {
		key, v := a.pinnedInactiveSidebar() // pinnedthreads_loadretry_fork.go
		if !g.fed || g.key != key {
			g.fed, g.key = true, key
			a.threadPage.store.SetPinned(v)
		}
		return
	}
	now := a.threadPage.now
	_, _, gen := a.pinnedView(now)
	_, offline := a.pinnedOffline()
	key := pinnedFed{
		team: a.activeTeamID, workspace: a.activeTeamName(), gen: gen, minute: now.Unix() / 60,
		noticeGen: a.threadPage.pinned.noticeGen, slack: a.slackCount(), offline: offline,
	}
	if a.threadVisible && !a.threadPanel.IsEmpty() {
		key.openCh, key.openTS = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	}
	if g.fed && key == g.key {
		return
	}
	g.fed, g.key = true, key
	a.threadPage.store.SetPinned(a.buildPinned(now))
}

// buildPinned is the sidebar as slk shows it at now.
func (a *App) buildPinned(now time.Time) gui.PinnedSidebar {
	s, threads, _ := a.pinnedView(now)
	v := pinnedSidebarOf(s, threads, a.pinnedThreads.groups, a.pinnedOpenKey(), now, a.pinnedOptions())
	v.TeamID, v.Workspace, v.SlackCount = a.activeTeamID, a.activeTeamName(), a.slackCount()
	v.Notice = a.threadPage.pinned.notice
	v.Sessions = a.pinnedSessionsOf(threads, now) // threadpage_followpage_fork.go
	if at, off := a.pinnedOffline(); off {
		v.Offline = "Reconnecting. Rows show what slk knew at " + at.In(now.Location()).Format("3:04 PM") + "."
	}
	if open := a.pinnedOpenKey(); open != (pinned.Key{}) {
		v.Open = gui.PinnedKey(open)
	}
	// A thread listed without a pin: its rows, and the one slk's thread
	// panel shows as the open one (unpinnedthreads_fork.go).
	v.Unpinned = a.unpinnedRows()
	if k := (pinned.Key{Team: a.activeTeamID, Channel: a.threadPanel.ChannelID(), Thread: a.threadPanel.ThreadTS()}); a.unpinnedIndex(k) >= 0 {
		v.Open = gui.PinnedKey(k)
	}
	v.Titles.Thread = pinned.TabTitle(slices.Collect(maps.Values(threads)), a.pinnedThreadViewName(threads), now)
	pinnedTitleItems(&v, a.pinnedTitles.ask != nil, a.pinnedTitles.autoRenames()...) // pinnedthreads_titles_fork.go
	return v
}

// pinnedSidebarOf is the sidebar's rows for the order s of threads at
// now, with the thread groups groups and the thread open open: the list,
// each group's members together, the shelves, the text a list with no
// row shows, the snooze menu, and the tab's titles but the thread
// view's, whose name only the App knows.
func pinnedSidebarOf(s pinned.Sidebar, threads map[pinned.Key]pinned.Thread, groups []pinned.ThreadGroup, open pinned.Key, now time.Time, o pinned.Options) gui.PinnedSidebar {
	v := gui.PinnedSidebar{Snooze: pinned.SnoozeMenu(now), ThreadGroups: pinnedGroupsDrawn(groups, threads)} // pinnedthreads_groups_fork.go
	inGroup := map[int64]pinned.ThreadGroup{}
	for _, g := range v.ThreadGroups {
		inGroup[g.ID] = g
	}
	rows := func(ks []pinned.Key, drawn pinned.Group) []gui.PinnedRow {
		out := make([]gui.PinnedRow, 0, len(ks))
		for _, k := range ks {
			r := pinnedRowOf(threads[k], drawn, now)
			r.ThreadGroup = inGroup[threads[k].ThreadGroup]
			out = append(out, r)
		}
		return out
	}
	top, working, quiet := pinnedBlocks(s, threads, open, o)
	v.Top = rows(top, pinned.List)
	v.QuietBelow = rows(quiet, pinned.List)
	if o.QuietBelowWorking {
		v.ListWorking = rows(working, pinned.Working)
	} else if len(s.Working) > 0 {
		v.Shelves = append(v.Shelves, gui.PinnedShelf{Group: pinned.Working, Name: "Working", Rows: rows(s.Working, pinned.Working)})
	}
	if len(s.Snoozed) > 0 {
		v.Shelves = append(v.Shelves, gui.PinnedShelf{Group: pinned.Snoozed, Name: "Snoozed", Rows: rows(s.Snoozed, pinned.Snoozed)})
	}
	if len(s.Settled) > 0 {
		shelf := gui.PinnedShelf{Group: pinned.Settled, Name: "Settled", Rows: rows(s.Settled, pinned.Settled)}
		for _, k := range s.Settled {
			if threads[k].Facts.Unread > 0 {
				shelf.NewReplies++
			}
		}
		v.Shelves = append(v.Shelves, shelf)
	}
	switch {
	case len(threads) == 0:
		v.Empty = gui.PinnedFirstTime
	case len(v.Top)+len(v.QuietBelow)+len(v.ListWorking) == 0:
		v.Empty = gui.PinnedAllParked
	}
	ts := slices.Collect(maps.Values(threads))
	v.Titles.Slack = pinned.TabTitle(ts, "Slack", now)
	v.Titles.Pick = pinned.TabTitle(ts, "New thread", now)
	return v
}

// pinnedThreadViewName is the name of the thread view, for the tab's
// title: the open thread's title when it is pinned, else what the
// thread's header calls it.
func (a *App) pinnedThreadViewName(threads map[pinned.Key]pinned.Thread) string {
	if !a.threadVisible || a.threadPanel.IsEmpty() {
		return "slk"
	}
	if t, ok := threads[a.pinnedOpenKey()]; ok && t.Facts.Title != "" {
		return t.Facts.Title
	}
	name, _ := a.pinnedChannel(a.threadPanel.ChannelID())
	return gui.ThreadTitle(name, a.threadPanel.ChannelType())
}

// pinnedRowOf is t's row, drawn in the group drawn (List for the list,
// or the shelf it sits on). Its rank is its own state's, whatever slot it
// holds: a row that needs the user is loud even where the order holds it.
func pinnedRowOf(t pinned.Thread, drawn pinned.Group, now time.Time) gui.PinnedRow {
	g := pinned.GroupOf(t, now)
	cause := pinned.CauseOf(t)
	r := gui.PinnedRow{
		Key: t.Key, Where: t.Facts.ChannelName, Title: t.Facts.Title,
		Word: pinned.WordOf(t, now), Third: pinned.ThirdLineOf(t, now),
		Root: t.Facts.Root, ActivityAt: pinned.ActivityAt(t),
	}
	switch t.Facts.ChannelKind {
	case pinned.Private:
		r.Glyph = "lock"
	case pinned.Direct:
		r.Glyph = "person"
	default:
		r.Glyph = "hash"
	}
	switch {
	case g == pinned.Snoozed || g == pinned.Settled || drawn == pinned.Snoozed || drawn == pinned.Settled:
		r.Rank = "shelf"
	case cause != pinned.NoCause:
		r.Rank = "needs"
		r.Halted = cause == pinned.SessionHalted
	case drawn == pinned.Working:
		r.Rank = "shelf"
	case pinned.HasNews(t, now):
		r.Rank = "news"
	default:
		r.Rank = "quiet"
	}
	if g == pinned.Snoozed {
		r.Menu = append(r.Menu, gui.PinnedMenuItem{Action: gui.ActionWakeThread, Label: "Wake"})
	} else {
		r.Menu = append(r.Menu, gui.PinnedMenuItem{Action: gui.PinnedSnoozeMenu, Label: "Snooze…"})
	}
	if t.SettledAt.IsZero() {
		r.Menu = append(r.Menu, gui.PinnedMenuItem{Action: gui.ActionSettleThread, Label: "Settle"})
	} else {
		r.Menu = append(r.Menu, gui.PinnedMenuItem{Action: gui.ActionUnsettleThread, Label: "Un-settle"})
	}
	r.Menu = append(r.Menu, pinnedGroupMenuItem(t)) // pinnedthreads_groups_fork.go
	if !t.PlaceAt.IsZero() {
		r.Menu = append(r.Menu, gui.PinnedMenuItem{Action: gui.PinnedOrderMenu, Label: gui.PinnedOrderMenuLabel}) // pinnedthreads_place_fork.go
	}
	r.Menu = append(r.Menu, gui.PinnedMenuItem{Action: gui.ActionUnpinThread, Label: "Unpin"})
	return r
}

// pinnedKeyOf is the pinned thread t names.
func pinnedKeyOf(t gui.Target) pinned.Key {
	return pinned.Key{Team: t.TeamID, Channel: t.ChannelID, Thread: t.ThreadTS}
}

// refusePinnedTarget says why slk will not act on t as a pinned thread,
// or "": t is a thread pinned in the active workspace.
func (a *App) refusePinnedTarget(t gui.Target) string {
	if why := a.refuseWorkspaceTarget(t); why != "" {
		return why
	}
	if _, ok := a.pinnedThread(pinnedKeyOf(t)); !ok {
		return "That thread is not pinned, so nothing was done."
	}
	return ""
}

// pinnedRefusal is the page's words for err, a move slk would not make.
func pinnedRefusal(err error) string {
	why := err.Error()
	if !strings.HasPrefix(why, "slk ") {
		why = strings.ToUpper(why[:1]) + why[1:]
	}
	if !strings.Contains(why, ", so ") {
		why += ", so nothing was done"
	}
	return why + "."
}

// pagePinnedMove makes move m on the action's thread, which passed
// refusePinnedTarget, and shows its notice.
func (a *App) pagePinnedMove(act gui.Action, m pinned.Move, choice pinned.SnoozeChoice) (tea.Cmd, pageOutcome) {
	n, cmd, err := a.pinnedMove(m, pinnedKeyOf(act.Target), choice)
	if err != nil {
		return nil, refused(pinnedRefusal(err))
	}
	a.showPinnedNotice(n)
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageUnpinThread unpins the thread and stops its session: a session
// needs a pin. With Stay, which the page sends for the thread its thread
// view shows, and while slk's thread panel shows that thread, its row
// stays in the sidebar, listed without a pin (unpinnedthreads_fork.go);
// any other unpin takes the row out.
func (a *App) pageUnpinThread(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	shown := a.threadVisible && a.threadPanel.ChannelID() == k.Channel && a.threadPanel.ThreadTS() == k.Thread
	if u, ok := act.Args.(*gui.UnpinThread); ok && u.Stay && shown && k.HasSlack() && a.unpinnedService() != nil {
		return a.pagePinnedMove(act, pinned.MoveUnpinInPlace, "")
	}
	return a.pagePinnedMove(act, pinned.MoveUnpin, "")
}

func (a *App) pageSettleThread(act gui.Action) (tea.Cmd, pageOutcome) {
	return a.pagePinnedMove(act, pinned.MoveSettle, "")
}

func (a *App) pageUnsettleThread(act gui.Action) (tea.Cmd, pageOutcome) {
	return a.pagePinnedMove(act, pinned.MoveUnsettle, "")
}

// pageSnoozeThread snoozes the thread until the snooze menu's item the
// page names; slk turns the item into a time (pinned.SnoozeUntil), and
// refuses one it does not know.
func (a *App) pageSnoozeThread(act gui.Action) (tea.Cmd, pageOutcome) {
	return a.pagePinnedMove(act, pinned.MoveSnooze, act.Args.(*gui.SnoozeThread).Until)
}

func (a *App) pageWakeThread(act gui.Action) (tea.Cmd, pageOutcome) {
	return a.pagePinnedMove(act, pinned.MoveWake, "")
}

// pageOpenPinnedThread opens the pinned thread in slk's thread panel, as
// Jump and P open a thread (openThreadForPermalink), unless the terminal
// is busy where the open would undo something. slk's focus stays where
// it was. The thread open already is left as it is.
func (a *App) pageOpenPinnedThread(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageThreadBusy(); why != "" {
		return nil, refused(why)
	}
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	k := pinnedKeyOf(act.Target)
	if a.threadVisible && a.threadPanel.ChannelID() == k.Channel && a.threadPanel.ThreadTS() == k.Thread {
		return nil, done
	}
	focus := a.focusedPanel
	cmd := a.openThreadForPermalink(k.Channel, k.Thread, "")
	a.focusedPanel = focus
	if a.unpinnedIndex(k) >= 0 {
		// A thread listed without a pin: he opened it now, which the
		// list's five count by (unpinnedthreads_fork.go).
		cmd = tea.Batch(cmd, a.showUnpinnedThread(k))
	}
	return cmd, done
}

var errPinnedUndoOther = errors.New("that notice is about another thread, so nothing was undone")

// pageUndoThreadMove takes back the move whose notice's Undo was
// pressed, only for the thread that notice named and only while its row
// is still as the move left it (undoPinnedMove). Its notice goes, and
// no other move's that shows by then. The Inbox's mark of a row done
// shows in the same notice, and its Undo comes here too.
func (a *App) pageUndoThreadMove(act gui.Action) (tea.Cmd, pageOutcome) {
	id := act.Args.(*gui.UndoThreadMove).Move
	if out, ok := a.undoInboxDone(id); ok { // threadpage_inbox_fork.go
		if out.State == gui.Done {
			a.dropPinnedNotice(id)
		}
		return nil, out
	}
	k := pinnedKeyOf(act.Target)
	for _, r := range a.pinnedThreads.moves {
		if r.id == id && r.key != k {
			return nil, refused(pinnedRefusal(errPinnedUndoOther))
		}
	}
	cmd, err := a.undoPinnedMove(id)
	if err != nil {
		return nil, refused(pinnedRefusal(err))
	}
	a.dropPinnedNotice(id)
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// dropPinnedNotice takes down the notice of move id, if it is the one
// that shows.
func (a *App) dropPinnedNotice(id int) {
	if n := a.threadPage.pinned.notice; n != nil && n.ID == id {
		a.threadPage.pinned.notice = nil
		a.threadPage.pinned.noticeGen++
	}
}
