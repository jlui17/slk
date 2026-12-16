// Model-judged working state: the deterministic derived signal
// (agentworking.go) can't read two last-message shapes — a plain non-todo
// agent reply ("let me check that") and a human message the agent only
// acked with a reaction other than 👀 — so those ask the tab-label model for
// a verdict: working, blocked on the user, or idle. The model reads the few
// messages before the newest one too: a reply can read finished alone while
// the one before it says another piece is still under way. A post from the
// user's Claude Code is judged like an agent's reply. An unacked message the
// user typed, and any message the agent has 👀 on, never consults it. An agent
// todo post does, and reads working only until its verdict lands or when
// the request fails (derivedState).
// While a verdict is in flight a new message reads working, never idle:
// herdr shows every working→idle edge as done, so the idle verdict has to
// be the only idle published for a judged message. With no judge
// installed, or once a request fails, the ambiguous states read idle,
// as they did before this existed; a post from the user's Claude Code
// with no judge installed reads as it did then too, as a person's message,
// working until the agent reacts to it.
package ui

import (
	"fmt"
	"hash/fnv"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui/messages"
)

// AgentWorkingJudgeFunc requests a model working/blocked/idle verdict for the
// tracked thread as of its newest message, which author wrote; earlier is
// the messages before it, oldest first, each as "<author>: text", and
// usersClaudeCodePost the most recent post of the user's Claude Code in the
// thread, "" when it has not posted (tablabel.Client.Judge). key identifies
// the exact state judged (message plus who owes what), so the eventual
// verdict can be dropped if the thread moved on. Fire-and-forget: the
// implementation always answers with an AgentWorkingVerdictMsg into the
// program loop, with Failed set when the request errored or timed out.
type AgentWorkingJudgeFunc func(teamID, channelID, threadTS, key, message string, earlier []string, author tablabel.Author, usersClaudeCodePost string)

// maxJudgeEarlierMsgs is how many messages before the newest one the judge
// reads. A step an agent still holds sits in the last few messages; further
// back mostly finds steps long finished.
const maxJudgeEarlierMsgs = 5

// AgentWorkingVerdictMsg carries a working judgment, or the failure to get
// one, back into the program loop. State means nothing when Failed is set.
type AgentWorkingVerdictMsg struct {
	TeamID    string
	ChannelID string
	ThreadTS  string
	Key       string
	State     AgentState
	Failed    bool
}

// workingJudgeState tracks the model verdict machinery: the key already
// sent (so echoes and panel reloads can't refire the same question), what
// the thread reads while that request is in flight, the key the standing
// verdict answers, and the key whose failed request was already asked once
// more. Zero value means nothing asked, nothing judged.
type workingJudgeState struct {
	requestedKey  string
	inFlightState AgentState
	judgedKey     string
	state         AgentState
	retriedKey    string
}

// workingJudgeKey names the judged question: the message, which side wrote
// it (agent, human, or the user's Claude Code), and a hash of its text. The
// side matters because a bots.info resolution can flip the same ts from
// human to agent, which changes the question being asked. The text matters
// because an edit changes it: a request that read the old text must not
// answer for the new one, while an edit that leaves the text alone (a link
// unfurl) asks nothing new. The key is logged, so it carries a hash and
// never the text. The hash is of the raw text, not the flattened form the
// judge reads: that form is the raw text plus name caches that fill in
// late, and a key that moved when a name resolved would drop a standing
// verdict. The earlier messages the
// judge also reads stay out of the key, so a panel reload that re-seeds
// them asks nothing new.
func workingJudgeKey(l agentLastMsg) string {
	side := "a"
	switch l.author() {
	case tablabel.AuthorUser:
		side = "h"
	case tablabel.AuthorUsersClaudeCode:
		side = "c"
	}
	h := fnv.New32a()
	h.Write([]byte(l.text))
	return fmt.Sprintf("%s|%s|%08x", l.ts, side, h.Sum32())
}

// SetAgentWorkingJudge installs the verdict generator. Unset (no herdr
// pane, no API key, feature unconfigured), the derived state is purely
// deterministic and the ambiguous shapes read idle.
func (a *App) SetAgentWorkingJudge(gen AgentWorkingJudgeFunc) {
	a.agentSidebar.requestVerdict = gen
}

// judgeMessage is the text the judge is asked about when l is the tracked
// thread's newest message, or "" when l never goes to the judge
// (judgeText) or no thread is tracked.
func (a *App) judgeMessage(l agentLastMsg) string {
	if !a.agentSidebar.thread.active {
		return ""
	}
	return a.judgeText(a.trackedAgentSide(), l)
}

// judgeText is the text the judge is asked about when l is a thread's
// newest message and side its agent, or "" when l never goes to the
// judge: none installed, a state content already decides
// (decidedWorking), or nothing to read.
func (a *App) judgeText(side agentSide, l agentLastMsg) string {
	if a.agentSidebar.requestVerdict == nil || l.ts == "" {
		return ""
	}
	if l.decidedWorking() {
		return ""
	}
	return a.flattenWith(side.userInfo, l.text)
}

// judgeEarlier is the messages before t's newest one as the judge reads
// them: flattened like judgeText, and marked with the author of each as
// the user cache knows it now. None go with a user's newest message:
// whether it asks the agent for anything is a question about that message.
func (a *App) judgeEarlier(t *agentTrack, side agentSide) []string {
	if t.lastMsg.author() == tablabel.AuthorUser {
		return nil
	}
	var earlier []string
	for _, m := range t.earlierMsgs {
		text := a.flattenWith(side.userInfo, m.text)
		if text == "" {
			continue
		}
		author := messageAuthor(side.authorIsHuman(m.authorID), m.text)
		earlier = append(earlier, string(author)+": "+text)
	}
	return earlier
}

// replyAwaitsVerdict reports whether msg, not yet noted as the thread's
// newest message, goes to the judge once it is and takes its state from
// the verdict. Such a reply reads working until the verdict lands and that
// verdict's report is its completion signal, so noteAgentThreadReply leaves
// the synthetic one out. A todo post is such a reply too: its idle verdict
// is its completion.
func (a *App) replyAwaitsVerdict(msg messages.MessageItem) bool {
	last := a.agentSidebar.lastMsg
	return (last.ts == "" || msg.TS > last.ts) && a.judgeMessage(a.agentLastMsgFrom(msg)) != ""
}

// maybeJudgeAgentWorking fires a verdict request when the newest message is
// one of the two ambiguous shapes and that exact state hasn't been asked
// about yet. Every lastMsg mutation calls it; the gates make it a no-op
// everywhere the deterministic signal already decides. inFlight is what the
// thread reads until the answer lands: working for a new message, and what
// the thread read before for an edit or a panel snapshot, which are not
// news in themselves and must not publish an edge of their own.
func (a *App) maybeJudgeAgentWorking(inFlight AgentState) {
	t := a.agentSidebar.thread
	if !t.active {
		return
	}
	a.judgeTrack(&a.agentSidebar.agentTrack, a.trackedAgentSide(), t.teamID, t.channelID, t.threadTS, inFlight)
}

// judgeTrack is maybeJudgeAgentWorking for any tracked thread: t, whose
// agent is side, in thread threadTS of channelID in teamID.
func (a *App) judgeTrack(t *agentTrack, side agentSide, teamID, channelID, threadTS string, inFlight AgentState) {
	l := t.lastMsg
	message := a.judgeText(side, l)
	if message == "" {
		return
	}
	key := workingJudgeKey(l)
	if key == t.workingJudge.requestedKey || key == t.workingJudge.judgedKey {
		return
	}
	t.workingJudge.requestedKey = key
	t.workingJudge.inFlightState = inFlight
	a.requestVerdictOnce(t, verdictAsk{teamID, channelID, threadTS, key}, func() {
		a.agentSidebar.requestVerdict(teamID, channelID, threadTS, key, message, a.judgeEarlier(t, side), l.author(), a.flattenWith(side.userInfo, t.usersClaudeCodePost.text))
	})
}

// verdictAsk names one question to the judge: a thread and the key of
// its newest message.
type verdictAsk struct{ team, channel, thread, key string }

// requestVerdictOnce sends ask for t unless another track of the same
// thread has its answer, which t takes, or asked it and waits: the
// tracked agent thread and a pinned thread can be one thread, and its
// one verdict lands on both (reduceAgentWorkingVerdict). A request
// that just failed is nobody's until one track asks it again.
func (a *App) requestVerdictOnce(t *agentTrack, ask verdictAsk, send func()) {
	p := &a.pinnedThreads
	for _, o := range a.tracksOfThread(ask.team, ask.channel, ask.thread) {
		j := o.workingJudge
		switch {
		case o == t:
		case j.judgedKey == ask.key:
			t.workingJudge.judgedKey, t.workingJudge.state = ask.key, j.state
			return
		case j.requestedKey == ask.key && p.failedAsk != ask:
			return
		}
	}
	if p.failedAsk == ask {
		p.failedAsk = verdictAsk{}
	}
	send()
}

// tracksOfThread is every track of one thread: the tracked agent
// thread's and a pinned thread's.
func (a *App) tracksOfThread(teamID, channelID, threadTS string) []*agentTrack {
	var out []*agentTrack
	if g := &a.agentSidebar; g.thread.active && g.thread.teamID == teamID && g.thread.channelID == channelID && g.thread.threadTS == threadTS {
		out = append(out, &g.agentTrack)
	}
	if e := a.pinnedEntryFor(teamID, channelID, threadTS); e != nil {
		out = append(out, &e.track)
	}
	return out
}

// reduceAgentWorkingVerdict lands a working judgment on the derived state,
// unless the thread — or its newest message — moved on while the request
// was in flight. A failed request (a timeout, an API error the SDK's
// retries did not clear, a reply the parser cannot read) is asked once
// more, holding what the request held, since herdr shows the idle it falls
// back to as done. A second failure falls back to idle and forgets the ask,
// so a later event for the same message asks again; a stale failure is
// dropped like a stale verdict, which leaves the newer request alone.
var reduceAgentWorkingVerdict reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	m, ok := msg.(AgentWorkingVerdictMsg)
	if !ok {
		return nil, false
	}
	a.notePinnedVerdict(m) // pinnedthreads_events_fork.go
	t := a.agentSidebar.thread
	if !t.active || m.TeamID != t.teamID || m.ChannelID != t.channelID ||
		m.ThreadTS != t.threadTS || m.Key != workingJudgeKey(a.agentSidebar.lastMsg) {
		return nil, true
	}
	prev := a.agentSidebar.effectiveState()
	if a.agentSidebar.landVerdict(m) {
		a.maybeJudgeAgentWorking(a.agentSidebar.workingJudge.inFlightState)
	}
	a.publishAgentThreadDerived(prev)
	return nil, true
}
