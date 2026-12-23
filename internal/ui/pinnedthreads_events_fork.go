package ui

import (
	"slices"
	"time"

	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui/messages"
)

// The events that feed pinned threads (docs/fork.md, "Pinned threads"):
// each is the tracked agent thread's, and its hook calls the pinned
// thread's first. A pinned thread takes them whether or not it is the
// tracked thread, and whether or not slk runs in herdr.

// pinnedReplyOf is r as the unread count reads it: the user's own reply
// does not count, a post of the user's Claude Code does, and a reply
// that mentions the user carries the mention.
func (a *App) pinnedReplyOf(r messages.MessageItem) pinnedReply {
	own := r.UserID == a.currentUserID || a.selfSend.IsSelfSent(r.TS)
	session := messageAuthor(true, r.Text) == tablabel.AuthorUsersClaudeCode
	out := pinnedReply{ts: r.TS, counts: !own || session}
	if out.counts && !own && slices.Contains(mrkdwn.MentionedUserIDs(r.Text), a.currentUserID) {
		out.mention = &pinned.Mention{
			Name: a.pinnedUserName(r.UserID),
			Text: a.flattenWith(a.pinnedUserInfo, stripMention(r.Text, a.currentUserID)),
			At:   pinnedTSTime(r.TS),
		}
	}
	return out
}

// pinnedUserName is a user's name as slk's name map, or else the
// pinned threads' user lookup, knows it.
func (a *App) pinnedUserName(userID string) string {
	if name, _ := a.userNames.Get(userID); name != "" {
		return name
	}
	if name, _, ok := a.pinnedUserInfo(userID); ok && name != "" {
		return name
	}
	return userID
}

// notePinnedMessage takes a new message, or an edit, in a pinned thread:
// its unread count and mention, its agent's state, and whether it
// brings a parked thread back (pinned.Returns). An agent's post that
// goes to the judge brings it back when its verdict lands.
func (a *App) notePinnedMessage(teamID, channelID string, msg messages.MessageItem) {
	threadTS := msg.ThreadTS
	if threadTS == "" {
		threadTS = msg.TS
	}
	e := a.pinnedEntryFor(teamID, channelID, threadTS)
	if e == nil || msg.Ephemeral {
		return
	}
	now := a.now()
	before := a.pinnedThreadOf(e)
	if msg.TS == e.rootTS || msg.TS == threadTS {
		if msg.IsEdited || e.title == "" {
			e.title = a.flattenWith(a.pinnedUserInfo, msg.Text)
		}
	} else if i, found := slices.BinarySearchFunc(e.replies, msg.TS, func(r pinnedReply, ts string) int {
		return compareTS(r.ts, ts)
	}); found {
		e.replies[i] = a.pinnedReplyOf(msg)
	} else if !msg.IsEdited {
		e.replies = slices.Insert(e.replies, i, a.pinnedReplyOf(msg))
	}
	if e.bot == "" {
		// A pinned thread finds its agent as an :agent mark does: the
		// first bot mentioned in, or writing, any of its messages.
		e.bot, e.agentName, _ = threadBotWith(a.pinnedUserInfo, msg, nil)
	}
	awaits := false
	if e.bot != "" {
		judge := a.agentSidebar.requestVerdict != nil
		prev := e.track.effectiveState(judge)
		if inFlight, ok := e.track.noteActivity(a.pinnedSide(e), msg, judge); ok {
			a.judgePinned(e, inFlight)
		}
		a.notePinnedWorking(e, prev)
		last := e.track.lastMsg
		awaits = last.ts == msg.TS && a.pinnedAwaitsVerdict(e)
		if awaits && !before.Facts.VerdictPending {
			e.groupBefore = pinned.GroupOf(before, now)
		}
	}
	if !msg.IsEdited && msg.TS != threadTS && !awaits {
		r := a.pinnedReplyOf(msg)
		event := pinned.Reply
		switch {
		case r.mention != nil:
			event = pinned.MentionArrived
		case !r.counts:
			event = pinned.OwnReply
		}
		a.pinnedReturns(e, event, now)
	}
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
}

// compareTS orders Slack timestamps, which compare as strings at fixed
// width.
func compareTS(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

// pinnedAwaitsVerdict says e's newest message, from the agent's side,
// waits for its verdict: the row reads "1 new" and stays in its group.
func (a *App) pinnedAwaitsVerdict(e *pinnedEntry) bool {
	last := e.track.lastMsg
	if last.ts == "" || last.author() == tablabel.AuthorUser {
		return false
	}
	j := e.track.workingJudge
	key := workingJudgeKey(last)
	return j.requestedKey == key && j.judgedKey != key
}

// pinnedReturns brings a parked thread back when event does (spec 3.4):
// a snoozed thread wakes, a settled one comes back to the list.
func (a *App) pinnedReturns(e *pinnedEntry, event pinned.Event, now time.Time) {
	wake, unsettle := pinned.Returns(a.pinnedThreadOf(e), event, a.pinnedOptions())
	if !wake && !unsettle {
		return
	}
	pin := e.pin
	if wake {
		pin.SnoozeUntil, pin.UntilWoken = time.Time{}, false
	}
	if unsettle {
		pin.SettledAt, pin.AutoSettled, pin.UnsettledAt = time.Time{}, false, now
	}
	a.changePinned(e, pin)
}

// notePinnedWorking keeps when e's agent started working.
func (a *App) notePinnedWorking(e *pinnedEntry, prev AgentState) {
	if e.track.effectiveState(a.agentSidebar.requestVerdict != nil) != AgentWorking {
		e.workingSince = time.Time{}
	} else if prev != AgentWorking || e.workingSince.IsZero() {
		e.workingSince = a.now()
	}
}

// judgePinned asks the judge about e's newest message, as the tracked
// thread's is asked (judgeTrack). A thread with no Slack thread is never
// asked about: the verdict's claim is kept by a Slack thread's key
// (pinnedthreads_noslack_fork.go).
func (a *App) judgePinned(e *pinnedEntry, inFlight AgentState) {
	if !e.pin.HasSlack() {
		return
	}
	k := e.pin.Key
	a.judgeTrack(&e.track, a.pinnedSide(e), k.Team, k.Channel, k.Thread, inFlight)
}

// notePinnedDeleted takes a retracted message of a pinned thread.
func (a *App) notePinnedDeleted(teamID, channelID, ts string) {
	if !a.pinnedActive() {
		return
	}
	for _, k := range a.pinnedKeys() {
		e := a.pinnedThreads.entries[k]
		if k.Channel != channelID || a.pinnedEntryFor(teamID, channelID, k.Thread) != e {
			continue
		}
		i, found := slices.BinarySearchFunc(e.replies, ts, func(r pinnedReply, ts string) int { return compareTS(r.ts, ts) })
		if !found {
			continue
		}
		e.replies = slices.Delete(e.replies, i, i+1)
		if e.bot != "" {
			prev := e.track.effectiveState(a.agentSidebar.requestVerdict != nil)
			e.track.noteDeleted(ts)
			a.notePinnedWorking(e, prev)
		}
		a.pinnedThreads.changed()
		a.publishPinnedHerdr()
		return
	}
}

// notePinnedRead marks a pinned thread read: by this slk on open, or by
// any device.
func (a *App) notePinnedRead(teamID, channelID, threadTS string) {
	e := a.pinnedEntryFor(teamID, channelID, threadTS)
	if e == nil {
		return
	}
	newest := e.rootTS
	for _, r := range e.replies {
		newest = max(newest, r.ts)
	}
	if newest <= e.readThrough {
		return
	}
	e.readThrough = newest
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
}

// notePinnedUnread marks a pinned thread unread from boundaryTS on.
func (a *App) notePinnedUnread(teamID, channelID, threadTS, boundaryTS string) {
	e := a.pinnedEntryFor(teamID, channelID, threadTS)
	if e == nil || boundaryTS == "" {
		return
	}
	through := e.rootTS
	for _, r := range e.replies {
		if r.ts < boundaryTS {
			through = r.ts
		}
	}
	if through == e.readThrough {
		return
	}
	e.readThrough = through
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
}

// notePinnedReaction takes the agent's reaction on a pinned thread's
// newest message: its ack, or 👀 for working.
func (a *App) notePinnedReaction(teamID, channelID, ts, userID, emoji string, removed bool) {
	if !a.pinnedActive() {
		return
	}
	for _, k := range a.pinnedKeys() {
		e := a.pinnedThreads.entries[k]
		if k.Channel != channelID || e.bot == "" || e.track.lastMsg.ts != ts ||
			a.pinnedEntryFor(teamID, channelID, k.Thread) != e || !a.pinnedSide(e).isAgent(userID) {
			continue
		}
		prev := e.track.effectiveState(a.agentSidebar.requestVerdict != nil)
		e.track.noteReaction(emoji, removed)
		a.judgePinned(e, AgentWorking)
		a.notePinnedWorking(e, prev)
		a.pinnedThreads.changed()
		a.publishPinnedHerdr()
	}
}

// notePinnedUserResolved corrects a pinned thread's newest message read
// as a person's whose author turned out to be a bot.
func (a *App) notePinnedUserResolved(teamID, userID string, isBot bool) {
	if !a.pinnedActive() || !isBot {
		return
	}
	for _, k := range a.pinnedKeys() {
		e := a.pinnedThreads.entries[k]
		last := &e.track.lastMsg
		if e.bot == "" || last.authorID != userID || !last.human || a.pinnedEntryFor(teamID, k.Channel, k.Thread) != e {
			continue
		}
		prev := e.track.effectiveState(a.agentSidebar.requestVerdict != nil)
		last.human = false
		a.judgePinned(e, AgentWorking)
		a.notePinnedWorking(e, prev)
		a.pinnedThreads.changed()
		a.publishPinnedHerdr()
	}
}

// dropPinnedTurnState forgets the assistant's turn in every pinned
// thread of a workspace whose connection changed: the turn's end event
// may be gone with the connection (dropAgentThreadTurnState).
func (a *App) dropPinnedTurnState(teamID string) {
	if teamID == "" {
		teamID = a.activeTeamID
	}
	if !a.pinnedActive() || teamID != a.pinnedThreads.team {
		return
	}
	moved := false
	for _, e := range a.pinnedThreads.entries {
		if !e.track.working {
			continue
		}
		prev := e.track.effectiveState(a.agentSidebar.requestVerdict != nil)
		e.track.working, e.track.statusText = false, ""
		a.notePinnedWorking(e, prev)
		moved = true
	}
	if moved {
		a.pinnedThreads.changed()
		a.publishPinnedHerdr()
	}
}

// notePinnedAssistantStatus takes an assistant's turn in a pinned
// thread: it is working while the turn runs.
func (a *App) notePinnedAssistantStatus(m AssistantStatusMsg) {
	e := a.pinnedEntryFor(m.TeamID, m.ChannelID, m.ThreadTS)
	if e == nil || e.bot == "" || !a.pinnedSide(e).isAgent(m.BotUserID) {
		return
	}
	prev := e.track.effectiveState(a.agentSidebar.requestVerdict != nil)
	e.track.working, e.track.statusText = m.Status != "", m.Status
	a.notePinnedWorking(e, prev)
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
}

// notePinnedVerdict lands a verdict on each pinned thread whose newest
// message it answers, writes it to the pin so a restart asks nothing it
// already asked, and brings a parked thread back when the post asks the
// user. It runs before the tracked thread takes the same verdict.
func (a *App) notePinnedVerdict(m AgentWorkingVerdictMsg) {
	a.pinnedThreads.failedAsk = verdictAsk{}
	if m.Failed {
		a.pinnedThreads.failedAsk = verdictAsk{m.TeamID, m.ChannelID, m.ThreadTS, m.Key}
	}
	e := a.pinnedEntryFor(m.TeamID, m.ChannelID, m.ThreadTS)
	if e == nil || e.bot == "" || m.Key != workingJudgeKey(e.track.lastMsg) {
		return
	}
	now := a.now()
	judge := a.agentSidebar.requestVerdict != nil
	wasPending := a.pinnedAwaitsVerdict(e)
	prev := e.track.effectiveState(judge)
	if e.track.landVerdict(m) {
		a.judgePinned(e, e.track.workingJudge.inFlightState)
	}
	a.notePinnedWorking(e, prev)
	if m.Failed {
		a.pinnedThreads.changed()
		a.publishPinnedHerdr()
		return
	}
	e.verdictAt = now
	pin := e.pin
	pin.VerdictKey, pin.VerdictState = m.Key, pinned.AgentState(m.State)
	a.changePinned(e, pin)
	if wasPending {
		event := pinned.Reply
		if m.State == AgentBlocked {
			event = pinned.AgentAsked
		}
		a.pinnedReturns(e, event, now)
	}
	a.publishPinnedHerdr()
}

// notePinnedOpen takes slk's thread panel showing a thread: a pinned
// one keeps its row's slot while it is open, no longer reads "Woke",
// and its replies, when the panel has them, are a read of the thread.
func (a *App) notePinnedOpen(parent messages.MessageItem, replies []messages.MessageItem, channelID, threadTS string) {
	e := a.pinnedEntryFor("", channelID, threadTS)
	if e == nil {
		return
	}
	now := a.now()
	k := e.pin.Key
	if p := &a.pinnedThreads; p.held == nil || p.held.Key != k {
		a.holdPinned(k, now)
	}
	if replies != nil {
		var rs []messages.MessageItem
		for _, r := range replies {
			if r.TS != parent.TS && !r.Ephemeral {
				rs = append(rs, r)
			}
		}
		a.seedPinnedMessages(e, parent, rs)
		e.checked = true
		a.endPinnedHold(now, false)
	}
	if !e.pin.WokeAt.IsZero() {
		pin := e.pin
		pin.WokeAt = time.Time{}
		a.changePinned(e, pin)
	}
	e.sessionDoneAt = time.Time{} // he sees what its session's turn left
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
}

// holdPinned keeps k's slot, read from the sidebar as it is drawn now.
func (a *App) holdPinned(k pinned.Key, now time.Time) {
	p := &a.pinnedThreads
	_, list := a.pinnedThreadList()
	p.viewOpen = k
	p.held = nil
	p.held = pinned.HoldAt(a.pinnedOrder(list, now), k)
}

// pinnedHerdrReport is what slk last reported to herdr for a pinned
// thread that needs the user.
type pinnedHerdrReport struct {
	sent              bool
	name, title, text string
}

// pinnedNeedsHerdr reports the most urgent pinned thread to herdr while
// one needs the user (pinned.HerdrEntry), and answers true: the tracked
// agent thread's own report then waits. With none it answers false and
// the tracked thread reports as it always has.
func (a *App) pinnedNeedsHerdr() bool {
	if a.agentSidebar.report == nil || !a.pinnedActive() {
		return false
	}
	now := a.now()
	_, byKey, _ := a.pinnedView(now)
	list := make([]pinned.Thread, 0, len(byKey))
	for _, t := range byKey {
		list = append(list, t)
	}
	state, text, ok := pinned.HerdrEntry(list, now, a.pinnedOptions())
	if !ok {
		return false
	}
	// The row keeps the tracked thread's agent and title when there is
	// one; else it names the pinned thread's.
	r := pinnedHerdrReport{sent: true, text: text, name: "slk"}
	if g := a.agentSidebar.thread; g.active {
		r.name, r.title = g.agentName, g.title
	} else {
		for _, k := range a.pinnedKeys() {
			if t := byKey[k]; pinnedHerdrText(t, now, a.pinnedOptions()) == text {
				r.title = a.agentThreadTitle(t.Channel, t.Facts.Title)
				if t.Facts.AgentName != "" {
					r.name = t.Facts.AgentName
				}
				break
			}
		}
	}
	if r != a.pinnedThreads.herdrSent {
		a.pinnedThreads.herdrSent = r
		a.agentSidebar.report(agentSidebarID(r.name), agentSidebarDisplayName(r.name), r.title, AgentState(state), text)
	}
	return true
}

// pinnedHerdrText is the text herdr would show for t alone.
func pinnedHerdrText(t pinned.Thread, now time.Time, o pinned.Options) string {
	_, text, _ := pinned.HerdrEntry([]pinned.Thread{t}, now, o)
	return text
}

// publishPinnedHerdr follows a change to the pinned threads onto herdr:
// the most urgent one while one needs the user, and once none does, the
// tracked agent thread's state as before, or idle with none tracked.
func (a *App) publishPinnedHerdr() {
	p := &a.pinnedThreads
	if a.pinnedNeedsHerdr() || !p.herdrSent.sent {
		return
	}
	last := p.herdrSent
	p.herdrSent = pinnedHerdrReport{}
	if a.agentSidebar.thread.active {
		a.reportAgentThreadState()
		return
	}
	a.agentSidebar.report(agentSidebarID(last.name), agentSidebarDisplayName(last.name), last.title, AgentIdle, "")
}

// republishPinnedHerdr reports the pinned threads to herdr again after
// herdr reconnected: what it was sent before is gone.
func (a *App) republishPinnedHerdr() {
	a.pinnedThreads.herdrSent = pinnedHerdrReport{}
	a.pinnedNeedsHerdr()
}
