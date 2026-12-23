package ui

import (
	"fmt"
	"net/http"
	"net/url"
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

// moveCalls is what reached the fake channel service in the move tests,
// in order: "fetch C2", "join C7", "mark C2".
type moveCalls []string

// moveApp is jumpApp's App (listApp's sidebar, with C2, C3 and D1 unread
// and C2 and D1 mentioning the reader, thread C1/1.0 open, the page
// reading) with a channel service that records each fetch, join and
// mark read, a workspace domain for links, and the browser recorded.
func moveApp(t testing.TB) (*App, string, *moveCalls) {
	t.Helper()
	app, pageURL, _ := jumpApp(t)
	calls := &moveCalls{}
	lookup := func(id ids.ChannelID) (string, string, bool) {
		for _, it := range jumpFinder {
			if it.ID == string(id) {
				return it.Name, it.Type, true
			}
		}
		return "", "", false
	}
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		Fetch: func(id ids.ChannelID, _ string) core.Msg {
			*calls = append(*calls, "fetch "+string(id))
			return nil
		},
		MarkRead: func(id ids.ChannelID, _ ids.MessageTS) core.Msg {
			*calls = append(*calls, "mark "+string(id))
			return nil
		},
		Join: func(id ids.ChannelID, name string) core.Msg {
			*calls = append(*calls, "join "+string(id))
			return ChannelJoinedMsg{ID: string(id), Name: name}
		},
		Lookup: lookup,
	}))
	app.workspaceDomains["T1"] = "tidewater"
	app.browserOpener = func(url string) tea.Cmd {
		*calls = append(*calls, "browser "+url)
		return nil
	}
	return app, pageURL, calls
}

func walk(typ, id string, step int) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.Walk{Step: step}}
}

// moveState is what a move leaves in slk that the key and the page must
// agree on.
func moveState(a *App) string {
	return fmt.Sprintf("team %s active %s thread %v view %v sidebar %s mode %v focus %v",
		a.activeTeamID, a.activeChannelID, a.threadVisible, a.view, a.sidebar.SelectedID(), a.mode, a.focusedPanel)
}

// settleMoves hands every message a step led to back to the app, to the end,
// as the program loop does. A timer (a toast's) and the loading
// spinner's tick are skipped: they would come back for ever.
func settleMoves(app *App, msgs []tea.Msg) {
	for len(msgs) > 0 {
		m := msgs[0]
		msgs = msgs[1:]
		switch m.(type) {
		case threadPageReaderMsg, SpinnerTickMsg:
			continue
		}
		_, cmd := app.Update(m)
		for _, next := range drainSkippingTimers(cmd) {
			if _, ok := next.(threadPageReaderMsg); !ok {
				msgs = append(msgs, next)
			}
		}
	}
}

// a, A and Z from the page open what the same key opens in slk, through
// the same message: the same conversation, sidebar row, Slack calls and
// state, and the page's outcome is done. The focus is on the messages
// pane, where the key leaves it too.
func TestPageWalksMatchTheirKeys(t *testing.T) {
	for _, c := range []struct {
		key  rune
		act  gui.Action
		want string // the conversation both open
	}{
		{'a', walk(gui.ActionWalkUnread, "w1", 1), "C2"},
		{'A', walk(gui.ActionWalkUnread, "w1", -1), "D1"},
		{'Z', walk(gui.ActionWalkMentions, "w1", -1), "D1"},
	} {
		t.Run(string(c.key), func(t *testing.T) {
			byKey, _, keyCalls := moveApp(t)
			byPage, pageURL, pageCalls := moveApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.focusedPanel = PanelMessages
			}
			_, cmd := byKey.Update(keyPress(c.key))
			settleMoves(byKey, drainCmds(cmd))
			settleMoves(byPage, pageAct(t, byPage, c.act))
			if moveState(byKey) != moveState(byPage) || byPage.activeChannelID != c.want {
				t.Errorf("the key left %s\nthe page left %s; want active %s", moveState(byKey), moveState(byPage), c.want)
			}
			if !slices.Equal(*keyCalls, *pageCalls) {
				t.Errorf("the key called %v, the page %v", *keyCalls, *pageCalls)
			}
			if got := pageOutcomeOf(t, pageURL, "w1"); got != "done " {
				t.Errorf("outcome %q", got)
			}
		})
	}
}

// A move from the page keeps slk's focus where it is, where the key
// moves it to the messages pane: the page never moves slk's focus.
func TestPageWalksKeepSlksFocus(t *testing.T) {
	app, _, _ := moveApp(t)
	app.focusedPanel = PanelSidebar
	settleMoves(app, pageAct(t, app, walk(gui.ActionWalkUnread, "w1", 1)))
	if app.activeChannelID != "C2" || app.focusedPanel != PanelSidebar || app.mode != ModeNormal {
		t.Errorf("active %s focus %v mode %v; want C2 with the sidebar focused in normal mode", app.activeChannelID, app.focusedPanel, app.mode)
	}
}

// With nothing else unread, nothing moves and the page says the key's
// words; a step that is not one either way is refused.
func TestPageWalksRefuseWhereTheKeyHasNowhereToGo(t *testing.T) {
	for _, c := range []struct {
		name string
		act  gui.Action
		why  string
	}{
		{"unread", walk(gui.ActionWalkUnread, "w1", 1), "No other unread channels."},
		{"mentions", walk(gui.ActionWalkMentions, "w1", -1), "No other channels with mentions."},
		{"history back", walk(gui.ActionWalkHistory, "w1", -1), "slk has no earlier conversation to go back to."},
		{"history forward", walk(gui.ActionWalkHistory, "w1", 1), "slk has no later conversation to go forward to."},
		{"two steps", walk(gui.ActionWalkUnread, "w1", 2), "slk moves one conversation at a time, so nothing was opened."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, calls := moveApp(t)
			app.sidebar.SetReadStateReader((&listReads{state: map[string]core.ReadState{}}).read)
			before := moveState(app)
			if msgs := pageAct(t, app, c.act); len(msgs) != 0 {
				t.Errorf("a refused move sent %v", msgs)
			}
			if moveState(app) != before || len(*calls) != 0 {
				t.Errorf("slk moved: %s (was %s), calls %v", moveState(app), before, *calls)
			}
			if got, want := pageOutcomeOf(t, pageURL, "w1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// Every move is refused while the terminal is busy, and for a workspace
// slk has left: nothing moves, nothing reaches Slack, and the mode, the
// focus and the text typed in the terminal stay as they were.
func TestPageMovesLeaveABusyTerminalAlone(t *testing.T) {
	link := "https://tidewater.slack.com/archives/C2/p1700000000000100"
	acts := []gui.Action{
		walk(gui.ActionWalkUnread, "m1", 1),
		walk(gui.ActionWalkMentions, "m1", -1),
		walk(gui.ActionWalkHistory, "m1", -1),
		{Type: gui.ActionOpenSlackLink, ID: "m1", Target: gui.Target{TeamID: "T1"}, Args: &gui.OpenSlackLink{URL: link}},
		{Type: gui.ActionToggleActivity, ID: "m1", Target: gui.Target{TeamID: "T1"}, Args: &gui.ToggleActivity{}},
	}
	for _, c := range []struct {
		name  string
		setup func(*App)
		why   string
	}{
		{"writing", func(a *App) {
			a.focusedPanel = PanelMessages
			a.SetMode(ModeInsert)
			a.compose.Focus() // insert mode has the cursor in its box
			a.compose.SetValue("half a thought")
		}, "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"picker", func(a *App) { a.SetMode(ModeChannelFinder) }, "slk has a prompt or picker open. Close it there first."},
		{"another workspace", func(a *App) {}, "slk has switched to another workspace, so nothing was done."},
	} {
		for _, act := range acts {
			t.Run(c.name+"/"+act.Type, func(t *testing.T) {
				app, pageURL, calls := moveApp(t)
				// History to walk, so only the refusal can stop the walk.
				app.Update(ChannelSelectedMsg{ID: "C2", Name: "launch-checklist", Type: "channel"})
				app.Update(ChannelSelectedMsg{ID: "C1", Name: "kiosk-app", Type: "channel"})
				*calls = nil
				c.setup(app)
				if c.name == "another workspace" {
					act.TeamID = "T2"
				}
				before, text := moveState(app), app.compose.Value()
				if msgs := pageAct(t, app, act); len(msgs) != 0 {
					t.Errorf("a refused move sent %v", msgs)
				}
				if moveState(app) != before || app.compose.Value() != text || len(*calls) != 0 {
					t.Errorf("slk moved: %s (was %s), text %q, calls %v", moveState(app), before, app.compose.Value(), *calls)
				}
				if got, want := pageOutcomeOf(t, pageURL, "m1"), "refused "+c.why; got != want {
					t.Errorf("outcome %q, want %q", got, want)
				}
			})
		}
	}
}

// Back and forward from the page walk slk's history as ctrl+h and ctrl+l
// do: the same conversation, the same state, and the page's outcome is
// done.
func TestPageHistoryMatchesItsKeys(t *testing.T) {
	for _, c := range []struct {
		name string
		keys []tea.KeyMsg
		acts []gui.Action
		want string
	}{
		{"back", []tea.KeyMsg{keyMod('h', tea.ModCtrl)}, []gui.Action{walk(gui.ActionWalkHistory, "h1", -1)}, "C2"},
		{"back and forward", []tea.KeyMsg{keyMod('h', tea.ModCtrl), keyMod('l', tea.ModCtrl)},
			[]gui.Action{walk(gui.ActionWalkHistory, "h1", -1), walk(gui.ActionWalkHistory, "h2", 1)}, "C1"},
	} {
		t.Run(c.name, func(t *testing.T) {
			byKey, _, keyCalls := moveApp(t)
			byPage, pageURL, pageCalls := moveApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.Update(ChannelSelectedMsg{ID: "C2", Name: "launch-checklist", Type: "channel"})
				a.Update(ChannelSelectedMsg{ID: "C1", Name: "kiosk-app", Type: "channel"})
				a.focusedPanel = PanelMessages
			}
			*keyCalls, *pageCalls = nil, nil
			for _, k := range c.keys {
				_, cmd := byKey.Update(k)
				settleMoves(byKey, drainCmds(cmd))
			}
			for _, act := range c.acts {
				settleMoves(byPage, pageAct(t, byPage, act))
			}
			if moveState(byKey) != moveState(byPage) || byPage.activeChannelID != c.want {
				t.Errorf("the keys left %s\nthe page left %s; want active %s", moveState(byKey), moveState(byPage), c.want)
			}
			if !slices.Equal(*keyCalls, *pageCalls) {
				t.Errorf("the keys called %v, the page %v", *keyCalls, *pageCalls)
			}
			for _, act := range c.acts {
				if got := pageOutcomeOf(t, pageURL, act.ID); got != "done " {
					t.Errorf("outcome of %s %q", act.ID, got)
				}
			}
		})
	}
}

// A walk back from the page leaves slk's focus where it is, the sidebar
// here, through the walk's whole landing.
func TestPageHistoryKeepsSlksFocus(t *testing.T) {
	app, _, _ := moveApp(t)
	app.Update(ChannelSelectedMsg{ID: "C2", Name: "launch-checklist", Type: "channel"})
	app.Update(ChannelSelectedMsg{ID: "C1", Name: "kiosk-app", Type: "channel"})
	app.focusedPanel = PanelSidebar
	settleMoves(app, pageAct(t, app, walk(gui.ActionWalkHistory, "h1", -1)))
	app.Update(MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{{TS: "4.0", UserName: "Owen", Text: "the checklist"}}})
	if app.activeChannelID != "C2" || app.focusedPanel != PanelSidebar {
		t.Errorf("active %s focus %v; want C2 with the sidebar focused", app.activeChannelID, app.focusedPanel)
	}
}

func slackLink(id, url string) gui.Action {
	return gui.Action{Type: gui.ActionOpenSlackLink, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.OpenSlackLink{URL: url}}
}

// A pasted link from the page goes where Enter in slk's Open Slack link
// dialog takes it: the same conversation and message, the same calls,
// and slk's mode back to normal in both. Only the focus differs: the
// dialog moves it into a thread the link opens, and the page leaves it
// where it was.
func TestPageSlackLinkMatchesTheOpenSlackLinkDialog(t *testing.T) {
	for _, c := range []struct {
		url string
		// lands is whether the navigation ends only when the
		// conversation's messages land; a link to a reply ends as its
		// thread opens, and one to another workspace opens no navigation.
		lands bool
	}{
		{"https://tidewater.slack.com/archives/C2/p1700000000000100", true},
		{"  https://tidewater.slack.com/archives/C2/p1700000000000200?thread_ts=1700000000.000100  ", false},
		{"https://elsewhere.slack.com/archives/C2/p1700000000000100", false},
	} {
		url := c.url
		t.Run(url, func(t *testing.T) {
			byKey, _, keyCalls := moveApp(t)
			byPage, pageURL, pageCalls := moveApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.focusedPanel = PanelMessages
			}
			pasteSlackLink(t, byKey, url)
			_, cmd := byKey.Update(keyCode(tea.KeyEnter))
			settleMoves(byKey, drainCmds(cmd))
			settleMoves(byPage, pageAct(t, byPage, slackLink("l1", url)))
			nav := func(a *App) string {
				if a.pendingLinkNav == nil {
					return "none"
				}
				return fmt.Sprint(a.pendingLinkNav.Location)
			}
			where := func(a *App) string {
				st := moveState(a)
				return st[:strings.LastIndex(st, " focus ")] + " nav " + nav(a)
			}
			if where(byKey) != where(byPage) || byPage.focusedPanel != PanelMessages {
				t.Errorf("the dialog left %s\nthe page left %s, focus %v", where(byKey), where(byPage), byPage.focusedPanel)
			}
			if !slices.Equal(*keyCalls, *pageCalls) || len(*pageCalls) == 0 {
				t.Errorf("the dialog called %v, the page %v", *keyCalls, *pageCalls)
			}
			if !c.lands {
				if got := pageOutcomeOf(t, pageURL, "l1"); got != "done " {
					t.Errorf("outcome %q (navigation %s)", got, nav(byPage))
				}
				return
			}
			if got := pageOutcomeOf(t, pageURL, "l1"); got != "pending " {
				t.Errorf("outcome %q before the messages land (navigation %s)", got, nav(byPage))
			}
			if byKey.pendingLinkNav == nil || byPage.pendingLinkNav == nil {
				t.Errorf("a navigation ended before the messages landed: the dialog's %s, the page's %s", nav(byKey), nav(byPage))
			}
			// The conversation's messages land holding the message: the
			// dialog's navigation and the page's end in that step.
			loaded := MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{{TS: "1700000000.000100", UserName: "Nadia", Text: "the plan"}}}
			byKey.Update(loaded)
			byPage.Update(loaded)
			if byKey.pendingLinkNav != nil || byPage.pendingLinkNav != nil {
				t.Errorf("the messages landed and a navigation goes on: the dialog's %s, the page's %s", nav(byKey), nav(byPage))
			}
			if got := pageOutcomeOf(t, pageURL, "l1"); got != "done " {
				t.Errorf("outcome %q once the messages landed", got)
			}
		})
	}
}

// Text that is not a link to a Slack message is refused with the
// dialog's words, and nothing opens.
func TestPageSlackLinkRefusesWhatIsNotOne(t *testing.T) {
	for _, url := range []string{"", "kiosk-app", "https://example.com/archives/C2/p1700000000000100", "https://tidewater.slack.com/archives/C2"} {
		app, pageURL, calls := moveApp(t)
		before := moveState(app)
		if msgs := pageAct(t, app, slackLink("l1", url)); len(msgs) != 0 || moveState(app) != before || len(*calls) != 0 {
			t.Errorf("%q: sent %v, left %s (was %s), calls %v", url, msgs, moveState(app), before, *calls)
		}
		if got, want := pageOutcomeOf(t, pageURL, "l1"), "refused Not a Slack message link, so nothing was opened."; got != want {
			t.Errorf("%q: outcome %q, want %q", url, got, want)
		}
	}
}

// ctrl+a from the page opens Activity and, in Activity, goes back to the
// conversation, as ctrl+a in slk does: the same view and sidebar row.
// The key's way back puts the focus on the messages pane, where both
// start.
func TestPageToggleActivityMatchesCtrlA(t *testing.T) {
	byKey, _, _ := moveApp(t)
	byPage, pageURL, _ := moveApp(t)
	for _, a := range []*App{byKey, byPage} {
		a.focusedPanel = PanelMessages
	}
	toggle := func(id string) gui.Action {
		return gui.Action{Type: gui.ActionToggleActivity, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.ToggleActivity{}}
	}
	for i, id := range []string{"t1", "t2"} {
		_, cmd := byKey.Update(keyMod('a', tea.ModCtrl))
		settleMoves(byKey, drainCmds(cmd))
		settleMoves(byPage, pageAct(t, byPage, toggle(id)))
		want := []View{ViewActivity, ViewChannels}[i]
		if moveState(byKey) != moveState(byPage) || byPage.view != want {
			t.Errorf("press %d: the key left %s\nthe page left %s; want view %v", i+1, moveState(byKey), moveState(byPage), want)
		}
		if got := pageOutcomeOf(t, pageURL, id); got != "done " {
			t.Errorf("outcome of %s %q", id, got)
		}
	}
}

// The moves reach slk through the server, with the four write checks.
func TestPageMovesArriveThroughTheServer(t *testing.T) {
	app, pageURL, _ := moveApp(t)
	for _, body := range []string{
		`{"type":"walk-unread","id":"s1","team":"T1","channel":"","thread":"","message":"","step":1}`,
		`{"type":"open-slack-link","id":"s2","team":"T1","channel":"","thread":"","message":"","url":"https://tidewater.slack.com/archives/C2/p1700000000000100"}`,
	} {
		postAction(t, app, pageURL, body)
	}
	for _, id := range []string{"s1", "s2"} {
		if got := pageOutcomeOf(t, pageURL, id); !strings.HasPrefix(got, "done") {
			t.Errorf("outcome of %s %q", id, got)
		}
	}
}

// postAction posts body to the page's server as the page does, from its
// origin, and hands the action slk's listener delivers to the app.
func postAction(t *testing.T, app *App, pageURL, body string) {
	t.Helper()
	app.threadPage.joined = make(chan struct{}, 1) // no reader signal waiting: only the action can wake the listener
	listen := app.listenThreadPage()
	u, _ := url.Parse(pageURL)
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
	heard := make(chan tea.Msg, 1)
	go func() { heard <- listen() }()
	select {
	case m := <-heard:
		_, cmd := app.Update(m)
		app.threadPage.joined <- struct{}{} // lets the listener the action starts again return
		settleMoves(app, drainCmds(cmd))
	case <-time.After(2 * time.Second):
		t.Fatal("the action never reached the App")
	}
}
