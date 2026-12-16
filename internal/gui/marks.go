package gui

import (
	"fmt"
	"strings"
)

// slk's marks on the page (marks.js): m then a letter marks the selected
// message or the list's row, ' then a letter jumps to a mark, '' jumps
// back, and the marks list shows every mark of the workspace with a jump
// and a delete on each. The marks are slk's own: one store, which the
// terminal's m, ' and :marks read and write too.

const (
	// ActionSetMark marks the message the target names under a letter,
	// as m then the letter does on slk's selected message.
	ActionSetMark = "set-mark"
	// ActionSetChannelMark marks the conversation the target names, as m
	// then the letter does on a row of slk's sidebar.
	ActionSetChannelMark = "set-channel-mark"
	// ActionJumpToMark jumps to the mark under a letter, as ' then the
	// letter does.
	ActionJumpToMark = "jump-to-mark"
	// ActionBackJump goes back to where the last jump left, as '' does.
	ActionBackJump = "back-jump"
	// ActionDeleteMark deletes a mark, as Backspace on its row in slk's
	// marks list does.
	ActionDeleteMark = "delete-mark"
	// ActionMarksList asks slk for the workspace's marks, which the marks
	// part then carries.
	ActionMarksList = "marks-list"
)

// SetMark is a mark's own field: its letter.
type SetMark struct {
	Letter string `json:"letter"`
}

// JumpToMark is a jump's own fields: the letter, and where the page's
// keyboard was (its selected message), which the back-jump returns to.
type JumpToMark struct {
	Letter string `json:"letter"`
	From   Target `json:"from"`
}

// BackJump is a back-jump's own field: where the page's keyboard was.
type BackJump struct {
	From Target `json:"from"`
}

// DeleteMark is a delete's own fields: the letter, and the place its row
// showed, so slk deletes nothing the terminal has set again elsewhere.
type DeleteMark struct {
	Letter string `json:"letter"`
	Shown  Target `json:"shown"`
}

// Marks is what the marks part carries: how slk's marks behave, and once
// the page asked (Listed), the workspace's marks.
type Marks struct {
	TeamID string
	// JumpList is slk's [marks] show_jump_overlay: ' opens the list.
	JumpList bool
	// KeptAll is slk's [marks] persist_all: a lowercase mark is kept
	// across restarts too, as an uppercase one always is.
	KeptAll bool
	Listed  bool
	Rows    []MarkRow
	// Error says the saved marks could not be read; Rows holds the rest.
	Error string
	// Landed is where slk's last jump from the page went, so the page
	// selects the message there once it shows.
	Landed MarkLanding
}

// MarkRow is one mark, as slk's marks list shows it: its letter, where,
// who wrote the message and how it began, from the snapshot slk took
// when the mark was set.
type MarkRow struct {
	Letter  string
	Where   string // "#general", "@Ines"
	Author  string
	Excerpt string
	Place   Target // where the mark points
}

// MarkLanding is a jump's place and its count, which moves with each jump.
type MarkLanding struct {
	N uint64
	Target
}

const partMarks = "marks"

// SetMarks renders m into the marks part and keeps it when it differs.
func (s *Store) SetMarks(m Marks) {
	emptied := s.since()
	s.keep(emptied, s.render(partMarks, "the marks", func() (string, map[string]imageRef) { return renderMarks(m), nil }))
}

// renderMarks is the marks part: data for marks.js, which draws the
// list. Every string is escaped.
func renderMarks(m Marks) string {
	var b strings.Builder
	fmt.Fprintf(&b, `<div data-team="%s"`, esc(m.TeamID))
	for _, f := range []struct {
		on   bool
		name string
	}{{m.JumpList, "jump-list"}, {m.KeptAll, "kept-all"}, {m.Listed, "listed"}} {
		if f.on {
			b.WriteString(" data-" + f.name)
		}
	}
	if m.Error != "" {
		fmt.Fprintf(&b, ` data-error="%s"`, esc(m.Error))
	}
	l := m.Landed
	fmt.Fprintf(&b, ` data-landed="%d" data-landed-at="%s">`, l.N, esc(placeOf(l.Target)))
	for _, r := range m.Rows {
		fmt.Fprintf(&b, `<i data-letter="%s" data-where="%s" data-author="%s" data-at="%s">%s</i>`,
			esc(r.Letter), esc(r.Where), esc(r.Author), esc(placeOf(r.Place)), esc(r.Excerpt))
	}
	b.WriteString(`</div>`)
	return b.String()
}

// placeOf is t as the page names a message's place, with the message:
// "<team> <channel>/<thread> <message>".
func placeOf(t Target) string {
	if t.ChannelID == "" {
		return ""
	}
	return t.TeamID + " " + t.ChannelID + "/" + t.ThreadTS + " " + t.MessageTS
}
