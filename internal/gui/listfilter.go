package gui

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/gammons/slk/internal/text"
)

// The channel list's filter (listfilter.js): / with the keyboard in the
// list narrows it in place as the user types, as / in slk's sidebar
// does. slk's server answers each query with the conversations whose name
// matches it by the sidebar's own rule, over the list it rendered last,
// so the page keeps no copy of the rule. It calls nobody and changes
// nothing, so it is a GET.

// keepFilterList keeps l, the list just rendered, for the filter. The
// feeder makes a new List for every render, so l is not changed after.
func (s *Store) keepFilterList(l List) {
	s.mu.Lock()
	s.filterList = l
	s.mu.Unlock()
}

// listMatches is the sidebar filter's rule (sidebar.Model.rebuildFilter):
// a name matches when its folded form holds the folded query, so case
// and accents do not count.
func listMatches(name, query string) bool {
	return strings.Contains(text.Fold(name), text.Fold(query))
}

// FilterList is the ids of l's conversations whose names match query, in
// the list's order.
func FilterList(l List, query string) []string {
	ids := []string{}
	for _, sec := range l.Sections {
		for _, r := range sec.Rows {
			if listMatches(r.Name, query) {
				ids = append(ids, r.ID)
			}
		}
	}
	return ids
}

// listFilter answers GET list-filter?q= with the workspace the list is
// for and the ids of its conversations that match q.
func (s *Server) listFilter(w http.ResponseWriter, r *http.Request) {
	s.store.mu.Lock()
	l := s.store.filterList
	s.store.mu.Unlock()
	body, _ := json.Marshal(struct {
		Team string   `json:"team"`
		IDs  []string `json:"ids"`
	}{l.TeamID, FilterList(l, r.URL.Query().Get("q"))})
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}
