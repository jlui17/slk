package ui

import (
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/styles"
)

// columnBox is the width of what spans a pane's reading column under
// the messages, and how far into the pane it starts: the compose boxes,
// the pickers, the paste preview, the typing and status lines. Without
// a margin (messages.ColumnMargin) that is the pane.
func columnBox(paneWidth int) (width, indent int) {
	m := messages.ColumnMargin(paneWidth)
	return paneWidth - 2*m, m
}

// columnCompose sizes c, a pane's compose box, to the pane's reading
// column (columnBox) and returns the column's width and indent, and the
// cell of the box its text starts on: the box's bar sits under the
// messages' selection bar and its text in their text column, wrapping
// at their text width. A pane too narrow for that draws the box as
// upstream does, and textCol is 0.
func columnCompose(c *compose.Model, paneWidth int) (width, indent, textCol int) {
	width, indent = columnBox(paneWidth)
	if text := messages.TextWidth(paneWidth); messages.TextCol+text+3 <= width {
		// The box keeps three cells right of the text, as the column
		// does: one for the cursor past a full row, one it keeps
		// spare, and its right padding.
		c.SetTextColumn(messages.TextCol-1, text)
		textCol = messages.TextCol
	} else {
		c.SetTextColumn(0, 0)
	}
	c.SetWidth(width)
	return width, indent, textCol
}

// indentRows puts every row of view indent cells in and pads it to
// width, in the pane background. An empty view stays empty.
func indentRows(view string, indent, width int) string {
	if indent == 0 || view == "" {
		return view
	}
	bg := lipgloss.NewStyle().Background(styles.Background)
	lead := bg.Render(strings.Repeat(" ", indent))
	rows := strings.Split(view, "\n")
	for i, r := range rows {
		r = lead + r
		if pad := width - ansi.StringWidth(r); pad > 0 {
			r += bg.Render(strings.Repeat(" ", pad))
		}
		rows[i] = r
	}
	return strings.Join(rows, "\n")
}
