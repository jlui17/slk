package ui

import (
	"log"
	"strconv"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/settings"
)

// pageDMOrder sets the Direct Messages' order to the one the page asks
// for, as the sort control on the sidebar's header does: the sidebar holds
// the one state, and the list part shows it (sidebar.PageSection.Sort).
// It moves neither slk's focus nor its mode, where a click on the control
// in the terminal focuses the sidebar. The order is also a setting
// (internal/settings, SortDMsByRecency), so the choice is kept as one
// made in Settings is, and Settings shows it.
func (a *App) pageDMOrder(act gui.Action) (tea.Cmd, pageOutcome) {
	recent := act.Args.(*gui.DMOrder).Recent
	a.sidebar.SetSortDMsByRecency(recent)
	if r := a.threadPage.settings; r != nil {
		if err := r.Set(settings.SortDMsByRecency, strconv.FormatBool(recent)); err != nil {
			return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: "The order changed, but slk could not save it: it is as it was after a restart."}}
		}
	}
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// toggleDMOrder flips the Direct Messages' order for a click on the sort
// control in the terminal, and keeps the new order as the setting, as
// pageDMOrder does for the page's control: Settings shows it, and the
// next slk starts with it.
func (a *App) toggleDMOrder() {
	recent := a.sidebar.ToggleSortDMsByRecency()
	if r := a.threadPage.settings; r != nil {
		if err := r.Set(settings.SortDMsByRecency, strconv.FormatBool(recent)); err != nil {
			log.Printf("settings: saving the Direct Messages' order: %v", err)
		}
	}
}
