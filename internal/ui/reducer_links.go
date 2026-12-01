// internal/ui/reducer_links.go
//
// Link-open routing (issue #62 + in-app permalink navigation).
//
// OpenLinkMsg is the single place every link open flows through:
//   - Slack archive permalinks whose subdomain matches the active
//     workspace AND whose channel resolves via ChannelService.Lookup
//     navigate in-app through applyLocation: dispatch
//     ChannelSelectedMsg, then complete via pendingLinkNav once the
//     channel's messages are loaded (open the thread panel for
//     thread_ts links and for targets that turn out to be thread
//     parents, else select the target ts in-channel).
//   - The same permalinks with InHerdr set (the O and alt+o keybindings)
//     open a second slk instance on the link instead, in a new herdr tab
//     or pane, when that target's opener is installed.
//   - Everything else opens in the OS browser (a.browserOpener).
//
// LinkPreviewMsg (the picker's async permalink previews) also lands
// here: applyLinkPreview fills the row it targets.
//
// Completion hooks live in reducer_channels.go (the ChannelSelectedMsg
// and MessagesLoadedMsg arms call completePendingLinkNav; the
// MessagesAroundLoadedMsg arm retires a nav that rode through
// FetchAround).
package ui

import (
	"strconv"
	"strings"
	"time"
	"unicode"

	tea "charm.land/bubbletea/v2"
	xansi "github.com/charmbracelet/x/ansi"
	"github.com/rivo/uniseg"

	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/slackurl"
	"github.com/gammons/slk/internal/ui/messages"
)

// pendingLinkNav is the not-yet-completed tail of an in-app navigation
// (a permalink, a mark, a history walk, a search jump). The embedded
// Location is the target (ThreadTS non-empty: open the thread panel and
// select within it); the rest says how it lands. Set by applyLinkNav,
// consumed by completePendingLinkNav.
type pendingLinkNav struct {
	Location
	// openParentThread: a target that turns out to be a thread parent
	// opens its thread panel. True for permalink navs (a parent's
	// permalink carries no thread_ts, but following it means the
	// thread); false for workspace-search jumps, marks and history
	// walks, where a top-level target should stay a plain in-channel
	// select.
	openParentThread bool
	// delivered flips once the jump has visibly landed (a SelectByTS
	// succeeded). A nav kept armed past that point only re-selects on
	// the fresh buffer; it must not re-yank focus or close a thread
	// panel the user opened in the meantime.
	delivered bool
	// Fork: openEmptyThread opens the thread panel of a target nobody
	// has replied to as well, parent row only, ready for the first
	// reply. True for O, alt+o and a startup link (`slk <link>`, what O
	// and alt+o run in their herdr tab or pane); needs openParentThread.
	openEmptyThread bool
}

var reduceLinks reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	if m, ok := msg.(LinkPreviewMsg); ok { // fork: reducer_links_fork.go
		a.applyLinkPreview(m)
		return nil, true
	}
	if m, ok := msg.(OpenSlackLinkMsg); ok {
		a.dismissForExternalOpen()
		return a.openFinderPermalink(m.URL), true
	}
	if dropped, ok := msg.(finderPermalinkDroppedMsg); ok {
		// The workspace switch the finder asked for produced nothing.
		// A newer paste has its own request; leave that one waiting.
		if a.pendingFinderPermalink == nil || dropped.Seq != a.pendingFinderPermalink.seq {
			return nil, true
		}
		a.clearFinderPermalink()
		return a.browserOpener(dropped.URL), true
	}
	m, ok := msg.(OpenLinkMsg)
	if !ok {
		return nil, false
	}
	// slk's own slack:// links (a #channel mention, say) never leave
	// the app and never go through the external-link confirmation.
	if cmd, handled := a.openInternalLink(m.URL); handled {
		return cmd, true
	}
	if !m.Confirmed && !opensWithoutConfirm(m.URL) {
		// file:, ssh: and the like hand the target to the OS launcher, and
		// the sender chose the label, so show the real target first.
		url, inHerdr := m.URL, m.InHerdr
		budget, lines, width := a.linkBudget()
		// Hard-wrap the line to the body width so the prompt's word wrap
		// moves nothing and the budget is exact. As a safety net against any
		// difference between displayTarget's measure and the renderer's, shrink
		// the budget until the wrapped body fits the room it has.
		var body string
		for tries := 0; ; tries++ {
			if budget < minDisplayBudget || tries > 8 {
				// No room to show where the link goes, so do not offer to open it.
				return toastWithClear(a, "Terminal too small to confirm this link", 3*time.Second), true
			}
			body = xansi.Hardwrap("Open "+displayTarget(url, budget)+"?", width, true)
			if strings.Count(body, "\n")+1 <= lines {
				break
			}
			budget -= max(1, budget/10)
		}
		a.openConfirmPrompt("Open link?", body, func() tea.Msg {
			return OpenLinkMsg{URL: url, InHerdr: inHerdr, Confirmed: true}
		})
		return nil, true
	}
	return a.routeLink(m.URL, m.InHerdr), true
}

// maxDisplayBudget caps how many cells of a link target the prompt shows.
const maxDisplayBudget = 200

// minDisplayBudget is the least room worth confirming in: below it the
// prompt could not show a scheme, a host and a file name together. Only a body
// of no lines (lines <= 0) falls below it; one line gives a budget of about 29
// cells.
const minDisplayBudget = 16

// linkBudget is how many cells of the target fit in the confirm prompt at
// the current terminal size: its real body lines and width, less room for
// "Open " and "?" and one cell a line that a wide rune can leave unused when
// the line is hard-wrapped (see reduceLinks). It also returns the lines and
// width it was computed from.
func (a *App) linkBudget() (budget, lines, width int) {
	a.prepareConfirmPrompt()
	lines, width = a.confirmPrompt.BodyRoom("Open link?")
	return min(maxDisplayBudget, lines*width-6-lines), lines, width
}

// displayTarget is what the confirm prompt shows for a link target. Every
// non-printable rune (controls, DEL, bidi and other format runes) becomes a
// visible escape, so the sender cannot hide or reorder part of the target.
// A target wider than displayBudget keeps its head (scheme and host) and its
// tail (file name) with the middle elided. The opener still gets the exact URL.
func displayTarget(rawURL string, budget int) string {
	// Escape first so format runes (ZWJ, bidi) are ASCII before clusters are
	// formed, then measure whole grapheme clusters the way the prompt draws
	// them (a base rune plus VS16 is two cells, not one).
	var esc strings.Builder
	for _, r := range rawURL {
		if !unicode.IsPrint(r) && r != ' ' {
			q := strconv.QuoteToASCII(string(r))
			esc.WriteString(q[1 : len(q)-1])
			continue
		}
		esc.WriteRune(r)
	}
	var parts []string
	var widths []int
	total := 0
	for rest := esc.String(); rest != ""; {
		cluster, tail, _, _ := uniseg.FirstGraphemeClusterInString(rest, -1)
		w := xansi.StringWidth(cluster)
		parts = append(parts, cluster)
		widths = append(widths, w)
		total += w
		rest = tail
	}
	if total <= budget {
		return strings.Join(parts, "")
	}
	headBudget, tailBudget := budget*11/20, budget*8/20
	head, hw := 0, 0
	for head < len(parts) && hw+widths[head] <= headBudget {
		hw += widths[head]
		head++
	}
	tail, tw := len(parts), 0
	for tail > head && tw+widths[tail-1] <= tailBudget {
		tw += widths[tail-1]
		tail--
	}
	return strings.Join(parts[:head], "") + "…" + strings.Join(parts[tail:], "")
}

// opensWithoutConfirm reports whether rawURL has a scheme that opens a
// browser or mail/phone app: http, https, mailto or tel.
func opensWithoutConfirm(rawURL string) bool {
	scheme, _, ok := strings.Cut(rawURL, ":")
	if !ok {
		return false
	}
	switch strings.ToLower(scheme) {
	case "http", "https", "mailto", "tel":
		return true
	}
	return false
}

// routeLink decides between in-app navigation, a new herdr tab or pane,
// and the browser.
func (a *App) routeLink(rawURL string, inHerdr HerdrTarget) tea.Cmd {
	if cmd, ok := a.routeProfileLink(rawURL, inHerdr); ok { // fork: profilecard.go
		return cmd
	}
	if cmd, ok := a.routeChannelLink(rawURL); ok { // fork: channel_link_fork.go
		return cmd
	}
	pl, ok := slackurl.Parse(rawURL)
	if !ok || !a.permalinkBelongsToActiveWorkspace(pl) {
		return a.browserOpener(rawURL)
	}
	name, _, found := a.channels.Lookup(pl.ChannelID)
	if !found {
		return a.browserOpener(rawURL)
	}
	if cmd, ok := a.openInHerdr(inHerdr, rawURL, name); ok { // fork: reducer_links_fork.go
		return cmd
	}
	cmd, ok := a.applyLinkNav(&pendingLinkNav{
		Location: Location{
			TeamID:    ids.TeamID(a.activeTeamID),
			ChannelID: pl.ChannelID,
			MessageTS: pl.MessageTS,
			ThreadTS:  pl.ThreadTS,
		},
		openParentThread: true,
		openEmptyThread:  inHerdr != HerdrNone,
	}, false)
	if ok {
		return cmd
	}
	return a.browserOpener(rawURL)
}

// applyLocation is the single applier every in-app jump flows through
// — a permalink, a mark, or a history walk. It records loc as the
// pending navigation and dispatches the channel switch, so
// completePendingLinkNav can finish once the target channel's messages
// land (or immediately when the channel is already active). ok=false
// means loc's channel could not be resolved and nothing was started;
// while an upload is in flight nothing is started either, and the
// returned cmd is the "Upload in progress" toast with ok=true;
// callers that need a fallback (routeLink's browser opener, a mark-jump
// toast) branch on ok. A nil cmd with ok=true is a completed navigation
// (e.g. SelectByTS selected the message in the already-active channel),
// not a failure.
//
// fromHistory marks the synthesized ChannelSelectedMsg so the reducer
// does not record the walk as a new visit — history walks must not
// grow the stack. It also forces the ChannelSelectedMsg path even when
// the target channel is already active: a walk is a navigation between
// recorded positions, not an in-place jump, so it always goes through
// the channel-switch pipeline (a same-channel walk is reachable in
// production when stale entries between two same-channel entries are
// skipped and dropped). Direct jumps (permalinks, marks) keep the
// in-place completion so re-selecting the current channel does not
// reload it.
func (a *App) applyLocation(loc Location, fromHistory bool) (tea.Cmd, bool) {
	return a.applyLinkNav(&pendingLinkNav{Location: loc}, fromHistory)
}

// applyLinkNav is applyLocation for a nav that carries the fork's
// landing flags (routeLink's permalink navs).
func (a *App) applyLinkNav(nav *pendingLinkNav, fromHistory bool) (tea.Cmd, bool) {
	loc := nav.Location
	if a.compose.Uploading() || a.threadCompose.Uploading() {
		return toastWithClear(a, "Upload in progress", 2*time.Second), true
	}
	name, chType, found := a.channels.Lookup(loc.ChannelID)
	if !found {
		return nil, false
	}
	a.pendingLinkNav = nav
	// A channel-only location (a channel mark) always reopens: the buffer
	// may be an older permalink window that never reaches the newest message.
	channelOnly := loc.MessageTS == "" && loc.ThreadTS == ""
	if !fromHistory && !channelOnly && string(loc.ChannelID) == a.activeChannelID {
		// Already viewing the channel; unless its fetch is still
		// running (below), the loaded buffer is as good as it gets,
		// so complete authoritatively right now. The view and focus
		// reset ChannelSelectedMsg would have done happens in
		// completePendingLinkNav's first landing.
		authoritative := a.channelFetchInFlight != a.activeChannelID
		return a.completePendingLinkNav(a.activeChannelID, authoritative), true
	}
	id, n, t, team := string(loc.ChannelID), name, chType, a.activeTeamID
	return func() tea.Msg {
		return ChannelSelectedMsg{ID: id, Name: n, Type: t, FromHistory: fromHistory, TeamID: team}
	}, true
}

// completePendingLinkNav finishes (or drops) the pending permalink
// navigation for channelID. authoritative=true means "no more message
// data is coming for this channel" — if the target ts still isn't in
// the buffer, dispatch ChannelService.FetchAround to load a history
// window centered on the target instead of waiting.
//
// Called from: applyLocation (already-active channel, authoritative),
// reduceChannels' ChannelSelectedMsg arm (cache render, best-effort),
// and reduceChannels' MessagesLoadedMsg arm (authoritative).
func (a *App) completePendingLinkNav(channelID string, authoritative bool) tea.Cmd {
	p := a.pendingLinkNav
	if p == nil {
		return nil
	}
	if string(p.ChannelID) != channelID || (p.TeamID != "" && string(p.TeamID) != a.activeTeamID) {
		// The user navigated somewhere unrelated before the link
		// target finished loading; the pending nav is stale.
		a.pendingLinkNav = nil
		return nil
	}
	if p.MessageTS == "" && p.ThreadTS == "" {
		// Channel-only location: the channel is already (being)
		// opened and there is nothing to select or open on top of it.
		// Permalinks and search hits always carry a message ts, so
		// only history walks produce this — and FetchAround with an
		// empty ts would be a bogus request.
		a.pendingLinkNav = nil
		return nil
	}
	if cmd, opened := a.landPendingLinkNav(p, authoritative); opened { // fork: reducer_links_fork.go
		return cmd
	}
	if a.messagepane.SelectByTS(string(p.MessageTS)) {
		if cmd, opened := a.deliverPendingLinkNav(p, authoritative); opened { // fork: reducer_links_fork.go
			return cmd
		}
		// Only forget the target once this is the freshest data we
		// will get. On a best-effort pass (the cache render, with a
		// network fetch still in flight) the selection is real but
		// temporary: the MessagesLoadedMsg arm calls SetMessages,
		// which resets the selection to the newest message. Clearing
		// here left nothing to re-apply, so the first jump into a
		// channel visibly landed on the target and then snapped to the
		// bottom a moment later. Keeping the pending makes the
		// authoritative pass re-select; it is idempotent.
		if authoritative {
			a.pendingLinkNav = nil
		}
		return nil
	}
	if authoritative {
		// The nav stays armed: the target is off-buffer, so whether it
		// is a thread parent is unknowable until the fetched window
		// lands. The MessagesAroundLoadedMsg arm finishes (or drops)
		// the nav.
		channels := a.channels
		chID, ts := p.ChannelID, p.MessageTS
		return func() tea.Msg {
			return channels.FetchAround(chID, ts)
		}
	}
	return nil
}

// openThreadForPermalink opens the thread panel for a permalink that
// carried thread_ts. Unlike openThreadForSelectedMessage it does not
// require the parent message to be in the pane buffer (mirrors
// openSelectedThreadCmd, which builds the parent from a summary):
// the parent row is taken from the loaded buffer or the thread cache
// when available, else a minimal stub that the ThreadRepliesLoadedMsg
// handler backfills from cache once the fetch lands.
//
// knownReply is true when the caller's target is itself a reply of the
// thread (its ts differs from threadTS), which proves the thread has
// replies whatever a cached parent's reply_count says: that count is often
// 0 for a huddle (an edit or a live reply never updates it), and the
// open-thread gate would otherwise refuse the thread.
//
// Fork: selectTS is the message the cursor is pinned to (see below), and
// a selectTS other than threadTS is the knownReply.
func (a *App) openThreadForPermalink(channelID, threadTS, selectTS string) tea.Cmd {
	knownReply := selectTS != "" && selectTS != threadTS
	cmd := a.openThreadPanel(a.permalinkThreadParent(channelID, threadTS, knownReply), channelID, threadTS)
	// Pin the cursor to the exact linked message: the panel loads in
	// passes (cache prime, authoritative fetch) and the pin holds until
	// the pass that contains the message, then disarms so later
	// refetches can't yank the cursor back. Armed after openThreadPanel:
	// its SetThread drops the pin on a thread-identity change.
	a.threadPanel.SetPendingSelectTS(selectTS)
	return cmd
}

// permalinkThreadParent builds the parent row openThreadForPermalink opens
// (see there for the sources and the knownReply rule). Split out so a
// best-effort pass can ask messages.CanOpenThread before committing to the
// open, which toasts on refusal.
func (a *App) permalinkThreadParent(channelID, threadTS string, knownReply bool) messages.MessageItem {
	parent := messages.MessageItem{TS: threadTS, ThreadTS: threadTS}
	if channelID == a.activeChannelID {
		for _, m := range a.messagepane.Messages() {
			if m.TS == threadTS {
				parent = m
				break
			}
		}
	}
	if parent.Text == "" {
		if cached := a.threads.CacheRead(ids.ChannelID(channelID), ids.ThreadTS(threadTS)); len(cached) > 0 && cached[0].TS == threadTS {
			// Live replies raise only the pane's count, never the cache's,
			// so keep the larger of the two.
			count := parent.ReplyCount
			parent = cached[0]
			parent.ReplyCount = max(parent.ReplyCount, count)
		}
	}
	if knownReply && parent.ReplyCount < 1 {
		parent.ReplyCount = 1
	}

	return parent
}

// dismissForExternalOpen clears what is on screen before a jump that
// comes from outside the TUI (`slk --open`), the way Esc would: nothing
// shown belongs to that jump, and an overlay left drawn would cover the
// destination or keep taking keys. The image preview and the confirm
// prompt are drawn independently of the mode, so SetMode alone does not
// close them. A dismissed prompt is declined; queued action dialogs stay
// queued.
func (a *App) dismissForExternalOpen() {
	a.preview.Close()
	if a.confirmPrompt.IsVisible() {
		a.confirmPrompt.Close()
		a.clearShownPrompt()
	}
	if a.mode == ModeOpenSlackLink {
		a.clearSlackLink()
	}
	if a.mode != ModeNormal {
		a.SetMode(ModeNormal)
	}
}
