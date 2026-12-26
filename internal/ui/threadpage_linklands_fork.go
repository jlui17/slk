package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slackurl"
)

// A Slack link the page opens (open-slack-link, threadpage_moves_fork.go)
// lands on its message: once slk shows what the link names, the page
// selects the linked message in the column that shows it (pageLand), so
// his keys are on it and i writes there. When the page showed the
// thread view as it asked (full) and the link opened a thread, that
// thread fills the view, so slk lists it in the sidebar when it has no
// pin, as opened now: a thread listed already keeps its row's place
// (docs/fork.md, "Open threads show in the sidebar"). A link
// to a message with no thread opens the conversation and lists nothing.

// pageSlackLink is the link the page last opened, until it lands.
type pageSlackLink struct {
	awaits string // its action's landing (landKey); "": none on its way
	link   slackurl.Permalink
	full   bool
}

// slackLinkLanded takes the page's link once its move is over: the
// action's outcome is settled, or waits only for a link navigation that
// has ended (settleNavLanded settles it after this update). It answers
// the write of a thread it lists. App.Update runs it after every update
// (pageAnswers), before the page's parts are fed, so the row, the
// landing and the move reach the page in one commit.
func (a *App) slackLinkLanded() tea.Cmd {
	p := &a.threadPage
	l := p.slackLink
	if l.awaits == "" {
		return nil
	}
	if p.awaiting(l.awaits) && (p.navLanding.awaits != l.awaits || a.pendingLinkNav == p.navLanding.nav) {
		return nil
	}
	p.slackLink = pageSlackLink{}
	ch := string(l.link.ChannelID)
	if a.activeChannelID != ch {
		return nil // slk went elsewhere, or could not open it
	}
	loc := Location{TeamID: ids.TeamID(a.activeTeamID), ChannelID: l.link.ChannelID, MessageTS: l.link.MessageTS}
	thread := a.threadPanel.ThreadTS()
	if !a.threadVisible || a.threadPanel.ChannelID() != ch || (thread != string(l.link.ThreadTS) && thread != string(l.link.MessageTS)) {
		a.pageLand(loc) // threadpage_landing_fork.go
		return nil
	}
	loc.ThreadTS = ids.ThreadTS(thread)
	a.pageLand(loc)
	k := pinned.Key{Team: a.activeTeamID, Channel: ch, Thread: thread}
	if !l.full || !a.pinnedActive() || a.unpinnedService() == nil {
		return nil
	}
	if _, ok := a.pinnedThread(k); ok {
		return nil
	}
	// One listed already keeps its place: he opened it now, which the
	// list's five count by.
	return a.showUnpinnedThread(k) // unpinnedthreads_fork.go
}
