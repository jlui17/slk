package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/apphome"
)

// homePageApp is appHomeApp on the app's Home, with the page reading.
func homePageApp(t *testing.T) (*App, *fakeAppHomeService, string) {
	t.Helper()
	a, svc, _ := appHomeApp(t)
	calls := installThreadPagePane(t, a)
	pressKey(t, a, keyPress('W'))
	pageURL := calls.opens[0].url
	readThreadPage(t, a, pageURL)
	selectColony(a)
	return a, svc, pageURL
}

// homeStop is the i-th control of the Home slk shows, in the terminal's
// focus order.
func homeStop(t *testing.T, a *App, i int) (string, apphome.PageStop) {
	t.Helper()
	view, bs := a.appHome.model.Page()
	for _, b := range bs {
		for _, s := range b.Stops {
			if i == 0 {
				return view, s
			}
			i--
		}
	}
	t.Fatalf("the Home has no control %d", i)
	return "", apphome.PageStop{}
}

func homePress(id, view string, s apphome.PageStop, value string, confirmed bool) gui.Action {
	return gui.Action{Type: gui.ActionAppHomePress, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "D1"},
		Args: &gui.AppHomePress{View: view, Block: s.BlockID, Action: s.ActionID, Drawn: s.Drawn, Value: value, Confirmed: confirmed}}
}

func homeTab(id, tab string) gui.Action {
	return gui.Action{Type: gui.ActionAppHomeTab, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "D1"}, Args: &gui.AppHomeTab{Tab: tab}}
}

// The page shows the Home slk shows, its controls as rows with their
// ids, and the tabs; the Messages tab shows the tabs over the DM.
func TestPageAppHome_ShowsTheHomeAndItsTabs(t *testing.T) {
	a, svc, pageURL := homePageApp(t)
	home := fetchPart(t, pageURL, "view-apphome")
	_, start := homeStop(t, a, 2)
	for _, want := range []string{`data-view="apphome" data-team="T1" data-channel="D1"`, `<span class="chan">Colony</span>`, `aria-current="page">Home</button>`,
		`data-block="` + start.BlockID + `" data-action="` + start.ActionID + `" data-kind="button"`, "Start review", `<select class="hsel"`} {
		if !strings.Contains(home, want) {
			t.Errorf("Home part lacks %q:\n%s", want, home)
		}
	}
	if tabs := fetchPart(t, pageURL, "apptabs"); tabs != "" {
		t.Errorf("tabs over the Home's messages while the Home shows:\n%s", tabs)
	}

	runAll(a, pageAct(t, a, homeTab("t1", "messages")))
	if a.view != ViewChannels || fetchPart(t, pageURL, "view-apphome") != "" {
		t.Fatalf("Messages: view %v", a.view)
	}
	if tabs := fetchPart(t, pageURL, "apptabs"); !strings.Contains(tabs, `aria-current="page">Messages</button>`) {
		t.Errorf("tabs:\n%s", tabs)
	}
	opened := svc.opened
	runAll(a, pageAct(t, a, homeTab("t2", "home")))
	if a.view != ViewAppHome || svc.opened != opened+1 || fetchPart(t, pageURL, "apptabs") != "" {
		t.Errorf("Home again: view %v, opened %d", a.view, svc.opened-opened)
	}
	if a.focusedPanel != PanelSidebar && a.focusedPanel != PanelMessages || a.mode != ModeNormal {
		t.Errorf("focus %v mode %v", a.focusedPanel, a.mode)
	}
}

// A press of a button on the page is Enter on it in the terminal: the
// same click to Slack. A select's choice is the terminal's choice of it,
// and a button that asks first is pressed only once the page asked.
func TestPageAppHomePressMatchesEnterInTheTerminal(t *testing.T) {
	term, termSvc, _ := appHomeApp(t)
	selectColony(term)
	homeKey(term, "j")
	homeKey(term, "j") // Start review
	homeKey(term, "enter")

	page, svc, pageURL := homePageApp(t)
	view, start := homeStop(t, page, 2)
	runAll(page, pageAct(t, page, homePress("p1", view, start, "", false)))
	if len(termSvc.clicks) != 1 || len(svc.clicks) != 1 {
		t.Fatalf("clicks: terminal %d, page %d", len(termSvc.clicks), len(svc.clicks))
	}
	tc, pc := termSvc.clicks[0], svc.clicks[0]
	if string(tc.Action) != string(pc.Action) || string(tc.State) != string(pc.State) || tc.ViewID != pc.ViewID || tc.ClientToken != pc.ClientToken {
		t.Errorf("click\n terminal %+v\n     page %+v", tc, pc)
	}
	if o := pageOutcomeOf(t, pageURL, "p1"); o != "done " {
		t.Errorf("outcome %q", o)
	}

	// The select: the terminal's choice of "oldest".
	term, termSvc, _ = appHomeApp(t)
	selectColony(term)
	homeKey(term, "j") // the sort select
	homeKey(term, "enter")
	homeKey(term, "j")
	homeKey(term, "enter")
	page, svc, pageURL = homePageApp(t)
	view, sel := homeStop(t, page, 1)
	if sel.Type != "static_select" {
		t.Fatalf("control 1 is a %s", sel.Type)
	}
	runAll(page, pageAct(t, page, homePress("p2", view, sel, termChoice(t, termSvc), false)))
	if len(svc.clicks) != 1 || string(svc.clicks[0].Action) != string(termSvc.clicks[0].Action) || string(svc.clicks[0].State) != string(termSvc.clicks[0].State) {
		t.Errorf("select click: outcome %q\n terminal %s\n     page %d clicks", pageOutcomeOf(t, pageURL, "p2"), termSvc.clicks[0].Action, len(svc.clicks))
	}

	// Review the next 3 asks first.
	page, svc, pageURL = homePageApp(t)
	view, next := homeStop(t, page, 4)
	if next.Confirm == nil {
		t.Fatalf("control 4 asks nothing")
	}
	if !strings.Contains(fetchPart(t, pageURL, "view-apphome"), `data-ask-title="Start 3 reviews?"`) {
		t.Errorf("the page has not the question:\n%s", fetchPart(t, pageURL, "view-apphome"))
	}
	runAll(page, pageAct(t, page, homePress("p3", view, next, "", false)))
	if len(svc.clicks) != 0 || !strings.HasPrefix(pageOutcomeOf(t, pageURL, "p3"), "refused This button asks first") {
		t.Errorf("unasked: %d clicks, outcome %q", len(svc.clicks), pageOutcomeOf(t, pageURL, "p3"))
	}
	runAll(page, pageAct(t, page, homePress("p4", view, next, "", true)))
	if len(svc.clicks) != 1 {
		t.Errorf("asked: %d clicks", len(svc.clicks))
	}
}

// termChoice is the value of the option the terminal's select click
// chose (its selected_option).
func termChoice(t *testing.T, svc *fakeAppHomeService) string {
	t.Helper()
	s := string(svc.clicks[0].Action)
	s = s[strings.Index(s, `"selected_option"`)+1:]
	i := strings.Index(s, `"value":"`)
	if i < 0 {
		t.Fatalf("no value in %s", s)
	}
	s = s[i+len(`"value":"`):]
	return s[:strings.Index(s, `"`)]
}

// slk refuses a press of what it does not show: another view, a control
// gone from the Home, a choice the select lacks, the Home not shown.
func TestPageAppHomePress_RefusesWhatSlkDoesNotShow(t *testing.T) {
	for _, c := range []struct {
		name   string
		act    func(a *App) gui.Action
		reason string
	}{
		{"another view", func(a *App) gui.Action { _, s := homeStop(t, a, 2); return homePress("p1", "V0OTHER", s, "", false) }, "refused The app's Home is not the one the page shows"},
		{"a control gone", func(a *App) gui.Action {
			v, s := homeStop(t, a, 2)
			s.ActionID = "gone"
			return homePress("p1", v, s, "", false)
		}, "refused That control is no longer on the app's Home"},
		{"a choice it lacks", func(a *App) gui.Action { v, s := homeStop(t, a, 1); return homePress("p1", v, s, "sideways", false) }, "refused That choice is no longer in the menu"},
		{"the Messages tab shown", func(a *App) gui.Action {
			v, s := homeStop(t, a, 2)
			a.showMessagesTab()
			return homePress("p1", v, s, "", false)
		}, "refused slk no longer shows the app's Home"},
	} {
		a, svc, pageURL := homePageApp(t)
		runAll(a, pageAct(t, a, c.act(a)))
		if len(svc.clicks) != 0 {
			t.Errorf("%s: %d clicks", c.name, len(svc.clicks))
		}
		if o := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(o, c.reason) {
			t.Errorf("%s: outcome %q, want %q", c.name, o, c.reason)
		}
	}
}

// A form the app opens in answer to the page's press opens on the page,
// and the terminal stays on its Home.
func TestPageAppHomePress_TheAppsFormOpensOnThePage(t *testing.T) {
	a, svc, pageURL := homePageApp(t)
	a.SetAppShortcutService(&fakeShortcutService{})
	view, start := homeStop(t, a, 2)
	runAll(a, pageAct(t, a, homePress("p1", view, start, "", false)))
	if toasts := runAll(a, []tea.Msg{capturedViewOpened(t, svc.clicks[0].ClientToken)}); len(toasts) != 0 {
		t.Errorf("the terminal said %q", toasts)
	}
	if f := fetchPart(t, pageURL, "form"); !strings.Contains(f, `data-view="V00000VIEW1"`) || !strings.Contains(f, `data-app="Colony"`) {
		t.Errorf("form part:\n%s", f)
	}
	if a.mode != ModeNormal || a.appShortcuts.model.IsVisible() || a.view != ViewAppHome {
		t.Errorf("the terminal moved: mode %v, overlay %v, view %v", a.mode, a.appShortcuts.model.IsVisible(), a.view)
	}
}
