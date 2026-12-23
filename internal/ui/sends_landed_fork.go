package ui

import (
	"regexp"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/ui/messages"
)

// Slack can take a message and still answer the send with an error: the
// answer is lost on the way, or comes too late. slk said such a send
// failed, and with the text put back in the box (putBackUnsent) he
// would send it a second time. The socket's echo of the message is the
// proof that Slack has it. An echo is the echo of a send when it is his
// message in the send's conversation and thread and reads as the send's
// text does (saidSame); a message of his with the same words from
// another device counts as well, since Slack holds those words from him
// there either way. Each message of his the socket brings is one of
// three things (ownEchoStep):
//
//   - a message that comes while a send is on its way from its
//     conversation. slk drops it as that send's echo, since the answer
//     shows the message (reduceNewMessage), and it is kept here
//     (echoes, by the conversation's key, threads and all). An error
//     for a send whose echo is kept is heard as Slack's answer that it
//     took the message: the placeholder becomes the message and the
//     text is not put back. A kept message no answer accounted for (one
//     from another device, or an echo that does not read as its send
//     does, Slack having rewritten a link) goes to slk again once no
//     send is on its way from the conversation (owed), so it shows;
//   - the echo of a send that was answered with an error (failed). It is
//     heard as Slack's answer that it took the message, late: the
//     message shows, and the text that was put back leaves the box
//     again, with what he typed after it kept;
//   - neither. slk still drops it in the selfSendWindow after a send,
//     and no answer would ever show it, so then it is heard as an
//     answer too.
//
// A message that reads as a send on its way from its own conversation
// and thread is that send's before it is a failed one's. He sends the
// text of a refused send again, and the first, refused send is still in
// failed: the echo is the second send's, and taken for the first it
// would leave the second's error to put the text back, with the message
// at Slack.
//
// Only what the socket brings for the workspace he is in counts, as it
// does for slk's reducers: an echo that comes while he is in another
// workspace changes nothing, and the text stays in the box.

// failedSend is a send answered with an error. put is its text as it
// was put back at the top of its box, for as long as slk can tell it
// from what he types (putBackStep); the page's send has none, since slk
// does not write the page's text back.
//
// left says the box held put at the last update and is empty now: he
// deleted all of it, or pressed Enter on it. rides is the id of the
// send on its way that took put with it, when it was Enter.
type failedSend struct {
	draftSend
	put   string
	left  bool
	rides string
}

// failedSendsKept bounds failed: a send Slack refused has no echo to
// end it, so the oldest go.
const failedSendsKept = 64

// draftSendFailed is Slack's answer that a send failed. When his echo
// of the message came first it returns the echo, and the send landed:
// slk hears the answer as Slack having taken the message. Otherwise the
// text of a send from the terminal's box goes back in that box.
func (a *App) draftSendFailed(localTS string) (echo messages.MessageItem, landed bool) {
	s := &a.draftSends
	send, ok := a.draftSendAnswered(localTS)
	if !ok {
		return echo, false
	}
	defer a.ownEchoAnswered(send.key, "")
	conv := core.DraftKey{TeamID: send.key.TeamID, ChannelID: send.key.ChannelID}
	kept := s.echoes[conv]
	if i := slices.IndexFunc(kept, func(e messages.MessageItem) bool { return e.ThreadTS == send.key.ThreadTS && saidSame(send.text, e) }); i >= 0 {
		echo = kept[i]
		s.echoes[conv] = slices.Delete(kept, i, i+1)
		// The message may be another's with the same words (a send of
		// the same text before this one), and this send refused: Slack
		// then still holds this send's draft. The tick settles it.
		if !a.drafts.handsOff[send.key] {
			a.drafts.touch(send.key)
		}
		a.drafts.synced[send.key] = draftAtSlackUnknown
		debuglog.General("compose: send to %s answered with an error, and its echo %s shows Slack took it", conv.ChannelID, echo.TS)
		s.putBackRodeIn(send.localTS, false)
		return echo, true
	}
	s.putBackRodeIn(send.localTS, true)
	failed := failedSend{draftSend: send}
	if !send.page && draftText(send.back) != "" {
		failed.put = a.putBackUnsent(send)
	}
	s.failed = append(s.failed, failed)
	if len(s.failed) > failedSendsKept {
		s.failed = slices.Delete(s.failed, 0, len(s.failed)-failedSendsKept)
	}
	return echo, false
}

// ownEchoAnswered is an answer to a send from key's box: it forgets the
// echo of the message the answer named (ts). Once no send is on its way
// from the conversation, none of the messages kept for it is the echo
// of a send still to be answered, and slk is owed each of them.
func (a *App) ownEchoAnswered(key core.DraftKey, ts string) {
	s := &a.draftSends
	conv := core.DraftKey{TeamID: key.TeamID, ChannelID: key.ChannelID}
	kept := slices.DeleteFunc(s.echoes[conv], func(e messages.MessageItem) bool { return e.TS == ts })
	if len(kept) > 0 && s.onItsWayFrom(conv) {
		s.echoes[conv] = kept
		return
	}
	delete(s.echoes, conv)
	for _, e := range kept {
		s.owed = append(s.owed, NewMessageMsg{TeamID: conv.TeamID, ChannelID: conv.ChannelID, Message: e})
	}
}

// sendOwed runs after each update: cmd, and the messages slk is owed
// (ownEchoAnswered), which reach it as the socket's do.
func (a *App) sendOwed(cmd tea.Cmd) tea.Cmd {
	owed := a.draftSends.owed
	if len(owed) == 0 {
		return cmd
	}
	a.draftSends.owed = nil
	cmds := []tea.Cmd{cmd}
	for _, m := range owed {
		cmds = append(cmds, func() tea.Msg { return m })
	}
	return tea.Batch(cmds...)
}

// putBackStep runs before each update, and forgets the text a failed
// send put back once it is no longer in its box: he deleted it, or
// changed it. What he types there afterwards is his, also when it
// begins as the text that came back did, and the send's echo takes
// nothing out of it (takeOutPutBack).
//
// A box that is empty has lost the text in one of two ways. He deleted
// it, and then the next text the box holds is new. Or he pressed Enter
// on it, and then the send that begins now took it along
// (putBackRidesIn).
func (a *App) putBackStep() {
	s := &a.draftSends
	for i := range s.failed {
		f := &s.failed[i]
		if f.put == "" || f.rides != "" {
			continue
		}
		now, _ := a.pageDraftText(f.key)
		_, stands := withoutSent(now, f.put)
		switch {
		case now == "":
			f.left = true
		case f.left, !stands:
			f.put, f.left = "", false
		}
	}
}

// putBackRidesIn notes that a send from the terminal's box of key
// begins, with the text failed sends put back there in it: Enter
// emptied the box.
func (s *draftSends) putBackRidesIn(key core.DraftKey, localTS string) {
	for i := range s.failed {
		if f := &s.failed[i]; f.key == key && f.left {
			f.left, f.rides = false, localTS
		}
	}
}

// putBackRodeIn is the answer to the send that took the text of failed
// sends along. Refused, its text is back in the box, theirs with it.
// Taken, their text went to Slack in its message and is in no box.
func (s *draftSends) putBackRodeIn(localTS string, refused bool) {
	for i := range s.failed {
		if f := &s.failed[i]; f.rides == localTS {
			f.rides = ""
			if !refused {
				f.put = ""
			}
		}
	}
}

// onItsWayFrom reports whether a send is on its way from the
// conversation conv, or a thread of it.
func (s *draftSends) onItsWayFrom(conv core.DraftKey) bool {
	return slices.ContainsFunc(s.onTheirWay, func(send draftSend) bool {
		return send.key.TeamID == conv.TeamID && send.key.ChannelID == conv.ChannelID
	})
}

// ownEchoStep sees a message come in on the socket, and says what slk
// hears in its place when it is his own (see the top of this file).
func (a *App) ownEchoStep(m NewMessageMsg) (heardAs tea.Msg, replaced bool) {
	msg := m.Message
	if m.Changed || msg.Ephemeral || msg.UserID == "" || msg.UserID != a.currentUserID || (m.TeamID != "" && m.TeamID != a.activeTeamID) ||
		a.selfSend.IsSelfSent(msg.TS) || slices.Contains(a.forwardStandIns, msg.TS) {
		return nil, false
	}
	s := &a.draftSends
	conv := core.DraftKey{TeamID: a.activeTeamID, ChannelID: m.ChannelID}
	from := core.DraftKey{TeamID: conv.TeamID, ChannelID: conv.ChannelID, ThreadTS: msg.ThreadTS}
	i := slices.IndexFunc(s.failed, func(f failedSend) bool { return f.key == from && saidSame(f.text, msg) })
	isOneOnItsWay := slices.ContainsFunc(s.onTheirWay, func(send draftSend) bool { return send.key == from && saidSame(send.text, msg) })
	switch {
	case isOneOnItsWay, i < 0 && s.onItsWayFrom(conv):
		if s.echoes == nil {
			s.echoes = map[core.DraftKey][]messages.MessageItem{}
		}
		s.echoes[conv] = append(s.echoes[conv], msg)
		return nil, false
	case i >= 0:
		failed := s.failed[i]
		s.failed = slices.Delete(s.failed, i, i+1)
		debuglog.General("compose: send to %s was answered with an error, and its echo %s shows Slack took it", m.ChannelID, msg.TS)
		a.takeOutPutBack(failed)
	case !a.selfSend.InFlight(m.ChannelID):
		return nil, false // slk shows it as it comes
	}
	// The answer's reducer ends one send of the conversation (EndSend),
	// and this message is the answer to none that is still counted.
	a.selfSend.pendingByChannel[m.ChannelID]++
	if msg.ThreadTS != "" {
		return ThreadReplySentMsg{ChannelID: m.ChannelID, ThreadTS: msg.ThreadTS, Message: msg, Broadcast: msg.Subtype == "thread_broadcast"}, true
	}
	return MessageSentMsg{ChannelID: m.ChannelID, Message: msg}, true
}

// takeOutPutBack takes the text of a failed send out of its box again,
// once its echo shows Slack has the message: left there, Enter would
// send it a second time. The text was put back on lines of its own at
// the top of the box (putBackUnsent), and a later failed send's text
// may stand above it by now. So it is taken out where it begins a line
// (withoutSent), and what he typed after it stays, on that line or
// under it. Once he has deleted or changed the text that came back
// there is none to take out (putBackStep), and the box is left as it
// is.
//
// He may have pressed Enter on the box before the echo came, with the
// text still in it. If Slack refuses that send, its text goes back in
// the box, and the failed send's text would go back with it: so the
// text is taken out of what that send puts back instead
// (draftSend.back), and out of what it has put back when it failed
// already (failedSend.put), so that its own echo still finds the rest.
func (a *App) takeOutPutBack(failed failedSend) {
	s := &a.draftSends
	if failed.rides != "" {
		for i, send := range s.onTheirWay {
			if send.localTS == failed.rides {
				s.onTheirWay[i].back, _ = withoutSent(send.back, failed.text)
			}
		}
		return
	}
	if failed.put == "" {
		return
	}
	for i, later := range s.failed {
		if later.key == failed.key && len(later.put) > len(failed.put) {
			s.failed[i].put, _ = withoutSent(later.put, failed.put)
		}
	}
	now, _ := a.pageDraftText(failed.key)
	if rest, ok := withoutSent(now, failed.put); ok {
		a.putPageDraft(failed.key, rest)
		a.drafts.synced[failed.key] = draftAtSlackUnknown
	}
}

// withoutSent is text without sent, where sent begins a line of it,
// and whether it did. The line break after sent goes with it.
func withoutSent(text, sent string) (rest string, ok bool) {
	if sent == "" {
		return text, false
	}
	for from := 0; from <= len(text); from++ {
		i := strings.Index(text[from:], sent)
		if i < 0 {
			break
		}
		from += i
		if from > 0 && text[from-1] != '\n' {
			continue
		}
		before, after := text[:from], text[from+len(sent):]
		switch {
		case strings.HasPrefix(after, "\n"):
			after = after[1:]
		case after == "":
			before = strings.TrimSuffix(before, "\n")
		}
		return before + after, true
	}
	return text, false
}

// saidSame reports whether echo reads as a send of text does: both as a
// person would type them (messages.EditSource), white space and the
// labels of links aside, since Slack's copy of a message breaks its
// lines and labels its links its own way.
func saidSame(text string, echo messages.MessageItem) bool {
	sentText, sentBlocks := convertForPlaceholder(text)
	typed := func(m messages.MessageItem) string {
		return strings.Join(strings.Fields(editSourceLinkRe.ReplaceAllString(messages.EditSource(m), "$1")), "")
	}
	return typed(messages.MessageItem{Text: sentText, Blocks: sentBlocks}) == typed(echo)
}

// editSourceLinkRe is a link as messages.EditSource writes one, "[label](url)".
// saidSame reads it as its url: Slack gives a bare link he typed a label
// of its own.
var editSourceLinkRe = regexp.MustCompile(`\[[^\]]*\]\(([^)\s]+)\)`)

// withInner is msg with the message it carries (terminalCausedMsg,
// pageCausedMsg) replaced by inner.
func withInner(msg, inner tea.Msg) tea.Msg {
	switch m := msg.(type) {
	case pageCausedMsg:
		m.msg = withInner(m.msg, inner)
		return m
	case terminalCausedMsg:
		m.msg = withInner(m.msg, inner)
		return m
	}
	return inner
}
