package ui

import (
	"regexp"
	"slices"

	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui/messages"
)

// todoStampRe matches the trailing "_todos as of 19:04 UTC_" stamp some of
// Claude's Slack todo posts carry. The message's text field flattens
// newlines to spaces, so the stamp is anchored to the end of the text, not
// a line.
var todoStampRe = regexp.MustCompile(`_todos as of \d{1,2}:\d{2} UTC_\s*$`)

// todoPendingRe matches a pending or in-progress todo item: ✱/✳/○/◐/☐
// starting an item, so a mark named in prose ("a ✓/○ status") is no item.
// Not every todo post carries the stamp, so the marker is a first-class
// signal, not a fallback. Done marks (✓/✔) alone never make a todo post:
// a list with every item done is a finished report, and Claude writes its
// done reports as ✓ checklists.
var todoPendingRe = regexp.MustCompile(`(?:^|\s)[✱✳○◐☐] `)

func isAgentTodoText(text string) bool {
	return todoStampRe.MatchString(text) || todoPendingRe.MatchString(text)
}

// sentUsingFooterRe matches the footer Slack's Claude connector puts at the
// end of a message it posts under a person's account, which is how the
// user's Claude Code posts: "*Sent using* <@U0AJCK9LRLW>" in the raw text,
// the mention naming the Claude app's user in that workspace, sometimes
// followed by ", with interactive elements". Any app's mention matches,
// so a post sent using ChatGPT counts too.
var sentUsingFooterRe = regexp.MustCompile(`\*Sent using\* <@[UW][A-Z0-9]+(?:\|[^>]*)?>(?:, with interactive elements)?\s*$`)

func endsWithSentUsingFooter(text string) bool {
	return sentUsingFooterRe.MatchString(text)
}

// messageAuthor is who wrote a message, as the judge is told it: a human's
// message that ends with the Sent using footer is the user's Claude Code,
// an agent session relaying into the thread, whoever's account it posts
// under.
func messageAuthor(human bool, text string) tablabel.Author {
	switch {
	case !human:
		return tablabel.AuthorAgent
	case endsWithSentUsingFooter(text):
		return tablabel.AuthorUsersClaudeCode
	}
	return tablabel.AuthorUser
}

// reactionsBy is the emoji any user that by matches reacted to the message
// with.
func reactionsBy(reactions []messages.ReactionItem, by func(userID string) bool) []string {
	var emoji []string
	for _, r := range reactions {
		if slices.ContainsFunc(r.UserIDs, by) {
			emoji = append(emoji, r.Emoji)
		}
	}
	return emoji
}

// isThreadAgent reports whether userID is the tracked thread's agent
// (agentSide.isAgent).
func (a *App) isThreadAgent(userID string) bool {
	return a.trackedAgentSide().isAgent(userID)
}

// agentLastMsg is what the derived working state knows about the tracked
// thread's newest message. Zero value means no message is known, which
// reads as idle. human is provisional when the author isn't in the user
// cache yet; noteAgentThreadUserResolved corrects it when the resolver
// lands.
type agentLastMsg struct {
	ts       string
	authorID string
	human    bool
	todo     bool
	// agentEmoji is the emoji the agent has on the message.
	agentEmoji []string
	// text is the raw mrkdwn body, kept for the model working judge
	// (agentworking_llm.go), which reads the ambiguous shapes.
	text string
}

// acked reports whether the agent has any reaction on the message. The
// emoji itself is deliberately ignored: the agent acks with whatever fits
// (👍, 🚀, …), so only the reactor identifies an ack.
func (l agentLastMsg) acked() bool {
	return len(l.agentEmoji) > 0
}

func (l agentLastMsg) author() tablabel.Author {
	return messageAuthor(l.human, l.text)
}

// agentWorkingEmoji is the reaction the agent puts on a message while it
// works on it (👀), as Slack names it.
const agentWorkingEmoji = "eyes"

// decidedWorking reports whether content alone reads l as working, so the
// judge is never asked about it: a user's message the agent hasn't reacted
// to means the agent owes a response, and any message the agent has 👀 on
// means it is working on that message, whatever else it reacted with
// (Justin, 2026-09-30: "an 👀 reaction means claude tag is working"). A
// post from the user's Claude Code is no user's message: it goes to the
// judge like an agent's reply, reacted to or not.
func (l agentLastMsg) decidedWorking() bool {
	return l.author() == tablabel.AuthorUser && !l.acked() || slices.Contains(l.agentEmoji, agentWorkingEmoji)
}

// derivedState and effectiveState are the tracked thread's
// (agentTrack's), read with the judge slk has installed.
func (g *agentSidebar) derivedState() AgentState {
	return g.agentTrack.derivedState(g.requestVerdict != nil)
}

func (g *agentSidebar) effectiveState() AgentState {
	return g.agentTrack.effectiveState(g.requestVerdict != nil)
}

// agentAuthorIsHuman classifies an author of the tracked thread
// (agentSide.authorIsHuman).
func (a *App) agentAuthorIsHuman(authorID string) bool {
	return a.trackedAgentSide().authorIsHuman(authorID)
}

// noteAgentThreadActivity tracks the tracked thread's newest message for
// the derived working state. Like noteAgentThreadReply it runs ahead of
// the new-message reducer's filtering to see background workspaces, but
// unlike it, it wants every author and edit echoes too: who spoke last,
// and what they said, is exactly the derived state.
func (a *App) noteAgentThreadActivity(teamID, channelID string, msg messages.MessageItem) {
	a.notePinnedMessage(teamID, channelID, msg) // pinnedthreads_events_fork.go
	t := a.agentSidebar.thread
	if !a.trackedThreadIn(teamID, channelID) {
		return
	}
	if msg.ThreadTS != t.threadTS && msg.TS != t.threadTS {
		return
	}
	prev := a.agentSidebar.effectiveState()
	inFlight, ok := a.agentSidebar.noteActivity(a.trackedAgentSide(), msg, a.agentSidebar.requestVerdict != nil)
	if !ok {
		return
	}
	a.maybeJudgeAgentWorking(inFlight)
	a.publishAgentThreadDerived(prev)
}

// agentLastMsgFrom is msg as the tracked thread's newest message.
func (a *App) agentLastMsgFrom(msg messages.MessageItem) agentLastMsg {
	return a.trackedAgentSide().lastMsgFrom(msg)
}

// noteAgentThreadReaction applies a reaction change to the derived state:
// the agent reacting to the newest message — any emoji — is its ack, and
// a 👀 among its emoji reads working (decidedWorking).
func (a *App) noteAgentThreadReaction(teamID, channelID, ts, userID, emoji string, removed bool) {
	a.notePinnedReaction(teamID, channelID, ts, userID, emoji, removed) // pinnedthreads_events_fork.go
	if !a.trackedThreadIn(teamID, channelID) || ts != a.agentSidebar.lastMsg.ts || !a.isThreadAgent(userID) {
		return
	}
	prev := a.agentSidebar.effectiveState()
	a.agentSidebar.noteReaction(emoji, removed)
	a.maybeJudgeAgentWorking(AgentWorking)
	a.publishAgentThreadDerived(prev)
}

// noteAgentThreadUserResolved corrects a provisional human classification:
// a bot_message author is a bare bot_id the user cache can't answer for
// until bots.info lands, and until then the reply reads as a human's.
func (a *App) noteAgentThreadUserResolved(teamID, userID string, isBot bool) {
	a.notePinnedUserResolved(teamID, userID, isBot) // pinnedthreads_events_fork.go
	t := a.agentSidebar.thread
	last := &a.agentSidebar.lastMsg
	if !t.active || !a.threadEventIsOurs(teamID) || !isBot ||
		userID != last.authorID || !last.human {
		return
	}
	prev := a.agentSidebar.effectiveState()
	last.human = false
	a.maybeJudgeAgentWorking(AgentWorking)
	a.publishAgentThreadDerived(prev)
}

// noteAgentThreadDeleted forgets the newest message when it is retracted.
// The message before it is kept only as judge context (earlierMsgs), so the
// state reads idle until the next reply or panel snapshot re-establishes it.
// A retracted earlier message leaves the judge's context, and a retracted
// post of the user's Claude Code is forgotten too, newest message or not;
// the next panel snapshot finds an earlier post of it, if any.
func (a *App) noteAgentThreadDeleted(teamID, channelID, ts string) {
	a.notePinnedDeleted(teamID, channelID, ts) // pinnedthreads_events_fork.go
	if !a.trackedThreadIn(teamID, channelID) {
		return
	}
	prev := a.agentSidebar.effectiveState()
	if !a.agentSidebar.noteDeleted(ts) {
		return
	}
	a.publishAgentThreadDerived(prev)
}

// snapshotAgentThreadLast re-derives the last-message state from the
// thread panel's authoritative content — the fetch path carries reactions,
// so an ack that happened while slk wasn't running is seen here.
//
// nil replies is the root painted alone before the replies load (a thread
// with no replies loads as an empty list): that paint has not read the
// thread, and the user's root on top would read working, so a finished
// reply arriving with the load would publish a false completion.
func (a *App) snapshotAgentThreadLast(parent messages.MessageItem, replies []messages.MessageItem, channelID, threadTS string) {
	if replies == nil || !a.tracksThread("", channelID, threadTS) {
		return
	}
	prev := a.agentSidebar.effectiveState()
	// A snapshot is a re-read, not news: a request it fires holds what the
	// thread read before, so opening (or restarting onto) a thread whose
	// agent finished long ago can't read working and then complete.
	held := a.agentSidebar.derivedState()
	a.agentSidebar.snapshot(a.trackedAgentSide(), append([]messages.MessageItem{parent}, replies...))
	a.maybeJudgeAgentWorking(held)
	a.publishAgentThreadDerived(prev)
}

// publishAgentThreadDerived reports the tracked thread's state when a
// derived-state change moved the effective state; a same-state update
// publishes nothing, so echoes and reloads can't spam herdr. The
// working→idle report here is a real completion edge, and unread state
// deferred during the run rides it.
func (a *App) publishAgentThreadDerived(prev AgentState) {
	if a.agentSidebar.effectiveState() == prev {
		return
	}
	a.reportAgentThreadState()
}
