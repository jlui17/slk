package gui

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
)

// ActionOpenSearchResult goes to a message a search found, as Enter on
// it in slk's search does: slk moves to the message, and the page
// follows. The target names the workspace, the conversation, the
// message and, for a reply, its thread.
const ActionOpenSearchResult = "open-search-result"

// OpenSearchResult is an open-search-result's own field: the
// conversation's name as the result shows it, for slk to name it when it
// cannot open it.
type OpenSearchResult struct {
	Name string `json:"name"`
}

// Search is what the page's search runs: slk's own message search for
// the active workspace.
type Search struct {
	TeamID string
	// Run searches Slack for query, as Enter in slk's search does, on the
	// server's goroutine; it reads nothing of slk's but what it was built
	// with.
	Run func(query string) SearchFound
	// Clock24 draws a result's time on a 24-hour clock, as the messages'
	// times are.
	Clock24 bool
}

// SearchFound is a search's answer.
type SearchFound struct {
	// Total is how many messages match, of which Hits is the first page.
	Total int
	Hits  []SearchHit
	// Err says why the search failed, "" when it did not.
	Err string
}

// SearchHit is one message a search found.
type SearchHit struct {
	ChannelID   string
	ChannelName string
	IsDM        bool // ChannelName is the other person's
	UserName    string
	TS          string
	ThreadTS    string // a reply's thread, "" for a message in the conversation
	// Text is the message's text as slk's search shows it, in runs: a
	// run that matched the query is marked.
	Text []TextRun
}

// TextRun is a piece of text, marked or not.
type TextRun struct {
	Text string
	Hit  bool
}

// SetSearch makes srch what the page's search runs. It renders nothing:
// a search is the page's own question, answered only to the page that
// asked.
func (s *Store) SetSearch(srch Search) {
	emptied := s.since()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.emptied == emptied && s.readers > 0 {
		s.finder.search = &srch
	}
}

func (s *Store) searcher() *Search {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.finder.search
}

// maxSearchBody holds a query with room to spare.
const maxSearchBody = 64 << 10

// searchMessages runs one search the page asked for and answers it: the
// results drawn as the page's messages, with how many there are. It is a
// POST under the write checks, not a GET: a search asks Slack under the
// user's account, and another page in the same browser must not make
// one. Each Enter on the page sends one, as each Enter in slk's search
// does; nothing searches as the user types.
func (s *Server) searchMessages(w http.ResponseWriter, r *http.Request) {
	if code, why := s.refuseWrite(r); code != 0 {
		http.Error(w, why, code)
		return
	}
	var req struct {
		Team  string `json:"team"`
		Query string `json:"query"`
	}
	body := http.MaxBytesReader(w, r.Body, maxSearchBody)
	if err := json.NewDecoder(body).Decode(&req); err != nil {
		http.Error(w, "The page sent something slk could not read.", http.StatusBadRequest)
		return
	}
	srch := s.store.searcher()
	switch {
	case srch == nil || srch.Run == nil:
		http.Error(w, "slk is not ready to search yet. Try again in a moment.", http.StatusServiceUnavailable)
		return
	case req.Team != srch.TeamID:
		http.Error(w, "slk has switched to another workspace, so nothing was searched.", http.StatusConflict)
		return
	case req.Query == "":
		http.Error(w, "Type what to search for.", http.StatusBadRequest)
		return
	}
	found := srch.Run(req.Query)
	out := struct {
		Team  string `json:"team"`
		Total int    `json:"total"`
		Count int    `json:"count"`
		HTML  string `json:"html"`
		Err   string `json:"error,omitempty"`
	}{Team: srch.TeamID, Total: found.Total, Count: len(found.Hits), Err: found.Err}
	if found.Err == "" {
		out.HTML = renderSearch(found.Hits, time.Now(), srch.Clock24)
	}
	b, _ := json.Marshal(out)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(b)
}

// renderSearch draws the results as the page's messages: each under a
// line that says where and when it was, with the words that matched
// marked. A result takes a click anywhere, and the page puts under it
// why slk would not open it (a status, which the content of a button
// cannot be): the line it starts with is its button to a screen reader.
func renderSearch(hits []SearchHit, now time.Time, clock24 bool) string {
	var b strings.Builder
	b.WriteString(`<div class="hits">`)
	for i, h := range hits {
		place := "# " + h.ChannelName
		if h.IsDM {
			place = "Direct message with " + h.ChannelName
		}
		when := ""
		if day, ok := dayOf(h.TS, now.Location()); ok {
			when = dayLabel(day, now)
		}
		hm, ampm := clock(core.MessageItem{TS: h.TS}, now.Location(), clock24)
		fmt.Fprintf(&b, `<div class="hit" id="s-%d" data-channel="%s" data-ts="%s" data-thread="%s" data-name="%s">`,
			i, esc(h.ChannelID), esc(h.TS), esc(h.ThreadTS), esc(h.ChannelName))
		fmt.Fprintf(&b, `<div class="where" role="button"><b>%s</b>`, esc(place))
		if when != "" {
			fmt.Fprintf(&b, ` · %s`, esc(when))
		}
		if h.ThreadTS != "" && h.ThreadTS != h.TS {
			b.WriteString(` · in a thread`)
		}
		b.WriteString(`</div><article class="msg">`)
		fmt.Fprintf(&b, `<time class="time">%s`, esc(hm))
		if ampm != "" {
			b.WriteString(`<span class="ampm">` + esc(ampm) + `</span>`)
		}
		b.WriteString(`</time><div class="main">`)
		fmt.Fprintf(&b, `<div class="who"><span class="name">%s</span></div><div class="body"><p>`, esc(h.UserName))
		for _, run := range h.Text {
			if run.Hit {
				b.WriteString(`<mark>` + esc(run.Text) + `</mark>`)
			} else {
				b.WriteString(esc(run.Text))
			}
		}
		b.WriteString(`</p></div></div></article></div>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}
