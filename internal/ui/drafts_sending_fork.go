package ui

import (
	"fmt"
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// Between Enter and Slack's answer, Slack's draft of the conversation
// still holds the text being sent: the post is what marks it sent. A
// list of the drafts that lands in between shows that draft, and
// reduceDraftsLoaded, which puts a draft back in a box that holds
// nothing newer, would put the sent text back in the box, to be sent a
// second time. draftSends is the conversations a message is on its way
// from; a list never restores into one of them, nor does a list asked
// for before Slack said the message was taken.
//
// Both are done with draftSync's own rule that a change slk made since a
// list was issued wins over the list (touched): a conversation with a
// send on its way is touched as each list lands, and once more when
// Slack takes the message.
//
// Neither mark is made in a conversation slk keeps its hands off
// (draftSync.handsOff: Slack has a draft there slk may not write over).
// A send from there goes out without a draft, so no list holds its
// text, and the mark would keep the list from lifting hands off: slk
// would save nothing he types there until the next list.

// A send whose answer never comes keeps lists out of its conversation's
// box until slk restarts. No time limit ends that: a limit would let a
// slow send's text back into the box, and the cost of none is that
// another device's draft for that one conversation waits for a restart.

type draftSends struct {
	onTheirWay []draftSend
	// echoes and failed are for a send Slack took and answered with an
	// error (sends_landed_fork.go).
	echoes map[core.DraftKey][]messages.MessageItem
	failed []failedSend
	owed   []tea.Msg
	// gone is the drafts a list landing in this update no longer shows,
	// and goneDrafts counts the ones kept so far, for their ids
	// (drafts_sentelsewhere_fork.go).
	gone       []failedSend
	goneDrafts int
	// slackClock is Slack's time as far as slk can tell, which says
	// whether a message is newer than a send (slack_clock_fork.go).
	slackClock slackClock
}

// draftSend is one message on its way: the box it left, the id of its
// placeholder, which its answer carries (LocalTS), its text as it goes
// to Slack, and whether the page sent it. The page keeps the text of
// its own send and puts it back itself. back is what goes back in the
// box if Slack refuses the send: its text, less the text of an earlier
// failed send that stood in it and that Slack turned out to have
// (takeOutPutBack). carries is those earlier failed sends, by their
// placeholders' ids: the ones whose text, put back in the box, he
// pressed Enter on. since is the ts its echo must be newer than, ""
// when slk cannot say (no message is its echo then), and notIts the messages that read as it does and turned out to be
// another send's (sends_shown_fork.go).
type draftSend struct {
	key     core.DraftKey
	localTS string
	text    string
	page    bool
	back    string
	carries []string
	since   string
	notIts  []string
}

// draftSendBegan notes that a message is on its way from key's box. It
// runs just before the reducer that gives the send its placeholder, so
// the placeholder's id is the next one selfSend mints. A send noted
// under that id already never reached its reducer, and is forgotten.
func (a *App) draftSendBegan(key core.DraftKey, text string, page bool) {
	s := &a.draftSends
	localTS := fmt.Sprintf("local:%d", a.selfSend.localTSCounter+1)
	s.onTheirWay = slices.DeleteFunc(s.onTheirWay, func(send draftSend) bool { return send.localTS == localTS })
	send := draftSend{key: key, localTS: localTS, text: text, page: page, back: text, since: a.sendSince(key)}
	if !page {
		send.carries = s.putBackRidesIn(key, localTS)
	}
	s.onTheirWay = append(s.onTheirWay, send)
}

// sendOnItsWayFrom says whether a message is on its way from key's box.
// The draft tick saves nothing of that conversation until the send is
// answered.
//
// A save and a send are each their own command, and cmd/slk's draft
// engine takes the calls of a conversation in the order they reach its
// lock, whichever was made first. A save made after Enter that got
// there first became the conversation's draft, the send marked that
// draft sent with its message, and what he typed after Enter was in no
// draft, while slk believed Slack held it: gone at the next restart,
// and from the box at the next list of the drafts
// (drafts_gone_fork.go). With no save made, none can get there first.
//
// The save on quit (UnsyncedDrafts) is not held back: it is the last
// chance the text has. A send whose answer never comes holds the saves
// of its conversation until slk restarts, as it holds the engine's lock.
func (a *App) sendOnItsWayFrom(key core.DraftKey) bool {
	return slices.ContainsFunc(a.draftSends.onTheirWay, func(send draftSend) bool { return send.key == key })
}

// draftSendStep runs before each update (sendStep). It sees a send
// begin (the page's sends call draftSendBegan themselves, since they do
// not pass through Update as a message), a list of the drafts land, a
// send's answer, and his own message come in on the socket. It answers
// the message slk hears in msg's place, when that is another one
// (sends_landed_fork.go). A message made just now (one the socket
// brings as new, Slack's answer to a send) is also a reading of Slack's
// clock (slack_clock_fork.go).
func (a *App) draftSendStep(msg tea.Msg) (heardAs tea.Msg, replaced bool) {
	a.putBackStep()
	switch m := msg.(type) {
	case SendMessageMsg:
		a.draftSendBegan(core.DraftKey{TeamID: a.workspaceTypedIn(m.TeamID), ChannelID: m.ChannelID}, m.Text, false)
	case SendThreadReplyMsg:
		a.draftSendBegan(core.DraftKey{TeamID: a.workspaceTypedIn(m.TeamID), ChannelID: m.ChannelID, ThreadTS: m.ThreadTS}, m.Text, false)
	case draftsLoadedMsg:
		for _, send := range a.draftSends.onTheirWay {
			if send.key.TeamID == m.teamID && !a.drafts.handsOff[send.key] {
				a.drafts.touch(send.key)
			}
		}
		a.goneDraftsListed(m)
	case draftSavedMsg:
		a.goneDraftSavedAgain(m)
	case NewMessageMsg:
		if !m.Changed {
			a.draftSends.slackClock.heard(m.Message.TS, a.now())
		}
		return a.ownEchoStep(m)
	case MessageSentMsg:
		a.draftSends.slackClock.heard(m.Message.TS, a.now())
		a.draftSendTook(m.LocalTS, m.Message)
	case MessageSendFailedMsg:
		if echo, landed := a.draftSendFailed(m.LocalTS); landed {
			return MessageSentMsg{ChannelID: m.ChannelID, LocalTS: m.LocalTS, Message: echo}, true
		}
	case ThreadReplySentMsg:
		a.draftSends.slackClock.heard(m.Message.TS, a.now())
		a.draftSendTook(m.LocalTS, m.Message)
	case ThreadReplySendFailedMsg:
		if echo, landed := a.draftSendFailed(m.LocalTS); landed {
			return ThreadReplySentMsg{ChannelID: m.ChannelID, ThreadTS: m.ThreadTS, LocalTS: m.LocalTS, Message: echo, Broadcast: m.Broadcast}, true
		}
	}
	return nil, false
}

// draftSendAnswered ends the send an answer is to, and returns it: the
// one with its placeholder's id. An answer names its conversation and
// thread but not its workspace, and two workspaces can share a
// conversation (a channel of an Enterprise Grid), so the conversation
// does not say which send was answered; nor does it tell two sends from
// one conversation apart, which are answered in either order.
func (a *App) draftSendAnswered(localTS string) (draftSend, bool) {
	s := &a.draftSends
	i := slices.IndexFunc(s.onTheirWay, func(send draftSend) bool { return send.localTS == localTS })
	if i < 0 {
		return draftSend{}, false
	}
	send := s.onTheirWay[i]
	s.onTheirWay = slices.Delete(s.onTheirWay, i, i+1)
	return send, true
}

// draftSendTook is Slack's answer that it took a message, as took. Its
// draft is marked sent, so a list asked for before now is older than
// that.
func (a *App) draftSendTook(localTS string, took messages.MessageItem) {
	send, ok := a.draftSendAnswered(localTS)
	if !ok {
		return
	}
	a.draftSends.isTheMessageOf(send, took)
	if !a.drafts.handsOff[send.key] {
		a.drafts.touch(send.key)
	}
	a.draftSends.putBackRodeIn(localTS, false)
	a.ownEchoAnswered(send.key, took.TS)
}

// draftAtSlackUnknown stands in draftSync.synced, the text slk believes
// Slack's draft of a conversation holds, when slk does not know: a send
// from the conversation was answered with an error, and Slack either
// kept the draft or marked it sent. It is the text of no box. So until
// a save or a discard of the conversation is answered, the tick and the
// save on quit act on it whatever its box holds, a box emptied and left
// too (eachDraftSlot visits every conversation synced names), and no
// list of the drafts writes into the box or empties it.
//
// draftSync.unknown, upstream's mark for the same doubt, is not enough:
// it does not make the tick visit a conversation whose box is empty and
// not on screen, and that conversation's draft would stay at Slack.
const draftAtSlackUnknown = "\x00not known"

// putBackUnsent puts the text of a send Slack refused back in the box
// it was sent from, so the toast that says the send failed is not all
// that is left of it. Enter emptied that box; what he typed there since
// stays, on the lines under the text that came back. While he edits a
// message in that box the text goes to the draft the edit put aside.
//
// slk stopped following Slack's draft of the conversation at Enter, and
// Slack kept it, as it last was saved. So the conversation is marked as
// one whose draft at Slack slk does not know (draftAtSlackUnknown): no
// list of the drafts writes into its box, and the next tick saves what
// the box holds over Slack's draft, or discards that draft when he has
// emptied the box by then. No older draft comes back in its place.
//
// The text comes back as he would type it ("@name") in a box of the
// workspace he is in. In a box of another workspace it comes back as it
// went to Slack ("<@U…>"), since the names to write it with are that
// workspace's; the draft tick is told that form (draftWire), or it
// would not save the box until he is back in that workspace.
//
// It returns the text as it stands at the top of the box (put).
func (a *App) putBackUnsent(send draftSend) (put string) {
	key, text, wire, wireKnown := send.key, send.back, send.back, true
	here := key.TeamID == a.activeTeamID
	if here {
		text = a.composerFor(key.ThreadTS).MentionsForEdit(text)
	}
	put = text
	if since, _ := a.pageDraftText(key); draftText(since) != "" {
		text += "\n" + since
		e, ok := a.drafts.wire[key]
		wire, wireKnown = wire+"\n"+e.wire, ok && e.text == since
	}
	a.putPageDraft(key, text)
	a.drafts.synced[key] = draftAtSlackUnknown
	if !here && wireKnown {
		a.drafts.wire[key] = draftWireEntry{text: text, wire: wire}
	}
	return put
}
