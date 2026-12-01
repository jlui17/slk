package ui

import (
	"fmt"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui/styles"
)

// A focused sidebar draws the focused border every pane draws: the
// thick shape, in the focus_border role.
func TestFocusedSidebarBorderUsesTheFocusRole(t *testing.T) {
	styles.Apply("coffee", config.Theme{})
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
	a := newTestApp(t, normalOpts()...)
	a.focusedPanel = PanelSidebar
	out := a.renderSidebar(20, 2, 10, styles.Version())
	top := strings.SplitN(out, "\n", 2)[0]
	r, g, b, _ := styles.FocusBorderColor.RGBA()
	if fg := fmt.Sprintf("38;2;%d;%d;%d", r>>8, g>>8, b>>8); !strings.Contains(top, fg) || !strings.Contains(top, "┏") {
		t.Errorf("focused sidebar's top border = %q, want ┏ in focus_border %s", top, fg)
	}
}

// A filter keystroke that leaves the same channels listed still draws the
// new query: the kept-border shortcut compares the whole sidebar view,
// filter line included.
func TestSidebarFilterLineFollowsTheQueryWhenMatchesStay(t *testing.T) {
	a := filterApp(t)
	a.Update(keyPress('/'))
	filterRow := func() string {
		rows := strings.Split(ansi.Strip(a.renderSidebar(24, 2, 20, styles.Version())), "\n")
		return rows[len(rows)-2] // the row above the bottom border
	}
	typeFilter(a, "ran")
	if got := filterRow(); !strings.Contains(got, "ran") {
		t.Fatalf("filter row = %q, want the query ran", got)
	}
	before := visibleIDs(a)
	typeFilter(a, "d")
	if got := visibleIDs(a); fmt.Sprint(got) != fmt.Sprint(before) {
		t.Fatalf("visible = %v, want the same channels as for ran (%v)", got, before)
	}
	if got := filterRow(); !strings.Contains(got, "rand") {
		t.Errorf("filter row = %q, want the query rand", got)
	}
}

// :compact turned on or off while slk runs redraws the sidebar at its new
// border width at once, though no sidebar row changed: the kept-border
// shortcut compares the border width too. Each frame row spans exactly
// the terminal.
func TestCompactToggleRedrawsTheSidebarAtItsNewBorderWidth(t *testing.T) {
	a := stackedApp(t, 120)
	t.Cleanup(func() { styles.ApplyCompact(false) })
	checkRows := func(when string) {
		t.Helper()
		for i, row := range strings.Split(a.View().Content, "\n") {
			if w := ansi.StringWidth(row); w != a.width {
				t.Fatalf("%s: row %d is %d cells, want %d: %q", when, i, w, a.width, ansi.Strip(row))
			}
		}
	}
	checkRows("bordered")
	a.SetCompact(true)
	checkRows("after :compact on")
	a.SetCompact(false)
	checkRows("after :compact off")
}
