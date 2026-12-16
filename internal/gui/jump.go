package gui

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gammons/slk/internal/text"
)

// ActionJumpList asks slk for what the page's Jump offers: slk takes the
// list its channel finder holds, with what slk's sidebar shows as unread
// now, as its Ctrl+T does each time the finder opens. The page sends it
// each time Jump opens. Its target names the workspace only.
const ActionJumpList = "jump-list"

// ActionJump opens a conversation Jump found, as Enter on it in slk's
// channel finder does: a conversation slk must first join is joined.
// The target names the workspace and the conversation (ChannelID).
const ActionJump = "jump"

// JumpTo is a jump's own fields: none, the target says it all.
type JumpTo struct{}

// Jump is what the page's Jump searches: the active workspace's
// conversations as slk's channel finder ranks them.
type Jump struct {
	TeamID string
	// Find is the finder's list for query, in its order, with how the
	// page draws each row: with remote, after slk's remote search for
	// query answered, which asks Slack. It runs on the server's
	// goroutines and reads nothing of slk's but a copy.
	Find func(query string, remote bool) []JumpRow
	// Wait is how long slk's finder waits after the last key before it
	// asks Slack: the page waits as long.
	Wait time.Duration
}

// JumpRow is one conversation Jump offers.
type JumpRow struct {
	ListRow
	// Joined is false for a channel the user is not in: opening it joins
	// it.
	Joined bool
	// Lead is a row the finder lists first when nothing is typed: unread
	// in the sidebar, or a view (Threads).
	Lead bool
	// Deactivated is a direct message with a deactivated user, which the
	// finder offers only to a search.
	Deactivated bool
	// Section is the sidebar section the conversation is in, "" for none.
	Section string
}

// partJump is Jump's list: a new version tells an open Jump to search
// again. The page shows nothing of it.
const partJump = "jump"

// jumpIndex is the Jump slk last fed, and its version.
type jumpIndex struct {
	Jump
	gen uint64
}

// SetJump makes j what the page's Jump searches and moves the jump part,
// so an open Jump searches again.
func (s *Store) SetJump(j Jump) {
	emptied := s.since()
	s.mu.Lock()
	idx := &jumpIndex{Jump: j}
	if old := s.finder.jump; old != nil {
		idx.gen = old.gen + 1
	}
	if s.emptied == emptied && s.readers > 0 {
		s.finder.jump = idx
	}
	s.mu.Unlock()
	s.keep(emptied, rendered{name: partJump, html: fmt.Sprintf(`<i data-team="%s" data-gen="%d" data-wait="%d"></i>`, esc(j.TeamID), idx.gen, j.Wait.Milliseconds())})
}

// finderState is what the page's Jump and search work from, as slk last
// fed it; zero until a page asks, and again once the last reader leaves.
type finderState struct {
	jump   *jumpIndex
	search *Search // search.go

	forward *jumpIndex // the forward picker's list (forward.go)

	people *peopleIndex // the New message picker's list (people.go)
}

// jumpIndex is the Jump the page searches, or nil when slk has fed none
// since the last reader left.
func (s *Store) jumpIndex() *jumpIndex {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.parts[partJump]; !ok || p.html == "" {
		return nil
	}
	return s.finder.jump
}

// jumpShown is a row as the page shows it.
type jumpShown struct {
	ID string `json:"id"`
	// Group places the row when nothing is typed: "view" (Threads),
	// "lead" (unread), "rest" or "other" (a channel the user is not in);
	// "pinned" is a pinned thread (jumppinned.go), whose ID is its
	// PinnedKey.
	Group  string `json:"group"`
	Unread bool   `json:"unread"`
	HTML   string `json:"html"`
}

// jumpResults is how many rows one answer holds at most.
const jumpResults = 500

// jumpSearch answers Jump's search for ?q= as JSON, in the finder's
// order. A POST has slk ask Slack first, as its finder does once typing
// pauses: it is a POST under the write checks, not a GET, since it
// spends a Slack request and any page in the browser can make a GET.
// 404 until the page's jump-list action has slk feed a list.
func (s *Server) jumpSearch(w http.ResponseWriter, r *http.Request) {
	remote := r.Method == http.MethodPost
	if code, why := s.refuseWrite(r); remote && code != 0 {
		http.Error(w, why, code)
		return
	}
	idx := s.store.jumpIndex()
	if idx == nil || idx.Find == nil {
		http.NotFound(w, r)
		return
	}
	q := r.URL.Query().Get("q")
	rows := idx.Find(q, remote && q != "")
	out := struct {
		Team string      `json:"team"`
		Rows []jumpShown `json:"rows"`
	}{Team: idx.TeamID, Rows: make([]jumpShown, 0, min(len(rows), jumpResults))}
	if r.URL.Query().Get("pinned") == "1" {
		out.Rows = append(out.Rows, s.store.jumpPinned(idx.TeamID, q)...) // jumppinned.go
	}
	for _, row := range rows[:min(len(rows), jumpResults)] {
		out.Rows = append(out.Rows, jumpShown{ID: row.ID, Group: jumpGroup(row), Unread: row.Unread || row.Mentions > 0, HTML: renderJumpRow(row, q)})
	}
	body, _ := json.Marshal(out)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

func jumpGroup(r JumpRow) string {
	switch {
	case r.Type == "threads":
		return "view"
	case !r.Joined:
		return "other"
	case r.Lead:
		return "lead"
	}
	return "rest"
}

// svgThreads is the Threads view's shape: a speech bubble.
const svgThreads = svgOpen + `<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>`

// renderJumpRow is a row's inside: its shape, its name with the letters
// q matched underlined, the section it is in once something is typed,
// and at the right the sidebar's count, dot or crossed bell, or why the
// finder sets it apart.
func renderJumpRow(r JumpRow, q string) string {
	var b strings.Builder
	switch r.Type {
	case "threads":
		b.WriteString(`<span class="g" aria-hidden="true">` + svgThreads + `</span>`)
	default:
		b.WriteString(rowShape(r.ListRow))
	}
	b.WriteString(`<span class="nm">` + underline(r.Name, q) + `</span>`)
	if q != "" && r.Section != "" {
		b.WriteString(`<span class="sec">` + esc(r.Section) + `</span>`)
	}
	switch {
	case r.Deactivated:
		b.WriteString(`<span class="why">deactivated</span>`)
	case !r.Joined:
		b.WriteString(`<span class="why">Not joined</span>`)
	case r.Mentions > 0:
		fmt.Fprintf(&b, `<span class="pill%s" aria-label="%s">%s</span>`, quiet(r.Muted), mentionWords(r.Mentions), mentionCount(r.Mentions))
	case r.Muted:
		fmt.Fprintf(&b, `<span class="end" role="img" aria-label="muted">%s</span>`, svgMuted)
	case r.Unread:
		b.WriteString(`<span class="dot" role="img" aria-label="unread"></span>`)
	}
	return b.String()
}

// underline is name with the letters q matched underlined, found as the
// finder matches (a prefix, then anywhere, then the letters in order),
// rune by rune with each rune folded as the finder folds names, so an
// accent in the name still matches.
func underline(name, q string) string {
	runes := []rune(name)
	folded := make([]string, len(runes))
	for i, r := range runes {
		folded[i] = text.Fold(string(r))
	}
	want := []rune(text.Fold(q))
	hit := make([]bool, len(runes))
	if len(want) > 0 {
		// starting at i, the runes of name that spell q one for one
		spells := func(i int) bool {
			if i+len(want) > len(runes) {
				return false
			}
			for k, w := range want {
				if folded[i+k] != string(w) {
					return false
				}
			}
			return true
		}
		at := -1
		for i := range runes {
			if spells(i) {
				at = i
				break
			}
		}
		if at >= 0 {
			for k := range want {
				hit[at+k] = true
			}
		} else {
			k := 0
			for i := range runes {
				if k < len(want) && folded[i] == string(want[k]) {
					hit[i] = true
					k++
				}
			}
			if k < len(want) {
				clear(hit)
			}
		}
	}
	var b strings.Builder
	for i := 0; i < len(runes); {
		j := i
		for j < len(runes) && hit[j] == hit[i] {
			j++
		}
		piece := esc(string(runes[i:j]))
		if hit[i] {
			piece = `<u>` + piece + `</u>`
		}
		b.WriteString(piece)
		i = j
	}
	return b.String()
}
