package ui

import (
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// Each App.Update is one commit of the page's store (internal/gui's
// commits.go), made by whoever made the update: the page's request it
// handled, or one its commands answered with (pageCausedMsg), by that
// request's id (but a move of the place only by a request that may
// move it); a key or mouse message of slk's terminal, or one its
// commands answered with (terminalCausedMsg), by gui.Terminal, with how
// long after the key; anything else by no one. The commit carries slk's place
// counter when the update began and after it, which moves when what the
// page's keys act on changes (pagePlace), so the page knows who moved it.

// pagePlace is what the page's keys act on in slk's state: the
// workspace, conversation and thread slk shows, the view in the
// conversation's place (and the app whose Home it is), the form open on
// the page (a new Form for each view the app opens or updates to), the
// message the page's last edit began on, and every move slk has set up
// to make later (deferredMoves): the counter moves in the update that
// sets one up, under whoever set it up, and again where it lands.
type pagePlace struct {
	team, channel      string
	threadCh, threadTS string
	view               View
	app                string
	formTeam           string
	form               *appshortcuts.Form
	editID, editTS     string
	later              deferredMoves
}

// deferredMoves is slk's state that fixes a later change of its place:
// a thread close put off until an upload ends, a link whose
// conversation or thread is still loading (the page's, the terminal's,
// or the one slk was started with), a permalink the channel finder
// chose, waiting for its conversation, and a conversation slk asked
// Slack to open (the new-message picker, /msg, a profile's message
// key, the page's direct message), which slk switches to when Slack
// answers. A new pointer or request is a new move.
// TestDeferredMovesArePartOfThePlace lists every field of App that
// looks like one, and fails on one that is neither here nor on its
// allow list.
type deferredMoves struct {
	threadCloseAfterUpload bool
	linkNav                *pendingLinkNav
	startupLinkNav         *pendingLinkNav
	finderPermalink        *pendingFinderPermalink
	newMessage             uint64
}

func (a *App) pagePlace() pagePlace {
	pl := pagePlace{team: a.activeTeamID, channel: a.activeChannelID, view: a.view}
	pl.later = deferredMoves{
		threadCloseAfterUpload: a.threadCloseAfterUpload,
		linkNav:                a.pendingLinkNav,
		startupLinkNav:         a.startupLinkNav,
		finderPermalink:        a.pendingFinderPermalink,
	}
	if a.openingConversation() {
		pl.later.newMessage = a.newMessageInFlightID
	}
	if a.threadVisible && !a.threadPanel.IsEmpty() {
		pl.threadCh, pl.threadTS = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	}
	if a.view == ViewAppHome {
		if s := a.appHomeShown(); s != nil {
			pl.app = s.channelID
		}
	}
	if f := a.pageForms(); f != nil && f.open.form != nil {
		pl.formTeam, pl.form = f.open.teamID, f.open.form
	}
	if e := partOf[*editPart](&a.threadPage); e != nil {
		pl.editID, pl.editTS = e.source.ID, e.source.MessageTS
	}
	return pl
}

// pageAuthor is who made the update that handled msg, as a commit names
// it, for the terminal when slk handled its key or click (now, when
// App.Update took the key, for the key's own update), and whether a move of slk's place may go out under
// that name: always for the terminal, for a page request only when it
// was sent as one that may move (pageActionMoves).
func pageAuthor(msg tea.Msg, now time.Time) (by string, keyAt time.Time, mayMove bool) {
	switch m := msg.(type) {
	case threadPageActionMsg:
		return m.act.ID, time.Time{}, pageActionMoves(m.act)
	case pageCausedMsg:
		return m.cause.id, time.Time{}, m.cause.moves
	case tea.KeyMsg, tea.MouseMsg:
		return gui.Terminal, now, true
	case terminalCausedMsg:
		return gui.Terminal, m.cause.at, true
	}
	return "", time.Time{}, false
}

// commitThreadPage commits what the update that handled msg changed,
// with slk's place counter moved if the place moved. A move of the place
// goes out under a page request's id only when the request was sent as
// one that may move it, or slk tied the commit to it (tiedTo): any other
// move in a request's update is one slk or Slack set up, and is no
// one's, so the page holds rather than take it as the reader's.
//
// before is the counter as the update began: only this moves it, once
// per update, so it is the counter before this one's move.
func (a *App) commitThreadPage(msg tea.Msg) {
	p := &a.threadPage
	before := p.placeGen
	moved := false
	if place := a.pagePlace(); place != p.place {
		p.place = place
		p.placeGen++
		moved = true
	}
	by, keyAt, mayMove := pageAuthor(msg, p.updateAt)
	switch {
	case p.tiedTo != "":
		by, p.tiedTo = p.tiedTo, ""
	case moved && !mayMove:
		by = ""
	}
	p.store.Commit(by, keyAt, before, p.placeGen)
}

// placeCounter is slk's place counter as the page names it.
func (p *threadPage) placeCounter() gui.PlaceCounter { return gui.PlaceCounterAt(p.placeGen) }
