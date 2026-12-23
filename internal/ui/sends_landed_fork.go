package ui

import (
	"regexp"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/emoji"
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
// workspace changes nothing, and the text stays in the box until its
// conversation shows the message. A message slk shows is proof as well,
// for an echo the socket never brought (sends_shown_fork.go).

// failedSend is a send answered with an error. put is its text as it
// was put back at the top of its box, for as long as slk can tell it
// from what he types (putBackStep); the page's send has none, since slk
// does not write the page's text back.
//
// left says the box held put at the last update and is empty now: he
// deleted all of it, or pressed Enter on it. rides is the id of the
// send on its way that took put with it, when it was Enter.
//
// A draft another device sent, whose text still stands in the box, is
// kept as one too (drafts_sentelsewhere_fork.go): put is the text slk
// knew the draft to hold, and the message that sent it is its echo.
// gone marks it, and savedAgain says slk has saved the box as a draft
// since, the text in it.
type failedSend struct {
	draftSend
	put        string
	left       bool
	rides      string
	gone       bool
	savedAgain bool
}

// failedSendsKept bounds failed: a send Slack refused has no echo to
// end it, so the oldest go.
const failedSendsKept = 64

// draftSendFailed is Slack's answer that a send failed. When his echo
// of the message came first, or slk shows the message (shownEchoOf), it
// returns the message, and the send landed: slk hears the answer as
// Slack having taken the message. Otherwise the text of a send from the
// terminal's box goes back in that box.
//
// The message is not taken for this send's while another send from the
// box that reads as it does is still on its way: it may be that one's,
// which slk cannot tell until that send is answered. Two sends of the
// same words, Slack took the first and refused the second, and the
// refusal was heard first: taken for the second's, the message left the
// box empty and the second's text in no message, since nothing puts a
// text back once the first's answer names the message. So the text goes
// back, and the message stays for the other send. If it turns out to be
// this send's after all (Slack took both), it takes the text out again
// as the echo of a failed send does.
func (a *App) draftSendFailed(localTS string) (echo messages.MessageItem, landed bool) {
	s := &a.draftSends
	send, ok := a.draftSendAnswered(localTS)
	if !ok {
		return echo, false
	}
	defer a.ownEchoAnswered(send.key, "")
	conv := core.DraftKey{TeamID: send.key.TeamID, ChannelID: send.key.ChannelID}
	kept := s.echoes[conv]
	i := slices.IndexFunc(kept, func(e messages.MessageItem) bool { return e.ThreadTS == send.key.ThreadTS && saidSame(send.text, e) })
	if i >= 0 {
		echo, landed = kept[i], true
	} else {
		echo, landed = a.shownEchoOf(send)
	}
	if landed && s.mayBeOfOneOnItsWay(send.key, echo) {
		debuglog.General("compose: send to %s answered with an error; the message %s reads as it does, and as another send that is not answered yet: its text goes back in the box", conv.ChannelID, echo.TS)
		echo, landed = messages.MessageItem{}, false
	}
	if landed {
		if i >= 0 {
			s.echoes[conv] = slices.Delete(kept, i, i+1)
		}
		// The message may be another's with the same words (a send of
		// the same text before this one), and this send refused: Slack
		// then still holds this send's draft. The tick settles it.
		if !a.drafts.handsOff[send.key] {
			a.drafts.touch(send.key)
		}
		a.drafts.synced[send.key] = draftAtSlackUnknown
		debuglog.General("compose: send to %s answered with an error, and its message %s shows Slack took it", conv.ChannelID, echo.TS)
		s.isTheMessageOf(send, echo)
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
// (ownEchoAnswered), which reach it as the socket's do. It is also
// where slk looks for the message of a failed send among those it
// shows (shownEchoStep), a draft that is gone from Slack with its text
// still in the box counting as one (goneDraftStep).
func (a *App) sendOwed(cmd tea.Cmd) tea.Cmd {
	a.goneDraftStep()
	a.shownEchoStep()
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
// emptied the box. It returns those sends (draftSend.carries).
func (s *draftSends) putBackRidesIn(key core.DraftKey, localTS string) (carries []string) {
	for i := range s.failed {
		if f := &s.failed[i]; f.key == key && f.left {
			f.left, f.rides = false, localTS
			carries = append(carries, f.localTS)
		}
	}
	return carries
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

// mayBeOfOneOnItsWay reports whether m reads as a send that is on its
// way from key's box does: it may be that send's message, and is the
// echo of no failed send until that one is answered (draftSendFailed).
func (s *draftSends) mayBeOfOneOnItsWay(key core.DraftKey, m messages.MessageItem) bool {
	return slices.ContainsFunc(s.onTheirWay, func(send draftSend) bool { return send.key == key && saidSame(send.text, m) })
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
		s.isTheMessageOf(failed.draftSend, msg)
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
// text still in it (draftSend.carries). If Slack refuses that send, its
// text goes back in the box, and the failed send's text would go back
// with it: so the text is taken out of what that send puts back instead
// (draftSend.back), and out of what it has put back when it failed
// already (failedSend.put), so that its own echo still finds the rest.
// A send that did not carry the text keeps all of its own, also when it
// begins as that text does.
func (a *App) takeOutPutBack(failed failedSend) {
	s := &a.draftSends
	for i, send := range s.onTheirWay {
		if slices.Contains(send.carries, failed.localTS) {
			s.onTheirWay[i].back, _ = withoutSent(send.back, failed.text)
		}
	}
	if failed.rides != "" || failed.put == "" {
		return
	}
	for i, later := range s.failed {
		if slices.Contains(later.carries, failed.localTS) {
			s.failed[i].put, _ = withoutSent(later.put, failed.put)
		}
	}
	now, _ := a.pageDraftText(failed.key)
	if rest, ok := withoutSent(now, failed.put); ok {
		// In a box of another workspace the text stands as it goes to
		// Slack (putBackUnsent), and so does what is left of it.
		if e, known := a.drafts.wire[failed.key]; known && e.text == now && failed.key.TeamID != a.activeTeamID {
			if wire, ok := withoutSent(e.wire, failed.put); ok {
				a.drafts.wire[failed.key] = draftWireEntry{text: rest, wire: wire}
			}
		}
		a.putPageDraft(failed.key, rest)
		switch {
		case !failed.gone:
			a.drafts.synced[failed.key] = draftAtSlackUnknown
		case !failed.savedAgain && a.drafts.synced[failed.key] != draftAtSlackUnknown:
			// Slack's draft of the conversation, if it has one, is
			// another device's: an empty box here is not a reason to
			// delete it. Where slk does not know (a save of the box
			// since, with its answer lost, or the save at quit) the
			// draft may be its own, with the sent text in it, and the
			// mark stays: the box is saved over it, or it is discarded.
			delete(a.drafts.synced, failed.key)
		}
	}
}

// withoutSent is text without sent, where sent begins a line of it,
// and whether it did. The line break after sent goes with it. Where
// sent is lines of its own it is taken out there, before a line that
// only begins as it does: that line may be one he typed since.
func withoutSent(text, sent string) (rest string, ok bool) {
	if sent == "" {
		return text, false
	}
	for _, wholeLines := range []bool{true, false} {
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
			if wholeLines && after != "" && !strings.HasPrefix(after, "\n") {
				continue
			}
			switch {
			case strings.HasPrefix(after, "\n"):
				after = after[1:]
			case after == "":
				before = strings.TrimSuffix(before, "\n")
			}
			return before + after, true
		}
	}
	return text, false
}

// saidSame reports whether echo reads as a send of text does: both as a
// person would type them (messages.EditSource), white space and the
// labels of links aside, since Slack's copy of a message breaks its
// lines and labels its links its own way. A standard emoji's name reads
// as its character: a box of the page sends the character, and Slack's
// copy may name it.
func saidSame(text string, echo messages.MessageItem) bool {
	sentText, sentBlocks := convertForPlaceholder(text)
	typed := func(m messages.MessageItem) string {
		links := editSourceLinkRe.ReplaceAllString(messages.EditSource(m), "$1")
		return strings.Join(strings.Fields(strings.ReplaceAll(emoji.Sprint(links), variationSelector16, "")), "")
	}
	return typed(messages.MessageItem{Text: sentText, Blocks: sentBlocks}) == typed(echo)
}

// variationSelector16 asks for an emoji's coloured form; one emoji is
// written with it and without.
const variationSelector16 = "\uFE0F"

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
