package gui

// PersonStatus is what slk draws after a person's name: their huddle's
// headphones or their status emoji, as a glyph, and the words it stands
// for, which the page gives as the glyph's label.
type PersonStatus struct {
	Glyph string
	Words string
}

// statusMark is the mark after a name for st, "" for none. The glyph
// carries its words as a label, so the mark is never the glyph alone.
func statusMark(st PersonStatus) string {
	if st.Glyph == "" {
		return ""
	}
	words := st.Words
	if words == "" {
		words = "status"
	}
	return `<span class="pstatus" role="img" title="` + esc(words) + `" aria-label="` + esc(words) + `">` + esc(st.Glyph) + `</span>`
}

// authorStatus is the mark after the author's name of a message by
// userID, from the thread's or the conversation's statuses.
func (r *renderer) authorStatus(userID string) string {
	return statusMark(r.t.Statuses[userID])
}
