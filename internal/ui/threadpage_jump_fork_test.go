package ui

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// jumpFinder is what slk's channel finder holds in the jump tests: the
// sidebar's conversations as the workspace context lists them, a channel
// the user never visited, and an older remote answer's channel the user
// is not in, as the terminal's finder keeps it until the next search.
var jumpFinder = []core.ChannelFinderItem{
	{ID: "C1", Name: "kiosk-app", Type: "channel", Joined: true, LastVisited: 50},
	{ID: "C2", Name: "launch-checklist", Type: "channel", Joined: true, LastVisited: 40},
	{ID: "C3", Name: "pricing-review", Type: "private", Joined: true, LastVisited: 30},
	{ID: "C8", Name: "announcements", Type: "channel", Joined: true},
	{ID: "D1", Name: "Ines Okafor", Type: "dm", Presence: "active", DMUserID: "U1", Joined: true, LastVisited: 45},
	{ID: "G1", Name: "Dario, Soren", Type: "group_dm", Joined: true, LastVisited: 10},
	{ID: "A1", Name: "Dockhand", Type: "app", Joined: true},
	{ID: "C5", Name: "station-hardware", Type: "channel", Joined: true, LastVisited: 20},
	{ID: "C7", Name: "launch-retro", Type: "channel"},
}

// jumpRemote is what Slack's channel search knows: channels the user is
// not in among them.
var jumpRemote = []core.ChannelFinderItem{
	{ID: "C2", Name: "launch-checklist", Type: "channel", Joined: true},
	{ID: "C9", Name: "launch-party", Type: "channel"},
	{ID: "C10", Name: "station-wifi", Type: "channel"},
	{ID: "C11", Name: "kiosk-legacy", Type: "channel"},
}

// jumpCalls records what reached the fake channel service.
type jumpCalls struct {
	searched []string
	joined   []string
}

// jumpApp is listApp's App with jumpFinder in slk's channel finder, and a
// channel service whose remote search answers from jumpRemote and whose
// join always succeeds, both recorded.
func jumpApp(t testing.TB) (*App, string, *jumpCalls) {
	t.Helper()
	reads := &listReads{state: map[string]core.ReadState{
		"C2": {HasUnread: true, MentionCount: 2},
		"C3": {HasUnread: true},
		"D1": {HasUnread: true, MentionCount: 1},
	}}
	app, pageURL := listApp(t, reads, listItems...)
	calls := &jumpCalls{}
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		SearchRemote: func(query string) []core.ChannelFinderItem {
			calls.searched = append(calls.searched, query)
			var out []core.ChannelFinderItem
			for _, it := range jumpRemote {
				if strings.Contains(it.Name, query) {
					out = append(out, it)
				}
			}
			return out
		},
		Join: func(id ids.ChannelID, name string) core.Msg {
			calls.joined = append(calls.joined, string(id))
			return ChannelJoinedMsg{ID: string(id), Name: name}
		},
		Lookup: func(id ids.ChannelID) (string, string, bool) {
			for _, it := range listItems {
				if it.ID == string(id) {
					return it.Name, it.Type, true
				}
			}
			return "", "", false
		},
	}))
	app.channelFinder.SetItems(slices.Clone(jumpFinder))
	return app, pageURL, calls
}

func jumpList(id string) gui.Action {
	return gui.Action{Type: gui.ActionJumpList, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &struct{}{}}
}

func jumpTo(id, team, channel string) gui.Action {
	return gui.Action{Type: gui.ActionJump, ID: id, Target: gui.Target{TeamID: team, ChannelID: channel}, Args: &gui.JumpTo{}}
}

// jumpGet asks slk's server for Jump's rows for q as the page does: a
// GET ranks slk's copy, and with remote a POST from the page's origin
// has slk ask Slack first.
func jumpGet(t testing.TB, pageURL, q string, remote bool) *http.Response {
	t.Helper()
	u := pageURL + "jump?q=" + url.QueryEscape(q)
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	if remote {
		req, _ = http.NewRequest(http.MethodPost, u, strings.NewReader("{}"))
		origin, _ := url.Parse(pageURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://"+origin.Host)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

// jumpRows is the ids the page's Jump lists for q, from slk's server.
func jumpRows(t testing.TB, pageURL, q string, remote bool) []string {
	t.Helper()
	resp := jumpGet(t, pageURL, q, remote)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET jump: %d", resp.StatusCode)
	}
	var got struct {
		Rows []struct{ ID, Group, HTML string }
	}
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	out := make([]string, len(got.Rows))
	for i, r := range got.Rows {
		out[i] = r.ID
	}
	return out
}

// typeIntoTerminalFinder opens slk's finder with Ctrl+T and types q into
// it key by key, through App.Update.
func typeIntoTerminalFinder(app *App, q string) {
	app.Update(tea.KeyPressMsg{Code: 't', Mod: tea.ModCtrl})
	for _, r := range q {
		app.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
}

// pauseTerminalFinder is the typing pause: the debounce tick for the
// query typed, and the remote answer it brings.
func pauseTerminalFinder(app *App) {
	_, cmd := app.Update(channelSearchDebounceMsg{query: app.channelFinder.Query(), gen: app.pendingChannelSearchGen})
	update(app, drainCmds(cmd))
}

// updateJoining is update, and for a join slk's answer to it: the switch
// the join's reducer sends.
func updateJoining(app *App, msgs []tea.Msg) {
	for _, m := range msgs {
		_, cmd := app.Update(m)
		switch m.(type) {
		case ChannelJoinedMsg, pageJumpJoinedMsg:
			update(app, drainCmds(cmd))
		}
	}
}

func jumpIDs(items []core.ChannelFinderItem) []string {
	out := make([]string, len(items))
	for i, it := range items {
		out[i] = it.ID
	}
	return out
}

// For the same letters, the page's Jump lists what slk's finder lists,
// in its order: before the typing pause (the rows the finder holds), and
// after it (with what Slack's channel search found), unread first and
// the Threads row on top when nothing is typed.
func TestPageJumpMatchesTheTerminalFinder(t *testing.T) {
	for _, q := range []string{"", "l", "la", "lau", "launch-p", "st", "ok", "kio", "zz", "in"} {
		t.Run(q, func(t *testing.T) {
			term, _, _ := jumpApp(t)
			typeIntoTerminalFinder(term, q)
			if term.mode != ModeChannelFinder {
				t.Fatalf("the terminal's finder is not open: mode %v", term.mode)
			}
			beforePause := jumpIDs(term.channelFinder.FilteredItems())
			if q != "" {
				pauseTerminalFinder(term)
			}
			afterPause := jumpIDs(term.channelFinder.FilteredItems())

			page, pageURL, calls := jumpApp(t)
			update(page, pageAct(t, page, jumpList("j1")))
			if got := jumpRows(t, pageURL, q, false); !slices.Equal(got, beforePause) {
				t.Errorf("before the pause the page lists %v\nthe terminal lists  %v", got, beforePause)
			}
			if got := jumpRows(t, pageURL, q, true); !slices.Equal(got, afterPause) {
				t.Errorf("after the pause the page lists %v\nthe terminal lists  %v", got, afterPause)
			}
			if want := []string{q}; q == "" {
				if len(calls.searched) != 0 {
					t.Errorf("an empty Jump asked Slack: %v", calls.searched)
				}
			} else if !slices.Equal(calls.searched, want) {
				t.Errorf("the page asked Slack %v, want %v", calls.searched, want)
			}
		})
	}
}

// The page's Jump leaves slk's own finder as it was: closed, with no
// query typed, and holding the rows it held.
func TestPageJump_LeavesSlksFinderAlone(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	update(app, pageAct(t, app, jumpList("j1")))
	jumpRows(t, pageURL, "launch", true)
	if app.mode != ModeNormal || app.channelFinder.IsVisible() || app.channelFinder.Query() != "" {
		t.Errorf("slk's finder moved: mode %v, open %v, query %q", app.mode, app.channelFinder.IsVisible(), app.channelFinder.Query())
	}
	if got := jumpIDs(app.channelFinder.Items()); !slices.Equal(got[1:], jumpIDs(jumpFinder)) {
		t.Errorf("slk's finder holds %v", got)
	}
}

// A row draws as the page's list draws it, its matched letters
// underlined, its section named once something is typed, and a channel
// the user is not in says so.
func TestPageJump_RowsLookLikeTheList(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	update(app, pageAct(t, app, jumpList("j1")))
	resp := jumpGet(t, pageURL, "la", true)
	var got struct {
		Rows []struct{ ID, Group, HTML string }
	}
	_ = json.NewDecoder(resp.Body).Decode(&got)
	resp.Body.Close()
	html := map[string]string{}
	for _, r := range got.Rows {
		html[r.ID] = r.Group + " " + r.HTML
	}
	for id, want := range map[string]string{
		"C2": `lead <span class="g" aria-hidden="true">#</span><span class="nm"><u>la</u>unch-checklist</span><span class="sec">Channels</span><span class="pill" aria-label="2 mentions">2</span>`,
		"C9": `other <span class="g" aria-hidden="true">#</span><span class="nm"><u>la</u>unch-party</span><span class="why">Not joined</span>`,
	} {
		if html[id] != want {
			t.Errorf("row %s is\n%s\nwant\n%s", id, html[id], want)
		}
	}
}

// Enter on a row of the page's Jump changes slk as Enter on the same row
// of slk's finder does: a conversation the user is in is shown, one they
// are not in is joined and then shown, and the Threads row shows the
// Threads view. The terminal's finder closes into normal mode and moves
// the focus to the messages; the page leaves both where they were.
func TestPageJumpMatchesTheFindersEnter(t *testing.T) {
	for _, c := range []struct{ q, id string }{
		{"lau", "C2"},
		{"in", "D1"},
		{"launch-p", "C9"},
		{"", "__slk_view_threads"},
		{"station-h", "C5"},
	} {
		t.Run(c.id, func(t *testing.T) {
			term, _, termCalls := jumpApp(t)
			term.focusedPanel = PanelSidebar
			typeIntoTerminalFinder(term, c.q)
			if c.q != "" {
				pauseTerminalFinder(term)
			}
			if first := term.channelFinder.FilteredItems(); len(first) == 0 || first[0].ID != c.id {
				t.Fatalf("the finder's first row for %q is not %s: %v", c.q, c.id, jumpIDs(first))
			}
			_, cmd := term.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
			updateJoining(term, drainCmds(cmd))

			page, pageURL, pageCalls := jumpApp(t)
			page.focusedPanel = PanelSidebar
			update(page, pageAct(t, page, jumpList("j1")))
			if rows := jumpRows(t, pageURL, c.q, c.q != ""); len(rows) == 0 || rows[0] != c.id {
				t.Fatalf("the page's first row for %q is not %s: %v", c.q, c.id, rows)
			}
			updateJoining(page, pageAct(t, page, jumpTo("j2", "T1", c.id)))

			state := func(a *App) string {
				return fmt.Sprintf("active %s thread %v view %v sidebar %s", a.activeChannelID, a.threadVisible, a.view, a.sidebar.SelectedID())
			}
			if state(term) != state(page) {
				t.Errorf("the finder's Enter left %s\nthe page's left        %s", state(term), state(page))
			}
			if want := c.id; c.q == "" && page.view != ViewThreads || c.q != "" && page.activeChannelID != want {
				t.Errorf("the page's jump went nowhere: %s", state(page))
			}
			if !slices.Equal(termCalls.joined, pageCalls.joined) {
				t.Errorf("the finder joined %v, the page %v", termCalls.joined, pageCalls.joined)
			}
			if page.mode != ModeNormal || page.focusedPanel != PanelSidebar {
				t.Errorf("the page moved slk: mode %v, focus %v", page.mode, page.focusedPanel)
			}
			if got := pageOutcomeOf(t, pageURL, "j2"); got != "done " {
				t.Errorf("outcome %q", got)
			}
		})
	}
}

// A join Slack refuses says why on the page, and slk switches nowhere.
func TestPageJump_AFailedJoinSaysWhy(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		SearchRemote: func(string) []core.ChannelFinderItem { return jumpRemote },
		Join: func(id ids.ChannelID, name string) core.Msg {
			return ChannelJoinFailedMsg{ID: string(id), Name: name, Err: fmt.Errorf("is_archived")}
		},
	}))
	update(app, pageAct(t, app, jumpList("j1")))
	jumpRows(t, pageURL, "party", true)
	msgs := pageAct(t, app, jumpTo("j2", "T1", "C9"))
	if got := pageOutcomeOf(t, pageURL, "j2"); got != "pending " {
		t.Errorf("before Slack answers: %q", got)
	}
	update(app, msgs)
	if got, want := pageOutcomeOf(t, pageURL, "j2"), "failed Slack did not let you join it (is_archived)."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
	if app.activeChannelID != "C1" {
		t.Errorf("slk switched to %s", app.activeChannelID)
	}
}

// What slk does not know in the workspace the page names, and a
// workspace slk left, are refused, and nothing is opened or joined.
func TestPageJump_RefusesWhatSlkDoesNotKnow(t *testing.T) {
	for _, c := range []struct{ team, channel, why string }{
		{"T2", "C2", "slk has switched to another workspace, so nothing was done."},
		{"T1", "C404", "slk has no such conversation in this workspace, so nothing was opened."},
		{"T1", "C9", "slk has no such conversation in this workspace, so nothing was opened."}, // Slack knows it, but no search of the page's found it
		{"T1", "", "slk has no such conversation in this workspace, so nothing was opened."},
	} {
		t.Run(c.team+"/"+c.channel, func(t *testing.T) {
			app, pageURL, calls := jumpApp(t)
			update(app, pageAct(t, app, jumpList("j1")))
			msgs := pageAct(t, app, jumpTo("j2", c.team, c.channel))
			update(app, msgs)
			if app.activeChannelID != "C1" || !app.threadVisible || len(calls.joined) != 0 {
				t.Errorf("slk moved: active %s, thread %v, joined %v", app.activeChannelID, app.threadVisible, calls.joined)
			}
			if got, want := pageOutcomeOf(t, pageURL, "j2"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// While slk is busy in the terminal the page's Jump opens nothing, with
// the words the list's open uses, and the terminal's mode, focus and
// typed text stay as they were.
func TestPageJump_LeavesABusyTerminalAlone(t *testing.T) {
	for _, c := range []struct {
		name  string
		setup func(*App)
		why   string
	}{
		{"writing", func(a *App) {
			a.focusedPanel = PanelMessages
			a.SetMode(ModeInsert)
			a.compose.SetValue("half a thought")
		}, "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"picker", func(a *App) { a.SetMode(ModeChannelFinder) }, "slk has a prompt or picker open. Close it there first."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, calls := jumpApp(t)
			update(app, pageAct(t, app, jumpList("j1")))
			jumpRows(t, pageURL, "party", true)
			c.setup(app)
			mode, focus, text := app.mode, app.focusedPanel, app.compose.Value()
			for _, id := range []string{"C2", "C9"} {
				update(app, pageAct(t, app, jumpTo("j-"+id, "T1", id)))
				if got, want := pageOutcomeOf(t, pageURL, "j-"+id), "refused "+c.why; got != want {
					t.Errorf("%s: outcome %q, want %q", id, got, want)
				}
			}
			if app.activeChannelID != "C1" || len(calls.joined) != 0 {
				t.Errorf("slk opened it: active %s, joined %v", app.activeChannelID, calls.joined)
			}
			if app.mode != mode || app.focusedPanel != focus || app.compose.Value() != text {
				t.Errorf("mode %v focus %v text %q, want %v %v %q", app.mode, app.focusedPanel, app.compose.Value(), mode, focus, text)
			}
		})
	}
}

// Nothing of Jump is read or copied before a page opens it, and a cursor
// move after that feeds nothing.
func TestPageJump_NothingBeforeItOpens(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	resp, err := http.Get(pageURL + "jump?q=")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound {
		t.Errorf("before Jump opened: %d, want 404", resp.StatusCode)
	}
	update(app, pageAct(t, app, jumpList("j1")))
	_, v1, _ := app.threadPage.store.Part("jump")
	app.Update(keyPress('j'))
	app.Update(keyPress('k'))
	if _, v2, _ := app.threadPage.store.Part("jump"); v2 != v1 {
		t.Errorf("a cursor move fed Jump: version %d, then %d", v1, v2)
	}
	update(app, pageAct(t, app, jumpList("j2")))
	if _, v3, _ := app.threadPage.store.Part("jump"); v3 == v1 {
		t.Errorf("a second open did not feed Jump again")
	}
}

// Jump's actions reach slk through the server, with the write checks
// every action passes.
func TestPageJump_ArrivesThroughTheServer(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	app.threadPage.joined = make(chan struct{}, 1)
	u, _ := url.Parse(pageURL)
	for _, body := range []string{
		`{"type":"jump-list","id":"j1","team":"T1","channel":"","thread":"","message":""}`,
		`{"type":"jump","id":"j2","team":"T1","channel":"C2","thread":"","message":""}`,
	} {
		listen := app.listenThreadPage()
		req, _ := http.NewRequest(http.MethodPost, pageURL+"action", strings.NewReader(withCounter(t, app, body)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://"+u.Host)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusAccepted {
			t.Fatalf("POST %s: %d", body, resp.StatusCode)
		}
		m := listen()
		_, cmd := app.Update(m)
		app.threadPage.joined <- struct{}{}
		update(app, drainCmds(cmd))
	}
	if app.activeChannelID != "C2" {
		t.Errorf("active %q, want C2", app.activeChannelID)
	}
}

// With slk's focus in the thread, a jump that closes the thread gives
// the focus to the messages, as opening a conversation from the list
// does: the focus never stays on a thread no longer shown.
func TestPageJump_FocusLeavesAThreadItClosed(t *testing.T) {
	for _, c := range []struct{ q, id string }{{"lau", "C2"}, {"launch-p", "C9"}} {
		t.Run(c.id, func(t *testing.T) {
			app, pageURL, _ := jumpApp(t)
			app.focusedPanel = PanelThread
			update(app, pageAct(t, app, jumpList("j1")))
			jumpRows(t, pageURL, c.q, true)
			updateJoining(app, pageAct(t, app, jumpTo("j2", "T1", c.id)))
			if app.activeChannelID != c.id || app.threadVisible || app.focusedPanel != PanelMessages {
				t.Errorf("active %s, thread %v, focus %v", app.activeChannelID, app.threadVisible, app.focusedPanel)
			}
		})
	}
}

// Slack's last answer stays in the list as the letters change, as it
// stays in slk's finder until the next answer: typing on after a pause
// lists the channels found for the letters before it.
func TestPageJumpKeepsTheLastAnswerAsTheFinderDoes(t *testing.T) {
	term, _, _ := jumpApp(t)
	typeIntoTerminalFinder(term, "la")
	pauseTerminalFinder(term)
	for _, r := range "un" {
		term.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
	want := jumpIDs(term.channelFinder.FilteredItems())
	if !slices.Contains(want, "C9") {
		t.Fatalf("precondition: the finder dropped the answer for la: %v", want)
	}
	page, pageURL, _ := jumpApp(t)
	update(page, pageAct(t, page, jumpList("j1")))
	jumpRows(t, pageURL, "la", true)
	if got := jumpRows(t, pageURL, "laun", false); !slices.Equal(got, want) {
		t.Errorf("the page lists %v\nthe terminal lists %v", got, want)
	}
}

// jumpBenchApp is a page reading slk with 300 conversations in its
// sidebar and in its finder.
func jumpBenchApp(b *testing.B) *App {
	reads := &listReads{state: map[string]core.ReadState{"C010": {HasUnread: true}}}
	items := listBenchItems(300)
	app, _ := listApp(b, reads, items...)
	finder := make([]core.ChannelFinderItem, len(items))
	for i, it := range items {
		finder[i] = core.ChannelFinderItem{ID: it.ID, Name: it.Name, Type: it.Type, Joined: true, LastVisited: int64(i)}
	}
	app.channelFinder.SetItems(finder)
	return app
}

// BenchmarkPageJumpOpen is what one open of the page's Jump costs slk's
// update loop: the jump-list action and the feed it starts, which copies
// the finder and the list's looks.
func BenchmarkPageJumpOpen(b *testing.B) {
	app := jumpBenchApp(b)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		app.Update(pageActionMsg(app, jumpList(fmt.Sprint("b", i))))
	}
}

// BenchmarkPageJumpSearch is one search of the page's Jump, which runs
// on the server's goroutine: the finder's ranking for two letters over
// 300 conversations, each row drawn.
func BenchmarkPageJumpSearch(b *testing.B) {
	app := jumpBenchApp(b)
	find := app.pageJumpFind(&jumpFound{items: map[string]core.ChannelFinderItem{}})
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		find("ch", false)
	}
}
