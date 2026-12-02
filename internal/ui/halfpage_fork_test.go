package ui

import (
	"fmt"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/sidebar"
)

// TestSidebarHalfPageKeysMoveAFewRows presses ctrl+d and ctrl+u in the
// channel list. In a tall sidebar half a page is too many channels to
// follow, so the keys move sidebarHalfPageRows; in a sidebar shorter
// than two of those steps they still move half a page.
func TestSidebarHalfPageKeysMoveAFewRows(t *testing.T) {
	for _, tc := range []struct {
		name         string
		height       int
		afterCtrlD   string
		afterCtrlDx2 string
	}{
		{name: "tall sidebar", height: 60, afterCtrlD: "C09", afterCtrlDx2: "C15"},
		{name: "short sidebar", height: 10, afterCtrlD: "C07", afterCtrlDx2: "C11"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := NewApp()
			app.focusedPanel = PanelSidebar
			items := make([]sidebar.ChannelItem, 80)
			for i := range items {
				items[i] = sidebar.ChannelItem{ID: fmt.Sprintf("C%02d", i+1), Name: fmt.Sprintf("chan-%02d", i+1), Type: "channel"}
			}
			app.sidebar.SetItems(items)
			app.sidebar.ToggleCollapse("Channels") // expand so the rows are navigable
			app.sidebar.GoToTop()
			app.layout.SetSidebarHeight(tc.height)
			_ = app.sidebar.View(tc.height, 30)
			for range 6 { // Threads → Drafts → Activity → header → C01 → C02 → C03
				app.handleDown()
			}
			_ = app.sidebar.View(tc.height, 30)
			if got := app.sidebar.SelectedID(); got != "C03" {
				t.Fatalf("setup: selected %q, want C03", got)
			}

			var got []string
			for _, k := range []rune{'d', 'd', 'u', 'u'} {
				pressKey(t, app, keyMod(k, tea.ModCtrl))
				_ = app.sidebar.View(tc.height, 30)
				got = append(got, app.sidebar.SelectedID())
			}
			want := []string{tc.afterCtrlD, tc.afterCtrlDx2, tc.afterCtrlD, "C03"}
			if fmt.Sprint(got) != fmt.Sprint(want) {
				t.Errorf("ctrl+d, ctrl+d, ctrl+u, ctrl+u from C03 selected %v, want %v", got, want)
			}
		})
	}
}
