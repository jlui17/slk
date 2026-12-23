package ui

import (
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// The socket's echo is not the only thing that shows slk Slack has a
// message (sends_landed_fork.go). The socket brings nothing it missed
// while it was down, and slk hears nothing it brings for a workspace
// he is not in. A send Slack took with its answer lost and its echo
// missed that way was said to have failed, its text went back in the
// box, and then slk showed the message itself, loaded with its
// conversation: Enter sent the text a second time.
//
// So a message slk shows counts as a send's echo as well (shownEchoOf),
// however it came to show: loaded when the conversation or the thread
// opens, loaded again when the socket is back, or read from the cache.
// It is the send's when it is his own, in the send's conversation and
// thread, reads as the send does (saidSame), is not the message of
// another send (selfSend, draftSend.notIts), and Slack stamped it after
// he pressed Enter (draftSend.since). That last part keeps an older
// message of his with the same words from counting: he says "ok" in a
// conversation more than once.
//
// since is Slack's time at Enter, as slk reads it (slack_clock_fork.go):
// a stamp of Slack's heard as it was made, and the time this machine's
// clock counted since. It is neither this machine's clock, which can be
// far off Slack's, nor the newest message the pane shows: a pane shows
// less than Slack holds when he has jumped to an older window, or when
// the socket was down and the conversation is not loaded again yet, and
// a message of his from the stretch the pane lacks, loaded later, then
// passed for newer than the send. The box was emptied, with its text in
// no message.
//
// The reading is behind Slack's time by as long as the fastest stamp
// took to reach slk, so a message of his with the send's words from
// another device, made within that moment before Enter, still counts.
// It is further behind where this machine's clock fell behind since
// the last stamp slk heard, by as much as that. The newest message the
// pane shows is older than the Enter too, and since is no earlier than
// it, which is all that holds the bound up then.
//
// Until slk has heard a stamp it has no reading, since is "", and no
// message slk shows or reads at quit is the echo: the text stays in the
// box. Offering sent text again is the smaller harm than emptying a box
// whose text is in no message.
//
// slk looks after every update (shownEchoStep), at the failed sends
// whose text still stands in a box, and when a send is answered with
// an error (draftSendFailed). Only the workspace he is in has panes, so
// the text of a failed send of another workspace stays in its box until
// he is back there and its conversation shows, which is before he can
// press Enter in that box.

// sendSince is the ts a message must be newer than to be the echo of a
// send from key's box that begins now, "" when slk cannot say.
func (a *App) sendSince(key core.DraftKey) string {
	now := a.now()
	since, known := a.draftSends.slackClock.at(now)
	if !known {
		return ""
	}
	for _, list := range a.shownOf(key) {
		for i := len(list) - 1; i >= 0; i-- {
			if ts := list[i].TS; !strings.HasPrefix(ts, "local:") {
				if compareTS(ts, since) > 0 {
					since = ts
				}
				break
			}
		}
	}
	return since
}

// shownOf is the messages slk shows of key's conversation, a list for
// each pane on it and one for the thread panel when its thread is of
// that conversation. Each is oldest first.
func (a *App) shownOf(key core.DraftKey) (lists [][]messages.MessageItem) {
	if key.TeamID != a.activeTeamID {
		return nil
	}
	for _, mm := range a.modelsForChannel(key.ChannelID) {
		lists = append(lists, mm.Messages())
	}
	if a.threadVisible && a.threadPanel.ChannelID() == key.ChannelID {
		lists = append(lists, a.threadPanel.Replies())
	}
	return lists
}

// shownEchoOf is the message slk shows that is the echo of send (see
// the top of this file), and whether it shows one.
func (a *App) shownEchoOf(send draftSend) (echo messages.MessageItem, ok bool) {
	his := func(m messages.MessageItem) bool { return m.UserID != "" && m.UserID == a.currentUserID }
	return a.echoAmong(send, a.shownOf(send.key), his)
}

// echoAmong is the message of lists that is the echo of send, and
// whether there is one. Each list is oldest first; his says whether a
// message is his own.
func (a *App) echoAmong(send draftSend, lists [][]messages.MessageItem, his func(messages.MessageItem) bool) (echo messages.MessageItem, ok bool) {
	if send.since == "" {
		return echo, false
	}
	for _, list := range lists {
		for i := len(list) - 1; i >= 0; i-- {
			m := list[i]
			if strings.HasPrefix(m.TS, "local:") {
				continue
			}
			if compareTS(m.TS, send.since) <= 0 {
				break
			}
			thread := m.ThreadTS
			if thread == m.TS {
				thread = "" // a message with replies names itself
			}
			if !his(m) || m.Ephemeral || thread != send.key.ThreadTS || slices.Contains(send.notIts, m.TS) ||
				a.selfSend.IsSelfSent(m.TS) || slices.Contains(a.forwardStandIns, m.TS) {
				continue
			}
			if saidSame(send.text, m) {
				return m, true
			}
		}
	}
	return echo, false
}

// shownEchoStep runs after each update. A failed send whose message slk
// now shows landed: the text that was put back leaves the box, as it
// does when the socket brings the echo (takeOutPutBack). The message is
// noted as a send's (selfSend), so it is the echo of no other.
func (a *App) shownEchoStep() {
	a.failedSendsLanded(func(failed failedSend) (messages.MessageItem, bool) { return a.shownEchoOf(failed.draftSend) })
}

// failedSendsLanded asks echoOf for the message of each failed send
// whose text still stands in a box or rides in a send, and treats a
// send that has one as landed. A message that may be the message of a
// send still on its way waits for that send's answer
// (mayBeOfOneOnItsWay).
func (a *App) failedSendsLanded(echoOf func(failedSend) (messages.MessageItem, bool)) {
	s := &a.draftSends
	for i := 0; i < len(s.failed); {
		failed := s.failed[i]
		if failed.put == "" && failed.rides == "" {
			i++
			continue
		}
		echo, ok := echoOf(failed)
		if !ok || s.mayBeOfOneOnItsWay(failed.key, echo) {
			i++
			continue
		}
		s.failed = slices.Delete(s.failed, i, i+1)
		a.selfSend.RecordSent(echo.TS)
		s.isTheMessageOf(failed.draftSend, echo)
		a.takeOutPutBack(failed)
	}
}

// isTheMessageOf notes that m turned out to be the message of send,
// which is no longer on its way or among the failed: it is the echo of
// no other send from that box that reads as m does.
//
// selfSend knows the message of each send as well, and forgets one that
// is five minutes old once 64 more were sent. A send Slack refused
// keeps its text in the box for longer than that, and the message of
// an earlier send of the same words, both on their way at once, would
// then have counted as its echo: the box emptied, and the text in no
// message.
func (s *draftSends) isTheMessageOf(send draftSend, m messages.MessageItem) {
	for i := range s.onTheirWay {
		if other := &s.onTheirWay[i]; other.key == send.key && saidSame(other.text, m) {
			other.notIts = append(other.notIts, m.TS)
		}
	}
	for i := range s.failed {
		if other := &s.failed[i]; other.key == send.key && saidSame(other.text, m) {
			other.notIts = append(other.notIts, m.TS)
		}
	}
}

// reloadThreadOfFailedSend runs when the socket of workspace is back
// (CacheStaleBeforeMsg). cmd/slk then loads the conversation on screen
// again and no thread, so a reply Slack took while the socket was down
// would not show, and its text would stay in the thread's box. It
// loads the open thread again when a failed send from it still has its
// text in that box.
func (a *App) reloadThreadOfFailedSend(workspace string) tea.Cmd {
	if workspace != a.activeTeamID || !a.threadVisible {
		return nil
	}
	key := core.DraftKey{TeamID: workspace, ChannelID: a.threadPanel.ChannelID(), ThreadTS: a.threadPanel.ThreadTS()}
	if !slices.ContainsFunc(a.draftSends.failed, func(f failedSend) bool { return f.key == key && (f.put != "" || f.rides != "") }) {
		return nil
	}
	threads := a.threads
	return func() tea.Msg { return threads.Fetch(ids.ChannelID(key.ChannelID), ids.ThreadTS(key.ThreadTS)) }
}
