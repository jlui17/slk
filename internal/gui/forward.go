package gui

import (
	"encoding/json"
	"fmt"
	"net/http"
)

// ActionForwardList asks slk for the conversations the page's forward
// picker offers: slk takes the list its channel finder holds, as F does
// each time it opens the finder for a forward. The page sends it each
// time the picker opens. Its target names the message to forward.
const ActionForwardList = "forward-list"

// ActionForward forwards the message the action names to another
// conversation, as F and Enter on a conversation in slk's finder do.
// Slack posts it there at once and cannot take it back: the page asks
// first, naming the conversation.
const ActionForward = "forward"

// ForwardTo is a forward's own fields.
type ForwardTo struct {
	// To is the conversation to forward to, by id.
	To string `json:"to"`
}

// partForward is the forward picker's list: a new version tells an open
// picker to search again. The page shows nothing of it.
const partForward = "forward"

// SetForward makes f what the page's forward picker searches and moves
// the forward part, so an open picker searches again. f is ranked as
// slk's finder ranks a forward's destinations: Find never asks Slack.
func (s *Store) SetForward(f Jump) {
	emptied := s.since()
	s.mu.Lock()
	idx := &jumpIndex{Jump: f}
	if old := s.finder.forward; old != nil {
		idx.gen = old.gen + 1
	}
	if s.emptied == emptied && s.readers > 0 {
		s.finder.forward = idx
	}
	s.mu.Unlock()
	s.keep(emptied, rendered{name: partForward, html: fmt.Sprintf(`<i data-team="%s" data-gen="%d"></i>`, esc(f.TeamID), idx.gen)})
}

// forwardIndex is the list the forward picker searches, or nil when slk
// has fed none since the last reader left.
func (s *Store) forwardIndex() *jumpIndex {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.parts[partForward]; !ok || p.html == "" {
		return nil
	}
	return s.finder.forward
}

// forwardShown is a row as the forward picker shows it, with the name its
// question and its outcome call the conversation by.
type forwardShown struct {
	jumpShown
	Name string `json:"name"`
}

// forwardName is how slk names a forward's destination in its toast: a
// channel with its "#", anything else by its name.
func forwardName(r JumpRow) string {
	if r.Type == "channel" || r.Type == "private" {
		return "#" + r.Name
	}
	return r.Name
}

// forwardSearch answers the forward picker's search for ?q= as JSON, in
// the finder's order, each row drawn as Jump draws it. 404 until the
// page's forward-list action has slk feed a list.
func (s *Server) forwardSearch(w http.ResponseWriter, r *http.Request) {
	idx := s.store.forwardIndex()
	if idx == nil || idx.Find == nil {
		http.NotFound(w, r)
		return
	}
	q := r.URL.Query().Get("q")
	rows := idx.Find(q, false)
	out := struct {
		Team string         `json:"team"`
		Rows []forwardShown `json:"rows"`
	}{Team: idx.TeamID, Rows: make([]forwardShown, 0, min(len(rows), jumpResults))}
	for _, row := range rows[:min(len(rows), jumpResults)] {
		shown := jumpShown{ID: row.ID, Group: "rest", Unread: row.Unread || row.Mentions > 0, HTML: renderJumpRow(row, q)}
		out.Rows = append(out.Rows, forwardShown{jumpShown: shown, Name: forwardName(row)})
	}
	body, _ := json.Marshal(out)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}
