package ui

import (
	"fmt"
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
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

type draftSends struct{ onTheirWay []draftSend }

// draftSend is one message on its way: the box it left, and the id of
// its placeholder, which its answer carries (LocalTS).
type draftSend struct {
	key     core.DraftKey
	localTS string
}

// draftSendBegan notes that a message is on its way from key's box. It
// runs just before the reducer that gives the send its placeholder, so
// the placeholder's id is the next one selfSend mints. A send noted
// under that id already never reached its reducer, and is forgotten.
func (a *App) draftSendBegan(key core.DraftKey) {
	s := &a.draftSends
	localTS := fmt.Sprintf("local:%d", a.selfSend.localTSCounter+1)
	s.onTheirWay = slices.DeleteFunc(s.onTheirWay, func(send draftSend) bool { return send.localTS == localTS })
	s.onTheirWay = append(s.onTheirWay, draftSend{key, localTS})
}

// draftSendStep runs before each update (sendStep). It sees a send
// begin (the page's sends call draftSendBegan themselves, since they do
// not pass through Update as a message), a list of the drafts land, and
// a send's answer.
func (a *App) draftSendStep(msg tea.Msg) {
	switch m := msg.(type) {
	case SendMessageMsg:
		a.draftSendBegan(core.DraftKey{TeamID: a.activeTeamID, ChannelID: m.ChannelID})
	case SendThreadReplyMsg:
		a.draftSendBegan(core.DraftKey{TeamID: a.activeTeamID, ChannelID: m.ChannelID, ThreadTS: m.ThreadTS})
	case draftsLoadedMsg:
		for _, send := range a.draftSends.onTheirWay {
			if send.key.TeamID == m.teamID && !a.drafts.handsOff[send.key] {
				a.drafts.touch(send.key)
			}
		}
	case MessageSentMsg:
		a.draftSendAnswered(m.LocalTS, true)
	case MessageSendFailedMsg:
		a.draftSendAnswered(m.LocalTS, false)
	case ThreadReplySentMsg:
		a.draftSendAnswered(m.LocalTS, true)
	case ThreadReplySendFailedMsg:
		a.draftSendAnswered(m.LocalTS, false)
	}
}

// draftSendAnswered ends the send an answer is to: the one with its
// placeholder's id. An answer names its conversation and thread but not
// its workspace, and two workspaces can share a conversation (a channel
// of an Enterprise Grid), so the conversation does not say which send
// was answered. When Slack took the message its draft is marked sent, so
// a list asked for before now is older than that. A refused send leaves
// the draft at Slack as it was, and a later list may put it back.
func (a *App) draftSendAnswered(localTS string, took bool) {
	s := &a.draftSends
	i := slices.IndexFunc(s.onTheirWay, func(send draftSend) bool { return send.localTS == localTS })
	if i < 0 {
		return
	}
	if key := s.onTheirWay[i].key; took && !a.drafts.handsOff[key] {
		a.drafts.touch(key)
	}
	s.onTheirWay = slices.Delete(s.onTheirWay, i, i+1)
}
