package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageOpenLinkIn is O (a new herdr tab) or alt+o (a new herdr pane to the
// right) on the message the page names, for one link of the ones they
// offer for it (herdrLinksOf): the same OpenLinkMsg into the same
// reducer, which opens a second slk on the link and moves herdr's focus
// there, as the key does. This slk stays where it is, so it is not
// refused while the terminal is busy. The outcome is Pending until the
// open answered; a failure says so on the page and toasts in the
// terminal, as for the key.
//
// Outside herdr the keys open the link as o does, which the page's own
// click on the link does; the page refuses instead, so its row never
// promises a herdr tab it cannot open.
func (a *App) pageOpenLinkIn(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.OpenLinkIn)
	target := map[string]HerdrTarget{gui.InHerdrTab: HerdrTab, gui.InHerdrPane: HerdrPane}[args.In]
	msg, ok := a.pageMessage(act.Target)
	switch {
	case !ok:
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so nothing was opened.")
	case target == HerdrNone:
		return nil, refused("slk opens a link in a herdr tab or a herdr pane, nothing else.")
	case a.herdrOpener(target) == nil:
		return nil, refused("slk is not running inside herdr, so it cannot open a herdr " + target.String() + ".")
	case !slices.ContainsFunc(herdrLinksOf(a, msg), func(l messages.Link) bool { return l.URL == args.URL }):
		return nil, refused("That link is not one slk opens from this message, so nothing was opened.")
	}
	open, _ := reduceLinks(a, OpenLinkMsg{URL: args.URL, InHerdr: target})
	key := openedInKey(act.ID)
	if open == nil {
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	noun := target.String()
	return func() tea.Msg {
		answer := open()
		opened := pageOpenedInMsg{key: key}
		if answer == nil {
			return opened
		}
		if _, ok := answer.(ToastMsg); ok { // openInHerdr's failure
			opened.failed = "herdr did not open the " + noun + "."
		}
		return tea.BatchMsg{func() tea.Msg { return answer }, func() tea.Msg { return opened }}
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// pageOpenedInMsg says the herdr open of the page's action answered.
type pageOpenedInMsg struct {
	key    string
	failed string
}

func openedInKey(id string) string { return "open-in " + id }

// settleOpenLinkIn ends an open's outcome once herdr answered.
func (p *threadPage) settleOpenLinkIn(msg tea.Msg) {
	if m, ok := msg.(pageOpenedInMsg); ok {
		p.settleOutcome(m.key, m.failed)
	}
}
