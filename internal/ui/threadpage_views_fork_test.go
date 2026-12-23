package ui

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// viewThreads is the Threads view's rows the tests load: two with
// unread replies, one without, across a channel, another and a DM.
func viewThreads() []core.ThreadSummary {
	return []core.ThreadSummary{
		{ChannelID: "C1", ChannelName: "general", ChannelType: "channel", ThreadTS: "1.0", ParentTS: "1.0", ParentUserID: "U1", ParentText: "the receipt total is wrong", ReplyCount: 2, LastReplyTS: "3.0", LastReplyBy: "U2", Unread: true},
		{ChannelID: "C2", ChannelName: "kiosk", ChannelType: "channel", ThreadTS: "10.0", ParentTS: "10.0", ParentUserID: "U2", ParentText: "labels wrap", ReplyCount: 1, LastReplyTS: "11.0", LastReplyBy: "U1"},
		{ChannelID: "D1", ChannelType: "dm", ThreadTS: "20.0", ParentTS: "20.0", ParentUserID: "U1", ParentText: "screens are in the van", ReplyCount: 3, LastReplyTS: "23.0", LastReplyBy: "U1", Unread: true},
	}
}

// viewActivity is the Activity feed the tests load: a mention in a
// channel, a reply in a thread, and a reminder slk cannot open.
func viewActivity() []core.ActivityItem {
	return []core.ActivityItem{
		{Key: "a1", Type: "at_user", ChannelID: "C2", TS: "10.0", FeedTS: "30.0", AuthorID: "U1", IsUnread: true},
		{Key: "a2", Type: "thread_v2", ChannelID: "C1", ThreadTS: "1.0", TS: "3.0", FeedTS: "20.0"},
		reminder(true),
	}
}

// viewsCalls is what the views' fakes were asked to do.
type viewsCalls struct {
	threadFetches []string // "<channel>/<thread>"
	setReads      []setReadCall
	deletes       []string
	readErr       error // what SetRead answers
	deleteErr     error // what Delete answers
}

// viewsApp is an App in T1 showing #general, with the Threads view's
// rows, the Activity feed and three drafts loaded, its fakes recording
// into the returned calls, and the page reading it.
func viewsApp(t *testing.T) (*App, *viewsCalls, string) {
	t.Helper()
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(channelMessages()...))
	pane := installThreadPagePane(t, app)
	showChannel(app, "general", "", "channel")
	calls := &viewsCalls{}
	app.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{Fetch: func(ch ids.ChannelID, ts ids.ThreadTS) core.Msg {
		calls.threadFetches = append(calls.threadFetches, string(ch)+"/"+string(ts))
		return nil
	}}))
	app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
		return string(id) + "-name", "channel", strings.HasPrefix(string(id), "C")
	})
	app.SetActivityService(core.NewActivityService(core.ActivityServiceFuncs{SetRead: func(team ids.TeamID, it core.ActivityItem, read bool) core.Msg {
		calls.setReads = append(calls.setReads, setReadCall{team, it.Key, read})
		return ActivityReadSetMsg{TeamID: string(team), Key: it.Key, Read: read, Err: calls.readErr}
	}}))
	app.Update(ThreadsListLoadedMsg{TeamID: "T1", Summaries: viewThreads()})
	app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: viewActivity()})
	app.Update(ThreadsBadgeUpdatedMsg{TeamID: "T1", UnreadThreads: 2})
	app.Update(ActivityBadgeUpdatedMsg{TeamID: "T1", Total: 2})
	app.setDraftServiceForTest(core.DraftServiceFuncs{Delete: func(team, id string) error {
		calls.deletes = append(calls.deletes, id)
		return calls.deleteErr
	}})
	app.drafts.rows["T1"] = listDrafts()
	pressKey(t, app, keyPress('W'))
	pageURL := pane.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, calls, pageURL
}

// showView shows the named view in slk by its own message, as its
// sidebar row's Enter does, keeping focus in the messages pane.
func showView(app *App, name string) {
	switch name {
	case "threads":
		app.Update(ThreadsViewActivatedMsg{})
	case "drafts":
		app.Update(DraftsViewActivatedMsg{})
	case "activity":
		app.Update(ActivityViewActivatedMsg{})
		app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: viewActivity()})
	}
	app.Update(threadPageNoopMsg{})
}

// viewAct is the page's action of type typ on a view in workspace T1.
func viewAct(typ string, args any) gui.Action {
	return gui.Action{Type: typ, ID: "v1", Target: gui.Target{TeamID: "T1"}, Args: args}
}

// draftsDelete is the page's delete of draft id, naming what its row
// shows now, as the page reads it from the drafts part.
func draftsDelete(a *App, id string) gui.Action {
	shown := ""
	if i := slices.IndexFunc(a.draftListItems, func(d core.Draft) bool { return d.ID == id }); i >= 0 && i < len(a.draftsView.Rows()) {
		shown = draftShown(a.draftsView.Rows()[i])
	}
	return viewAct(gui.ActionDraftsDelete, &gui.DraftsDelete{Draft: id, Shown: shown})
}

// viewState is what an action on a view may change in slk, focus aside.
func viewState(a *App) string {
	ch, ts, _ := a.threadsView.Selected()
	it, _ := a.activityView.SelectedItem()
	draft, _ := a.draftsView.Selected()
	nav := ""
	if n := a.pendingLinkNav; n != nil {
		nav = fmt.Sprintf("%s/%s/%s", n.ChannelID, n.ThreadTS, n.MessageTS)
	}
	row := fmt.Sprint(a.sidebar.IsThreadsSelected(), a.sidebar.IsDraftsSelected(), a.sidebar.IsActivitySelected())
	return fmt.Sprintf("view %v sidebar %+v at %s mode %v active %s thread %v %s/%s threads-at %s/%s activity-at %s drafts-at %d nav %s",
		a.view, a.sidebar.PageViews(), row, a.mode, a.activeChannelID, a.threadVisible, a.threadPanel.ChannelID(), a.threadPanel.ThreadTS(),
		ch, ts, it.Key, draft, nav)
}

// pageRows is the keys of a view part's rows, in order, each with " unread"
// when the page marks it so.
func pageRows(t *testing.T, pageURL, view string) []string {
	t.Helper()
	html := pageParts(t, pageURL, "view-"+view)
	var out []string
	for _, m := range regexp.MustCompile(`<article class="vrow [a-z]+( unread)?" data-key="([^"]+)"`).FindAllStringSubmatch(html, -1) {
		out = append(out, m[2]+m[1])
	}
	return out
}

// Each view's rows on the page are the terminal view's rows: the same
// items in the same order with the same unread marks, and only while
// slk shows the view.
func TestPageViews_RowsAreSlksRows(t *testing.T) {
	app, _, pageURL := viewsApp(t)
	for _, v := range []string{"threads", "activity", "drafts"} {
		if rows := pageRows(t, pageURL, v); len(rows) != 0 {
			t.Errorf("%s: rows %v while slk shows the channel", v, rows)
		}
	}

	showView(app, "threads")
	var want []string
	for _, s := range app.threadsView.Summaries() {
		want = append(want, s.ChannelID+"/"+s.ThreadTS+map[bool]string{true: " unread"}[s.Unread])
	}
	if got := pageRows(t, pageURL, "threads"); len(want) != 3 || !slices.Equal(got, want) {
		t.Errorf("Threads: page %v, slk %v", got, want)
	}

	showView(app, "activity")
	want = nil
	for _, it := range app.activityView.Items() {
		want = append(want, it.Key+map[bool]string{true: " unread"}[it.IsUnread])
	}
	if got := pageRows(t, pageURL, "activity"); len(want) != 3 || !slices.Equal(got, want) {
		t.Errorf("Activity: page %v, slk %v", got, want)
	}
	if rows := pageRows(t, pageURL, "threads"); len(rows) != 0 {
		t.Errorf("Threads still drawn after slk left it: %v", rows)
	}

	showView(app, "drafts")
	want = nil
	for _, d := range app.draftListItems {
		want = append(want, d.ID)
	}
	html := pageParts(t, pageURL, "view-drafts")
	if got := pageRows(t, pageURL, "drafts"); len(want) != 3 || !slices.Equal(got, want) {
		t.Errorf("Drafts: page %v, slk %v", got, want)
	}
	for _, r := range app.draftsView.Rows() {
		if !strings.Contains(html, r.Destination) || !strings.Contains(html, r.Preview) {
			t.Errorf("Drafts: the page lacks the row %q %q:\n%s", r.Destination, r.Preview, html)
		}
	}
}

// The list's Threads, Drafts and Activity rows carry the sidebar's
// counts, and the row of the view slk shows is the current one.
func TestPageViews_ListRows(t *testing.T) {
	app, _, pageURL := viewsApp(t)
	showView(app, "drafts")
	list := pageParts(t, pageURL, "list")
	for _, want := range []string{
		`data-view="threads"><span class="g"`,
		`<span class="num" aria-label="2 unread">2</span>`,
		`<span class="pill" aria-label="2 unread">2</span>`,
		`data-view="drafts" aria-current="page"`,
		`<span class="num quiet" aria-label="3">3</span>`,
		`data-view="activity"`,
	} {
		if !strings.Contains(list, want) {
			t.Errorf("list lacks %q:\n%s", want, list)
		}
	}
	pv := app.sidebar.PageViews()
	if pv.Threads != 2 || pv.Drafts != 3 || pv.Activity != 2 || pv.Active != "drafts" {
		t.Errorf("sidebar counts %+v", pv)
	}
}

// Choosing a view on the page leaves slk as Enter on the view's row in
// its sidebar does (with enter_keeps_focus, which the page always
// keeps): the same view, the same sidebar row, the same thread opened.
func TestPageOpenViewMatchesTheSidebarEnter(t *testing.T) {
	selects := map[string]func(*App){
		"threads":  func(a *App) { a.sidebar.SelectThreadsRow() },
		"drafts":   func(a *App) { a.sidebar.SelectDraftsRow() },
		"activity": func(a *App) { a.sidebar.SelectActivityRow() },
	}
	for _, name := range []string{"threads", "drafts", "activity"} {
		t.Run(name, func(t *testing.T) {
			byKey, keyCalls, _ := viewsApp(t)
			byPage, pageCalls, pageURL := viewsApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.enterKeepsFocus = true
				a.focusedPanel = PanelSidebar
				if name == "threads" { // slk's cursor starts on another row
					a.sidebar.SelectDraftsRow()
				} else {
					a.sidebar.SelectThreadsRow()
				}
			}
			selects[name](byKey)
			for _, m := range drainCmds(byKey.handleEnter()) {
				_, cmd := byKey.Update(m)
				update(byKey, drainCmds(cmd))
			}
			update(byPage, pageAct(t, byPage, viewAct(gui.ActionOpenView, &gui.OpenView{View: name})))
			if k, p := viewState(byKey)+fmt.Sprint(byKey.focusedPanel), viewState(byPage)+fmt.Sprint(byPage.focusedPanel); k != p {
				t.Errorf("Enter left %s\nthe page left %s", k, p)
			}
			if !slices.Equal(keyCalls.threadFetches, pageCalls.threadFetches) {
				t.Errorf("thread fetches: Enter %v, the page %v", keyCalls.threadFetches, pageCalls.threadFetches)
			}
			if byPage.shownPageView() == nil || byPage.shownPageView().name != name {
				t.Errorf("slk shows %v", byPage.view)
			}
			if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
				t.Errorf("outcome %q", got)
			}
		})
	}
}

// Enter on a row on the page opens what Enter on it in slk's view
// opens, through the same path, also the thread slk shows, which Enter
// loads again past slk's dedup; slk's focus
// stays where it was, where slk's own Enter moves it into the thread.
func TestPageThreadsOpenMatchesTheViewsEnter(t *testing.T) {
	for _, c := range []struct {
		name, ch, ts string
		row          int
		closed       bool
	}{
		{"another thread", "D1", "20.0", 2, false},
		{"the thread slk shows", "C1", "1.0", 0, false},
		{"the thread opened last, closed since", "C1", "1.0", 0, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			byKey, keyCalls, _ := viewsApp(t)
			byPage, pageCalls, pageURL := viewsApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.threadsView.GoToTop()
				showView(a, "threads")
				if c.closed {
					a.closeThreadByUser()
				}
			}
			keyCalls.threadFetches, pageCalls.threadFetches = nil, nil
			for range c.row {
				byKey.threadsView.MoveDown()
			}
			update(byKey, drainCmds(byKey.handleEnter()))
			focus := byPage.focusedPanel
			update(byPage, pageAct(t, byPage, gui.Action{Type: gui.ActionThreadsOpen, ID: "v1", Target: gui.Target{TeamID: "T1", ChannelID: c.ch, ThreadTS: c.ts}, Args: &gui.ThreadsOpen{}}))
			if k, p := viewState(byKey), viewState(byPage); k != p {
				t.Errorf("Enter left %s\nthe page left %s", k, p)
			}
			if !byPage.threadVisible || !slices.Equal(pageCalls.threadFetches, []string{c.ch + "/" + c.ts}) || !slices.Equal(keyCalls.threadFetches, pageCalls.threadFetches) {
				t.Errorf("thread shown %v, fetches: Enter %v, the page %v", byPage.threadVisible, keyCalls.threadFetches, pageCalls.threadFetches)
			}
			if byKey.focusedPanel != PanelThread || byPage.focusedPanel != focus {
				t.Errorf("focus: Enter %v, the page %v (was %v)", byKey.focusedPanel, byPage.focusedPanel, focus)
			}
			if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
				t.Errorf("outcome %q", got)
			}
		})
	}
}

// Enter on an Activity item on the page goes where Enter in slk's view
// goes: into the thread of a reply, to the message of a mention, and
// for a reminder it marks the item read; slk's focus stays.
func TestPageActivityOpenMatchesTheViewsEnter(t *testing.T) {
	// a1, a mention, ends its navigation when C2's messages land holding
	// 10.0; the others end at once.
	for i, key := range []string{"a1", "a2", "saved_reminder.1.1.0"} {
		lands := key == "a1"
		t.Run(key, func(t *testing.T) {
			byKey, keyCalls, _ := viewsApp(t)
			byPage, pageCalls, pageURL := viewsApp(t)
			for _, a := range []*App{byKey, byPage} {
				showView(a, "activity")
				a.activityView.GoToTop()
			}
			for range i {
				byKey.activityView.MoveDown()
			}
			focus := byPage.focusedPanel
			for _, m := range drainCmds(byKey.handleEnter()) {
				_, cmd := byKey.Update(m)
				update(byKey, drainCmds(cmd))
			}
			update(byPage, pageAct(t, byPage, viewAct(gui.ActionActivityOpen, &gui.ActivityOpen{Key: key})))
			if k, p := viewState(byKey), viewState(byPage); k != p {
				t.Errorf("Enter left %s\nthe page left %s", k, p)
			}
			if !slices.Equal(keyCalls.threadFetches, pageCalls.threadFetches) || !slices.Equal(keyCalls.setReads, pageCalls.setReads) {
				t.Errorf("calls: Enter %+v, the page %+v", keyCalls, pageCalls)
			}
			if byPage.focusedPanel != focus || byPage.mode != ModeNormal {
				t.Errorf("focus %v mode %v, want %v normal", byPage.focusedPanel, byPage.mode, focus)
			}
			if lands {
				if got := pageOutcomeOf(t, pageURL, "v1"); got != "pending " {
					t.Errorf("outcome %q before the messages land", got)
				}
				if byKey.pendingLinkNav == nil || byPage.pendingLinkNav == nil {
					t.Errorf("a navigation ended before the messages landed: Enter's on %v, the page's on %v", byKey.pendingLinkNav != nil, byPage.pendingLinkNav != nil)
				}
				// C2's messages land holding the mention: Enter's navigation
				// and the page's end in that step.
				loaded := MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{{TS: "10.0", UserID: "U1", Text: "the launch"}}}
				byKey.Update(loaded)
				byPage.Update(loaded)
				if byKey.pendingLinkNav != nil || byPage.pendingLinkNav != nil {
					t.Errorf("the messages landed and a navigation goes on: Enter's %v, the page's %v", byKey.pendingLinkNav != nil, byPage.pendingLinkNav != nil)
				}
			}
			if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
				t.Errorf("outcome %q, want done", got)
			}
		})
	}
}

// Enter on a draft on the page opens its conversation with the draft in
// slk's box, as Enter in slk's Drafts view does; slk's focus stays.
func TestPageDraftsOpenMatchesTheViewsEnter(t *testing.T) {
	byKey, _, _ := viewsApp(t)
	byPage, _, pageURL := viewsApp(t)
	for _, a := range []*App{byKey, byPage} {
		showView(a, "drafts")
		a.draftsView.GoToTop()
	}
	byKey.draftsView.MoveDown()
	focus := byPage.focusedPanel
	keyCmd := byKey.handleEnter()
	keyNav := viewState(byKey)
	update(byKey, drainCmds(keyCmd))
	pageMsgs := pageAct(t, byPage, viewAct(gui.ActionDraftsOpen, &gui.DraftsOpen{Draft: "Dr2"}))
	if p := viewState(byPage); p != keyNav {
		t.Errorf("Enter set %s\nthe page set %s", keyNav, p)
	}
	update(byPage, pageMsgs)
	if k, p := viewState(byKey), viewState(byPage); k != p {
		t.Errorf("Enter left %s\nthe page left %s", k, p)
	}
	if byPage.view != ViewChannels || byPage.activeChannelID != "C3" {
		t.Errorf("view %v channel %q, want the draft's channel", byPage.view, byPage.activeChannelID)
	}
	if byPage.focusedPanel != focus {
		t.Errorf("focus %v, want %v", byPage.focusedPanel, focus)
	}
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
		t.Errorf("outcome %q", got)
	}
}

// U on the page marks the item as slk's U does: at once, then Pending
// until Slack answers. Slack's refusal puts it back and says why; an
// item already as asked is left alone.
func TestPageActivityRead(t *testing.T) {
	app, calls, pageURL := viewsApp(t)
	showView(app, "activity")
	read := func(id, key string, r bool) []tea.Msg {
		act := viewAct(gui.ActionActivityRead, &gui.ActivityRead{Key: key, Read: r})
		act.ID = id
		return pageAct(t, app, act)
	}
	unread := func(key string) bool {
		for _, it := range app.activityView.Items() {
			if it.Key == key {
				return it.IsUnread
			}
		}
		return false
	}

	msgs := read("v1", "a1", true)
	if unread("a1") || len(calls.setReads) != 1 || calls.setReads[0] != (setReadCall{"T1", "a1", true}) {
		t.Fatalf("unread %v calls %+v", unread("a1"), calls.setReads)
	}
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "pending " {
		t.Errorf("before Slack answers: %q", got)
	}
	update(app, msgs)
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
		t.Errorf("after Slack answers: %q", got)
	}

	calls.setReads = nil
	read("v2", "a1", true)
	if len(calls.setReads) != 0 {
		t.Errorf("an item already read was asked again: %+v", calls.setReads)
	}

	calls.readErr = errors.New("not_allowed")
	msgs = read("v3", "a2", false)
	if !unread("a2") {
		t.Fatal("a2 not marked unread at once")
	}
	update(app, msgs)
	if unread("a2") {
		t.Error("Slack's refusal did not put a2 back")
	}
	if got := pageOutcomeOf(t, pageURL, "v3"); got != "failed Slack did not mark it: not_allowed" {
		t.Errorf("after Slack refused: %q", got)
	}
}

// u on the page sets the feed's unread-only filter as slk's u does,
// toward the state the page asks for.
func TestPageActivityUnreadOnly(t *testing.T) {
	app, _, pageURL := viewsApp(t)
	showView(app, "activity")
	pageAct(t, app, viewAct(gui.ActionActivityUnreadOnly, &gui.ActivityUnreadOnly{On: true}))
	if !app.activityView.UnreadOnly() {
		t.Fatal("unread only is off")
	}
	again := viewAct(gui.ActionActivityUnreadOnly, &gui.ActivityUnreadOnly{On: true})
	again.ID = "v2"
	pageAct(t, app, again)
	if !app.activityView.UnreadOnly() {
		t.Error("asking again turned it off")
	}
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
		t.Errorf("outcome %q", got)
	}
	if html := pageParts(t, pageURL, "view-activity"); !strings.Contains(html, `data-unread-only`) {
		t.Errorf("the page does not say the filter is on:\n%s", html)
	}
}

// Delete on the page deletes the draft as slk's d then yes does,
// without slk's prompt: Pending until Slack answers, Done after; Slack's
// refusal says why.
func TestPageDraftsDelete(t *testing.T) {
	app, calls, pageURL := viewsApp(t)
	showView(app, "drafts")
	mode := app.mode
	if html := pageParts(t, pageURL, "view-drafts"); !strings.Contains(html, `data-key="Dr1" data-shown="`+draftShown(app.draftsView.Rows()[0])+`"`) {
		t.Fatalf("the row does not name what it shows:\n%s", html)
	}
	msgs := pageAct(t, app, draftsDelete(app, "Dr1"))
	if !slices.Equal(calls.deletes, []string{"Dr1"}) || app.mode != mode {
		t.Fatalf("deletes %v mode %v", calls.deletes, app.mode)
	}
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "pending " {
		t.Errorf("before Slack answers: %q", got)
	}
	update(app, msgs)
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
		t.Errorf("after Slack answers: %q", got)
	}

	calls.deleteErr = errors.New("draft_not_found")
	act := draftsDelete(app, "Dr2")
	act.ID = "v2"
	update(app, pageAct(t, app, act))
	if got := pageOutcomeOf(t, pageURL, "v2"); got != "failed Slack did not delete the draft: draft_not_found" {
		t.Errorf("after Slack refused: %q", got)
	}
}

// A delete of a draft whose row no longer shows what the page showed is
// refused and Slack is asked nothing: the draft was edited (on another
// device) after the page asked, or the page named no row at all. Its age
// moving on is no change.
func TestPageDraftsDeleteRefusesADraftThatChanged(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(a *App)
		shown  func(a *App, was string) string
		ok     bool
	}{
		{"edited", func(a *App) { a.draftListItems[0].Text = "a new text from another device"; a.refreshDraftList() }, func(_ *App, was string) string { return was }, false},
		{"named nothing", nil, func(*App, string) string { return "" }, false},
		{"older", func(a *App) {
			a.now = func() time.Time { return time.Now().Add(3 * time.Hour) }
			a.refreshDraftList()
		}, func(_ *App, was string) string { return was }, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, calls, pageURL := viewsApp(t)
			showView(app, "drafts")
			act := draftsDelete(app, "Dr1")
			was := act.Args.(*gui.DraftsDelete).Shown
			if c.change != nil {
				c.change(app)
			}
			act.Args.(*gui.DraftsDelete).Shown = c.shown(app, was)
			pageAct(t, app, act)
			got := pageOutcomeOf(t, pageURL, "v1")
			if c.ok {
				if got != "pending " || !slices.Equal(calls.deletes, []string{"Dr1"}) {
					t.Errorf("outcome %q, deletes %v", got, calls.deletes)
				}
				return
			}
			if want := "refused That draft changed since the page showed it, so nothing was deleted. Look at it again."; got != want || len(calls.deletes) != 0 {
				t.Errorf("outcome %q, want %q; deletes %v", got, want, calls.deletes)
			}
		})
	}
}

// Every action on a view is refused, with nothing called and slk left
// as it was, when it names another workspace, a view slk no longer
// shows, or an item the view no longer holds; and those that move what
// slk shows are refused while slk is busy in the terminal.
func TestPageViews_Refusals(t *testing.T) {
	threadsOpen := func(ch, ts string) gui.Action {
		return gui.Action{Type: gui.ActionThreadsOpen, ID: "v1", Target: gui.Target{TeamID: "T1", ChannelID: ch, ThreadTS: ts}, Args: &gui.ThreadsOpen{}}
	}
	other := func(act gui.Action) gui.Action { act.Target.TeamID = "T2"; return act }
	writing := func(a *App) {
		a.focusedPanel = PanelThread
		a.threadVisible = true
		a.SetMode(ModeInsert)
		a.threadCompose.Focus() // insert mode has the cursor in its box
		a.threadCompose.SetValue("half a thought")
	}
	picker := func(a *App) { a.SetMode(ModeChannelFinder) }
	for _, c := range []struct {
		name  string
		shows string
		setup func(*App)
		act   gui.Action
		why   string
	}{
		{"open-view: no such view", "", nil, viewAct(gui.ActionOpenView, &gui.OpenView{View: "pins"}), "slk has no such view, so nothing was opened."},
		{"open-view: other workspace", "", nil, other(viewAct(gui.ActionOpenView, &gui.OpenView{View: "threads"})), "slk has switched to another workspace, so nothing was done."},
		{"open-view: writing", "", writing, viewAct(gui.ActionOpenView, &gui.OpenView{View: "threads"}), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"open-view: picker", "", picker, viewAct(gui.ActionOpenView, &gui.OpenView{View: "activity"}), "slk has a prompt or picker open. Close it there first."},
		{"threads-open: not shown", "activity", nil, threadsOpen("C1", "1.0"), "slk no longer shows Threads, so nothing was done."},
		{"threads-open: gone", "threads", nil, threadsOpen("C9", "1.0"), "That thread is no longer in slk's Threads view, so nothing was opened."},
		{"threads-open: other workspace", "threads", nil, other(threadsOpen("C1", "1.0")), "slk has switched to another workspace, so nothing was done."},
		{"threads-open: writing in the thread", "threads", writing, threadsOpen("C2", "10.0"), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"threads-open: picker", "threads", picker, threadsOpen("C2", "10.0"), "slk has a prompt or picker open. Close it there first."},
		{"activity-open: not shown", "threads", nil, viewAct(gui.ActionActivityOpen, &gui.ActivityOpen{Key: "a1"}), "slk no longer shows Activity, so nothing was done."},
		{"activity-open: gone", "activity", nil, viewAct(gui.ActionActivityOpen, &gui.ActivityOpen{Key: "a9"}), "That item is no longer in slk's Activity view, so nothing was done."},
		{"activity-open: writing", "activity", writing, viewAct(gui.ActionActivityOpen, &gui.ActivityOpen{Key: "a1"}), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"activity-read: gone", "activity", nil, viewAct(gui.ActionActivityRead, &gui.ActivityRead{Key: "a9", Read: true}), "That item is no longer in slk's Activity view, so nothing was done."},
		{"activity-unread-only: not shown", "drafts", nil, viewAct(gui.ActionActivityUnreadOnly, &gui.ActivityUnreadOnly{On: true}), "slk no longer shows Activity, so nothing was done."},
		{"drafts-open: gone", "drafts", nil, viewAct(gui.ActionDraftsOpen, &gui.DraftsOpen{Draft: "Dr9"}), "That draft is no longer in slk's Drafts view, so nothing was done."},
		{"drafts-open: no recipient", "drafts", nil, viewAct(gui.ActionDraftsOpen, &gui.DraftsOpen{Draft: "Dr3"}), "This draft has no recipient, so slk has nowhere to open it."},
		{"drafts-open: writing", "drafts", writing, viewAct(gui.ActionDraftsOpen, &gui.DraftsOpen{Draft: "Dr1"}), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"drafts-delete: not shown", "threads", nil, viewAct(gui.ActionDraftsDelete, &gui.DraftsDelete{Draft: "Dr1"}), "slk no longer shows Drafts, so nothing was done."},
		{"drafts-delete: other workspace", "drafts", nil, other(viewAct(gui.ActionDraftsDelete, &gui.DraftsDelete{Draft: "Dr1"})), "slk has switched to another workspace, so nothing was done."},
		{"drafts-delete: writing", "drafts", writing, viewAct(gui.ActionDraftsDelete, &gui.DraftsDelete{Draft: "Dr1"}), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"drafts-delete: picker", "drafts", picker, viewAct(gui.ActionDraftsDelete, &gui.DraftsDelete{Draft: "Dr1"}), "slk has a prompt or picker open. Close it there first."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, calls, pageURL := viewsApp(t)
			if c.shows != "" {
				showView(app, c.shows)
			}
			calls.threadFetches = nil
			if c.setup != nil {
				c.setup(app)
			}
			before, focus, text := viewState(app), app.focusedPanel, app.threadCompose.Value()
			msgs := pageAct(t, app, c.act)
			if len(msgs) != 0 || len(calls.threadFetches)+len(calls.setReads)+len(calls.deletes) != 0 {
				t.Errorf("slk acted: msgs %v calls %+v", msgs, calls)
			}
			if after := viewState(app); after != before || app.focusedPanel != focus || app.threadCompose.Value() != text {
				t.Errorf("slk moved:\n%s focus %v text %q\n%s focus %v text %q", before, focus, text, after, app.focusedPanel, app.threadCompose.Value())
			}
			if got, want := pageOutcomeOf(t, pageURL, "v1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// A cursor move in slk's own view renders nothing of the view or the
// list for the page, with a page reading: something changed behind the
// view's back, which moves none of its versions, stays as the page drew
// it. A change to the view's rows does reach the page. (A move in the
// Threads view also opens the thread under the cursor in slk, which the
// page's thread follows, and reads it, which changes the row: the
// threads here are read.)
func TestPageViews_CursorMovesRenderNothing(t *testing.T) {
	for _, c := range []struct {
		view string
		// behind changes what the view's part draws from without moving
		// any version; hidden is what a render would then show.
		behind func(*App)
		hidden string
		change func(*App)
		shows  string
	}{
		{"threads", func(a *App) { a.threadPanel.ChannelNames()["D1"] = "renamed behind" }, "renamed behind", func(a *App) {
			a.Update(ThreadsListLoadedMsg{TeamID: "T1", Summaries: append(viewThreads(), core.ThreadSummary{ChannelID: "C2", ChannelName: "kiosk", ThreadTS: "30.0", ParentTS: "30.0", ParentText: "a new thread"})})
		}, "a new thread"},
		{"activity", func(a *App) { a.threadPanel.ChannelNames()["C9"] = "renamed behind" }, "renamed behind",
			func(a *App) { a.activityView.SetItemRead("a1", true) }, `data-key="a1" data-read="true"`},
		{"drafts", func(a *App) { a.draftListItems[0].Key.ChannelID = "" }, `data-key="Dr1" data-closed`, func(a *App) {
			a.drafts.rows["T1"] = listDrafts()[:1]
			a.refreshDraftList()
		}, `data-key="Dr1"`},
	} {
		t.Run(c.view, func(t *testing.T) {
			app, _, _ := viewsApp(t)
			app.threadPanel.SetChannelNames(map[string]string{"D1": "Dana", "C9": "ops"})
			if c.view == "threads" {
				read := viewThreads()
				for i := range read {
					read[i].Unread = false
				}
				app.Update(ThreadsListLoadedMsg{TeamID: "T1", Summaries: read})
			}
			showView(app, c.view)
			if c.view == "activity" {
				app.activityView.SetBodies(map[string]core.ActivityMessage{core.ActivityMsgKey("C2", "10.0"): {Text: "see <#C9>", UserID: "U1"}})
				app.Update(threadPageNoopMsg{})
			}
			app.View()
			part := "view-" + c.view
			versions := func() string {
				v := app.threadPage.store.Versions()
				return fmt.Sprint(v[part], v["list"])
			}
			before := versions()
			c.behind(app)
			for i, k := range []rune{'j', 'j', 'k', 'G', 'g', 'g'} {
				app.Update(keyPress(k))
				app.View()
				if now := versions(); now != before {
					t.Fatalf("key %d (%c) rendered the view or the list again: %s -> %s", i, k, before, now)
				}
			}
			if html, _, _ := app.threadPage.store.Part(part); strings.Contains(html, c.hidden) {
				t.Fatalf("a cursor move rendered the view again:\n%s", html)
			}
			c.change(app)
			app.Update(threadPageNoopMsg{})
			html, _, _ := app.threadPage.store.Part(part)
			if versions() == before || !strings.Contains(html, c.shows) {
				t.Errorf("a change to the rows did not reach the page:\n%s", html)
			}
		})
	}
}

// BenchmarkPageViewsCursorMove is one j or k in slk's Activity view
// holding a full feed (activityFeedPageLimit items) and in its Threads
// view holding 500 threads, with no page, and with a page open and
// reading. A move in the Threads view also opens the thread under the
// cursor, in slk and on the page.
func BenchmarkPageViewsCursorMove(b *testing.B) {
	now := time.Now().Unix()
	sums := make([]core.ThreadSummary, 500)
	for i := range sums {
		ts := fmt.Sprintf("%d.000100", now-int64(i)*60)
		sums[i] = core.ThreadSummary{ChannelID: fmt.Sprintf("C%d", i%9), ChannelName: fmt.Sprintf("room-%d", i%9), ChannelType: "channel",
			ThreadTS: ts, ParentTS: ts, ParentUserID: "U1", ParentText: fmt.Sprintf("thread %d about *the totals*", i), ReplyCount: i % 7, LastReplyTS: ts}
	}
	items := make([]core.ActivityItem, activityFeedPageLimit)
	for i := range items {
		ts := fmt.Sprintf("%d.000100", now-int64(i)*60)
		items[i] = core.ActivityItem{Key: fmt.Sprintf("k%d", i), Type: "at_user", ChannelID: fmt.Sprintf("C%d", i%9), TS: ts, FeedTS: ts, AuthorID: "U1", IsUnread: i%5 == 0}
	}
	for _, view := range []string{"activity", "threads"} {
		for _, open := range []bool{false, true} {
			b.Run(fmt.Sprintf("view=%s/page_open=%v", view, open), func(b *testing.B) {
				app := newTestApp(b, withSize(160, 50), withActiveTeam("T1"), withThreadsView(sums))
				calls := installThreadPagePane(b, app)
				if view == "threads" {
					app.Update(ThreadsViewActivatedMsg{})
				} else {
					app.Update(ActivityViewActivatedMsg{})
					app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: items})
				}
				app.View()
				if open {
					_, cmd := app.Update(keyPress('W'))
					for _, m := range drainCmds(cmd) {
						app.Update(m)
					}
					readThreadPage(b, app, calls.opens[0].url)
				}
				app.Update(keyPress('j'))
				b.ResetTimer()
				for i := 0; i < b.N; i++ {
					k := 'k'
					if i%2 == 1 {
						k = 'j'
					}
					app.Update(keyPress(k))
				}
			})
		}
	}
}
