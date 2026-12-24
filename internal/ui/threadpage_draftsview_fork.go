package ui

import (
	"fmt"
	"hash/fnv"
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/draftlist"
)

// draftsViewFed is what the Drafts view's part last fed.
type draftsViewFed struct {
	shown   bool
	teamID  string
	version int64 // the view's Version: a cursor move in slk's view moves it too
}

// draftsViewPart feeds slk's Drafts view while slk shows it. As the
// Threads view's part, when only the view's Version moved it compares the
// rows it last fed with the view's and returns when they are the same.
// A workspace's drafts are few, so the page shows them all.
type draftsViewPart struct {
	fed  draftsViewFed
	rows []draftlist.Row
	ids  []string
}

func (p *draftsViewPart) forget() { p.fed = draftsViewFed{} }

func (p *draftsViewPart) feed(a *App) {
	v := a.shownPageView()
	fed := draftsViewFed{shown: v != nil && v.view == ViewDrafts, teamID: a.activeTeamID}
	if fed.shown {
		fed.version = a.draftsView.Version()
	}
	if fed == p.fed {
		return
	}
	var rows []draftlist.Row
	var drafts []core.Draft
	if fed.shown {
		rows, drafts = a.draftsView.Rows(), a.draftListItems
	}
	moved := p.fed
	moved.version = fed.version
	sameDrafts := slices.EqualFunc(drafts, p.ids, func(d core.Draft, id string) bool { return d.ID == id })
	if fed.shown && moved == fed && sameDrafts && slices.Equal(rows, p.rows) {
		p.fed = fed // only slk's cursor moved
		return
	}
	p.fed, p.rows, p.ids = fed, append(p.rows[:0], rows...), p.ids[:0]
	for _, d := range drafts {
		p.ids = append(p.ids, d.ID)
	}
	store := a.threadPage.store
	if !fed.shown {
		store.SetDraftsView(gui.DraftsView{})
		return
	}
	view := gui.DraftsView{TeamID: fed.teamID, Drafts: make([]gui.DraftsRow, 0, len(rows))}
	// The view's rows and draftListItems are the same drafts in the same
	// order (refreshDraftList): the view's own keys rely on it.
	for i, r := range rows[:min(len(rows), len(drafts))] {
		view.Drafts = append(view.Drafts, gui.DraftsRow{
			ID: drafts[i].ID, Where: r.Destination, Age: r.Age, Marker: r.Marker, Text: r.Preview,
			Openable: drafts[i].Key.ChannelID != "", Shown: draftShown(r),
		})
	}
	store.SetDraftsView(view)
}

// draftShown stands for what a row of the Drafts view shows of its
// draft: its conversation, its kind and its text. Its age is left out: it
// grows by itself, and the draft is the same.
func draftShown(r draftlist.Row) string {
	h := fnv.New64a()
	for _, s := range []string{r.Destination, r.Marker, r.Preview} {
		h.Write([]byte(s))
		h.Write([]byte{0})
	}
	return fmt.Sprintf("%016x", h.Sum64())
}

// pageDraftsRow is the draft of slk's Drafts view the page names by id and
// its row, or why slk will not act on it.
func (a *App) pageDraftsRow(id string) (core.Draft, int, string) {
	if why := a.refuseView("drafts"); why != "" {
		return core.Draft{}, 0, why
	}
	if i := slices.IndexFunc(a.draftListItems, func(d core.Draft) bool { return d.ID == id }); i >= 0 {
		return a.draftListItems[i], i, ""
	}
	return core.Draft{}, 0, "That draft is no longer in slk's Drafts view, so nothing was done."
}

// pageDraftsOpen is Enter on a row of slk's Drafts view
// (openSelectedDraft), for the draft the page names: the view's cursor
// goes to its row, and jumpToDraft, which
// opens its conversation or thread with the draft in slk's box, in the
// step that checked the terminal is not busy. slk's focus stays where it
// is, as for the page's other opens (pageOpenLink).
func (a *App) pageDraftsOpen(act gui.Action) (tea.Cmd, pageOutcome) {
	d, row, why := a.pageDraftsRow(act.Args.(*gui.DraftsOpen).Draft)
	switch {
	case why != "":
		return nil, refused(why)
	case d.Key.ChannelID == "":
		return nil, refused("This draft has no recipient, so slk has nowhere to open it.")
	}
	if _, _, ok := a.channels.Lookup(ids.ChannelID(d.Key.ChannelID)); !ok {
		return nil, refused("slk does not have that conversation, so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	a.draftsView.Select(row)
	nav, focus := a.pendingLinkNav, a.focusedPanel
	cmd := a.jumpToDraft(d)
	if focus != PanelThread || a.threadVisible {
		a.focusedPanel = focus
	}
	if a.pendingLinkNav != nil && a.pendingLinkNav != nav {
		a.threadPage.linkNav = a.pendingLinkNav
	}
	return landsLater(act, cmd)
}

// pageDraftsDelete is d on a row of slk's Drafts view once its question
// is answered yes (reduceDraftDeleteConfirmed), for the draft the page
// names. The page asks its own question first, and slk's prompt never
// opens. The outcome is Pending until Slack answers the delete. It is
// refused while slk is busy in the terminal, as an open is: the delete
// empties slk's box for the draft, which may be the box the terminal is
// writing in. A draft whose row no longer shows what the page showed
// (edited on another device, or another draft at the same id) is refused:
// the page's question asked about the draft as it showed it.
func (a *App) pageDraftsDelete(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.DraftsDelete)
	d, row, why := a.pageDraftsRow(args.Draft)
	if why != "" {
		return nil, refused(why)
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	if rows := a.draftsView.Rows(); row >= len(rows) || draftShown(rows[row]) != args.Shown {
		return nil, refused("That draft changed since the page showed it, so nothing was deleted. Look at it again.")
	}
	cmd := a.reduceDraftDeleteConfirmed(draftDeleteConfirmedMsg{teamID: a.activeTeamID, draft: d})
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: draftDeleteAwaits(a.activeTeamID, d.ID)}
}

func draftDeleteAwaits(teamID, id string) string { return "drafts-delete\x00" + teamID + "\x00" + id }

// settleDraftsDelete ends a delete's outcome with Slack's answer.
func (p *threadPage) settleDraftsDelete(msg tea.Msg) {
	if m, ok := msg.(draftDeletedMsg); ok {
		failed := ""
		if m.err != nil {
			failed = "Slack did not delete the draft: " + slackSaid(m.err)
		}
		p.settleOutcome(draftDeleteAwaits(m.teamID, m.draft.ID), failed)
	}
}
