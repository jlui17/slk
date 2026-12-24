package ui

import (
	"regexp"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/muesli/reflow/truncate"

	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// AgentState is the lifecycle state slk reports for the tracked thread,
// in herdr's own vocabulary: blocked means the agent is waiting on the
// user (a question, a plan for approval) and cannot continue until they
// answer.
type AgentState string

const (
	AgentIdle    AgentState = "idle"
	AgentWorking AgentState = "working"
	AgentBlocked AgentState = "blocked"
)

// AgentReportFunc mirrors the tracked agent thread (a thread whose root
// message mentions, or was written by, a bot user) onto an external agent
// sidebar. agent is the sidebar's internal agent id, displayName the human
// name it shows, title the pane title, statusMessage the assistant's
// transient status text ("is thinking…", may be empty). See internal/herdr.
type AgentReportFunc func(agent, displayName, title string, state AgentState, statusMessage string)

// AgentUnreadReportFunc publishes the tracked thread's unread state as a
// synthetic working→idle completion (the only edge herdr derives its
// unseen "done" indicator from) with statusMessage as the row's status
// text. See internal/herdr.Client.ReportUnread.
type AgentUnreadReportFunc func(agent, displayName, title, statusMessage string)

// HerdrTabViewMsg is dispatched by the herdr focus watcher with this
// pane's viewed state: whether its tab is the focused herdr workspace's
// active tab. Sent once when the watcher connects and on every change
// after. Absent entirely outside herdr, which App.PaneViewed treats as
// viewed — there is no signal to say otherwise, and the conservative
// answer is the one that doesn't withhold what the user can see.
type HerdrTabViewMsg struct{ Viewed bool }

// HerdrConnectedMsg is dispatched each time the herdr focus watcher
// establishes its event subscription, the initial connection included. A
// reconnect means herdr was restarting or unreachable, so reports sent in
// the gap are gone (they are fire-and-forget); the tracked agent thread
// answers by republishing its current state.
type HerdrConnectedMsg struct{}

// PaneViewed reports whether the user can currently see what this pane
// renders: inside herdr, whether its tab is the focused workspace's
// active tab; outside herdr, always true, since nothing can say
// otherwise. Read state is the caller that matters — marking a thread
// read because its panel is open is only honest if the pane is on
// screen, and a pane parked in a background herdr tab is not.
func (a *App) PaneViewed() bool {
	return !a.herdrTabViewKnown || a.herdrTabViewed
}

// AgentTabNameFunc names the pane's surrounding tab after the open agent
// thread. The implementation decides whether the rename is allowed (it must
// never overwrite a label the user set themselves).
type AgentTabNameFunc func(label string)

// UserInfoFunc resolves a user ID against the user cache. ok is false when
// the user isn't cached yet; agent-thread detection then skips the candidate
// rather than blocking on a network round-trip.
type UserInfoFunc func(userID string) (displayName string, isBot, ok bool)

// AssistantStatusMsg mirrors an ai_assistant_status WS event: an AI
// assistant (Claude Tag) started or finished composing in a thread.
// Fires for every thread in the workspace, not just visible ones;
// a non-empty Status ("is thinking…") means the assistant's turn is
// in progress, an empty Status clears it.
type AssistantStatusMsg struct {
	// TeamID is the workspace the event arrived in. These fire for every
	// workspace, and a thread's channel and ts are unique only within
	// one, so the tag is what keeps a same-id thread elsewhere from
	// driving the tracked row's turn state.
	TeamID    string
	ChannelID string
	ThreadTS  string
	BotUserID string
	Status    string
}

// agentSidebar bundles the herdr agent-sidebar integration: the callbacks
// mirroring the tracked agent thread onto the sidebar, the tab renamer,
// the user lookup backing bot-user detection, and the tracking state
// itself. The callbacks are nil unless slk runs inside a herdr pane
// (see SetAgentReporter).
type agentSidebar struct {
	report       AgentReportFunc
	reportUnread AgentUnreadReportFunc
	nameTab      AgentTabNameFunc
	forceNameTab AgentTabNameFunc
	userInfo     UserInfoFunc
	thread       agentThreadState
	// marks holds the threads marked with :agent (agentthread_mark.go).
	marks AgentThreadMarkStore
	// marksGen counts the marks :agent changed, so a reader of a mark
	// (the thread page's commands) knows when to read it again.
	marksGen uint64

	// requestLabel asks the model for a refined tab label, once
	// automatically per tracked thread (labelRequested; see
	// agenttablabel.go) and on :retitle for the thread the panel shows
	// (agentthread_retitle.go).
	requestLabel   AgentTabRelabelFunc
	labelRequested bool
	// labelFetchGen numbers label requests that wait on a fetch, so only
	// the latest one sends (agentthread_reviewopen.go).
	labelFetchGen uint64
	// retitleGen numbers :retitle requests, so only the latest one's
	// result lands (agentthread_retitle.go).
	retitleGen uint64

	// requestVerdict asks the model for a working verdict for the
	// last-message shapes the derived signal can't decide; see
	// agentworking_llm.go.
	requestVerdict AgentWorkingJudgeFunc

	// agentTrack is the tracked thread's state: its agent's turn, its
	// newest messages, the judge's verdict on them and its unread
	// replies (agenttrack_fork.go).
	agentTrack
}

// agentThreadState identifies the tracked agent thread — the last thread
// opened in the thread panel whose root message mentions, or was written
// by, a bot user, or that the user marked with :agent. Tracking outlives
// the panel and the workspace: navigating away, closing the panel, or
// switching workspaces all keep the entry, so the thread's unread state
// still has a sidebar row to land on; only a different agent thread
// replaces it. Zero value means no agent thread has been tracked.
type agentThreadState struct {
	active    bool
	channelID string
	threadTS  string
	botUserID string
	// selfID and teamID belong to the thread's own workspace, captured
	// at tracking time: tracking outlives a workspace switch, after
	// which App.currentUserID and App.activeTeamID name a different
	// workspace. teamID is what decides whether an incoming reply,
	// read-mark, assistant status, or connection change concerns this
	// thread at all; selfID identifies its own author's replies.
	selfID    string
	teamID    string
	agentName string
	title     string
}

// threadEventIsOurs reports whether an event tagged teamID concerns the
// tracked thread's workspace. An untagged event means the active
// workspace, per the message contracts, so it resolves rather than
// matching everything: with every workspace's traffic now reaching the
// reducers, a wildcard would let a same-id thread elsewhere drive the row.
func (a *App) threadEventIsOurs(teamID string) bool {
	if teamID == "" {
		teamID = a.activeTeamID
	}
	return teamID == a.agentSidebar.thread.teamID
}

// sameThread reports whether both states track the same thread, comparing
// identity only.
func (s agentThreadState) sameThread(other agentThreadState) bool {
	return other.active && s.channelID == other.channelID &&
		s.threadTS == other.threadTS && s.botUserID == other.botUserID
}

// SetAgentReporter installs the agent-sidebar callbacks and the user lookup
// backing bot-user detection. Installed only when slk runs inside a herdr
// pane; unset, agent-thread detection is inert.
func (a *App) SetAgentReporter(report AgentReportFunc, reportUnread AgentUnreadReportFunc, nameTab AgentTabNameFunc, userInfo UserInfoFunc) {
	a.agentSidebar.report = report
	a.agentSidebar.reportUnread = reportUnread
	a.agentSidebar.nameTab = nameTab
	a.agentSidebar.userInfo = userInfo
}

// setThreadPanel is the single path that changes the thread panel's content;
// agent-thread detection and pane-state recording ride on it so no present or
// future open path can skip them. The cmd is the tab label's fetch, if any.
func (a *App) setThreadPanel(parent messages.MessageItem, replies []messages.MessageItem, channelID, threadTS string) tea.Cmd {
	if a.threadPanel.ChannelID() != channelID || a.threadPanel.ThreadTS() != threadTS {
		a.endUnreadHold(channelID, threadTS) // the panel comes to show it: markunread_hold_fork.go
	}
	a.threadPanel.SetThread(parent, a.ephemerals.inThread(channelID, threadTS, replies), channelID, threadTS)
	a.notePinnedOpen(parent, replies, channelID, threadTS) // pinnedthreads_events_fork.go
	// The place first: an agent thread's reports carry the command that
	// brings slk back to the place herdr was last told.
	a.reportPaneState(channelID, threadTS)
	a.updateAgentThread(parent, replies, channelID, threadTS)
	a.snapshotAgentThreadLast(parent, replies, channelID, threadTS)
	return a.maybeRequestAgentTabLabel(parent, replies, channelID, threadTS)
}

// updateAgentThread re-evaluates agent-thread detection against the thread
// panel's root message and publishes the sidebar entry. A thread the user
// marked with :agent is detected from its replies too (agentthread_mark.go).
// A nil agentReport (slk not in a herdr pane, or integration disabled)
// makes it a no-op.
func (a *App) updateAgentThread(parent messages.MessageItem, replies []messages.MessageItem, channelID, threadTS string) {
	if a.agentSidebar.report == nil || a.agentSidebar.userInfo == nil {
		return
	}
	botUserID, name, ok := a.firstBotMention(parent.Text)
	if !ok {
		botUserID, name, ok = a.botUser(parent.UserID)
	}
	if !ok && a.agentThreadMarked(channelID, threadTS) {
		botUserID, name, ok = a.threadBot(parent, replies)
	}
	if !ok {
		// A non-agent thread doesn't end tracking: the entry stays on
		// the last agent thread so its unread state keeps a row to
		// land on (only another agent thread replaces it).
		return
	}
	a.trackAgentThread(parent, channelID, threadTS, botUserID, name)
}

// trackAgentThread makes the thread the tracked agent thread, its agent
// botUserID, and publishes the sidebar entry. Re-entry for the thread
// already tracked (a replies reload through setThreadPanel) only refreshes
// the display fields, so it can't stomp a live working state or a pending
// unread count; only a different thread resets them.
func (a *App) trackAgentThread(parent messages.MessageItem, channelID, threadTS, botUserID, name string) {
	flat := a.flattenMrkdwn(parent.Text)
	next := agentThreadState{
		active:    true,
		channelID: channelID,
		threadTS:  threadTS,
		botUserID: botUserID,
		selfID:    a.currentUserID,
		teamID:    a.activeTeamID,
		agentName: name,
		title:     a.agentThreadTitle(channelID, flat),
	}
	// Identity, not the whole struct: agentName and title are derived from
	// caches that fill in asynchronously (channel names, mention
	// resolution, a permalink thread's backfilled root text), so comparing
	// them would read a late-resolving name as a thread switch and reset
	// live state mid-turn.
	if cur := a.agentSidebar.thread; next.sameThread(cur) {
		if strings.HasPrefix(cur.botUserID, "B") {
			// One bot posts under a username per message; the one it
			// was first found under keeps naming it, so its sidebar
			// entry (keyed by name) does not move between them.
			next.agentName = cur.agentName
		}
		if next.agentName == cur.agentName && next.title == cur.title {
			return
		}
		// Keep the rest of cur (notably selfID and teamID, which belong
		// to the thread's own workspace) and refresh only what's shown.
		cur.agentName, cur.title = next.agentName, next.title
		a.agentSidebar.thread = cur
		a.reportAgentThreadState()
		return
	}
	// herdr keys one sidebar entry per pane, so reporting a different agent
	// id replaces the previous entry — switching between two agents'
	// threads needs no cross-agent release.
	a.agentSidebar.thread = next
	// Opening the thread is what starts tracking, and the open path marks
	// it read, so tracking starts read.
	a.agentSidebar.agentTrack = agentTrack{}
	a.agentSidebar.labelRequested = false
	// The initial report is idle: ai_assistant_status is edge-triggered,
	// so a turn already in progress isn't visible until its next event.
	// The panel snapshot that follows on the open path re-derives the
	// content-based state immediately (snapshotAgentThreadLast).
	a.agentSidebar.report(agentSidebarID(name), agentSidebarDisplayName(name), next.title, AgentIdle, "")
	// The mention is dropped from the raw text, not trimmed from the
	// flattened string: trimming by rendered name breaks when the
	// in-memory name map and the user cache disagree on the bot's name.
	stripped := a.flattenMrkdwn(stripMention(parent.Text, botUserID))
	if a.agentSidebar.nameTab != nil {
		a.agentSidebar.nameTab(agentTabLabel(stripped))
	}
}

// stripMention removes every <@userID> mention (bare or labeled) from raw
// mrkdwn text.
func stripMention(text, userID string) string {
	re := regexp.MustCompile(`<@` + regexp.QuoteMeta(userID) + `(\|[^>]*)?>`)
	return re.ReplaceAllLiteralString(text, "")
}

// noteAgentThreadReply bumps the tracked thread's unread count when msg is
// a reply to it from someone else, and publishes the new state. It runs
// ahead of the new-message reducer's filtering, which it must to see
// background workspaces at all, so it owns every guard that decides
// whether a message is a new reply from someone else: an edit echo is
// not a new reply, and a reply the user wrote never leaves their own
// thread unread. Authorship is judged two ways because neither covers
// the other -- the thread's own workspace's user id, and the send dedup,
// which recognizes an slk-originated echo whatever id it carries.
func (a *App) noteAgentThreadReply(teamID, channelID string, msg messages.MessageItem) {
	t := a.agentSidebar.thread
	if !a.tracksThread(teamID, channelID, msg.ThreadTS) {
		return
	}
	if msg.TS == msg.ThreadTS || msg.IsEdited {
		return
	}
	if msg.UserID == t.selfID || a.selfSend.IsSelfSent(msg.TS) {
		return
	}
	a.agentSidebar.addUnread(msg.TS)
	if a.replyAwaitsVerdict(msg) {
		// The verdict's report is this reply's completion, count
		// included; the synthetic one on top would show done before the
		// judge answered, and twice if it answers idle.
		return
	}
	a.reportAgentThreadUnread()
}

// markAgentThreadRead and markAgentThreadUnread apply a read-state change
// for (channelID, threadTS) to the tracked thread. Every path that decides
// a thread's read state — the local mark-read on open, the local
// mark-unread press, and remote thread_marked echoes from other devices —
// funnels through one of them, so the sidebar row mirrors Slack's read
// state wherever it changed.
func (a *App) markAgentThreadRead(teamID, channelID, threadTS string) {
	a.notePinnedRead(teamID, channelID, threadTS) // pinnedthreads_events_fork.go
	if !a.tracksThread(teamID, channelID, threadTS) || a.agentSidebar.unreadTotal() == 0 {
		return
	}
	a.agentSidebar.unread = nil
	// Clearing goes through a plain idle report: idle→idle leaves
	// herdr's seen flag untouched, so a dot herdr is showing can
	// only be cleared by focusing the tab — but the row's status
	// text stops claiming unread immediately.
	if a.agentSidebar.effectiveState() != AgentWorking {
		a.reportAgentThreadState()
	}
}

// markAgentThreadUnread takes the mark's boundary timestamp: it carries a
// boundary rather than a count, so the boundary message is the one thing
// known to be unread until arrivals refine it.
func (a *App) markAgentThreadUnread(teamID, channelID, threadTS, boundaryTS string) {
	a.notePinnedUnread(teamID, channelID, threadTS, boundaryTS) // pinnedthreads_events_fork.go
	if !a.tracksThread(teamID, channelID, threadTS) || a.agentSidebar.unreadTotal() > 0 {
		return
	}
	a.agentSidebar.addUnread(boundaryTS)
	a.reportAgentThreadUnread()
}

// dropAgentThreadReply stops counting a reply that was deleted, in
// whichever workspace it was deleted.
func (a *App) dropAgentThreadReply(teamID, channelID, ts string) {
	if !a.trackedThreadIn(teamID, channelID) || !a.agentSidebar.dropUnread(ts) {
		return
	}
	if a.agentSidebar.unreadTotal() > 0 {
		a.reportAgentThreadUnread()
		return
	}
	if a.agentSidebar.effectiveState() != AgentWorking {
		a.reportAgentThreadState()
	}
}

// tracksThread reports whether an event for (teamID, channelID, threadTS)
// belongs to the thread currently tracked.
func (a *App) tracksThread(teamID, channelID, threadTS string) bool {
	return a.trackedThreadIn(teamID, channelID) && threadTS == a.agentSidebar.thread.threadTS
}

// trackedThreadIn reports whether an agent thread is tracked and lives in
// channelID of the workspace an event tagged teamID concerns.
func (a *App) trackedThreadIn(teamID, channelID string) bool {
	t := a.agentSidebar.thread
	return t.active && a.threadEventIsOurs(teamID) && channelID == t.channelID
}

// dropAgentThreadTurnState forgets the assistant's in-progress turn.
// ai_assistant_status is edge-triggered, so a connection that dropped
// mid-turn takes the turn-end event with it; without this the working
// latch would stay set forever and silently swallow every later unread
// publication. Deliberately publishes only when unread replies are
// waiting: with nothing to say, reporting idle would manufacture a
// working→idle edge and light the unseen indicator for a turn nobody
// knows the end of.
func (a *App) dropAgentThreadTurnState(teamID string) {
	a.dropPinnedTurnState(teamID) // pinnedthreads_events_fork.go
	t := a.agentSidebar.thread
	if !t.active || !a.agentSidebar.working {
		return
	}
	// Another workspace's connection blip says nothing about this
	// thread's assistant.
	if !a.threadEventIsOurs(teamID) {
		return
	}
	a.agentSidebar.working = false
	a.agentSidebar.statusText = ""
	if a.agentSidebar.effectiveState() != AgentIdle {
		// The derived signal still says working or blocked: republish so
		// the row stops showing the dead turn's status text, with no edge.
		a.reportAgentThreadState()
		return
	}
	if a.agentSidebar.unreadTotal() > 0 {
		a.reportAgentThreadUnread()
	}
}

// reportAgentThreadState republishes the tracked thread's current state
// without changing it, for when only the display fields moved (a channel
// name or mention that resolved late). Deliberately never a completion:
// a title refresh must not light the unseen indicator.
func (a *App) reportAgentThreadState() {
	if a.agentSidebar.report == nil || a.pinnedNeedsHerdr() { // pinnedthreads_events_fork.go
		return
	}
	t := a.agentSidebar.thread
	eff := a.agentSidebar.effectiveState()
	a.agentSidebar.report(agentSidebarID(t.agentName), agentSidebarDisplayName(t.agentName), t.title, eff, a.agentSidebar.statusFor(eff))
}

// reportAgentThreadUnread publishes the tracked thread's unread state as a
// synthetic completion. Deferred while the agent reads as working (a live
// WS turn or the derived signal) — the count rides the working→idle report
// instead, and that edge is itself the completion herdr needs. A blocked
// row republishes with the count instead: a synthetic completion would
// replace blocked with idle, and herdr treats the later blocked→idle edge
// as a completion on its own.
func (a *App) reportAgentThreadUnread() {
	if a.pinnedNeedsHerdr() { // pinnedthreads_events_fork.go
		return
	}
	switch a.agentSidebar.effectiveState() {
	case AgentWorking:
		return
	case AgentBlocked:
		a.reportAgentThreadState()
		return
	}
	if a.agentSidebar.reportUnread == nil {
		return
	}
	t := a.agentSidebar.thread
	a.agentSidebar.reportUnread(agentSidebarID(t.agentName), agentSidebarDisplayName(t.agentName), t.title, unreadStatusMessage(a.agentSidebar.unreadTotal()))
}

// unreadStatusMessage renders the sidebar row's status text for n unread
// replies: the pinned row's words ("3 new"), since the row's title names
// the thread they are in.
func unreadStatusMessage(n int) string { return pinned.NewCount(n) }

// firstBotMention returns the user ID and display name of the first <@U…>
// mention in text that resolves to a bot or app user.
func (a *App) firstBotMention(text string) (userID, name string, ok bool) {
	return firstBotMentionWith(a.agentSidebar.userInfo, text)
}

// botUser resolves userID to a bot or app user (botUserWith).
func (a *App) botUser(userID string) (string, string, bool) {
	return botUserWith(a.agentSidebar.userInfo, userID)
}

// flattenMrkdwn renders a message's mrkdwn to whitespace-collapsed
// plain text so no raw wire syntax reaches the sidebar, the tab bar, the
// judge or a link picker row.
func (a *App) flattenMrkdwn(mrkdwn string) string {
	return a.flattenWith(a.agentSidebar.userInfo, mrkdwn)
}

// flattenWith is flattenMrkdwn with userInfo as the user lookup behind
// slk's name map; with none (slk outside herdr installs none) a mention
// the name map does not know keeps its id.
func (a *App) flattenWith(userInfo UserInfoFunc, mrkdwn string) string {
	text := messages.FlattenMrkdwn(mrkdwn,
		func(id string) (string, bool) {
			if name, _ := a.userNames.Get(id); name != "" {
				return name, true
			}
			if userInfo == nil {
				return "", false
			}
			name, _, ok := userInfo(id)
			return name, ok && name != ""
		},
		func(id string) (string, bool) {
			name, ok := a.channelNames[id]
			return name, ok
		})
	return strings.Join(strings.Fields(text), " ")
}

// agentThreadTitle labels the sidebar entry with the thread's home
// conversation, # before a channel as slk's sidebar draws it, and a
// snippet of the flattened root message.
func (a *App) agentThreadTitle(channelID, flat string) string {
	channel := a.channelNames[channelID]
	if channel == "" {
		channel = channelID
	}
	if item, ok := a.sidebarItem(channelID); !ok || (item.Type != "dm" && item.Type != "group_dm" && item.Type != "app") {
		channel = "#" + channel
	}
	const maxSnippet = 48
	return channel + " " + truncate.StringWithTail(flat, maxSnippet, "…")
}

// agentSidebarID derives the sidebar's internal agent id from a bot display
// name. The "slack-" prefix keeps it from colliding with herdr's built-in
// agent kinds (a bare "claude" would fight herdr's own claude detection).
func agentSidebarID(displayName string) string {
	id := strings.ToLower(strings.Join(strings.Fields(displayName), "-"))
	return "slack-" + id
}

// agentSidebarDisplayName is the name the sidebar shows for a bot: its
// display name written as the Slack mention, "@Claude".
func agentSidebarDisplayName(displayName string) string {
	return "@" + displayName
}

// reduceAgentThread forwards ai_assistant_status transitions for the
// tracked agent thread to the sidebar, and re-asserts unread state when
// the herdr focus watcher reports the tab was unfocused. Statuses arrive
// workspace-wide, so everything not matching the tracked thread is
// swallowed here.
var reduceAgentThread reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case AssistantStatusMsg:
		a.notePinnedAssistantStatus(m) // pinnedthreads_events_fork.go
		if !a.tracksThread(m.TeamID, m.ChannelID, m.ThreadTS) || !a.isThreadAgent(m.BotUserID) {
			return nil, true
		}
		a.agentSidebar.working = m.Status != ""
		a.agentSidebar.statusText = m.Status
		// The working→idle report is itself the completion edge, so
		// unread state deferred during the run lands here. A turn end
		// while the derived signal still says working publishes working
		// instead, and the completion waits for the derived flip
		// (publishAgentThreadDerived).
		a.reportAgentThreadState()
		return nil, true

	case HerdrTabViewMsg:
		a.herdrTabViewed, a.herdrTabViewKnown = m.Viewed, true
		// Viewing the tab made herdr mark the entry seen even if the
		// thread stayed unread; leaving it is the moment to re-assert.
		if !m.Viewed && a.agentSidebar.thread.active && a.agentSidebar.unreadTotal() > 0 {
			a.reportAgentThreadUnread()
		}
		// Focusing the tab puts the pane back on screen. Marks staged while
		// it was unviewed were held by flushPendingMarks' viewedness gate,
		// so the refocus is the read event: schedule the same debounced
		// flush an arrival gets. The gate holds them again if the user
		// flicks away inside the debounce window. They were staged
		// unseen, as the marks the focus catch-up finds were: one whose
		// pane is not drawn now (a thread fetched behind the
		// conversation while the tab was away) is dropped, as there.
		if m.Viewed {
			a.dropMarksForHiddenPanes()
			return a.scheduleMarkFlush(), true
		}
		return nil, true

	case HerdrConnectedMsg:
		a.republishPinnedHerdr() // pinnedthreads_events_fork.go
		// A plain state report, never a completion: restoring the row
		// after a reconnect must not light the unseen indicator.
		if a.agentSidebar.thread.active {
			a.reportAgentThreadState()
		}
		return nil, true
	}
	return nil, false
}
