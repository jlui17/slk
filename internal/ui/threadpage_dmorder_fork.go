package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// pageDMOrder sets the Direct Messages' order to the one the page asks
// for, as the sort control on the sidebar's header does: the sidebar holds
// the one state, and the list part shows it (sidebar.PageSection.Sort).
// It moves neither slk's focus nor its mode, where a click on the control
// in the terminal focuses the sidebar.
func (a *App) pageDMOrder(act gui.Action) (tea.Cmd, pageOutcome) {
	a.sidebar.SetSortDMsByRecency(act.Args.(*gui.DMOrder).Recent)
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}
