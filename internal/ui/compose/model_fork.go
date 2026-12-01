package compose

import (
	"slices"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/styles"
)

// CursorOnFirstVisualRow reports whether the cursor is on the topmost
// row the text area draws: the first line, and the first row of it when
// the line is soft-wrapped. CursorAtFirstLine is true on every row of a
// wrapped first line.
func (m *Model) CursorOnFirstVisualRow() bool {
	return m.input.Line() == 0 && m.input.LineInfo().RowOffset == 0
}

// RemoveAttachmentAt removes the pending attachment at index i.
func (m *Model) RemoveAttachmentAt(i int) {
	m.pending = slices.Delete(m.pending, i, i+1)
	m.dirty()
}

// textColumn puts the box's text in the messages' text column: inset
// cells right of the box's bar, wrapping at width cells. The zero value
// is the box as upstream draws it.
type textColumn struct{ inset, width int }

// SetTextColumn puts the text inset cells right of the box's bar and
// wraps it at width cells, in a box as wide as View is given; 0, 0
// draws the box as upstream does.
func (m *Model) SetTextColumn(inset, width int) {
	if c := (textColumn{inset, width}); m.column != c {
		m.column = c
		m.width = 0 // so the next SetWidth wraps the text area anew
		m.dirty()
	}
}

// wrapWidth is the width the text area wraps at in a box width cells
// wide.
func (c textColumn) wrapWidth(width int) int {
	if c.width > 0 {
		return c.width
	}
	return width - 5
}

// box is View's style and content width for a box width cells wide:
// the style as wide as the box with the text inset, and the content as
// wide as the text and the two cells the text area keeps past it.
func (c textColumn) box(style lipgloss.Style, width, innerWidth int) (lipgloss.Style, int) {
	if c.width <= 0 {
		return style, innerWidth
	}
	return style.Width(width).PaddingLeft(c.inset), c.width + 2
}

// placeholder is text cut with an ellipsis to one row of the box: the
// text width, or, in the box as upstream draws it, one cell less than
// View's innerWidth, which the box comes out one cell narrower than.
// As in the Slack app, a placeholder that does not fit is cut, not
// wrapped.
func (c textColumn) placeholder(text string, innerWidth int) string {
	limit := innerWidth - 1
	if c.width > 0 {
		limit = c.width
	}
	return ansi.Truncate(text, limit, "…")
}

// columnChips is the pending attachments' chip row of a box width cells
// wide, starting on the text column.
func (m Model) columnChips(width int) string {
	lead := 0
	if m.column.width > 0 {
		lead = m.column.inset + 1
	}
	chips := m.renderChips(width - lead)
	if chips == "" || lead == 0 {
		return chips
	}
	pad := lipgloss.NewStyle().Background(styles.Background).Render(strings.Repeat(" ", lead))
	rows := strings.Split(chips, "\n")
	for i, r := range rows {
		rows[i] = pad + r
	}
	return strings.Join(rows, "\n")
}
