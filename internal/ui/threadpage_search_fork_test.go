package ui

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/searchresults"
)

// searchHits is what the fake search service finds, whatever is asked:
// a reply in the conversation slk shows, a message in another one slk
// knows, and one in a channel the user is not in.
var searchHits = []searchresults.Item{
	{ChannelID: "C1", ChannelName: "kiosk-app", UserName: "Ines Okafor", TS: "1.0", Text: "Kiosks lose queued rentals when they are offline."},
	{ChannelID: "C2", ChannelName: "launch-checklist", UserName: "Owen Pike", TS: "1700000000.000100", ThreadTS: "1699990000.000100", Text: "Can someone pull the Queued-rentals report?\nIt is for Thursday."},
	{ChannelID: "C77", ChannelName: "field-archive", UserName: "Rafa Linde", TS: "1690000000.000100", Text: "queued <b>rentals</b> & more"},
}

// searchCalls records the queries that reached the fake search service.
type searchCalls struct{ queries []string }

// searchApp is listApp's App with a search service that answers
// searchHits and records each query, and a channel service that knows
// the sidebar's conversations and fetches around a message.
func searchApp(t testing.TB) (*App, string, *searchCalls, *[]string) {
	t.Helper()
	app, pageURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
	calls := &searchCalls{}
	app.SetSearchService(core.NewSearchService(core.SearchServiceFuncs{
		SearchWorkspace: func(query string) core.Msg {
			calls.queries = append(calls.queries, query)
			return WorkspaceSearchResultsMsg{Query: query, Items: slices.Clone(searchHits), Total: 312}
		},
	}))
	var fetched []string
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		Lookup: func(id ids.ChannelID) (string, string, bool) {
			for _, it := range listItems {
				if it.ID == string(id) {
					return it.Name, it.Type, true
				}
			}
			return "", "", false
		},
		FetchAround: func(id ids.ChannelID, ts ids.MessageTS) core.Msg {
			fetched = append(fetched, string(id)+"/"+string(ts))
			return nil
		},
	}))
	refeedSearch(app)
	app.messagepane.SetMessages([]messages.MessageItem{
		{TS: "1.0", UserID: "U1", UserName: "Ines Okafor", Text: "Kiosks lose queued rentals when they are offline."},
		{TS: "2.0", UserID: "U2", UserName: "Owen Pike", Text: "Seen it too."},
	})
	return app, pageURL, calls, &fetched
}

// refeedSearch has the search part hand the store the search service
// set since the page joined: slk sets its services once, before the page
// can open, and the part takes the service it finds then.
func refeedSearch(app *App) {
	partOf[*searchPart](&app.threadPage).forget()
	app.Update(struct{}{})
}

// pageSearch is the page's search for query, as its script sends it.
func pageSearch(t testing.TB, pageURL, team, query string) (int, map[string]any) {
	t.Helper()
	u, _ := url.Parse(pageURL)
	body, _ := json.Marshal(map[string]string{"team": team, "query": query})
	req, _ := http.NewRequest(http.MethodPost, pageURL+"search", strings.NewReader(string(body)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var got map[string]any
	_ = json.Unmarshal(raw, &got)
	if got == nil {
		got = map[string]any{"text": strings.TrimSpace(string(raw))}
	}
	return resp.StatusCode, got
}

// typeIntoTerminalSearch opens slk's search with Ctrl+F, types q into it
// key by key and presses Enter, through App.Update, and runs the search
// Enter starts.
func typeIntoTerminalSearch(app *App, q string) {
	app.Update(tea.KeyPressMsg{Code: 'f', Mod: tea.ModCtrl})
	for _, r := range q {
		if r == ' ' {
			app.Update(tea.KeyPressMsg{Code: tea.KeySpace, Text: " "})
			continue
		}
		app.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
	_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
	update(app, drainCmds(cmd))
}

// A search from the page makes one call to slk's search service, with
// the query the terminal's search sends for the same letters: Slack's
// modifiers go through as typed.
func TestPageSearchSendsTheTerminalsQuery(t *testing.T) {
	for _, q := range []string{"queued rentals from:@ines", `"queued rentals" in:#kiosk-app before:2026-12-01`, "rentals", "  rentals  "} {
		t.Run(q, func(t *testing.T) {
			term, _, termCalls, _ := searchApp(t)
			typeIntoTerminalSearch(term, q)
			page, pageURL, pageCalls, _ := searchApp(t)
			code, got := pageSearch(t, pageURL, "T1", q)
			if code != http.StatusOK {
				t.Fatalf("search: %d %v", code, got)
			}
			if len(pageCalls.queries) != 1 || !slices.Equal(pageCalls.queries, termCalls.queries) {
				t.Errorf("the page asked %q, the terminal %q", pageCalls.queries, termCalls.queries)
			}
			if page.mode != ModeNormal || page.searchResults.IsVisible() {
				t.Errorf("the page's search moved slk: mode %v, search open %v", page.mode, page.searchResults.IsVisible())
			}
		})
	}
}

// The results show each message with where and when it was, the words
// the terminal's search lights up marked, and every string escaped.
func TestPageSearch_ShowsTheResults(t *testing.T) {
	_, pageURL, _, _ := searchApp(t)
	code, got := pageSearch(t, pageURL, "T1", "queued rentals from:@ines")
	if code != http.StatusOK {
		t.Fatalf("search: %d %v", code, got)
	}
	html, _ := got["html"].(string)
	if got["total"] != float64(312) || got["count"] != float64(3) {
		t.Errorf("total %v count %v", got["total"], got["count"])
	}
	for _, want := range []string{
		`<div class="hit" id="s-0" data-channel="C1" data-ts="1.0" data-thread="" data-name="kiosk-app"><div class="where" role="button"><b># kiosk-app</b>`,
		`<span class="name">Ines Okafor</span></div><div class="body"><p>Kiosks lose <mark>queued</mark> <mark>rentals</mark> when they are offline.</p>`,
		`data-channel="C2" data-ts="1700000000.000100" data-thread="1699990000.000100" data-name="launch-checklist">`,
		` · in a thread</div>`,
		"pull the <mark>Queued</mark>-<mark>rentals</mark> report?\nIt is for Thursday.",
		`<mark>queued</mark> &lt;b&gt;<mark>rentals</mark>&lt;/b&gt; &amp; more`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("the results lack %s\n%s", want, html)
		}
	}
	if strings.Contains(html, "<mark>ines") || strings.Contains(html, "from:") {
		t.Errorf("a modifier was marked:\n%s", html)
	}
}

// A failure of slk's search says why, as the terminal's says it.
func TestPageSearch_AFailureSaysWhy(t *testing.T) {
	app, pageURL, _, _ := searchApp(t)
	app.SetSearchService(core.NewSearchService(core.SearchServiceFuncs{
		SearchWorkspace: func(query string) core.Msg {
			return WorkspaceSearchResultsMsg{Query: query, Err: fmt.Errorf("ratelimited")}
		},
	}))
	refeedSearch(app)
	code, got := pageSearch(t, pageURL, "T1", "rentals")
	if code != http.StatusOK || got["error"] != "Search failed: ratelimited" || got["html"] != "" {
		t.Errorf("search: %d %v", code, got)
	}
}

// The search runs only as the page's POST, under the write checks, and
// only for the workspace slk shows; an empty query asks nothing.
func TestPageSearch_PassesTheWriteChecks(t *testing.T) {
	_, pageURL, calls, _ := searchApp(t)
	u, _ := url.Parse(pageURL)
	for _, c := range []struct {
		name, method, origin, ctype, body string
		code                              int
	}{
		{"a GET", http.MethodGet, "", "", "", http.StatusMethodNotAllowed},
		{"another page", http.MethodPost, "http://elsewhere.test", "application/json", `{"team":"T1","query":"x"}`, http.StatusForbidden},
		{"a form", http.MethodPost, "http://" + u.Host, "text/plain", `{"team":"T1","query":"x"}`, http.StatusUnsupportedMediaType},
		{"another workspace", http.MethodPost, "http://" + u.Host, "application/json", `{"team":"T2","query":"x"}`, http.StatusConflict},
		{"nothing typed", http.MethodPost, "http://" + u.Host, "application/json", `{"team":"T1","query":""}`, http.StatusBadRequest},
	} {
		t.Run(c.name, func(t *testing.T) {
			req, _ := http.NewRequest(c.method, pageURL+"search", strings.NewReader(c.body))
			if c.ctype != "" {
				req.Header.Set("Content-Type", c.ctype)
			}
			if c.origin != "" {
				req.Header.Set("Origin", c.origin)
			}
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			resp.Body.Close()
			if resp.StatusCode != c.code {
				t.Errorf("%d, want %d", resp.StatusCode, c.code)
			}
		})
	}
	if len(calls.queries) != 0 {
		t.Errorf("a refused search reached the service: %v", calls.queries)
	}
}

func openSearchResult(id string, hit searchresults.Item) gui.Action {
	return gui.Action{Type: gui.ActionOpenSearchResult, ID: id,
		Target: gui.Target{TeamID: "T1", ChannelID: hit.ChannelID, ThreadTS: hit.ThreadTS, MessageTS: hit.TS},
		Args:   &gui.OpenSearchResult{Name: hit.ChannelName}}
}

// Opening a result from the page lands where Enter on it in slk's search
// lands: the message selected in the conversation slk shows, or the
// switch to its conversation with the message pending, fetched around
// when it is not loaded. The terminal's search closes into normal mode
// and moves the focus to the messages; the page leaves both.
func TestPageOpenSearchResultMatchesTheTerminal(t *testing.T) {
	for i, hit := range searchHits[:2] {
		t.Run(hit.ChannelID, func(t *testing.T) {
			term, _, _, termFetched := searchApp(t)
			term.focusedPanel = PanelSidebar
			typeIntoTerminalSearch(term, "rentals")
			for range i {
				term.Update(tea.KeyPressMsg{Code: tea.KeyDown})
			}
			_, cmd := term.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
			update(term, drainCmds(cmd))

			page, pageURL, _, pageFetched := searchApp(t)
			page.focusedPanel = PanelSidebar
			update(page, pageAct(t, page, openSearchResult("s1", hit)))

			state := func(a *App) string {
				sel, _ := a.messagepane.SelectedMessage()
				nav := "none"
				if p := a.pendingLinkNav; p != nil {
					nav = fmt.Sprintf("%+v", p.Location)
				}
				return fmt.Sprintf("active %s thread %v/%s selected %s nav %s", a.activeChannelID, a.threadVisible, a.threadPanel.ThreadTS(), sel.TS, nav)
			}
			if state(term) != state(page) {
				t.Errorf("the terminal's Enter left %s\nthe page's left           %s", state(term), state(page))
			}
			if !slices.Equal(*termFetched, *pageFetched) {
				t.Errorf("the terminal fetched %v, the page %v", *termFetched, *pageFetched)
			}
			if page.activeChannelID != hit.ChannelID {
				t.Errorf("the page went to %s", page.activeChannelID)
			}
			if page.mode != ModeNormal || page.focusedPanel != PanelSidebar {
				t.Errorf("the page moved slk: mode %v, focus %v", page.mode, page.focusedPanel)
			}
			if got := pageOutcomeOf(t, pageURL, "s1"); got != "done " {
				t.Errorf("outcome %q", got)
			}
		})
	}
}

// A result in a channel the user is not in is refused with a reason,
// where the terminal toasts, and slk goes nowhere.
func TestPageOpenSearchResult_RefusesAChannelTheUserIsNotIn(t *testing.T) {
	term, _, _, _ := searchApp(t)
	typeIntoTerminalSearch(term, "rentals")
	term.Update(tea.KeyPressMsg{Code: tea.KeyDown})
	term.Update(tea.KeyPressMsg{Code: tea.KeyDown})
	_, cmd := term.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
	toast := ""
	for _, m := range drainCmds(cmd) {
		if t, ok := m.(ToastMsg); ok {
			toast = t.Text
		}
	}
	if !strings.HasPrefix(toast, "Not a member of #field-archive") {
		t.Fatalf("the terminal did not refuse it: toast %q", toast)
	}

	app, pageURL, _, fetched := searchApp(t)
	update(app, pageAct(t, app, openSearchResult("s1", searchHits[2])))
	if app.activeChannelID != "C1" || app.pendingLinkNav != nil || len(*fetched) != 0 {
		t.Errorf("slk moved: active %s, nav %v, fetched %v", app.activeChannelID, app.pendingLinkNav, *fetched)
	}
	if got, want := pageOutcomeOf(t, pageURL, "s1"), "refused You are not in #field-archive, so slk cannot open this message. Join it from Jump first."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
}

// While slk is busy in the terminal, opening a result is refused with
// the words the list's open uses, and the terminal's mode, focus and
// typed text stay as they were.
func TestPageOpenSearchResult_LeavesABusyTerminalAlone(t *testing.T) {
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
		{"search open", func(a *App) { a.SetMode(ModeWorkspaceSearch) }, "slk has a prompt or picker open. Close it there first."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, _, fetched := searchApp(t)
			c.setup(app)
			mode, focus, text := app.mode, app.focusedPanel, app.compose.Value()
			sel, _ := app.messagepane.SelectedMessage()
			for i, hit := range searchHits[:2] {
				id := fmt.Sprint("s", i)
				update(app, pageAct(t, app, openSearchResult(id, hit)))
				if got, want := pageOutcomeOf(t, pageURL, id), "refused "+c.why; got != want {
					t.Errorf("%s: outcome %q, want %q", hit.ChannelID, got, want)
				}
			}
			now, _ := app.messagepane.SelectedMessage()
			if app.activeChannelID != "C1" || app.pendingLinkNav != nil || len(*fetched) != 0 || now.TS != sel.TS {
				t.Errorf("slk moved: active %s, nav %v, fetched %v, selected %s", app.activeChannelID, app.pendingLinkNav, *fetched, now.TS)
			}
			if app.mode != mode || app.focusedPanel != focus || app.compose.Value() != text {
				t.Errorf("mode %v focus %v text %q, want %v %v %q", app.mode, app.focusedPanel, app.compose.Value(), mode, focus, text)
			}
		})
	}
}
