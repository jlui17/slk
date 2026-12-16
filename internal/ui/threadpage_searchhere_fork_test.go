package ui

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/text"
)

// fakeChannelSearch is slk's local search over channelApp's #general:
// every message whose text holds the query, newest first. fail makes it
// answer with an error.
type fakeChannelSearch struct {
	app   *App
	calls []string
	fail  error
}

func (f *fakeChannelSearch) search(ch ids.ChannelID, q string) core.Msg {
	f.calls = append(f.calls, string(ch)+" "+q)
	if f.fail != nil {
		return ChannelSearchResultsMsg{ChannelID: string(ch), Query: q, Err: f.fail}
	}
	var tses []string
	for _, m := range slices.Backward(f.app.messagepane.Messages()) {
		if strings.Contains(text.Fold(m.Text), text.Fold(q)) {
			tses = append(tses, m.TS)
		}
	}
	return ChannelSearchResultsMsg{ChannelID: string(ch), Query: q, Terms: []string{text.Fold(q)}, TSes: tses}
}

// searchHereApp is channelApp with the fake search wired in.
func searchHereApp(t *testing.T) (*App, *fakeChannelSearch, string) {
	t.Helper()
	app, _, pageURL := channelApp(t, nil)
	f := &fakeChannelSearch{app: app}
	app.SetSearchService(core.NewSearchService(core.SearchServiceFuncs{SearchChannel: f.search}))
	return app, f, pageURL
}

func searchHere(id, query string) gui.Action {
	return gui.Action{Type: gui.ActionSearchHere, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1"}, Args: &gui.SearchHere{Query: query}}
}

func searchStepAct(id, query string, from, step int) gui.Action {
	return gui.Action{Type: gui.ActionSearchStep, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1"},
		Args: &gui.SearchStep{Query: query, From: from, Step: step}}
}

// runSearch hands msgs to the App and every message their commands make,
// as the program loop would, but for the fetches and toasts it returns.
func runSearch(app *App, msgs []tea.Msg) (rest []tea.Msg) {
	for len(msgs) > 0 {
		m := msgs[0]
		msgs = msgs[1:]
		switch m.(type) {
		case ToastMsg:
			rest = append(rest, m)
			continue
		}
		_, cmd := app.Update(m)
		msgs = append(msgs, drainCmds(cmd)...)
	}
	return rest
}

// slashSearch is `/`, the query and Enter in slk's normal mode.
func slashSearch(app *App, query string) []tea.Msg {
	app.Update(tea.KeyPressMsg{Code: '/', Text: "/"})
	for _, r := range query {
		app.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
	_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
	return runSearch(app, drainCmds(cmd))
}

// searchState is what slk holds of its `/` search, as the terminal shows
// it: the pane's selection, the status line and the match list.
func searchState(app *App) string {
	sel, _ := app.messagepane.SelectedMessage()
	s := "none"
	if q := app.search; q != nil {
		s = fmt.Sprintf("%q %v %v at %d", q.query, q.terms, q.matches, q.idx)
	}
	return fmt.Sprintf("search %s selected %s status %q", s, sel.TS, app.statusbar.Search())
}

// The page's search in the conversation is slk's `/` search: the same
// call to slk's search, the same matches, the same selection and status
// line, one generation each. slk's mode and focus stay, the page is told
// when the answer came, and the page selects the match.
func TestPageSearchHereIsSlksSlashSearch(t *testing.T) {
	for _, q := range []string{"O", "found", "nothing like it"} {
		t.Run(q, func(t *testing.T) {
			term, tf, _ := searchHereApp(t)
			gen := term.searchGen
			slashSearch(term, q)

			app, f, pageURL := searchHereApp(t)
			app.mode = ModeInsert // writing in the terminal: the search leaves the text alone
			app.compose.SetValue("half a sentence")
			focus := app.focusedPanel
			out := runSearch(app, pageAct(t, app, searchHere("s1", "  "+q+" ")))

			if !slices.Equal(f.calls, tf.calls) || len(f.calls) != 1 {
				t.Errorf("page searched %v, slk's / searched %v", f.calls, tf.calls)
			}
			if got, want := searchState(app), searchState(term); got != want {
				t.Errorf("after the page's search:\n %s\nafter slk's /:\n %s", got, want)
			}
			if app.searchGen-gen != term.searchGen-gen {
				t.Errorf("generations moved %d, slk's / moved %d", app.searchGen-gen, term.searchGen-gen)
			}
			if app.mode != ModeInsert || app.focusedPanel != focus || app.compose.Value() != "half a sentence" {
				t.Errorf("mode %v focus %v text %q: the page moved slk", app.mode, app.focusedPanel, app.compose.Value())
			}
			if got := pageOutcomeOf(t, pageURL, "s1"); got != "done " {
				t.Errorf("outcome %q, want done", got)
			}
			if len(out) != 0 {
				t.Errorf("left over %v", out)
			}
			part, landing := pageParts(t, pageURL, "search-here"), pageParts(t, pageURL, "landing")
			if app.search == nil {
				if part != "" {
					t.Errorf("no match, but the part shows a search: %s", part)
				}
				return
			}
			s := app.search
			want := fmt.Sprintf(`<div data-place="T1 C1/" data-query="%s" data-terms="%s" data-index="%d" data-count="%d" data-ts="%s"></div>`,
				s.query, s.terms[0], s.idx, len(s.matches), s.matches[s.idx])
			if part != want {
				t.Errorf("part\n %s\nwant\n %s", part, want)
			}
			if !strings.Contains(landing, `data-place="T1 C1/" data-ts="`+s.matches[s.idx]+`"`) {
				t.Errorf("the page does not land on the match: %s", landing)
			}
		})
	}
}

// A step is n or N in slk: the same match, the same wrap and its toast,
// and the page lands on each match. A step from a match slk is no
// longer on, or for another query, is refused and moves nothing.
func TestPageSearchStepIsNAndShiftN(t *testing.T) {
	term, _, _ := searchHereApp(t)
	slashSearch(term, "o")
	app, _, pageURL := searchHereApp(t)
	runSearch(app, pageAct(t, app, searchHere("s1", "o")))

	for i, step := range []int{1, 1, 1, -1, -1} {
		key := tea.KeyPressMsg{Code: 'n', Text: "n"}
		if step < 0 {
			key = tea.KeyPressMsg{Code: 'N', Text: "N", Mod: tea.ModShift}
		}
		_, cmd := term.Update(key)
		termToasts := runSearch(term, drainCmds(cmd))
		id := fmt.Sprintf("n%d", i)
		pageToasts := runSearch(app, pageAct(t, app, searchStepAct(id, "o", app.search.idx, step)))
		if got, want := searchState(app), searchState(term); got != want {
			t.Errorf("step %d (%+d): page\n %s\nslk\n %s", i, step, got, want)
		}
		if fmt.Sprint(pageToasts) != fmt.Sprint(termToasts) {
			t.Errorf("step %d: page toasts %v, slk's %v", i, pageToasts, termToasts)
		}
		if got := pageOutcomeOf(t, pageURL, id); got != "done " {
			t.Errorf("step %d: outcome %q", i, got)
		}
		if l := pageParts(t, pageURL, "landing"); !strings.Contains(l, `data-ts="`+app.search.matches[app.search.idx]+`"`) {
			t.Errorf("step %d: landing %s", i, l)
		}
	}

	before := searchState(app)
	for _, c := range []struct {
		act  gui.Action
		says string
	}{
		{searchStepAct("x1", "o", app.search.idx+1, 1), "moved on"},
		{searchStepAct("x2", "found", app.search.idx, 1), "moved on"},
		{searchStepAct("x3", "o", app.search.idx, 2), "one match at a time"},
	} {
		runSearch(app, pageAct(t, app, c.act))
		if got := pageOutcomeOf(t, pageURL, c.act.ID); !strings.HasPrefix(got, "refused ") || !strings.Contains(got, c.says) {
			t.Errorf("%s: outcome %q, want refused saying %q", c.act.ID, got, c.says)
		}
		if got := searchState(app); got != before {
			t.Errorf("%s moved slk: %s, was %s", c.act.ID, got, before)
		}
	}
}

// An empty query ends slk's search as Esc on it does: no search, the
// status line clear, the bar gone.
func TestPageSearchHereEmptyEndsTheSearch(t *testing.T) {
	term, _, _ := searchHereApp(t)
	slashSearch(term, "o")
	term.Update(tea.KeyPressMsg{Code: tea.KeyEscape})

	app, f, pageURL := searchHereApp(t)
	runSearch(app, pageAct(t, app, searchHere("s1", "o")))
	runSearch(app, pageAct(t, app, searchHere("s2", "")))
	if got, want := searchState(app), searchState(term); got != want {
		t.Errorf("page's end\n %s\nslk's Esc\n %s", got, want)
	}
	if len(f.calls) != 1 {
		t.Errorf("an empty query searched: %v", f.calls)
	}
	if part := pageParts(t, pageURL, "search-here"); part != "" {
		t.Errorf("the bar stays: %s", part)
	}
	runSearch(app, pageAct(t, app, searchStepAct("s3", "o", 0, 1)))
	if got := pageOutcomeOf(t, pageURL, "s3"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("a step with no search: %q", got)
	}
}

// What slk will not search from the page is refused, says why, calls
// nothing and leaves slk as it was: a prompt open in the terminal (its
// text kept), a thread, another conversation or workspace.
func TestPageSearchHereRefuses(t *testing.T) {
	for _, c := range []struct {
		name string
		set  func(*App)
		act  gui.Action
		says string
	}{
		{"a prompt open in slk", func(a *App) {
			a.Update(tea.KeyPressMsg{Code: '/', Text: "/"})
			a.Update(tea.KeyPressMsg{Code: 'x', Text: "x"})
		}, searchHere("r", "o"), "prompt"},
		{"a thread", nil, func() gui.Action { a := searchHere("r", "o"); a.ThreadTS = "1.0"; return a }(), "not in the conversation"},
		{"another conversation", nil, func() gui.Action { a := searchHere("r", "o"); a.ChannelID = "C9"; return a }(), ""},
		{"another workspace", nil, func() gui.Action { a := searchHere("r", "o"); a.TeamID = "T9"; return a }(), "another workspace"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, f, pageURL := searchHereApp(t)
			if c.set != nil {
				c.set(app)
			}
			mode, focus, input, before := app.mode, app.focusedPanel, app.searchInput, searchState(app)
			runSearch(app, pageAct(t, app, c.act))
			if got := pageOutcomeOf(t, pageURL, "r"); !strings.HasPrefix(got, "refused ") || !strings.Contains(got, c.says) {
				t.Errorf("outcome %q, want refused saying %q", got, c.says)
			}
			if len(f.calls) != 0 {
				t.Errorf("searched %v", f.calls)
			}
			if app.mode != mode || app.focusedPanel != focus || app.searchInput != input || searchState(app) != before {
				t.Errorf("slk moved: mode %v focus %v input %q %s", app.mode, app.focusedPanel, app.searchInput, searchState(app))
			}
		})
	}
}

// A search that fails says so on the page and ends as slk's does; one
// that another search overtook, in the terminal, says so and leaves the
// terminal's in place.
func TestPageSearchHereFailsAndYields(t *testing.T) {
	app, f, pageURL := searchHereApp(t)
	f.fail = errors.New("database is locked at /home/someone/.cache/slk/cache.db")
	toasts := runSearch(app, pageAct(t, app, searchHere("s1", "o")))
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "failed slk's search failed. Try again." {
		t.Errorf("outcome %q", got)
	}
	if app.search != nil || fmt.Sprint(toasts) != fmt.Sprint([]tea.Msg{ToastMsg{Text: "Search failed"}}) {
		t.Errorf("search %v toasts %v: not as slk ends a failed search", app.search, toasts)
	}

	f.fail = nil
	answer := pageAct(t, app, searchHere("s2", "o")) // its answer not in yet
	slashSearch(app, "found")
	runSearch(app, answer)
	if got := pageOutcomeOf(t, pageURL, "s2"); !strings.HasPrefix(got, "failed Another search") {
		t.Errorf("overtaken: outcome %q", got)
	}
	if app.search == nil || app.search.query != "found" {
		t.Errorf("the terminal's search is gone: %s", searchState(app))
	}
}

// The bar shows slk's search whoever started it, and goes when slk moves
// to another conversation.
func TestPageSearchHerePartFollowsSlk(t *testing.T) {
	app, _, pageURL := searchHereApp(t)
	slashSearch(app, "o")
	if part := pageParts(t, pageURL, "search-here"); !strings.Contains(part, `data-query="o"`) {
		t.Errorf("slk's own search does not show: %q", part)
	}
	app.Update(tea.KeyPressMsg{Code: 'n', Text: "n"})
	if part := pageParts(t, pageURL, "search-here"); !strings.Contains(part, fmt.Sprintf(`data-index="%d"`, app.search.idx)) {
		t.Errorf("n in slk does not show: %q", part)
	}
	app.Update(ChannelSelectedMsg{ID: "C2", Name: "payments", Type: "channel"})
	if part := pageParts(t, pageURL, "search-here"); part != "" {
		t.Errorf("another conversation keeps the bar: %q", part)
	}
}
