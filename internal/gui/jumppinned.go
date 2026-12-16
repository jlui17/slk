package gui

import (
	"strings"
)

// Jump's "Pinned threads" group (spec 2.6; docs/fork.md, "The picker
// and plain Slack"): in the t3 look, outside the picker, Jump lists the
// pinned threads whose titles match what is typed above slk's
// conversations, each with the word its sidebar row shows. The rows are
// the sidebar's, in its order, from the pinned part slk rendered last;
// the page asks for them with pinned=1 and opens one as Enter on its row
// in the sidebar does (open-pinned-thread).

// jumpPinnedFirst is how many pinned threads Jump lists with nothing
// typed, and jumpPinnedFound how many for typed text, as in the mock.
const (
	jumpPinnedFirst = 4
	jumpPinnedFound = 6
)

// keepJumpPins keeps v, the pinned part just rendered, for Jump. The
// feeder makes a new PinnedSidebar for every render, so v is not changed
// after.
func (s *Store) keepJumpPins(v PinnedSidebar) {
	s.mu.Lock()
	s.jumpPins = v
	s.mu.Unlock()
}

// pinnedRowsInOrder is every row of v as its sidebar lists them: the
// list, then each shelf's.
func pinnedRowsInOrder(v PinnedSidebar) []PinnedRow {
	rows := append(append(append([]PinnedRow{}, v.Top...), v.ListWorking...), v.QuietBelow...)
	for _, sh := range v.Shelves {
		rows = append(rows, sh.Rows...)
	}
	return rows
}

// jumpPinned is Jump's "Pinned threads" rows for q in workspace team:
// the pinned threads whose titles match q by the channel list filter's
// rule (listMatches), the first jumpPinnedFirst with nothing typed.
func (s *Store) jumpPinned(team, q string) []jumpShown {
	s.mu.Lock()
	v := s.jumpPins
	s.mu.Unlock()
	if v.TeamID == "" || v.TeamID != team {
		return nil
	}
	most := jumpPinnedFirst
	if q != "" {
		most = jumpPinnedFound
	}
	var out []jumpShown
	for _, r := range pinnedRowsInOrder(v) {
		if len(out) == most {
			break
		}
		if q != "" && !listMatches(r.Title, q) {
			continue
		}
		out = append(out, jumpShown{ID: PinnedKey(r.Key), Group: "pinned", HTML: renderJumpPinnedRow(r, q)})
	}
	return out
}

// renderJumpPinnedRow is a pinned thread's row inside: the pin's shape,
// its title with the letters q matched underlined, where it is, and at
// the right its sidebar row's word.
func renderJumpPinnedRow(r PinnedRow, q string) string {
	var b strings.Builder
	b.WriteString(`<span class="g" aria-hidden="true">` + pinnedIcon("pin", "") + `</span>`)
	b.WriteString(`<span class="nm">` + underline(r.Title, q) + `</span>`)
	b.WriteString(`<span class="sec">` + esc(r.Where) + `</span>`)
	b.WriteString(`<span class="pin-st">` + pinnedWordHTML(r.Word) + `</span>`)
	return b.String()
}
