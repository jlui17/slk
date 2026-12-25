package gui

import (
	"fmt"
	"strings"
)

// DraftsView is slk's Drafts view as the page draws it: the workspace's
// drafts in the view's order. The zero DraftsView means slk does not
// show the view, and its part is empty.
type DraftsView struct {
	TeamID string
	Drafts []DraftsRow
}

// DraftsRow is one draft, in the words slk's row has for it.
type DraftsRow struct {
	ID string
	// Where is the draft's conversation ("#general", "#general ›
	// thread", a person's name); Age how long ago it changed ("5m");
	// Marker the kind of draft slk leaves alone ("scheduled …", "2
	// files", "saved"), "" for none.
	Where, Age, Marker string
	// Text is the draft's text as slk's row shows it, on one line.
	Text string
	// Openable says the draft has a conversation to open.
	Openable bool
	// Shown stands for what the row shows (its conversation, kind and
	// text): an action on the draft names it, and slk refuses one whose
	// draft no longer shows so.
	Shown string
}

// ActionDraftsOpen opens the draft the action names, as Enter on its row
// in slk's Drafts view does: its conversation or thread, with the draft
// in slk's box.
const ActionDraftsOpen = "drafts-open"

// DraftsOpen names a draft by its id.
type DraftsOpen struct {
	Draft string `json:"draft"`
}

// ActionDraftsDelete deletes the draft the action names, as d in slk's
// Drafts view does once its question is answered. The page asks first.
const ActionDraftsDelete = "drafts-delete"

// DraftsDelete names a draft by its id, and what its row showed when
// the page asked (DraftsRow.Shown).
type DraftsDelete struct {
	Draft string `json:"draft"`
	Shown string `json:"shown"`
}

const partDraftsView = "view-drafts"

// SetDraftsView renders v into the Drafts view's part and keeps it when
// it differs from the one held.
func (s *Store) SetDraftsView(v DraftsView) {
	emptied := s.since()
	s.keep(emptied, s.render(partDraftsView, "Drafts", func() (string, map[string]imageRef) { return renderDraftsView(v), nil }))
}

// renderDraftsView is the Drafts view's part: a header, then a row for
// each draft, keyed by its id: its conversation, how long ago it
// changed and its kind, over its text.
func renderDraftsView(v DraftsView) string {
	if v.TeamID == "" {
		return ""
	}
	note := ""
	if n := len(v.Drafts); n == 1 {
		note = "1 draft"
	} else if n > 1 {
		note = fmt.Sprintf("%d drafts", n)
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="vw" data-view="drafts" data-team="%s">`, esc(v.TeamID))
	b.WriteString(viewHead("Drafts", note))
	b.WriteString(`<div class="vlist">`)
	if len(v.Drafts) == 0 {
		b.WriteString(`<p class="empty">No drafts. A message you start and leave unsent shows here.</p>`)
	}
	for _, d := range v.Drafts {
		closed := ""
		if !d.Openable {
			closed = ` data-closed="1"`
		}
		fmt.Fprintf(&b, `<article class="vrow drow" data-key="%s" data-shown="%s"%s><div class="where" role="button"><span class="conv"><span class="cn">%s</span></span><span class="when">%s</span>`,
			esc(d.ID), esc(d.Shown), closed, esc(d.Where), esc(d.Age))
		if d.Marker != "" {
			b.WriteString(`<span class="tag">` + esc(d.Marker) + `</span>`)
		}
		b.WriteString(`</div><div class="body"><p>` + esc(d.Text) + `</p></div></article>`)
	}
	b.WriteString(`</div></div>`)
	return b.String()
}
