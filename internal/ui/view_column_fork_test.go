package ui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// paneLeft is the screen column of panel's first content cell, found
// through the click mapping on screen row y.
func paneLeft(t *testing.T, a *App, panel Panel, y int) int {
	t.Helper()
	for x := 0; x < a.width; x++ {
		if p, px, _, ok := a.panelAt(x, y); ok && p == panel && px == 0 {
			return x
		}
	}
	t.Fatalf("panel %v has no content cell on row %d", panel, y)
	return 0
}

// placeholderAt is the screen column the compose placeholder starts at
// in the frame, and the row it is on.
func placeholderAt(t *testing.T, frame, placeholder string) (x, y int) {
	t.Helper()
	for y, row := range strings.Split(ansi.Strip(frame), "\n") {
		if before, _, ok := strings.Cut(row, placeholder); ok {
			return ansi.StringWidth(before), y
		}
	}
	t.Fatalf("no %q in the frame", placeholder)
	return 0, 0
}

// boxAt measures a compose box in the frame: the screen column of its
// bar on the placeholder's row, one past the last cell of its fill (the
// run of cells on the bar's background), and the placeholder's column.
func boxAt(t *testing.T, frame, placeholder string) (bar, fillEnd, text int) {
	t.Helper()
	text, y := placeholderAt(t, frame, placeholder)
	cells := lineCells(strings.Split(frame, "\n")[y], map[string]string{})
	bar = -1
	for i := text - 1; i >= 0; i-- {
		if cells[i].glyph == "▌" {
			bar = i
			break
		}
	}
	if bar < 0 {
		t.Fatalf("no box bar left of %q", placeholder)
	}
	bg := func(c screenCell) string {
		for _, kv := range strings.Fields(c.attrs) {
			if v, ok := strings.CutPrefix(kv, "48="); ok {
				return v
			}
		}
		return ""
	}
	fillEnd = bar + 1
	for fillEnd < len(cells) && bg(cells[fillEnd]) == bg(cells[bar]) {
		fillEnd++
	}
	return bar, fillEnd, text
}

// Both compose boxes cover the reading column's cells exactly, the bar
// under the messages' selection bar and the text in their text column,
// in a pane wide enough for a margin and in one without; every frame row
// is still the terminal's width.
func TestComposeBoxesCoverTheColumn(t *testing.T) {
	for _, width := range []int{200, 120} {
		a := newHarnessApp(t, withHarnessSize(width, 40))
		check := func(name string, panel Panel, paneWidth int, placeholder string) {
			t.Helper()
			frame := a.View().Content
			for i, row := range strings.Split(frame, "\n") {
				if w := ansi.StringWidth(row); w != width {
					t.Errorf("%d wide: frame row %d is %d cells wide", width, i, w)
				}
			}
			left := paneLeft(t, a, panel, 2)
			margin := messages.ColumnMargin(paneWidth)
			bar, fillEnd, text := boxAt(t, frame, placeholder)
			if bar != left+margin || fillEnd != left+paneWidth-margin || text != left+margin+messages.TextCol {
				t.Errorf("%d wide, %s: bar %d, fill to %d, text %d; want %d, %d, %d (pane at %d, margin %d)",
					width, name, bar, fillEnd, text, left+margin, left+paneWidth-margin, left+margin+messages.TextCol, left, margin)
			}
		}
		check("channel box", PanelMessages, a.computeFrame().MsgWidth-2, "Message #")

		a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
			nil, "C1", "1.0")
		a.threadVisible = true
		a.threadFullscreen = true
		_ = a.View()
		check("thread box", PanelThread, a.computeFrame().ThreadWidth-2, "Message #thread")
	}
}

// The text wraps at the messages' text width in both boxes.
func TestComposeTextWrapsAtTheTextWidth(t *testing.T) {
	a := newHarnessApp(t, withHarnessSize(200, 40))
	paneWidth := a.computeFrame().MsgWidth - 2
	a.compose.SetValue(strings.Repeat("word ", 60))
	_ = a.View()
	text := messages.TextWidth(paneWidth)
	box, _ := columnBox(paneWidth)
	widest := 0
	for _, row := range strings.Split(ansi.Strip(a.compose.View(box, true)), "\n") {
		widest = max(widest, ansi.StringWidth(strings.TrimRight(strings.TrimLeft(row, "▌ "), " ")))
	}
	if widest > text || widest < text-5 {
		t.Errorf("compose text rows reach %d cells, want them wrapped at the text width %d", widest, text)
	}
}

// indentRows puts every row in by the indent and pads it to the width.
func TestIndentRows(t *testing.T) {
	rows := strings.Split(indentRows("ab\ncd", 3, 8), "\n")
	for _, r := range rows {
		if ansi.StringWidth(r) != 8 || !strings.HasPrefix(ansi.Strip(r), "   ") {
			t.Errorf("indented row %q", ansi.Strip(r))
		}
	}
}

// The "can't post here" line and the attachment chips start on the text
// column, as the placeholder does, in a centred pane and in one with no
// margin.
func TestComposeNeighboursSitOnTheTextColumn(t *testing.T) {
	for _, width := range []int{200, 120} {
		a := newHarnessApp(t, withHarnessSize(width, 40))
		paneWidth := a.computeFrame().MsgWidth - 2
		want := paneLeft(t, a, PanelMessages, 2) + messages.ColumnMargin(paneWidth) + messages.TextCol

		a.compose.AddAttachment(core.PendingAttachment{Filename: "report.pdf", Size: 2048})
		if x, _ := placeholderAt(t, a.View().Content, "report.pdf"); x != want+4 { // the chip's padding, the clip and a space
			t.Errorf("%d wide: chip text at column %d, want %d", width, x, want+4)
		}

		a.composeDisabled = true
		if x, _ := placeholderAt(t, a.View().Content, a.composeBlockedText()); x != want {
			t.Errorf("%d wide: can't-post line at column %d, want %d", width, x, want)
		}
	}
}
