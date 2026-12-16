package ui

import (
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// pageSearchHere runs the page's search in the conversation slk shows:
// slk's own `/` search (handleSearchMode's Enter), on its cache, with its
// generation and its status line, whose answer goes through
// reduceChannelSearchResults as the terminal's does. It moves neither
// slk's mode nor its focus. An empty query ends the search, as Esc on it
// does in slk. It waits while slk has a prompt open: `/` typed there
// would lose its text under the page's query.
func (a *App) pageSearchHere(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageTerminalBusy(false); why != "" {
		return nil, refused(why)
	}
	query := strings.TrimSpace(act.Args.(*gui.SearchHere).Query)
	if query == "" {
		a.clearActiveSearch()
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	a.statusbar.SetSearch("/" + query + "  …")
	a.searchGen++
	gen, search, chID, key := a.searchGen, a.searchSvc, a.activeChannelID, "search-here:"+act.ID
	return func() tea.Msg {
			msg := search.SearchChannel(ids.ChannelID(chID), query)
			r, ok := msg.(ChannelSearchResultsMsg)
			if !ok {
				return pageSearchHereMsg{key: key, other: msg}
			}
			r.Gen = gen
			return pageSearchHereMsg{key: key, res: r, ok: true}
		}, pageOutcome{
			Outcome: gui.Outcome{State: gui.Pending}, awaits: key,
		}
}

// pageSearchHereMsg is the answer to the page's search: slk's own
// ChannelSearchResultsMsg (ok), or whatever else the search service
// answered (other, passed on).
type pageSearchHereMsg struct {
	key   string
	res   ChannelSearchResultsMsg
	ok    bool
	other tea.Msg
}

// reducePageSearchHere applies the answer as slk applies its own `/`
// search's, then ends the page's action: failed when the search failed
// or another took its place, done otherwise, with the page selecting the
// match slk went to. No match is done too: the page says so when slk
// holds no search after it.
func (a *App) reducePageSearchHere(m pageSearchHereMsg) tea.Cmd {
	p := &a.threadPage
	if !m.ok {
		p.settleOutcome(m.key, "slk's search did not answer. Try again.")
		if m.other == nil {
			return nil
		}
		return func() tea.Msg { return m.other }
	}
	if m.res.ChannelID != a.activeChannelID || m.res.Gen != a.searchGen {
		p.settleOutcome(m.key, "Another search, or a move to another conversation, came first in slk.")
		return nil
	}
	cmd := reduceChannelSearchResults(a, m.res)
	if m.res.Err != nil {
		p.settleOutcome(m.key, "slk's search failed. Try again.")
		return cmd
	}
	p.settleOutcome(m.key, "")
	a.pageLandOnMatch()
	return cmd
}

// pageSearchStep is n (step 1) or N (step -1) in slk: searchStep, which
// wraps and selects the match, then the page selects it too. The page
// names the search and the match it shows, and slk refuses when its own
// is another by then, so a step never lands somewhere the reader did not
// ask for.
func (a *App) pageSearchStep(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.SearchStep)
	switch {
	case args.Step != 1 && args.Step != -1:
		return nil, refused("A search moves one match at a time.")
	case a.search == nil:
		return nil, refused("slk holds no search in this conversation now.")
	case a.search.query != args.Query || a.search.idx != args.From:
		return nil, refused("slk's search moved on since the page showed it. Try again from where it is now.")
	}
	if why := a.pageTerminalBusy(false); why != "" {
		return nil, refused(why)
	}
	cmd := a.searchStep(args.Step)
	a.pageLandOnMatch()
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageLandOnMatch has the page select the match slk's search is on.
func (a *App) pageLandOnMatch() {
	if s := a.search; s != nil && s.idx < len(s.matches) {
		a.pageLand(Location{TeamID: ids.TeamID(a.activeTeamID), ChannelID: ids.ChannelID(a.activeChannelID), MessageTS: ids.MessageTS(s.matches[s.idx])})
	}
}

// searchHerePart feeds the search-here part: the search slk holds in
// the conversation it shows. The search is replaced, never changed, but
// for the match it is on, so the key is the search, its match and where
// slk is.
type searchHerePart struct {
	fed  bool
	last searchHereFed
}

type searchHereFed struct {
	search        *activeSearch
	idx           int
	team, channel string
}

func (s *searchHerePart) forget() { s.fed = false }

func (s *searchHerePart) feed(a *App) {
	now := searchHereFed{search: a.search, team: a.activeTeamID, channel: a.activeChannelID}
	if a.search != nil {
		now.idx = a.search.idx
	}
	if s.fed && now == s.last {
		return
	}
	s.fed, s.last = true, now
	st := gui.SearchHereState{TeamID: a.activeTeamID, ChannelID: a.activeChannelID}
	if q := a.search; q != nil && q.idx < len(q.matches) {
		st.Query, st.Terms, st.Index, st.Count, st.MessageTS = q.query, q.terms, q.idx, len(q.matches), q.matches[q.idx]
	}
	a.threadPage.store.SetSearchHere(st)
}
