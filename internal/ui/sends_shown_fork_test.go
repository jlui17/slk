package ui

import (
	"fmt"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// What the send walk cannot show of sends_shown_fork.go: its words are
// each typed once, so no older message of his reads as a send does. The
// runs of the socket that drops are the walk's (sendWalkFixed).

// shownLoads is slk loading T1/C1 with what the walk's Slack holds and
// more messages of his after it.
func shownLoads(w *swWorld, more ...messages.MessageItem) {
	w.update(MessagesLoadedMsg{ChannelID: "C1", Messages: append(w.slack.conversation("T1", "C1"), more...)})
}

func shownHis(ts, text string) messages.MessageItem {
	return messages.MessageItem{TS: ts, UserID: swUser, UserName: "you", Text: text}
}

// shownSendRefused is a send of text from the terminal's box of T1/C1
// that Slack refuses: its text is back in the box.
func shownSendRefused(t *testing.T, w *swWorld, text string) {
	t.Helper()
	landedDo(t, w, swHe(swInsert))
	w.app.compose.SetValue(text)
	landedDo(t, w, swHe(swEnter), swSlackRefuses("post"), swSlkHears("post"))
	if got := landedBox(w); got != text {
		t.Fatalf("after a send Slack refused the box holds %q, want %q back", got, text)
	}
}

// He said "on it" in the conversation before, and says it again; Slack
// refuses the second. The first message is on screen the whole time and
// is not the second's echo: the text stays in the box. A message of his
// with those words that slk shows afterwards is newer, and is.
func TestShownEcho_AnOlderMessageOfHisWithTheSameWordsIsNotTheEcho(t *testing.T) {
	w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
	t.Cleanup(w.close)
	earlier := shownHis("5000.000001", "on it")
	shownLoads(w, earlier)
	shownSendRefused(t, w, "on it")
	shownLoads(w, earlier)
	if got := landedBox(w); got != "on it" {
		t.Fatalf("slk loaded the conversation again with his message of before the send, and the box holds %q, want %q: only a message Slack made after the Enter is the send's (draftSend.since in internal/ui/sends_shown_fork.go)", got, "on it")
	}
	shownLoads(w, earlier, shownHis("9500.000001", "on it"))
	if got := landedBox(w); got != "" {
		t.Fatalf("slk shows a newer message of his that reads as the send, and the box still holds %q", got)
	}
}

// slk's reading of Slack's clock is behind (this machine's clock was set
// back since the stamp it was read from), and puts the Enter before a
// message of his that is on screen as he presses it. What slk shows at
// Enter is older than the Enter all the same, and is not the echo.
func TestShownEcho_AMessageOnScreenAtEnterIsNotTheEchoWhereTheReadingIsBehind(t *testing.T) {
	w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
	t.Cleanup(w.close)
	onScreen := shownHis("9500.000001", "on it") // the reading says 9001.000000
	shownLoads(w, onScreen)
	shownSendRefused(t, w, "on it")
	shownLoads(w, onScreen)
	if got := landedBox(w); got != "on it" {
		t.Errorf("the message was on screen when he pressed Enter, and the box holds %q, want %q: since is no earlier than the newest message slk shows (sendSince in internal/ui/sends_shown_fork.go)", got, "on it")
	}
}

// Two sends of the same words, one after the other: Slack takes the
// first and refuses the second. The message on screen is the first's,
// as Slack's answer said, and the second's text stays in the box.
func TestShownEcho_TheMessageOfAnotherSendIsNotTheEcho(t *testing.T) {
	w := landedWorld(t, "on it")
	landedDo(t, w, swHe(swInsert))
	w.app.compose.SetValue("on it")
	landedDo(t, w, swHe(swEnter), swSlackTakes("post"), swSlkHears("post"), swSlackRefuses("post"), swSlkHears("post"))
	if n := landedShown(w, w.slack.posts[0].ts); n != 1 {
		t.Fatalf("the first send's message shows %d times, want once", n)
	}
	if got := landedBox(w); got != "on it" {
		t.Fatalf("Slack took the first send and refused the second, and the box holds %q, want the second's text %q: the message slk shows is the first send's (selfSend.IsSelfSent)", got, "on it")
	}
}

// shownSelfSendForgets is six minutes and 65 other sends of the session
// passing: selfSend forgets a send's message once it is five minutes
// old and 64 more were sent.
func shownSelfSendForgets(t *testing.T, w *swWorld) {
	t.Helper()
	w.clock = w.clock.Add(6 * time.Minute)
	for i := 0; i < 65; i++ {
		w.app.selfSend.RecordSent(fmt.Sprintf("7%03d.000001", i))
	}
	if ts := w.slack.posts[0].ts; w.app.selfSend.IsSelfSent(ts) {
		t.Fatalf("selfSend still knows the message %s: the test shows nothing", ts)
	}
	w.update(struct{}{})
}

// Two sends of the same words on their way at once, and Slack has one
// message of them. Whichever way slk learns whose it is, the other
// send's text stays in the box, also long after, when selfSend has
// forgotten the message: the send remembers for itself that the
// message is not its echo (draftSend.notIts).
func TestShownEcho_TheMessageOfAnotherSendIsNotTheEchoAlsoOnceSelfSendForgotIt(t *testing.T) {
	twoOnTheirWay := func(t *testing.T) *swWorld {
		w := landedWorld(t, "on it")
		landedDo(t, w, swHe(swInsert))
		w.app.compose.SetValue("on it")
		landedDo(t, w, swHe(swEnter))
		return w
	}
	for _, run := range []struct {
		name string
		do   func(t *testing.T, w *swWorld)
		// box is what the box holds once slk knows whose the message is.
		box string
	}{
		{"Slack's answer names the first send's message", func(t *testing.T, w *swWorld) {
			landedDo(t, w, swSlackTakes("post"), swSlkHears("post"), swSlackRefuses("post"), swSlkHears("post"))
		}, "on it"},
		{"the first send's echo comes before its answer, which is an error", func(t *testing.T, w *swWorld) {
			landedDo(t, w, swSlackTakesAndErrors("post"))
			landedHears(w, w.slack.posts[0].ts, "on it")
			landedDo(t, w, swSlkHears("post"), swSlackRefuses("post"), swSlkHears("post"))
		}, "on it"},
		{"both are answered with an error, and the socket brings the one message", func(t *testing.T, w *swWorld) {
			landedDo(t, w, swSlackTakesAndErrors("post"), swSlkHears("post"), swSlackRefuses("post"), swSlkHears("post"))
			if got := landedBox(w); got != "on it\non it" {
				t.Fatalf("after both errors the box holds %q", got)
			}
			landedHears(w, w.slack.posts[0].ts, "on it")
		}, "on it"},
		{"both are answered with an error, and slk loads the one message", func(t *testing.T, w *swWorld) {
			landedDo(t, w, swSlackTakesAndErrors("post"), swSlkHears("post"), swSlackRefuses("post"), swSlkHears("post"))
			shownLoads(w)
		}, "on it"},
	} {
		t.Run(run.name, func(t *testing.T) {
			w := twoOnTheirWay(t)
			run.do(t, w)
			if n := len(w.slack.posts); n != 1 {
				t.Fatalf("Slack holds %d messages, want the one", n)
			}
			if got := landedBox(w); got != run.box {
				t.Fatalf("Slack has one message of the two sends, and the box holds %q, want %q", got, run.box)
			}
			shownSelfSendForgets(t, w)
			if got := landedBox(w); got != run.box {
				t.Errorf("six minutes and 65 sends later the box holds %q, want %q: the one message is the other send's, and this send's text is in no message (draftSends.isTheMessageOf in internal/ui/sends_shown_fork.go)", got, run.box)
			}
		})
	}
}

// The pane shows less than Slack holds when he presses Enter (an older
// window he jumped to, or what it held before the socket dropped). A
// message of his with the same words, made before the Enter and not
// shown then, shows afterwards. Slack refused the send, and the text
// stays in the box: the message is older than the send by Slack's
// clock, whatever the pane showed.
func TestShownEcho_AnEarlierMessageOfHisThePaneDidNotShowAtEnterIsNotTheEcho(t *testing.T) {
	w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
	t.Cleanup(w.close)
	shownSendRefused(t, w, "on it")
	if n := len(w.slack.posts); n != 0 {
		t.Fatalf("Slack holds %d messages", n)
	}
	shownLoads(w, shownHis("5000.000001", "on it")) // his, from before the Enter
	if got := landedBox(w); got != "on it" {
		t.Errorf("Slack refused the send and holds no message of it; slk loaded an earlier message of his with the same words, and the box holds %q, want %q (sendSince in internal/ui/sends_shown_fork.go)", got, "on it")
	}
}

// slk has heard no stamp of Slack's when he presses Enter, so it cannot
// say which message Slack made after it. Slack refused the send; a
// message of his with the same words shows, and the text stays in the
// box, whatever the message's ts: an emptied box whose text is in no
// message is the worse harm. The read at quit does not ask about the
// send either.
func TestShownEcho_WithNoStampOfSlacksHeardTheTextStays(t *testing.T) {
	w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
	t.Cleanup(w.close)
	w.slackClockUnread = true
	shownSendRefused(t, w, "on it")
	shownLoads(w, shownHis("5000.000001", "on it"), shownHis("9500.000001", "on it"), shownHis("1800000001.000100", "on it"))
	if got := landedBox(w); got != "on it" {
		t.Errorf("slk has no reading of Slack's clock, and a message of his with the send's words emptied the box (it holds %q, want %q): sendSince in internal/ui/sends_shown_fork.go says \"\" then, and echoAmong finds no echo", got, "on it")
	}
	asked := false
	w.app.DraftsLessSentText(time.Second, func(core.DraftKey, string) ([]messages.MessageItem, error) {
		asked = true
		return []messages.MessageItem{shownHis("9500.000001", "on it")}, nil
	})
	if asked {
		t.Errorf("quit asked Slack for his messages since a send slk has no time of")
	}
	if got := landedBox(w); got != "on it" {
		t.Errorf("after quit the box holds %q, want %q", got, "on it")
	}
}

// A message slk hears as it is made is a reading of Slack's clock: one
// the socket brings as new, and Slack's answer to a send. An edit the
// socket brings carries the stamp of a message made long before, and is
// not one.
func TestShownEcho_MessagesHeardAsTheyAreMadeAreReadingsOfSlacksClock(t *testing.T) {
	at := time.Unix(1_800_000_000, 0)
	later := at.Add(5 * time.Second)
	for _, run := range []struct {
		name string
		msg  tea.Msg
		want string // Slack's time five seconds later, "" when the message is no reading
	}{
		{"a new message on the socket", NewMessageMsg{TeamID: "T2", ChannelID: "C9", Message: messages.MessageItem{TS: "1800000090.000200", UserID: "U2"}}, "1800000095.000200"},
		{"an edit on the socket", NewMessageMsg{ChannelID: "C1", Changed: true, Message: messages.MessageItem{TS: "1800000090.000200", UserID: "U2"}}, ""},
		{"Slack's answer to a send", MessageSentMsg{ChannelID: "C1", LocalTS: "local:7", Message: messages.MessageItem{TS: "1800000090.000200"}}, "1800000095.000200"},
		{"Slack's answer to a reply", ThreadReplySentMsg{ChannelID: "C1", ThreadTS: "1.0", LocalTS: "local:7", Message: messages.MessageItem{TS: "1800000090.000200"}}, "1800000095.000200"},
	} {
		t.Run(run.name, func(t *testing.T) {
			a := newTestApp(t, withActiveTeam("T1"))
			a.now = func() time.Time { return at }
			a.Update(run.msg)
			got, known := a.draftSends.slackClock.at(later)
			if got != run.want || known != (run.want != "") {
				t.Errorf("after %s stamped 1800000090.000200, heard at 1800000000, slk reads Slack's time five seconds later as %q (known %v), want %q (draftSendStep in internal/ui/drafts_sending_fork.go)", run.name, got, known, run.want)
			}
		})
	}
}

// When the socket is back slk loads the open thread again only for a
// failed reply whose text stands in the thread's box.
func TestShownEcho_ReconnectLoadsTheThreadOfAFailedReplyOnly(t *testing.T) {
	w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
	t.Cleanup(w.close)
	landedDo(t, w, swHe(swOpenThread), swHe(swInsert), swHe(swType))
	if cmd := w.app.reloadThreadOfFailedSend("T1"); cmd != nil {
		t.Fatal("slk loads the open thread again with no failed reply from it")
	}
	landedDo(t, w, swHe(swEnter), swSlackTakesAndErrors("post"), swSlkHears("post"))
	if cmd := w.app.reloadThreadOfFailedSend("T2"); cmd != nil {
		t.Fatal("slk loads the open thread again when the socket of another workspace is back")
	}
	landedDo(t, w, swHe(swReconnect, swT1))
	thread := core.DraftKey{TeamID: "T1", ChannelID: "C1", ThreadTS: swParent("T1", "C1")}
	if got, _ := w.app.pageDraftText(thread); got != "" {
		t.Fatalf("a reply Slack took was answered with an error and its echo was lost; with the socket back the thread's box still holds %q: cmd/slk loads only the conversation again, so slk loads the open thread itself (reloadThreadOfFailedSend in internal/ui/sends_shown_fork.go)", got)
	}
	if n := len(w.app.threadPanel.Replies()); n != 2 {
		t.Fatalf("the thread shows %d replies, want the one it had and the one Slack took", n)
	}
}

// Two sends of the same words on their way at once. Slack takes the
// first, and slk has its message before either answer: the socket's
// echo, which slk holds, or the conversation loaded again, which shows
// it. slk hears the second's refusal first. The message may be the
// first send's, which is not answered yet, so the refused send's text
// goes back in the box and stays there when the first's answer names
// the message.
func TestSendAnsweredWithAnError_AMessageThatMayBeAnUnansweredSendsIsNotItsEcho(t *testing.T) {
	for _, run := range []struct {
		name string
		has  func(w *swWorld) // how slk has the messages Slack took
	}{
		{"the socket's echo, held", func(w *swWorld) {
			for _, p := range w.slack.posts {
				landedHears(w, p.ts, "on it")
			}
		}},
		{"the conversation loaded again", func(w *swWorld) { shownLoads(w) }},
	} {
		twoOnTheirWay := func(t *testing.T) *swWorld {
			w := landedWorld(t, "on it")
			landedDo(t, w, swHe(swInsert))
			w.app.compose.SetValue("on it")
			landedDo(t, w, swHe(swEnter))
			return w
		}
		t.Run(run.name+"/Slack took the first and refused the second, whose answer is heard first", func(t *testing.T) {
			w := twoOnTheirWay(t)
			landedDo(t, w, swSlackTakes("post"), swSlackRefuses("post"))
			run.has(w)
			w.deliver(1)
			if got := landedBox(w); got != "on it" {
				t.Errorf("Slack refused the second send, and the first, whose message slk has, is not answered yet: the box holds %q, want %q back (draftSendFailed in internal/ui/sends_landed_fork.go)", got, "on it")
			}
			w.deliver(0)
			if got, n := landedBox(w), len(w.slack.posts); got != "on it" || n != 1 {
				t.Errorf("Slack holds %d message(s) of two sends of %q, and the box holds %q, want one message and the refused send's text in the box", n, "on it", got)
			}
			if n := landedShown(w, w.slack.posts[0].ts); n != 1 {
				t.Errorf("the message Slack took shows %d times, want once", n)
			}
		})
		// The safe side must not keep sent text: where Slack took both
		// and answered both with an error, both texts leave the box.
		t.Run(run.name+"/Slack took both and answered both with an error", func(t *testing.T) {
			w := twoOnTheirWay(t)
			landedDo(t, w, swSlackTakesAndErrors("post"), swSlackTakesAndErrors("post"))
			run.has(w)
			w.deliver(1)
			w.deliver(0)
			w.update(struct{}{})
			if got, n := landedBox(w), len(w.slack.posts); got != "" || n != 2 {
				t.Errorf("Slack holds %d message(s) of two sends of %q, and the box holds %q, want two messages and an empty box", n, "on it", got)
			}
			for _, p := range w.slack.posts {
				if n := landedShown(w, p.ts); n != 1 {
					t.Errorf("the message %s shows %d times, want once", p.ts, n)
				}
			}
		})
	}
}
