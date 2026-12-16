package ui

import (
	"regexp"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

func dmOrder(id, team string, recent bool) gui.Action {
	return gui.Action{Type: gui.ActionDMOrder, ID: id, Target: gui.Target{TeamID: team}, Args: &gui.DMOrder{Recent: recent}}
}

// dmRows is the Direct Messages section of the list part: its order
// control's word, then its conversations in order.
func dmRows(t *testing.T, app *App) string {
	t.Helper()
	html, _ := pageListHTML(t, app)
	sec := html[strings.Index(html, `data-key="Direct Messages"`):]
	sec = sec[:strings.Index(sec, `</section>`)]
	out := regexp.MustCompile(`data-sort="([a-z]+)"`).FindStringSubmatch(sec)
	if out == nil {
		out = []string{"", "no control"}
	}
	got := []string{out[1]}
	for _, m := range regexp.MustCompile(`data-id="([A-Z0-9]+)"`).FindAllStringSubmatch(sec, -1) {
		got = append(got, m[1])
	}
	return strings.Join(got, " ")
}

// The page's order control sets the order the sidebar's does, in the one
// state both show: the sidebar's rows follow it, the list part redraws
// with the new word and order, and slk's focus and mode stay. The control
// sends the order it asks for, so asking twice leaves it there.
func TestPageDMOrderSetsTheSidebarsOrder(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{"D2": {HasUnread: true}}}
	app, pageURL := listApp(t, reads,
		sidebar.ChannelItem{ID: "C1", Name: "kiosk-app", Type: "channel"},
		sidebar.ChannelItem{ID: "D1", Name: "Ada Brennan", Type: "dm"},
		sidebar.ChannelItem{ID: "D2", Name: "Zeno Park", Type: "dm"},
	)
	if got := dmRows(t, app); got != "az D1 D2" {
		t.Fatalf("before: %s, want az D1 D2", got)
	}
	focus, mode := app.focusedPanel, app.mode

	pageAct(t, app, dmOrder("o1", "T1", true))
	pageAct(t, app, dmOrder("o2", "T1", true))
	if got := dmRows(t, app); got != "recent D2 D1" {
		t.Errorf("asked for recent: %s, want recent D2 D1", got)
	}
	if got := pageOutcomeOf(t, pageURL, "o2"); got != "done " {
		t.Errorf("outcome %q, want done", got)
	}

	// The terminal's own control flips the same state back, and the
	// page follows it.
	app.sidebar.ToggleSortDMsByRecency()
	app.Update(threadPageNoopMsg{})
	if got := dmRows(t, app); got != "az D1 D2" {
		t.Errorf("after slk's toggle: %s, want az D1 D2", got)
	}
	if app.focusedPanel != focus || app.mode != mode {
		t.Errorf("focus %v mode %v, want %v %v: the page moved slk", app.focusedPanel, app.mode, focus, mode)
	}

	// Another workspace is refused and changes nothing.
	pageAct(t, app, dmOrder("o3", "T9", true))
	if got := pageOutcomeOf(t, pageURL, "o3"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("another workspace: outcome %q, want refused", got)
	}
	if got := dmRows(t, app); got != "az D1 D2" {
		t.Errorf("after a refused order: %s, want az D1 D2", got)
	}
}

// Only the Direct Messages section carries the control.
func TestPageListSortControlOnlyOnDirectMessages(t *testing.T) {
	app, _ := listApp(t, &listReads{}, listItems...)
	html, _ := pageListHTML(t, app)
	if n := strings.Count(html, `class="lsort"`); n != 1 {
		t.Errorf("%d order controls, want 1:\n%s", n, html)
	}
	if !strings.Contains(html, `data-key="Direct Messages"><button type="button" class="lhead"`) {
		t.Errorf("no Direct Messages section:\n%s", html)
	}
}
