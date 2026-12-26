package ui

import (
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/slackurl"
)

// Moving between conversations from the page, each through the code of
// slk's own key: a and A (pageWalkUnread), Z (pageWalkMentions), ctrl+h
// and ctrl+l (pageWalkHistory), P (pageOpenSlackLink) and ctrl+a
// (pageToggleActivity). Each keeps slk's focus and mode where they are,
// as the page's other opens do, and each is refused while slk is busy in
// the terminal (pageTerminalBusy): a move would carry text being written
// to another conversation's box, cancel an edit, or leave a prompt over
// a conversation it was not opened for. What a move marks read is what
// the key's move marks, by slk's own rules.

// pageStep is a walk's step, which is one either way.
func pageStep(act gui.Action) (int, bool) {
	step := act.Args.(*gui.Walk).Step
	return step, step == 1 || step == -1
}

// pageWalkUnread is a (Step 1) or A (Step -1) in slk's normal mode
// (jumpToUnread): the next or previous visibly unread conversation in
// slk's sidebar after the one slk shows, opened by the sidebar's own
// message in this step.
func (a *App) pageWalkUnread(act gui.Action) (tea.Cmd, pageOutcome) {
	return a.pageWalkSidebar(act, a.sidebar.NextUnread, "No other unread channels.")
}

// pageWalkMentions is Z (Step -1) in slk's normal mode (jumpToMention),
// and Step 1 the next one, which slk's jumpToMention also walks: the
// conversations with a mention badge.
func (a *App) pageWalkMentions(act gui.Action) (tea.Cmd, pageOutcome) {
	return a.pageWalkSidebar(act, a.sidebar.NextMention, "No other channels with mentions.")
}

// pageWalkSidebar opens the conversation next finds after the one slk
// shows, as jumpToUnread and jumpToMention do (openSidebarChannel), or
// refuses with none, the words of the key's toast, when there is none.
func (a *App) pageWalkSidebar(act gui.Action, next func(afterID string, dir int) (id, name, chType string, ok bool), none string) (tea.Cmd, pageOutcome) {
	step, ok := pageStep(act)
	if !ok {
		return nil, refused("slk moves one conversation at a time, so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	id, name, chType, found := next(a.activeChannelID, step)
	if !found {
		return nil, refused(none)
	}
	m, _ := a.openSidebarChannel(id, name, chType)().(ChannelSelectedMsg)
	m.KeepFocus = true
	cmd, _ := reduceChannels(a, m)
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageWalkHistory is ctrl+h (Step -1) or ctrl+l (Step 1) in slk's normal
// mode (walkNavCmd): one step back or forward through the conversations
// and threads slk visited in this workspace.
func (a *App) pageWalkHistory(act gui.Action) (tea.Cmd, pageOutcome) {
	step, ok := pageStep(act)
	if !ok {
		return nil, refused("slk moves one conversation at a time, so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	cmd := a.pageMove(func() tea.Cmd { return a.walkNavCmd(step) })
	if cmd == nil {
		if step < 0 {
			return nil, refused("slk has no earlier conversation to go back to.")
		}
		return nil, refused("slk has no later conversation to go forward to.")
	}
	return landsLater(act, cmd)
}

// pageOpenSlackLink is Enter in slk's Open Slack link dialog (P,
// submitSlackLink) on the link the page was given: a link to a message
// slk cannot read is refused with the dialog's words, and any other goes
// through openFinderPermalink, which opens it in slk, switches to the
// workspace it belongs to first when that is another one slk is signed
// in to, and opens it in the browser when slk cannot.
func (a *App) pageOpenSlackLink(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.OpenSlackLink)
	url := strings.TrimSpace(args.URL)
	link, ok := slackurl.Parse(url)
	if !ok {
		return nil, refused(slackLinkErrorText + ", so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	cmd := a.pageMove(func() tea.Cmd { return a.openFinderPermalink(url) })
	// Where it lands, the page selects the linked message, and a thread
	// it opened in the thread view is listed (threadpage_linklands_fork.go).
	a.threadPage.slackLink = pageSlackLink{awaits: landKey(act.ID), link: link, full: args.Full}
	return landsLater(act, pageSwitchSteps("", cmd))
}

// pageMove runs move, a move of slk's that may start a link's navigation
// (applyLinkNav), and keeps slk's focus where it was through it, as the
// page's open of a link does (pageOpenLink): the navigation is the
// page's (threadPage.linkNav) while it lands, and every conversation
// switch it answers with keeps focus (keepingFocusAll). Only a focus in a thread the move closed goes to the
// messages pane.
func (a *App) pageMove(move func() tea.Cmd) tea.Cmd {
	nav, focus := a.pendingLinkNav, a.focusedPanel
	cmd := move()
	if focus != PanelThread || a.threadVisible {
		a.focusedPanel = focus
	}
	if a.pendingLinkNav != nil && a.pendingLinkNav != nav {
		a.threadPage.linkNav = a.pendingLinkNav
	}
	return keepingFocusAll(cmd)
}

// pageToggleActivity is ctrl+a in slk's normal mode: in the Activity
// view it goes back to the conversation slk showed, the key's own steps
// but the focus, which stays where it is; anywhere else it opens
// Activity, as its row in the page's list does (pageViews).
func (a *App) pageToggleActivity(gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	if a.view == ViewActivity {
		a.view = ViewChannels
		a.endUnreadHold(a.activeChannelID, "") // back in the conversation (markunread_hold_fork.go)
		a.sidebar.ClearActiveView()
		if a.activeChannelID != "" {
			a.sidebar.SelectByID(a.activeChannelID)
		}
		return nil, done
	}
	return pageViewNamed("activity").open(a), done
}
