package ui

import (
	"slices"
	"strings"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui/messages"
)

// agentTrack is what slk follows of one agent thread to say whether its
// agent works, waits on the user or is idle, and how many of its replies
// are unread. The tracked agent thread has one (agentSidebar embeds it),
// and so does each pinned thread (pinnedthreads_fork.go), so both read
// a thread by the same rules (agentworking.go, agentworking_llm.go).
type agentTrack struct {
	// working mirrors the assistant's turn state from the last
	// AssistantStatusMsg for the thread. It is one leg of
	// effectiveState (the other is the content-derived signal from
	// lastMsg — see agentworking.go); while the effective state is
	// working, unread changes ride the next idle report instead of
	// publishing a completion that would stomp the live working state.
	working bool
	// statusText is the working state's transient message ("is
	// thinking…"), kept so a display refresh can republish the row
	// without blanking it.
	statusText string
	// lastMsg backs the derived working signal: the thread's newest
	// message, maintained by the noteAgentThread* hooks and the panel
	// snapshot (agentworking.go).
	lastMsg agentLastMsg
	// earlierMsgs is the judge's context: the last maxJudgeEarlierMsgs
	// messages before lastMsg, oldest first (agentworking_llm.go).
	earlierMsgs []agentLastMsg
	// usersClaudeCodePost is the most recent post of the user's Claude
	// Code in the thread, zero when it has not posted; its ts lets a
	// deletion or an edit of that post forget it (agentworking.go).
	usersClaudeCodePost agentLastMsg
	// workingJudge drives the model working verdict for the
	// last-message shapes the derived signal can't decide; see
	// agentworking_llm.go.
	workingJudge workingJudgeState
	// unread holds the timestamps of the thread's unread replies per
	// Slack's read state: added on arrival, dropped when the reply is
	// deleted, emptied when any device marks the thread read.
	// Timestamps rather than a bare count so a deletion can remove
	// exactly what it retracts; empty means read.
	unread map[string]struct{}
}

// agentSide is who speaks for the agent in a thread: its bot, and the
// user lookup that says which other authors are bots too. The tracked
// thread's comes from agentSidebar (trackedAgentSide), a pinned
// thread's from the pinned threads' service.
type agentSide struct {
	bot      string
	userInfo UserInfoFunc
}

// trackedAgentSide is the tracked agent thread's agent.
func (a *App) trackedAgentSide() agentSide {
	return agentSide{bot: a.agentSidebar.thread.botUserID, userInfo: a.agentSidebar.userInfo}
}

// isAgent reports whether userID is the thread's agent. A thread rooted
// by the agent's bot_message tracks it by its bot_id (B…), but its
// reactions and assistant statuses carry its bot user's id, and slk
// keeps no map between the two: there any bot user counts, as any bot
// author already counts as the agent's side (authorIsHuman).
func (s agentSide) isAgent(userID string) bool {
	if core.AuthorBotID(userID) == s.bot {
		return true
	}
	if !strings.HasPrefix(s.bot, "B") || s.userInfo == nil {
		return false
	}
	_, isBot, ok := s.userInfo(userID)
	return ok && isBot
}

// authorIsHuman classifies a message author for the derived state: the
// thread's bot and anything the user cache marks as a bot (a
// bot_message's bot_id author included, once bots.info resolves it) are
// the agent's side; everything else — any human, not just the current
// user — counts as someone the agent owes a reply.
func (s agentSide) authorIsHuman(authorID string) bool {
	// No author at all reads as the agent's side: a human classification
	// would latch "working" with no reply ever able to clear it.
	if authorID == "" || core.AuthorBotID(authorID) == s.bot {
		return false
	}
	if s.userInfo == nil {
		return true
	}
	_, isBot, ok := s.userInfo(authorID)
	return !ok || !isBot
}

// lastMsgFrom is msg as the thread's newest message.
func (s agentSide) lastMsgFrom(msg messages.MessageItem) agentLastMsg {
	return agentLastMsg{
		ts:         msg.TS,
		authorID:   msg.UserID,
		human:      s.authorIsHuman(msg.UserID),
		todo:       isAgentTodoText(msg.Text),
		text:       msg.Text,
		agentEmoji: reactionsBy(msg.Reactions, s.isAgent),
	}
}

// derivedState is the content-derived lifecycle state: working where
// content decides (decidedWorking). Every other message — an agent's reply
// or a post from the user's Claude Code, todo post or not, and a user's
// message the agent acked without 👀 — takes the model verdict when one
// has landed for exactly this state. While that verdict is in flight it
// reads what the request set (working for a new message, see
// maybeJudgeAgentWorking). With nothing asked, or once the request failed,
// a todo post from the agent's side reads working (a todo list means work
// goes on) and anything else reads idle.
//
// The todo rule yields to any verdict, idle included: a todo post can ask
// the user for a word ("○ Your merge word") or report finished work, and
// the judge reads which (Justin's decision of 2026-11-10).
//
// With no judge installed (judge false), a post from the user's Claude
// Code reads as the person's message it was read as before it went to the
// judge: working while the agent has not reacted to it.
func (t *agentTrack) derivedState(judge bool) AgentState {
	l := t.lastMsg
	if l.ts == "" {
		return AgentIdle
	}
	if l.decidedWorking() || !judge && l.author() == tablabel.AuthorUsersClaudeCode && !l.acked() {
		return AgentWorking
	}
	switch workingJudgeKey(l) {
	case t.workingJudge.judgedKey:
		return t.workingJudge.state
	case t.workingJudge.requestedKey:
		return t.workingJudge.inFlightState
	}
	if l.author() != tablabel.AuthorUser && l.todo {
		return AgentWorking
	}
	return AgentIdle
}

// effectiveState combines the assistant's live turn state
// (ai_assistant_status, covering the composing window) with the derived
// signal (covering the gaps between messages). Every gate and report that
// used to read the turn state alone reads this.
func (t *agentTrack) effectiveState(judge bool) AgentState {
	if t.working {
		return AgentWorking
	}
	return t.derivedState(judge)
}

// statusFor is the row's status text for state: the live turn's text
// while a turn is composing, otherwise the unread count when there is one.
func (t *agentTrack) statusFor(state AgentState) string {
	if state == AgentWorking {
		if t.working {
			return t.statusText
		}
		return ""
	}
	if n := t.unreadTotal(); n > 0 {
		return unreadStatusMessage(n)
	}
	return ""
}

// addUnread, dropUnread, and unreadTotal own the unread set. A reply
// that is deleted stops counting: without that the row keeps claiming
// replies that no longer exist, and a deletion in a workspace the user
// isn't in leaves nothing on screen to reconcile it against.
func (t *agentTrack) addUnread(ts string) {
	if ts == "" {
		return
	}
	if t.unread == nil {
		t.unread = map[string]struct{}{}
	}
	t.unread[ts] = struct{}{}
}

func (t *agentTrack) dropUnread(ts string) bool {
	if _, ok := t.unread[ts]; !ok {
		return false
	}
	delete(t.unread, ts)
	return true
}

func (t *agentTrack) unreadTotal() int { return len(t.unread) }

// noteActivity takes msg, a message of the thread (its root included),
// as noteAgentThreadActivity describes, and answers what the thread
// reads while a verdict it now asks for is in flight; ok is false when
// msg changes nothing the derived state reads.
func (t *agentTrack) noteActivity(side agentSide, msg messages.MessageItem, judge bool) (inFlight AgentState, ok bool) {
	last := &t.lastMsg
	inFlight = AgentWorking
	switch {
	case msg.IsEdited:
		// Only an edit of the newest message can change the derived
		// state — its todo-ness and its judged text: author and
		// reactions survive an edit. The text is part of the judge key,
		// so new text is a new question and gets re-asked, and whatever
		// answered the old text goes stale by its key. Until the new
		// answer lands the thread holds what it read before the edit,
		// so the edit publishes no edge of its own. An edit that leaves
		// the text alone (a link unfurl) keeps the key: the standing
		// verdict or the request in flight still answers it.
		t.noteUsersClaudeCodePostEdited(msg)
		t.noteEarlierMsgEdited(msg)
		if msg.TS != last.ts {
			return "", false
		}
		inFlight = t.derivedState(judge)
		last.todo = isAgentTodoText(msg.Text)
		last.text = msg.Text
		t.noteUsersClaudeCodePost(*last)
	case last.ts != "" && msg.TS <= last.ts:
		// Slack ts strings ("1787780670.859699") order lexically at
		// fixed width, so an echo or out-of-order arrival can't
		// replace a newer message.
		return "", false
	default:
		if last.ts != "" {
			earlier := append(t.earlierMsgs, *last)
			t.earlierMsgs = earlier[max(0, len(earlier)-maxJudgeEarlierMsgs):]
		}
		*last = side.lastMsgFrom(msg)
		t.noteUsersClaudeCodePost(*last)
	}
	return inFlight, true
}

// noteUsersClaudeCodePost keeps l's text as the most recent post of the
// user's Claude Code in the thread when that session wrote it: the judge
// reads it to tell whether a step an agent's message hands that session is
// held by one running in the thread.
func (t *agentTrack) noteUsersClaudeCodePost(l agentLastMsg) {
	if l.author() == tablabel.AuthorUsersClaudeCode {
		t.usersClaudeCodePost = l
	}
}

// noteUsersClaudeCodePostEdited keeps the tracked post of the user's Claude
// Code in step with an edit of it, newest message or not: an edit that keeps
// the footer is its new text, and one that drops it leaves no post tracked.
func (t *agentTrack) noteUsersClaudeCodePostEdited(msg messages.MessageItem) {
	post := &t.usersClaudeCodePost
	if msg.TS != post.ts {
		return
	}
	if !endsWithSentUsingFooter(msg.Text) {
		*post = agentLastMsg{}
		return
	}
	post.text = msg.Text
}

// noteEarlierMsgEdited keeps the judge's context in step with an edit of a
// message before the newest one: the judge reads its new text.
func (t *agentTrack) noteEarlierMsgEdited(msg messages.MessageItem) {
	for i := range t.earlierMsgs {
		if t.earlierMsgs[i].ts == msg.TS {
			t.earlierMsgs[i].text = msg.Text
		}
	}
}

// noteReaction applies the agent's reaction change on the newest message.
func (t *agentTrack) noteReaction(emoji string, removed bool) {
	last := &t.lastMsg
	last.agentEmoji = slices.DeleteFunc(last.agentEmoji, func(e string) bool { return e == emoji })
	if !removed {
		last.agentEmoji = append(last.agentEmoji, emoji)
	}
}

// noteDeleted forgets a retracted message: from the judge's context, as
// the post of the user's Claude Code, and as the newest message, which
// newest reports.
func (t *agentTrack) noteDeleted(ts string) (newest bool) {
	t.earlierMsgs = slices.DeleteFunc(t.earlierMsgs, func(m agentLastMsg) bool { return m.ts == ts })
	if ts == t.usersClaudeCodePost.ts {
		t.usersClaudeCodePost = agentLastMsg{}
	}
	if ts != t.lastMsg.ts {
		return false
	}
	t.lastMsg = agentLastMsg{}
	return true
}

// snapshot re-reads the thread's messages, its root first, from a read
// of the whole thread: the newest, the judge's context before it and the
// latest post of the user's Claude Code.
func (t *agentTrack) snapshot(side agentSide, thread []messages.MessageItem) {
	newest := len(thread) - 1
	var earlier []agentLastMsg
	for _, m := range thread[max(0, newest-maxJudgeEarlierMsgs):newest] {
		earlier = append(earlier, side.lastMsgFrom(m))
	}
	t.usersClaudeCodePost = agentLastMsg{}
	for _, m := range thread {
		t.noteUsersClaudeCodePost(side.lastMsgFrom(m))
	}
	t.lastMsg = side.lastMsgFrom(thread[newest])
	t.earlierMsgs = earlier
}

// landVerdict lands a verdict for the newest message on the judge's
// state. A first failure forgets the request so it can be asked once
// more (retry), holding what it held; a second falls back to the
// derived state and forgets the ask.
func (t *agentTrack) landVerdict(m AgentWorkingVerdictMsg) (retry bool) {
	j := &t.workingJudge
	switch {
	case m.Failed && j.retriedKey != m.Key:
		j.retriedKey, j.requestedKey = m.Key, ""
		return true
	case m.Failed:
		*j = workingJudgeState{}
	default:
		j.judgedKey, j.state = m.Key, m.State
	}
	return false
}

// firstBotMentionWith returns the user ID and display name of the first
// <@U…> mention in text that userInfo resolves to a bot or app user.
func firstBotMentionWith(userInfo UserInfoFunc, text string) (userID, name string, ok bool) {
	for _, id := range mrkdwn.MentionedUserIDs(text) {
		if id, name, ok := botUserWith(userInfo, id); ok {
			return id, name, true
		}
	}
	return "", "", false
}

// botUserWith resolves userID to a bot or app user, echoing the ID back so
// both detection paths (mention and root author) return the same shape. A
// bot message's author ID (core.BotAuthorID, "B…/username") comes back as
// its bare bot ID: one bot posting under several usernames is one agent.
func botUserWith(userInfo UserInfoFunc, userID string) (string, string, bool) {
	if userID == "" || userInfo == nil {
		return "", "", false
	}
	name, isBot, ok := userInfo(userID)
	if !ok || !isBot || name == "" {
		return "", "", false
	}
	return core.AuthorBotID(userID), name, true
}

// threadBotWith finds a thread's agent: the first bot mentioned in, or
// writing, the root and then each reply in order. Ephemerals are
// skipped: the thread panel holds them, but detection's reloads and a
// restart don't, so a bot found in one would change the thread's agent.
func threadBotWith(userInfo UserInfoFunc, parent messages.MessageItem, replies []messages.MessageItem) (userID, name string, ok bool) {
	for _, m := range append([]messages.MessageItem{parent}, replies...) {
		if m.Ephemeral {
			continue
		}
		if userID, name, ok = firstBotMentionWith(userInfo, m.Text); ok {
			return userID, name, true
		}
		if userID, name, ok = botUserWith(userInfo, m.UserID); ok {
			return userID, name, true
		}
	}
	return "", "", false
}
