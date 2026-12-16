package gui

import (
	"fmt"
	"strings"
)

// Search in the conversation slk shows: slk's own `/` search, which
// reads slk's cache of the conversation and steps through its matches
// with n and N. The page's search view runs it in its "this
// conversation" scope (searchhere.js), and the bar under the
// conversation's header shows the search slk holds, whichever view
// started it.
const (
	// ActionSearchHere runs SearchHere's query as `/` and Enter do in
	// slk; an empty query ends the search, as Esc on it does.
	ActionSearchHere = "search-here"
	// ActionSearchStep moves SearchStep.Step matches from the one the
	// page shows, as n (1, older) and N (-1, newer) do in slk.
	ActionSearchStep = "search-step"
)

// SearchHere is ActionSearchHere's fields.
type SearchHere struct {
	Query string `json:"query"`
}

// SearchStep is ActionSearchStep's fields: the search the page shows
// (its query and the match it is on), which slk refuses to step when
// its own search is another by then, and the step.
type SearchStep struct {
	Query string `json:"query"`
	From  int    `json:"from"`
	Step  int    `json:"step"`
}

// SearchHereState is the search slk holds in the conversation it shows:
// none when Query is "".
type SearchHereState struct {
	TeamID, ChannelID string
	Query             string
	Terms             []string // folded, for the page to mark (text.Fold)
	Index, Count      int      // the match slk is on, from 0, of Count
	MessageTS         string   // that match
}

const partSearchHere = "search-here"

// SetSearchHere renders the conversation's search into its part.
func (s *Store) SetSearchHere(st SearchHereState) {
	emptied := s.since()
	s.keep(emptied, s.render(partSearchHere, "the conversation's search", func() (string, map[string]imageRef) { return renderSearchHere(st), nil }))
}

// renderSearchHere is the search's part: data for searchhere.js, which
// draws the bar. The terms go one per attribute value, joined by a
// newline, which a term (one word of the query) never holds.
func renderSearchHere(st SearchHereState) string {
	if st.Query == "" {
		return ""
	}
	return fmt.Sprintf(`<div data-place="%s %s/" data-query="%s" data-terms="%s" data-index="%d" data-count="%d" data-ts="%s"></div>`,
		esc(st.TeamID), esc(st.ChannelID), esc(st.Query), esc(strings.Join(st.Terms, "\n")), st.Index, st.Count, esc(st.MessageTS))
}
