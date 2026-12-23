package compose

// Focused reports whether the box has the cursor: only then does it
// take the keys insert mode hands it.
func (m *Model) Focused() bool { return m.input.Focused() }
