package gui

import (
	"fmt"
	"strings"
)

// Toast is something slk said in its status bar about an action the page
// sent, that the page shows nowhere else (toasts.js). ID moves on with
// every toast, so the page shows each one once. Every slk counts from 1,
// so the part writes the id after this slk's process (commits.go): a
// page left open over a restart has shown no toast of the new slk.
type Toast struct {
	ID   uint64
	Text string
}

const partToasts = "toasts"

// SetToasts renders the toasts slk keeps for the page, oldest first, into
// the toasts part and keeps it when it differs from the one held.
func (s *Store) SetToasts(ts []Toast) {
	emptied := s.since()
	s.keep(emptied, s.render(partToasts, "slk's notes", func() (string, map[string]imageRef) { return renderToasts(ts), nil }))
}

// renderToasts is the toasts part: data for the page's script, never
// shown as it is.
func renderToasts(ts []Toast) string {
	var b strings.Builder
	b.WriteString(`<div>`)
	for _, t := range ts {
		fmt.Fprintf(&b, `<i data-id="%s-%d">%s</i>`, process, t.ID, esc(t.Text))
	}
	b.WriteString(`</div>`)
	return b.String()
}
