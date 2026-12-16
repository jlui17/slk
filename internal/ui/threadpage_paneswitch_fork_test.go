package ui

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// herdrLog is every herdr request the page's pane makes, in order, named
// by the method wireHerdr's ThreadPagePane sends for it (TestZoomPane and
// TestRevealAndClosePane in internal/herdr hold those to the wire):
// Open is pane.split (then the browser command), Reveal pane.focus (or
// pane.get, unfocused), Running pane.process_info, Close pane.close, Zoom
// pane.zoom. slk's own pane is "slk".
type herdrLog struct {
	calls   *threadPageCalls
	log     []string
	zoomErr error
}

// installHerdrLog installs installThreadPagePane's fake with a Zoom, and
// logs every request.
func installHerdrLog(t *testing.T, app *App) *herdrLog {
	t.Helper()
	h := &herdrLog{calls: installThreadPagePane(t, app)}
	p := &app.threadPage.pane
	open, reveal, running, closePane := p.Open, p.Reveal, p.Running, p.Close
	p.Open = func(url string, focus bool) (string, error) {
		h.log = append(h.log, fmt.Sprintf("pane.split focus=%v", focus))
		return open(url, focus)
	}
	p.Reveal = func(paneID string, focus bool) error {
		method := "pane.get"
		if focus {
			method = "pane.focus"
		}
		h.log = append(h.log, method+" "+paneID)
		return reveal(paneID, focus)
	}
	p.Running = func(paneID string) ([]string, error) {
		h.log = append(h.log, "pane.process_info "+paneID)
		return running(paneID)
	}
	p.Close = func(paneID string) error {
		h.log = append(h.log, "pane.close "+paneID)
		return closePane(paneID)
	}
	p.Zoom = func(paneID string, on bool) error {
		if paneID == "" {
			paneID = "slk"
		}
		mode := "off"
		if on {
			mode = "on"
		}
		h.log = append(h.log, "pane.zoom "+paneID+" "+mode)
		return h.zoomErr
	}
	return h
}

// take is what was logged since the last take.
func (h *herdrLog) take() []string {
	out := h.log
	h.log = nil
	return out
}

func altW() tea.KeyMsg { return tea.KeyPressMsg{Code: 'w', Mod: tea.ModAlt} }

// showTerminal is the page's alt+w, or its Terminal button.
func showTerminal(id string) gui.Action {
	return gui.Action{Type: gui.ActionShowPane, ID: id, Args: &gui.ShowPane{Pane: gui.PaneTerminal}}
}

// pageShowTerminal sends the page's show-pane and has slk take herdr's
// answer, and returns the action's outcome.
func pageShowTerminal(t *testing.T, app *App, pageURL, id string) string {
	t.Helper()
	update(app, pageActOnly(t, app, showTerminal(id)))
	return pageOutcomeOf(t, pageURL, id)
}

// The exact herdr requests for each direction from each start state:
// alt+w in slk fills the tab with the page, the page's show-pane fills it
// with slk's terminal, `w` puts the two side by side.
func TestPaneSwitch_HerdrRequests(t *testing.T) {
	const P = "w1:p9" // the page's pane
	reveal := []string{"pane.process_info " + P, "pane.focus " + P}
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	h := installHerdrLog(t, app)
	openTestThread(app, "looking")

	steps := []struct {
		name string
		do   func() string // an outcome, for the page's
		want []string
	}{
		{"page closed: alt+w opens the page and fills the tab with it", func() string { pressKey(t, app, altW()); return "" },
			[]string{"pane.split focus=true", "pane.zoom " + P + " on"}},
		{"page full: the page's show-pane fills the tab with slk", func() string { return "page" },
			[]string{"pane.zoom slk on"}},
		{"terminal full: alt+w fills the tab with the page again", func() string { pressKey(t, app, altW()); return "" },
			append(slices.Clone(reveal), "pane.zoom "+P+" on")},
		{"page full: alt+w again (an agent's) asks the same", func() string { pressKey(t, app, altW()); return "" },
			append(slices.Clone(reveal), "pane.zoom "+P+" on")},
		{"page full: w puts the page beside slk", func() string { pressKey(t, app, keyPress('W')); return "" },
			append(slices.Clone(reveal), "pane.zoom "+P+" off")},
		{"page beside: the page's show-pane fills the tab with slk", func() string { return "page" },
			[]string{"pane.zoom slk on"}},
		{"terminal full: w puts the page beside slk", func() string { pressKey(t, app, keyPress('W')); return "" },
			append(slices.Clone(reveal), "pane.zoom "+P+" off")},
		{"page beside: alt+w fills the tab with the page", func() string { pressKey(t, app, altW()); return "" },
			append(slices.Clone(reveal), "pane.zoom "+P+" on")},
	}
	var pageURL string
	for i, s := range steps {
		if s.do() == "page" {
			if pageURL == "" {
				pageURL = h.calls.opens[0].url
				readThreadPage(t, app, pageURL)
				h.take()
			}
			if got := pageShowTerminal(t, app, pageURL, fmt.Sprintf("s%d", i)); got != "done " {
				t.Errorf("%s: outcome %q, want done", s.name, got)
			}
		}
		if got := h.take(); !slices.Equal(got, s.want) {
			t.Errorf("%s:\n got %q\nwant %q", s.name, got, s.want)
		}
	}
}

// A browser pane the user closed, or whose browser they quit, is let go
// as `w` lets it go: alt+w opens the page in a new pane and fills the
// tab with it. The page's show-pane, from a browser elsewhere, still
// fills the tab with slk.
func TestPaneSwitch_BrowserPaneClosedByTheUser(t *testing.T) {
	const P = "w1:p9"
	for _, c := range []struct {
		name string
		set  func(*threadPageCalls)
		want []string
	}{
		{"pane closed", func(c *threadPageCalls) { c.gone = true },
			[]string{"pane.process_info " + P, "pane.split focus=true", "pane.zoom " + P + " on"}},
		{"browser quit, shell left", func(c *threadPageCalls) { c.running = []string{} },
			[]string{"pane.process_info " + P, "pane.close " + P, "pane.split focus=true", "pane.zoom " + P + " on"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
			h := installHerdrLog(t, app)
			openTestThread(app, "looking")
			pressKey(t, app, keyPress('W'))
			pageURL := h.calls.opens[0].url
			readThreadPage(t, app, pageURL)
			h.take()
			c.set(h.calls)

			if got := pageShowTerminal(t, app, pageURL, "s1"); got != "done " {
				t.Errorf("show-pane outcome %q, want done", got)
			}
			if got := h.take(); !slices.Equal(got, []string{"pane.zoom slk on"}) {
				t.Errorf("show-pane asked herdr %q, want only slk's zoom", got)
			}
			pressKey(t, app, altW())
			if got := h.take(); !slices.Equal(got, c.want) {
				t.Errorf("alt+w:\n got %q\nwant %q", got, c.want)
			}
		})
	}
}

// Outside herdr, and in a herdr tab nobody looks at, the switch asks
// herdr nothing: alt+w says why, and the page's show-pane is refused with
// the reason. The page's Terminal button shows only with herdr.
func TestPaneSwitch_NothingWithoutHerdrOrOffScreen(t *testing.T) {
	t.Run("outside herdr", func(t *testing.T) {
		app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
		openTestThread(app, "looking")
		msgs := keyAnswers(pressKey(t, app, altW()))
		if got := toastText(msgs); !strings.Contains(got, "run slk inside herdr") {
			t.Errorf("toast %q, want it to say slk must run inside herdr", got)
		}
		if app.threadPage.server != nil {
			t.Error("alt+w outside herdr started the page")
		}
	})
	t.Run("herdr without zoom", func(t *testing.T) {
		app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
		h := installHerdrLog(t, app)
		app.threadPage.pane.Zoom = nil
		openTestThread(app, "looking")
		pressKey(t, app, keyPress('W'))
		pageURL := h.calls.opens[0].url
		readThreadPage(t, app, pageURL)
		h.take()
		if got := pageShowTerminal(t, app, pageURL, "s1"); !strings.HasPrefix(got, "refused There is no terminal pane to show") {
			t.Errorf("outcome %q, want refused: no terminal pane", got)
		}
		if part, _, _ := app.threadPage.store.Part("pane-switch"); strings.Contains(part, "data-terminal") {
			t.Errorf("pane-switch part %q offers the terminal", part)
		}
		if got := h.take(); len(got) != 0 {
			t.Errorf("asked herdr %q, want nothing", got)
		}
	})
	t.Run("tab off screen", func(t *testing.T) {
		app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
		h := installHerdrLog(t, app)
		openTestThread(app, "looking")
		pressKey(t, app, keyPress('W'))
		pageURL := h.calls.opens[0].url
		readThreadPage(t, app, pageURL)
		if part, _, _ := app.threadPage.store.Part("pane-switch"); !strings.Contains(part, `data-terminal="herdr"`) {
			t.Errorf("pane-switch part %q, want the terminal offered", part)
		}
		app.herdrTabViewKnown, app.herdrTabViewed = true, false
		h.take()
		msgs := keyAnswers(pressKey(t, app, altW()))
		if got := toastText(msgs); !strings.Contains(got, "not on screen") {
			t.Errorf("alt+w toast %q, want it to say the tab is not on screen", got)
		}
		if got := pageShowTerminal(t, app, pageURL, "s1"); !strings.HasPrefix(got, "refused slk's tab in herdr is not on screen") {
			t.Errorf("outcome %q, want refused: not on screen", got)
		}
		if got := h.take(); len(got) != 0 {
			t.Errorf("asked herdr %q, want nothing", got)
		}
	})
}

// herdr failing the zoom: alt+w says so, and the page's show-pane fails
// with the reason, which names no path or token.
func TestPaneSwitch_HerdrFails(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	h := installHerdrLog(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	pageURL := h.calls.opens[0].url
	readThreadPage(t, app, pageURL)
	h.zoomErr = errors.New("pane.zoom: pane_not_found /tmp/herdr.sock")

	if got := pageShowTerminal(t, app, pageURL, "s1"); got != "failed herdr did not show the terminal." {
		t.Errorf("outcome %q, want failed with herdr's reason in plain words", got)
	}
	if got := toastText(keyAnswers(pressKey(t, app, altW()))); got != "herdr did not show the web page full size" {
		t.Errorf("alt+w toast %q", got)
	}
	if app.threadPage.paneID != "w1:p9" {
		t.Errorf("paneID %q: a failed zoom must keep the pane", app.threadPage.paneID)
	}
}

// The switch moves nothing of slk's: alt+w in insert mode types nothing
// and leaves the mode, the focus and the box's text; the page's
// show-pane is not refused while the terminal writes, and leaves them
// too.
func TestPaneSwitch_LeavesSlkAsItWas(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	h := installHerdrLog(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	pageURL := h.calls.opens[0].url
	readThreadPage(t, app, pageURL)
	pressKey(t, app, keyPress('i'))
	for _, r := range "half a reply" {
		pressKey(t, app, keyPress(r))
	}
	state := func() string {
		return fmt.Sprintf("mode %v, focus %v, box %q, thread %s", app.mode, app.focusedPanel, app.threadCompose.Value(), app.threadPanel.ThreadTS())
	}
	before := state()
	if before != fmt.Sprintf("mode %v, focus %v, box %q, thread 1.0", ModeInsert, PanelThread, "half a reply") {
		t.Fatalf("set-up: %s", before)
	}
	h.take()

	pressKey(t, app, altW())
	if got := state(); got != before {
		t.Errorf("alt+w changed slk: %s, was %s", got, before)
	}
	if got := h.take(); !slices.Contains(got, "pane.zoom w1:p9 on") {
		t.Errorf("alt+w in insert mode asked herdr %q, want the page's zoom", got)
	}
	if got := pageShowTerminal(t, app, pageURL, "s1"); got != "done " {
		t.Errorf("show-pane while the terminal writes: %q, want done", got)
	}
	if got := state(); got != before {
		t.Errorf("show-pane changed slk: %s, was %s", got, before)
	}
}

// Only the terminal can be asked for: the page asking for anything else
// is refused and herdr is asked nothing.
func TestPaneSwitch_OnlyTheTerminal(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	h := installHerdrLog(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	pageURL := h.calls.opens[0].url
	readThreadPage(t, app, pageURL)
	h.take()
	act := showTerminal("s1")
	act.Args = &gui.ShowPane{Pane: "page"}
	update(app, pageActOnly(t, app, act))
	if got := pageOutcomeOf(t, pageURL, "s1"); !strings.HasPrefix(got, "refused") {
		t.Errorf("outcome %q, want refused", got)
	}
	if got := h.take(); len(got) != 0 {
		t.Errorf("asked herdr %q, want nothing", got)
	}
}

// The page's POST reaches slk through the server's write checks as any
// action does.
func TestPaneSwitch_PostedByThePage(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	h := installHerdrLog(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	pageURL := h.calls.opens[0].url
	readThreadPage(t, app, pageURL)
	h.take()
	postAction(t, app, pageURL, `{"type":"show-pane","id":"s1","pane":"terminal"}`)
	if got := h.take(); !slices.Equal(got, []string{"pane.zoom slk on"}) {
		t.Errorf("asked herdr %q, want slk's zoom", got)
	}
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "done " {
		t.Errorf("outcome %q, want done", got)
	}
}
