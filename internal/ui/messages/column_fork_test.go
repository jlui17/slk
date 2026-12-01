package messages

import (
	"fmt"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/config"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/styles"
)

func TestColumnMargin(t *testing.T) {
	t.Cleanup(func() { SetMessageWidth(120) })
	SetMessageWidth(120)
	for _, c := range []struct{ pane, want int }{
		{100, 0}, // narrower than the column
		{130, 0}, // exactly the column
		{131, 0}, // one spare cell is no margin
		{132, 0}, // a margin under four is none
		{137, 0},
		{138, 4},
		{200, 35},
		{201, 35}, // the column takes the odd cell
	} {
		if got := ColumnMargin(c.pane); got != c.want {
			t.Errorf("ColumnMargin(%d) = %d, want %d", c.pane, got, c.want)
		}
	}
	SetMessageWidth(0)
	if got := ColumnMargin(200); got != 0 {
		t.Errorf("cap off: ColumnMargin(200) = %d, want 0", got)
	}
	// A cap under the narrowest text width centres the text TextWidth
	// really wraps at: the column is that wide.
	SetMessageWidth(10)
	if got, want := ColumnMargin(100), (100-(minTextWidth+4+GutterCols))/2; got != want {
		t.Errorf("cap 10: ColumnMargin(100) = %d, want %d", got, want)
	}
}

// A pane whose margin would be under four does not centre: its text
// starts on the pane's own text column and the tint spans the pane.
func TestThinMarginDoesNotCentre(t *testing.T) {
	const width = 135 // two cells each side
	m := columnPane()
	rows := strings.Split(m.View(40, width), "\n")
	y, x := rowWithText(t, rows, "shipping it")
	if x != TextCol {
		t.Errorf("text at column %d, want %d", x, TextCol)
	}
	if from, to := span(rows[y], sgrParams(SelectionTintBgANSI(m.focused))); from != 0 || to != width {
		t.Errorf("tint spans [%d,%d), want the pane [0,%d)", from, to, width)
	}
}

// cellBackgrounds is the background SGR ("48;2;r;g;b", or "" for the
// terminal's) each cell of row is drawn on.
func cellBackgrounds(row string) []string {
	var out []string
	bg := ""
	for i := 0; i < len(row); {
		if row[i] == 0x1b && i+1 < len(row) && row[i+1] == '[' {
			j := i + 2
			for j < len(row) && (row[j] < 0x40 || row[j] > 0x7e) {
				j++
			}
			if j < len(row) && row[j] == 'm' {
				ps := strings.Split(row[i+2:j], ";")
				for k := 0; k < len(ps); k++ {
					switch {
					case ps[k] == "" || ps[k] == "0" || ps[k] == "49":
						bg = ""
					case (ps[k] == "38" || ps[k] == "48") && k+4 < len(ps) && ps[k+1] == "2":
						if ps[k] == "48" {
							bg = strings.Join(ps[k:k+5], ";")
						}
						k += 4
					case (ps[k] == "38" || ps[k] == "48") && k+2 < len(ps) && ps[k+1] == "5":
						k += 2
					}
				}
			}
			i = j + 1
			continue
		}
		if row[i] == 0x1b && i+1 < len(row) && row[i+1] == ']' {
			end := strings.IndexByte(row[i:], 0x07)
			if st := strings.Index(row[i:], "\x1b\\"); st >= 0 && (end < 0 || st < end) {
				end = st + 1
			}
			i += end + 1
			continue
		}
		r, size := utf8.DecodeRuneInString(row[i:])
		for range ansi.StringWidth(string(r)) {
			out = append(out, bg)
		}
		i += size
	}
	return out
}

// span is the first and one past the last cell of row drawn on bg; -1,
// -1 when none is.
func span(row, bg string) (from, to int) {
	from, to = -1, -1
	for i, b := range cellBackgrounds(row) {
		if b == bg {
			if from < 0 {
				from = i
			}
			to = i + 1
		}
	}
	return from, to
}

func sgrParams(seq string) string {
	return strings.TrimSuffix(strings.TrimPrefix(seq, "\x1b["), "m")
}

// columnPane is a channel pane over the shapes the column must carry: a
// day divider, a link, a reaction, a code block wider than the column,
// and a short last message (the selected one).
func columnPane() *Model {
	code := "SELECT j.id, j.payload FROM jobs j JOIN job_locks l ON l.job_id = j.id WHERE j.state = 'queued' AND l.owner IS NULL LIMIT 50 FOR UPDATE;"
	return New([]MessageItem{
		{TS: tsAt(9, 0, 0), UserID: "U1", UserName: "alice", Timestamp: "9:00 AM", Text: "see <https://example.com/runbook|the runbook> first"},
		{TS: tsAt(9, 1, 0), UserID: "U1", UserName: "alice", Timestamp: "9:01 AM", Text: "plan agreed",
			Reactions: []ReactionItem{{Emoji: "eyes", Count: 1}}},
		{TS: tsAt(9, 2, 0), UserID: "U2", UserName: "bob", Timestamp: "9:02 AM", Text: "```\n" + code + "\n```"},
		{TS: tsAt(9, 3, 0), UserID: "U2", UserName: "bob", Timestamp: "9:03 AM", Text: "shipping it"},
	}, "general")
}

// rowWithText is the index of the first row whose stripped text holds s,
// and the column s starts at.
func rowWithText(t *testing.T, rows []string, s string) (int, int) {
	t.Helper()
	for i, r := range rows {
		if before, _, ok := strings.Cut(ansi.Strip(r), s); ok {
			return i, ansi.StringWidth(before)
		}
	}
	t.Fatalf("no row holds %q", s)
	return 0, 0
}

// A pane wider than the column draws it centred: the text at the
// margin plus the text column, as much room right of the column as
// left of it, the selected row's tint across the column only, and the
// header and the scrollbar at the pane's edges.
func TestChannelPaneCentersTheColumn(t *testing.T) {
	const width = 200
	m := columnPane()
	margin := ColumnMargin(width)
	rows := strings.Split(m.View(12, width), "\n")

	if got := strings.Index(ansi.Strip(rows[0]), "#"); got != 1 {
		t.Errorf("header glyph at column %d, want the pane's own padding (1)", got)
	}
	y, x := rowWithText(t, rows, "shipping it")
	if want := margin + TextCol; x != want {
		t.Errorf("text starts at column %d, want %d", x, want)
	}
	from, to := span(rows[y], sgrParams(SelectionTintBgANSI(m.focused)))
	if from != margin || to != width-margin {
		t.Errorf("selected row's tint spans [%d,%d), want the column [%d,%d)", from, to, margin, width-margin)
	}
	if left, right := from, width-to; left-right > 1 || right-left > 1 {
		t.Errorf("spare room left %d, right %d: not centred", left, right)
	}
	if _, bar := rowWithText(t, rows[y:y+1], "▌"); bar != margin {
		t.Errorf("selection bar at column %d, want the column's left edge %d", bar, margin)
	}
	for i := m.ChromeHeight(); i < len(rows); i++ {
		if last := []rune(ansi.Strip(rows[i])); last[len(last)-1] != '│' && last[len(last)-1] != '█' {
			t.Errorf("row %d does not end in the scrollbar: %q", i, ansi.Strip(rows[i]))
		}
	}
}

// The day divider's label sits over the middle of the column.
func TestDayDividerCentersOnTheColumn(t *testing.T) {
	const width = 200
	m := New([]MessageItem{{TS: tsAt(9, 0, 0), UserID: "U1", UserName: "alice", Timestamp: "9:00 AM", Text: "hi"}}, "general")
	rows := strings.Split(m.View(12, width), "\n")
	label := "── " + FormatDateSeparator(DateFromTS(tsAt(9, 0, 0))) + " ──"
	_, x := rowWithText(t, rows, label)
	margin := ColumnMargin(width)
	mid := x + ansi.StringWidth(label)/2
	if colMid := margin + (width-2*margin)/2; mid-colMid > 1 || colMid-mid > 1 {
		t.Errorf("divider label centred at %d, want the column's middle %d", mid, colMid)
	}
}

// A code block wider than the text grows past the column's right edge,
// toward the pane's.
func TestCodeBlockGrowsPastTheColumn(t *testing.T) {
	const width = 200
	m := columnPane()
	rows := strings.Split(ansi.Strip(m.View(40, width)), "\n")
	y, x := rowWithText(t, rows, "SELECT j.id")
	if !strings.Contains(rows[y], "FOR UPDATE;") {
		t.Fatalf("the code line wrapped: %q", rows[y])
	}
	end := x + ansi.StringWidth(strings.TrimRight(rows[y][strings.Index(rows[y], "SELECT"):], " │█"))
	if colEnd := width - ColumnMargin(width); end <= colEnd {
		t.Errorf("code ends at column %d, inside the column (ends at %d)", end, colEnd)
	}
}

// Where the cap does not bite, the pane draws as it does with the cap
// off: the column adds nothing. The prose reaches the text width at
// both widths, so a wrap difference would show.
func TestNarrowPaneDrawsWithoutTheColumn(t *testing.T) {
	t.Cleanup(func() { SetMessageWidth(120) })
	pane := func() *Model {
		m := columnPane()
		m.SetMessages(append(m.Messages(), MessageItem{TS: tsAt(9, 4, 0), UserID: "U1", UserName: "alice",
			Timestamp: "9:04 AM", Text: strings.Repeat("the pool cap is shipping now ", 12)}))
		return m
	}
	for _, width := range []int{80, 130} {
		SetMessageWidth(120)
		capped := pane().View(60, width)
		widest := 0
		for _, r := range strings.Split(ansi.Strip(capped), "\n") {
			if strings.Contains(r, "pool cap") {
				widest = max(widest, ansi.StringWidth(strings.TrimRight(r, " │█"))-TextCol)
			}
		}
		if widest < TextWidth(width)-8 {
			t.Fatalf("width %d: precondition: the prose reaches %d cells, not the text width %d", width, widest, TextWidth(width))
		}
		SetMessageWidth(0)
		if got := pane().View(60, width); got != capped {
			t.Errorf("width %d: the pane differs with the cap on", width)
		}
	}
}

// A drag's highlight stops at the column's right edge, or at the end of
// a code row wider than the column, and never reaches the margins; the
// copied text keeps no trailing spaces.
func TestDragHighlightStaysInTheColumn(t *testing.T) {
	const width = 200
	styles.Apply("dark", config.Theme{}) // sets the selection colours
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
	m := New([]MessageItem{
		{TS: tsAt(9, 0, 0), UserID: "U1", UserName: "alice", Timestamp: "9:00 AM", Text: "first"},
		{TS: tsAt(9, 1, 0), UserID: "U2", UserName: "bob", Timestamp: "9:01 AM", Text: "```\n" + wrapSQL + "\n```"},
		{TS: tsAt(9, 2, 0), UserID: "U1", UserName: "alice", Timestamp: "9:02 AM", Text: "last"},
	}, "general")
	margin := ColumnMargin(width)
	rows := strings.Split(m.View(40, width), "\n")
	y0, x0 := rowWithText(t, rows, "first")
	y1, x1 := rowWithText(t, rows, "last")
	m.BeginSelectionAt(y0, x0)
	m.ExtendSelectionAt(y1, x1+4)
	sel := cellBackgrounds(ThemeListStyles().Selection.Render(" "))[0]
	painted := 0
	for y, row := range strings.Split(m.View(40, width), "\n") {
		from, to := span(row, sel)
		if from < 0 {
			continue
		}
		painted++
		end := width - margin
		if _, block := span(row, sgrParams(bgANSIFor(styles.CodeBackground))); block > end {
			end = block // a code row wider than the column: to the block's edge
		}
		if from < margin || to > end {
			t.Errorf("row %d: highlight spans [%d,%d), want inside [%d,%d)", y, from, to, margin, end)
		}
	}
	if painted < 5 {
		t.Fatalf("precondition: %d highlighted rows", painted)
	}
	got, _ := m.EndSelection()
	for _, line := range strings.Split(got, "\n") {
		if strings.HasSuffix(line, " ") {
			t.Errorf("copied line %q keeps trailing spaces", line)
		}
	}
	if !strings.Contains(got, wrapSQL) || !strings.HasPrefix(got, "first") || !strings.HasSuffix(got, "last") {
		t.Errorf("copied %q", got)
	}
}

// The new-messages line starts on the text column of a centred pane.
func TestNewMessagesLineSitsInTheColumn(t *testing.T) {
	const width = 200
	m := columnPane()
	m.SetLastReadTS(tsAt(9, 1, 30))
	rows := strings.Split(m.View(40, width), "\n")
	y, _ := rowWithText(t, rows, "─ new")
	if _, x := rowWithText(t, rows[y:y+1], "─"); x != TextInset(width) {
		t.Errorf("new-messages line at column %d, want %d", x, TextInset(width))
	}
}

// Clicks land on what is drawn at the shifted columns, and miss at the
// columns the same things had before the column moved: links, copy
// labels, reaction pills.
func TestClicksLandInTheColumn(t *testing.T) {
	const width = 200
	m := columnPane()
	margin := ColumnMargin(width)
	rows := strings.Split(m.View(40, width), "\n")
	chrome := m.ChromeHeight()

	y, x := rowWithText(t, rows, "the runbook")
	if x < margin+TextCol {
		t.Fatalf("precondition: the link is drawn at column %d, left of the column's text", x)
	}
	if got := m.LinkURLAt(y, x+1); got != "https://example.com/runbook" {
		t.Errorf("link click at %d = %q", x+1, got)
	}
	if got := m.LinkURLAt(y, x+1-margin); got != "" {
		t.Errorf("link click at the old column %d = %q, want a miss", x+1-margin, got)
	}

	y, x = rowWithText(t, rows, copyLabelText)
	if _, ok := m.CodeBlockAt(y, x+1); !ok {
		t.Errorf("copy label click at %d missed", x+1)
	}
	if _, ok := m.CodeBlockAt(y, x+1-margin); ok {
		t.Errorf("copy label click at the old column %d hit", x+1-margin)
	}

	y, _ = rowWithText(t, rows, "plan agreed")
	y++ // the pills' row
	_, x = rowWithText(t, rows[y:y+1], "1")
	if _, e, ok := m.HitTestReaction(y-chrome, x+1); !ok || e != "eyes" {
		t.Errorf("reaction click at %d = %q, %v", x+1, e, ok)
	}
	if _, _, ok := m.HitTestReaction(y-chrome, x+1-margin); ok {
		t.Errorf("reaction click at the old column %d hit", x+1-margin)
	}
}

// A drag selects what is drawn under it at the shifted columns, and the
// copied text has none of the margin's cells.
func TestDragSelectsInTheColumn(t *testing.T) {
	const width = 200
	m := columnPane()
	margin := ColumnMargin(width)
	rows := strings.Split(m.View(40, width), "\n")
	drag := func(y, from, to int) string {
		m.BeginSelectionAt(y, from)
		m.ExtendSelectionAt(y, to)
		got, _ := m.EndSelection()
		m.ClearSelection()
		return got
	}
	y, x := rowWithText(t, rows, "shipping it")
	if got := drag(y, x, x+len("shipping it")); got != "shipping it" {
		t.Errorf("drag over the text copied %q", got)
	}
	if got := drag(y, x-margin, x-margin+len("shipping it")); got == "shipping it" {
		t.Errorf("drag at the old columns copied the text")
	}
	fromMargin, fromBar := drag(y, 0, x+len("shipping it")), drag(y, margin+1, x+len("shipping it"))
	if fromMargin != fromBar || strings.HasPrefix(fromMargin, strings.Repeat(" ", GutterCols+1)) {
		t.Errorf("drag from the margin copied %q, want what a drag from the column's edge copies: %q", fromMargin, fromBar)
	}
}

// A sixel image is painted at its placeholder in the column, and a click
// on it opens it there.
func TestSixelImageSitsInTheColumn(t *testing.T) {
	const width = 200
	m := setupImageMessageModel(t, imgpkg.ProtoSixel)
	_ = m.View(60, width)
	placements := m.SixelPlacements()
	if len(placements) != 1 {
		t.Fatalf("SixelPlacements() = %d, want 1", len(placements))
	}
	p := placements[0]
	if want := ColumnMargin(width) + TextCol; p.Col != want {
		t.Errorf("placement Col = %d, want %d", p.Col, want)
	}
	if _, _, _, ok := m.HitTest(p.Row, p.Col); !ok {
		t.Errorf("click on the image at (%d,%d) missed", p.Row, p.Col)
	}
	if _, _, _, ok := m.HitTest(p.Row, p.Col-ColumnMargin(width)); ok {
		t.Errorf("click at the old column %d hit the image", p.Col-ColumnMargin(width))
	}
}

// A selected message with a code block wider than the column is one
// rectangle: every row of it tinted from the column's left edge to
// three cells past the block's right edge.
func TestSelectedWideCodeMessageIsOneRectangle(t *testing.T) {
	const width = 200
	m := columnPane()
	m.SelectByTS(tsAt(9, 2, 0))
	margin := ColumnMargin(width)
	rows := strings.Split(m.View(40, width), "\n")
	tint := sgrParams(SelectionTintBgANSI(m.focused))
	code, _ := rowWithText(t, rows, "SELECT")
	_, blockEnd := span(rows[code], sgrParams(bgANSIFor(styles.CodeBackground)))
	if blockEnd <= width-margin {
		t.Fatalf("precondition: the block ends at %d, inside the column", blockEnd)
	}
	selected := 0
	for y, row := range rows {
		if cells := cellBackgrounds(row); len(cells) <= margin || cells[margin] != tint {
			continue
		}
		selected++
		if from, to := span(row, tint); from != margin || to != blockEnd+3 {
			t.Errorf("row %d: tint spans [%d,%d), want [%d,%d)", y, from, to, margin, blockEnd+3)
		}
	}
	if selected < 4 {
		t.Errorf("found %d selected rows, want the header, the label row and the code", selected)
	}
}

// The tint of a message whose block runs to the pane's edge stops short
// of the pane's last column, the scrollbar's.
func TestWideCodeTintSparesTheLastColumn(t *testing.T) {
	const width = 200
	long := strings.Repeat("abcdefgh ", 20)
	m := New([]MessageItem{{TS: tsAt(9, 0, 0), UserID: "U1", UserName: "alice", Timestamp: "9:00 AM", Text: "```\n" + long + "\n```"}}, "general")
	tint := sgrParams(SelectionTintBgANSI(m.focused))
	tinted := 0
	for y, row := range strings.Split(m.View(40, width), "\n") {
		cells := cellBackgrounds(row)
		if len(cells) != width {
			t.Fatalf("row %d is %d cells wide", y, len(cells))
		}
		if cells[width-2] == tint {
			tinted++
		}
		if cells[width-1] == tint {
			t.Errorf("row %d tints the pane's last column", y)
		}
	}
	if tinted == 0 {
		t.Error("precondition: no row tints up to the last column but one")
	}
	// The block stops four cells short of the pane's edge, so the tint
	// keeps its three cells right of it before the scrollbar's column.
	rows := strings.Split(m.View(40, width), "\n")
	code, _ := rowWithText(t, rows, "abcdefgh")
	if _, end := span(rows[code], sgrParams(bgANSIFor(styles.CodeBackground))); end != width-4 {
		t.Errorf("block ends at column %d, want %d", end, width-4)
	}
	if from, to := span(rows[code], tint); from != ColumnMargin(width) || to != width-1 {
		t.Errorf("code row tint spans [%d,%d), want [%d,%d)", from, to, ColumnMargin(width), width-1)
	}
}

// "-- more below --", "Loading older messages...", "No messages yet"
// and "Loading messages..." start on the text column, in a centred pane
// and in one with no margin.
func TestIndicatorsSitOnTheTextColumn(t *testing.T) {
	for _, c := range []struct{ width, indicator int }{{200, TextInset(200)}, {100, TextCol}} {
		m := columnPane()
		m.SelectByTS(tsAt(9, 0, 0)) // the top, with more below
		rows := strings.Split(m.View(8, c.width), "\n")
		if y, x := rowWithText(t, rows, "-- more below --"); x != c.indicator {
			t.Errorf("%d wide: more below at column %d (row %d), want %d", c.width, x, y, c.indicator)
		}
		m.SetLoading(true)
		rows = strings.Split(m.View(8, c.width), "\n")
		y, x := rowWithText(t, rows, "Loading older messages")
		if x != c.indicator+2 { // after the spinner and a space
			t.Errorf("%d wide: loading hint at column %d, want %d", c.width, x, c.indicator+2)
		}
		if w := ansi.StringWidth(rows[y]); w != c.width {
			t.Errorf("%d wide: loading row is %d cells wide", c.width, w)
		}
		for _, empty := range []struct {
			loading bool
			text    string
		}{{false, "No messages yet"}, {true, "Loading messages..."}} {
			e := New(nil, "general")
			e.SetLoading(empty.loading)
			rows := strings.Split(e.View(8, c.width), "\n")
			want := TextInset(c.width)
			if empty.loading {
				want += 2 // after the spinner and a space
			}
			if _, x := rowWithText(t, rows, empty.text); x != want {
				t.Errorf("%d wide: %q at column %d, want %d", c.width, empty.text, x, want)
			}
		}
	}
}

// A drag across a day divider and the new-messages line is highlighted
// in the column only, and copies their rows as it did before the
// column: the divider's label with the spaces that centre it in the
// column, the new-messages rule from the text column.
func TestDragAcrossSeparatorsStaysInTheColumn(t *testing.T) {
	const width = 200
	styles.Apply("dark", config.Theme{}) // sets the selection colours
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
	nextDay := fmt.Sprintf("%d.000100", time.Date(2026, 9, 30, 9, 0, 0, 0, time.Local).Unix())
	m := New([]MessageItem{
		{TS: tsAt(9, 0, 0), UserID: "U1", UserName: "alice", Timestamp: "9:00 AM", Text: "first"},
		{TS: nextDay, UserID: "U2", UserName: "bob", Timestamp: "9:00 AM", Text: "last"},
	}, "general")
	m.SetLastReadTS(tsAt(9, 0, 0))
	margin := ColumnMargin(width)
	rows := strings.Split(m.View(40, width), "\n")
	y0, x0 := rowWithText(t, rows, "first")
	y1, x1 := rowWithText(t, rows, "last")
	dividerRow, _ := rowWithText(t, rows, "── "+FormatDateSeparator(DateFromTS(nextDay))+" ──")
	newRow, _ := rowWithText(t, rows, "─ new")
	m.BeginSelectionAt(y0, x0)
	m.ExtendSelectionAt(y1, x1+4)
	sel := cellBackgrounds(ThemeListStyles().Selection.Render(" "))[0]
	view := strings.Split(m.View(40, width), "\n")
	for _, y := range []int{dividerRow, newRow} {
		from, to := span(view[y], sel)
		if from < margin || to > width-margin || from < 0 {
			t.Errorf("row %d: highlight spans [%d,%d), want inside the column [%d,%d)", y, from, to, margin, width-margin)
		}
	}
	got, _ := m.EndSelection()
	lines := strings.Split(got, "\n")
	label := "── " + FormatDateSeparator(DateFromTS(nextDay)) + " ──"
	var divider, rule string
	for _, l := range lines {
		if strings.Contains(l, label) {
			divider = l
		}
		if strings.HasSuffix(l, " new") {
			rule = l
		}
	}
	// The label is centred in the column: 47 spaces before this one.
	want := (width - 2*margin - ansi.StringWidth(label)) / 2
	if lead := len(divider) - len(strings.TrimLeft(divider, " ")); lead != want || want != 47 || strings.TrimSpace(divider) != label {
		t.Errorf("divider copied as %q (%d leading spaces), want the label after %d", divider, lead, want)
	}
	if lead := len(rule) - len(strings.TrimLeft(rule, " ")); lead != TextCol {
		t.Errorf("new-messages line copied as %q (%d leading spaces), want %d", rule, lead, TextCol)
	}
}

// In a pane too narrow for the full inset, "Loading older messages..."
// moves left rather than wrap, and keeps its whole text on one row.
func TestLoadingHintFitsANarrowPane(t *testing.T) {
	for width := 29; width <= 33; width++ {
		m := columnPane()
		m.SetLoading(true)
		rows := strings.Split(ansi.Strip(m.View(12, width)), "\n")
		found := false
		for _, r := range rows {
			if strings.Contains(r, "Loading older messages...") {
				found = true
				if w := ansi.StringWidth(r); w != width {
					t.Errorf("%d wide: loading row is %d cells wide", width, w)
				}
			}
		}
		if !found {
			t.Errorf("%d wide: no row holds the whole hint:\n%s", width, strings.Join(rows[:3], "\n"))
		}
	}
}
