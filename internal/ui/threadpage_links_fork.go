package ui

import (
	tea "charm.land/bubbletea/v2"
	"slices"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/slackurl"
)

// pageOpenLink is a click on a link in the terminal (openPressedLink),
// for a link to a Slack conversation, message or thread the page asked
// slk to open: the same OpenLinkMsg into the same reducer, in the same
// step as the busy check, which moves slk there when the link is one of
// this workspace's conversations slk knows, and opens it in the browser
// otherwise, as for the click. The page follows slk. Every other link
// the page opens itself.
//
// It is refused while slk is busy in the terminal (pageTerminalBusy), as
// opening a conversation is: the move cancels an edit, carries text
// being written to another conversation's box, and closes a thread
// being written in. slk's focus stays where it was, as for the page's
// other opens, unless it was in a thread the move closed.
func (a *App) pageOpenLink(act gui.Action) (tea.Cmd, pageOutcome) {
	url := act.Args.(*gui.OpenLink).URL
	_, isMessage := slackurl.Parse(url)
	_, _, isConversation := slackurl.ParseChannel(url)
	if !isMessage && !isConversation {
		return nil, refused("slk opens only links to Slack conversations from the page, so nothing was opened.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	nav, focus := a.pendingLinkNav, a.focusedPanel
	cmd, _ := reduceLinks(a, OpenLinkMsg{URL: url})
	if focus != PanelThread || a.threadVisible {
		a.focusedPanel = focus
	}
	if a.pendingLinkNav != nil && a.pendingLinkNav != nav {
		a.threadPage.linkNav = a.pendingLinkNav
	}
	return landsLater(act, cmd) // threadpage_lands_fork.go
}

// keepingFocus is cmd with the conversation switch it may answer
// (applyLinkNav's) landing as the page's (pageSwitchMsg): keeping slk's
// focus, as threadPage.linkNav keeps it for the rest of the move, and
// checked against a busy terminal again.
func keepingFocus(cmd tea.Cmd) tea.Cmd { return landing("", cmd) }

// linksFed is what the links part last fed.
type linksFed struct {
	team   string
	domain string
}

// linksPart feeds the active workspace's Slack subdomains, which tell
// the page which links to send slk.
type linksPart struct {
	fed     linksFed
	aliases []string // the workspace's other subdomains, as last fed
}

func (l *linksPart) forget() { *l = linksPart{} }

func (l *linksPart) feed(a *App) {
	team := a.activeTeamID
	fed := linksFed{team: team, domain: a.workspaceDomains[team]}
	aliases := a.permalinkDomains[team]
	if fed == l.fed && slices.Equal(aliases, l.aliases) {
		return
	}
	l.fed, l.aliases = fed, slices.Clone(aliases)
	var domains []string
	if fed.domain != "" {
		domains = append(domains, fed.domain)
	}
	domains = append(domains, aliases...)
	a.threadPage.store.SetLinks(gui.Links{Domains: domains})
}
