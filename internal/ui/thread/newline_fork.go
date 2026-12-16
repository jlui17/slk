package thread

// NewLineTS is the reply the pane draws its "── new ──" landmark above
// (newLineBefore), "" when it draws none: the page's thread draws its
// New line at the same reply (docs/fork.md, "Pinned threads", P1.6).
func (m *Model) NewLineTS() string {
	for i := range m.replies {
		if m.newLineBefore(i) {
			return m.replies[i].TS
		}
	}
	return ""
}
