package ui

import (
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/styles"
	"github.com/gammons/slk/internal/ui/wintree"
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
	inset, text := columnText(paneWidth, width)
	c.SetTextColumn(inset, text)
	c.SetWidth(width)
	return width, indent, textColOf(inset, text)
}

// columnText is where the compose box of a pane paneWidth wide, boxWidth
// wide itself, puts its text: inset cells right of its bar, wrapping at
// the messages' text width. 0, 0 for a box too narrow for that.
func columnText(paneWidth, boxWidth int) (inset, width int) {
	if text := messages.TextWidth(paneWidth); messages.TextCol+text+3 <= boxWidth {
		// The box keeps three cells right of the text, as the column
		// does: one for the cursor past a full row, one it keeps
		// spare, and its right padding.
		return messages.TextCol - 1, text
	}
	return 0, 0
}

// textColOf is the cell of the box its text starts on, for columnText's
// result: 0 for the box as upstream draws it.
func textColOf(inset, width int) int {
	if width == 0 {
		return 0
	}
	return inset + 1
}

// columnDraftView is ch's draft in the compose box of an unfocused
// window paneWidth wide (compose.DraftView), in that pane's reading
// column as columnCompose puts the box View draws there, so the box
// does not move when the window takes focus.
func columnDraftView(c *compose.Model, teamID string, ch wintree.Channel, paneWidth int) string {
	width, indent := columnBox(paneWidth)
	c.SetDraftTextColumn(columnText(paneWidth, width))
	c.SetDraftChannelType(ch.Type)
	return indentRows(c.DraftView(teamID, ch.ID, "", ch.Name, width), indent, paneWidth)
}

// columnBlockedView is composeBlockedView in place of a compose box
// width cells wide whose text starts textCol cells in (columnCompose).
func columnBlockedView(why string, width, textCol int) string {
	return indentRows(composeBlockedView(why, width-textCol), textCol, width)
}

// columnBlockedPane is columnBlockedView in the reading column of a pane
// paneWidth wide, for an unfocused window.
func columnBlockedPane(why string, paneWidth int) string {
	width, indent := columnBox(paneWidth)
	return indentRows(columnBlockedView(why, width, textColOf(columnText(paneWidth, width))), indent, paneWidth)
}

// columnDraftPreview puts upstream's draft preview, drawn paneWidth
// wide so its body wraps where the sent message will, in the pane's
// reading column: the title rule spans the column (columnBox), and the
// body and note rows move the margin right, as the sent message's rows
// do (messages.ShiftToColumn).
func columnDraftPreview(preview string, paneWidth int) string {
	width, indent := columnBox(paneWidth)
	if indent == 0 || preview == "" {
		return preview
	}
	rows := strings.Split(preview, "\n")
	rows[0] = indentRows(ansi.Truncate(rows[0], width, ""), indent, paneWidth)
	for i, r := range messages.ShiftToColumn(rows[1:], paneWidth) {
		rows[i+1] = ansi.Truncate(r, paneWidth, "")
	}
	return strings.Join(rows, "\n")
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
