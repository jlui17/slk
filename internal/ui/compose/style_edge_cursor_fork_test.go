package compose

import (
	"strings"
	"testing"

	"charm.land/lipgloss/v2"

	"github.com/gammons/slk/internal/slack/mrkdwn"
)

// A style edge (mrkdwn.StyleEdge) takes no cell in the compose box and
// does not move the cursor: up and down land on the column they would
// land on in the same text without edges.
//
// The style edge is U+FEFF and not U+2063 (invisible separator) or
// U+2060 (word joiner) because of this box: lipgloss, x/ansi and uniseg
// count all three as zero cells, but the textarea's setCursorLineRelative
// (up and down) and its word wrap measure runes with go-runewidth, which
// counts U+2060 and U+2063 as one cell each, so the cursor landed one
// cell left per edge on the line (column 12 for 14 with two edges).
// go-runewidth counts U+FEFF, like U+200B, as zero.
func TestStyleEdge_TakesNoCellAndKeepsTheCursorColumn(t *testing.T) {
	const e = mrkdwn.StyleEdge
	withEdges := "un" + e + "*believ*" + e + "able\nunbelievable done"
	without := strings.ReplaceAll(withEdges, e, "")

	measure := func(text string) (charOffset, viewWidth int) {
		m := New("")
		m.SetWidth(40)
		m.input.Focus()
		m.SetValue(text)
		m.input.SetCursorColumn(14)
		m.input.CursorUp()
		return m.input.LineInfo().CharOffset, lipgloss.Width(m.input.View())
	}
	gotCol, gotWidth := measure(withEdges)
	wantCol, wantWidth := measure(without)
	if gotCol != wantCol {
		t.Errorf("up arrow lands on column %d with style edges, %d without", gotCol, wantCol)
	}
	if gotWidth != wantWidth {
		t.Errorf("box draws %d cells wide with style edges, %d without", gotWidth, wantWidth)
	}
	if got, want := lipgloss.Width("un"+e+"*b*"+e+"x"), lipgloss.Width("un*b*x"); got != want {
		t.Errorf("lipgloss.Width counts a style edge: %d cells, want %d", got, want)
	}
}
