package messages

import (
	"sort"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/bubbles/entrylist"
	"github.com/gammons/slk/internal/ui/styles"
)

// The reading column: in a pane wider than the text at the
// message_width cap needs, the messages sit in a column centred in the
// pane rather than against its left edge. docs/fork.md, "Reading
// layout", says why.
//
// Everything a pane draws for a message is built for a pane width
// cells wide and lands in the column on its own: RenderMessage puts its
// hits, copy labels and image columns ColumnMargin(width) further right
// (contentColBase), WrapRows and SelectedVariant indent the rows, and
// the entries' ColOffset counts the margin, so the panes' click and
// selection tests take pane columns as before.

// ColumnWidth is the reading column's width once the cap bites: the
// selection bar, the gutter, the text at the cap (never under the
// narrowest TextWidth wraps at), and the cells right of the text that
// TextWidth leaves.
func ColumnWidth() int { return max(messageWidth, minTextWidth) + 4 + GutterCols }

// ColumnMargin is how many cells of a pane width cells wide sit left of
// its reading column, and as many right of it: half of what the pane
// has past ColumnWidth, so the column is centred and takes the odd
// cell. 0 when that is under minColumnMargin, or the cap is off: the
// pane does not centre.
func ColumnMargin(width int) int {
	if messageWidth <= 0 {
		return 0
	}
	if m := (width - ColumnWidth()) / 2; m >= minColumnMargin {
		return m
	}
	return 0
}

// minColumnMargin is the narrowest margin a pane centres with. A
// margin of a few cells reads as a misplaced column rather than a
// centred one.
const minColumnMargin = 4

// TextInset is how many cells in from a pane's left edge its message
// text starts: the margin and the text column. The pane's own rows that
// read with the messages ("-- more below --", "No messages yet") start
// there too.
func TextInset(width int) int { return ColumnMargin(width) + TextCol }

// onTextColumn is text on the text column (TextInset) of a row width
// cells wide, or, in a pane too narrow for the full inset, as far in as
// leaves it whole on one row left of the pane's last column (the
// scrollbar's).
func onTextColumn(text string, width int) string {
	inset := min(TextInset(width), max(width-1-ansi.StringWidth(text), 0))
	return strings.Repeat(" ", inset) + text
}

// ShiftToColumn puts every row ColumnMargin(width) cells further right,
// in the pane background. The rows are the pane's width less the
// margin wide.
func ShiftToColumn(rows []string, width int) []string {
	m := ColumnMargin(width)
	if m == 0 {
		return rows
	}
	lead := lipgloss.NewStyle().Background(styles.Background).Render(strings.Repeat(" ", m))
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i] = lead + r
	}
	return out
}

// selectedInColumn is SelectedVariant's rows from content already
// tinted: the tint over tintCells cells right of the selection bar,
// then the pane background out to the pane's edge, then the bar, in
// the column.
func (s WrapStyles) selectedInColumn(tinted string, width int) []string {
	m := ColumnMargin(width)
	fill := width - 1 - m
	rows := s.fillRows(tinted, fill, s.tint, s.tintRow)
	if end := tintCells(tinted, width); end < fill {
		for i, r := range rows {
			rows[i] = ansi.Truncate(r, end, "") + s.fillRow.pre + strings.Repeat(" ", fill-end) + s.fillRow.suf
		}
	}
	return ShiftToColumn(s.selectedRow.around(rows), width)
}

// tintCells is how many cells right of its selection bar a selected
// message's tint covers in a pane width cells wide, the same on every
// row so the message reads as one rectangle: the column's, or, for a
// message whose widest row (a code block, the only thing that grows
// past the text) leaves fewer than the column's three cells right of
// it, three cells past that row, short of the pane's last column (the
// scrollbar's). Without a margin, the pane's.
func tintCells(content string, width int) int {
	m := ColumnMargin(width)
	end := width - 1 - m
	if m == 0 {
		return end
	}
	end -= m
	widest := 0
	for _, row := range strings.Split(content, "\n") {
		widest = max(widest, ansi.StringWidth(row))
	}
	if widest+3 > end {
		end = min(widest+3, width-m-2)
	}
	return end
}

// columnPlain cuts each plain row of an entry in a pane width cells
// wide, whose plain rows start ColOffset cells in, to end at the
// column's right edge, or at the end of its text when that runs past
// the edge (a code block wider than the column). A drag highlight
// paints a row's plain text, so it stops there too; the text a drag
// copies is trimmed of trailing spaces anyway.
func columnPlain(plain []PlainLine, colOffset, width int) []PlainLine {
	m := ColumnMargin(width)
	if m == 0 {
		return plain
	}
	edge := width - m - colOffset // the column's right edge, in plain columns
	for i, p := range plain {
		text := sort.SearchInts(p.Bytes, len(strings.TrimRight(p.Text, " ")))
		if end := max(edge, text); end < entrylist.DisplayWidth(p) {
			plain[i] = PlainLine{Text: p.Text[:p.Bytes[end]], Bytes: append(p.Bytes[:end:end], p.Bytes[end])}
		}
	}
	return plain
}

// separatorPlain is the plain rows of a separator (a day divider, the
// new-messages line) drawn width cells wide, from the column's left
// edge (ColumnMargin, the separator's ColOffset) to its right edge, so
// a drag across it is highlighted in the column only.
func separatorPlain(rendered string, width int) []PlainLine {
	m := ColumnMargin(width)
	if m == 0 {
		return plainLines(rendered)
	}
	rows := strings.Split(rendered, "\n")
	for i, r := range rows {
		rows[i] = ansi.Cut(r, m, width)
	}
	return columnPlain(plainLines(strings.Join(rows, "\n")), m, width)
}
