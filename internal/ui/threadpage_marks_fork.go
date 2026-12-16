package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// slk's marks from the page (internal/gui/marks.go, marks.js): m on the
// page's selected message or list row, ' and '' to jump, and the marks
// list. Each runs the code of slk's own key on the target the page
// names, and writes slk's one marks store, so a mark set on the page
// works in the terminal and the other way. No Slack call: a kept mark
// writes slk's own database.

// pageMarkLetter is the letter act names, when it names one (a to z, A
// to Z, as handleMarkChord takes).
func pageMarkLetter(letter string) (string, bool) {
	return letter, len(letter) == 1 && isMarkLetter(letter[0])
}

const notAMarkLetter = "A mark is named by one letter, a to z or A to Z."

// pageLocation is t as a Location, slk's address for a mark.
func pageLocation(t gui.Target) Location {
	return Location{
		TeamID:    ids.TeamID(t.TeamID),
		ChannelID: ids.ChannelID(t.ChannelID),
		MessageTS: ids.MessageTS(t.MessageTS),
		ThreadTS:  ids.ThreadTS(t.ThreadTS),
	}
}

// pageTarget is loc as the page names a place.
func pageTarget(loc Location) gui.Target {
	return gui.Target{TeamID: string(loc.TeamID), ChannelID: string(loc.ChannelID), ThreadTS: string(loc.ThreadTS), MessageTS: string(loc.MessageTS)}
}

// pageMessageMark is setMark's mark for the message t names, which
// refusePageTarget found where the page shows it: setMark reads the
// terminal's selection (currentLocation, then the pane's selected
// message), the page names its own. The location is what currentLocation
// gives for that message selected: the thread's channel, the message and
// the thread in the thread panel (threadPanelLocation), the conversation
// and the message in the messages pane (channelPaneLocation).
func (a *App) pageMessageMark(t gui.Target, letter string) (Mark, bool) {
	msg, ok := a.pageMessage(t)
	if !ok {
		return Mark{}, false
	}
	m := Mark{Location: pageLocation(t), Letter: letter}
	if name, chType, found := a.channels.Lookup(m.ChannelID); found {
		m.ChannelName = name
		m.ChannelType = chType
	}
	m.AuthorName = msg.UserName
	m.Excerpt = truncateReason(msg.Text, 100)
	return m, true
}

// pageSetMark is m then the letter on the page's selected message.
func (a *App) pageSetMark(act gui.Action) (tea.Cmd, pageOutcome) {
	letter, ok := pageMarkLetter(act.Args.(*gui.SetMark).Letter)
	if !ok {
		return nil, refused(notAMarkLetter)
	}
	m, ok := a.pageMessageMark(act.Target, letter)
	if !ok {
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so no mark was set.")
	}
	return nil, a.pageStoreMark(letter, m)
}

// pageSetChannelMark is m then the letter on a row of the page's list:
// setChannelMark's mark, for the conversation the page names rather than
// the sidebar's selected row.
func (a *App) pageSetChannelMark(act gui.Action) (tea.Cmd, pageOutcome) {
	letter, ok := pageMarkLetter(act.Args.(*gui.SetMark).Letter)
	if !ok {
		return nil, refused(notAMarkLetter)
	}
	item, ok := a.sidebarItem(act.ChannelID)
	if !ok {
		return nil, refused("slk has no such conversation in this workspace, so no mark was set.")
	}
	return nil, a.pageStoreMark(letter, Mark{
		Location:    Location{TeamID: ids.TeamID(a.activeTeamID), ChannelID: ids.ChannelID(item.ID)},
		Letter:      letter,
		ChannelName: item.Name,
		ChannelType: item.Type,
	})
}

// pageStoreMark records m as setMark does, and has the list show it.
func (a *App) pageStoreMark(letter string, m Mark) pageOutcome {
	a.pageMarksChanged()
	if err := a.marks.Set(a.activeTeamID, letter, m); err != nil {
		return refused("slk could not save mark " + letter + ", so it is not set.")
	}
	return pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageJumpToMark is ' then the letter: jumpToMark itself, once the page's
// own checks found it would jump, so a refusal says why on the page and
// puts no toast in the terminal.
func (a *App) pageJumpToMark(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.JumpToMark)
	letter, ok := pageMarkLetter(args.Letter)
	if !ok {
		return nil, refused(notAMarkLetter)
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	m, ok, err := a.marks.Load(a.activeTeamID, letter)
	switch {
	case err != nil:
		return nil, refused("slk could not read mark " + letter + ".")
	case !ok:
		return nil, refused("Mark " + letter + " is not set.")
	case m.TeamID != ids.TeamID(a.activeTeamID):
		return nil, refused("Mark " + letter + " is in another workspace. slk jumps to marks in the workspace it shows.")
	}
	if _, _, found := a.channels.Lookup(m.ChannelID); !found {
		return nil, refused("slk cannot open the conversation of mark " + letter + ".")
	}
	return a.pageMarkJump(m.Location, args.From, func() tea.Cmd { return a.jumpToMark(letter) })
}

// pageBackJump is ”: takeBackJump itself, once the page's own checks
// found it would go back.
func (a *App) pageBackJump(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	if a.backJump == nil {
		return nil, refused("There is no place to go back to yet: a jump to a mark leaves one.")
	}
	back := *a.backJump
	if _, _, found := a.channels.Lookup(back.ChannelID); !found {
		return nil, refused("slk cannot open the conversation you jumped from.")
	}
	return a.pageMarkJump(back, act.Args.(*gui.BackJump).From, a.takeBackJump)
}

// pageMarkJump runs jump, a jump of slk's to loc, keeping slk's focus where
// it is (pageMove), and lands it in this step, the one that found slk
// not busy: a jump to another conversation is a ChannelSelectedMsg the
// jump makes at once, which goes into its reducer here rather than after
// whatever the terminal does next. The back-jump returns to the page's
// selected message (from) when the page had one there, not to the
// terminal's cursor, which the page does not move.
func (a *App) pageMarkJump(loc Location, from gui.Target, jump func() tea.Cmd) (tea.Cmd, pageOutcome) {
	departing, fromPage := a.pageDeparture(from)
	inPlace := (loc.MessageTS != "" || loc.ThreadTS != "") && string(loc.ChannelID) == a.activeChannelID
	cmd, said := a.toastOf(func() tea.Cmd { return a.pageMove(jump) })
	if said != "" {
		return cmd, refused(said)
	}
	if fromPage {
		a.backJump = &departing
	}
	if !inPlace && cmd != nil {
		switch msg := cmd().(type) {
		case pageSwitchMsg:
			cmd, _ = a.landPageSwitch(msg.ChannelSelectedMsg)
		default:
			cmd = func() tea.Msg { return msg }
		}
	}
	if p := partOf[*marksPart](&a.threadPage); p != nil {
		p.landed = gui.MarkLanding{N: p.landed.N + 1, Target: pageTarget(loc)}
	}
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageDeparture is where the page's keyboard was, for the back-jump: the
// message it names, while slk still shows it there.
func (a *App) pageDeparture(from gui.Target) (Location, bool) {
	if from.MessageTS == "" || a.refusePageTarget(from, threadOrChannelTargets) != "" {
		return Location{}, false
	}
	return pageLocation(from), true
}

// pageDeleteMark is Backspace on a row of slk's marks list, for the mark
// the page's row showed: refused when the letter now names another place
// (the terminal set it again since).
func (a *App) pageDeleteMark(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.DeleteMark)
	letter, ok := pageMarkLetter(args.Letter)
	if !ok {
		return nil, refused(notAMarkLetter)
	}
	a.pageMarksChanged()
	m, ok, err := a.marks.Load(a.activeTeamID, letter)
	switch {
	case err != nil:
		return nil, refused("slk could not read mark " + letter + ".")
	case !ok:
		return nil, refused("Mark " + letter + " is no longer set.")
	case pageTarget(m.Location) != args.Shown:
		return nil, refused("Mark " + letter + " was set again in slk. The list shows where it is now.")
	}
	if err := a.marks.Delete(a.activeTeamID, letter); err != nil {
		return nil, refused("slk could not delete saved mark " + letter + ".")
	}
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageMarksList has the marks part carry the workspace's marks, as :marks
// and ' read them each time slk's list opens.
func (a *App) pageMarksList(gui.Action) (tea.Cmd, pageOutcome) {
	a.pageMarksChanged()
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageMarksChanged has the marks part read the marks again.
func (a *App) pageMarksChanged() {
	if p := partOf[*marksPart](&a.threadPage); p != nil {
		p.asked++
	}
}

// marksFed is what the marks part last fed.
type marksFed struct {
	team                string
	asked, landed       uint64
	jumpList, keptAll   bool
	mode                Mode // once listed: the terminal's m, :marks and :delmarks end in a mode change
	pendingMark, listed bool
}

// marksPart feeds how slk's marks behave, and the workspace's marks once
// a page asked for them. The marks store keeps no version, and reading
// it can read the database, so the part reads it only when the page
// asks, after a change the page made, and, once listed, when the
// terminal's mode or its m changes: the terminal sets and deletes marks
// only through those.
type marksPart struct {
	fed    marksFed
	asked  uint64          // the page's asks and changes
	landed gui.MarkLanding // where the page's last jump went
}

func (p *marksPart) forget() { p.fed = marksFed{} }

func (p *marksPart) feed(a *App) {
	fed := marksFed{team: a.activeTeamID, asked: p.asked, landed: p.landed.N,
		jumpList: a.showJumpOverlay, keptAll: a.marks.persistAll, listed: p.asked > 0}
	if fed.listed {
		fed.mode, fed.pendingMark = a.mode, a.pendingMark
	}
	if fed == p.fed {
		return
	}
	p.fed = fed
	m := gui.Marks{TeamID: a.activeTeamID, JumpList: fed.jumpList, KeptAll: fed.keptAll, Listed: fed.listed, Landed: p.landed}
	if fed.listed {
		stored, err := a.marks.List(a.activeTeamID)
		if err != nil {
			m.Error = "slk could not read its saved marks. The list shows the others."
		}
		for _, s := range stored {
			m.Rows = append(m.Rows, gui.MarkRow{
				Letter:  s.Letter,
				Where:   pageMarkWhere(s),
				Author:  previewText(s.AuthorName),
				Excerpt: previewText(s.Excerpt),
				Place:   pageTarget(s.Location),
			})
		}
	}
	a.threadPage.store.SetMarks(m)
}

// pageMarkWhere is the mark's conversation as slk's marks list names it
// (marks.channelLabel): @ for a person or an app, # for a channel.
func pageMarkWhere(m Mark) string {
	switch m.ChannelType {
	case "dm", "group_dm", "app":
		return "@" + m.ChannelName
	}
	return "#" + m.ChannelName
}
