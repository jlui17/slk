package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// What the send walk cannot show of sends_landed_fork.go: its words read
// as they were sent, and its fake Slack has no other device. These runs
// use the walk's world and its moves (sendwalk_fork_test.go) and put the
// text and the echoes in by hand.

// landedWorld is a walk world in T1/C1, with a send of text from the
// terminal's box at Slack's door.
func landedWorld(t *testing.T, text string) *swWorld {
	t.Helper()
	w := newSendWorld(t, newSendSlack(), sendWalkKnownAll())
	t.Cleanup(w.close)
	landedDo(t, w, swHe(swInsert))
	w.app.compose.SetValue(text)
	landedDo(t, w, swHe(swEnter))
	return w
}

func landedDo(t *testing.T, w *swWorld, moves ...swMove) {
	t.Helper()
	for _, mv := range moves {
		if _, ok := w.do(mv); !ok {
			t.Fatalf("a move has no place in the world: %+v", mv)
		}
	}
}

// landedHears is the socket bringing a message of his to T1/C1.
func landedHears(w *swWorld, ts, text string) {
	w.update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Message: messages.MessageItem{TS: ts, UserID: swUser, UserName: "you", Text: text}})
}

func landedShown(w *swWorld, ts string) (n int) {
	for _, m := range w.app.messagepane.Messages() {
		if m.TS == ts {
			n++
		}
	}
	return n
}

func landedBox(w *swWorld) string {
	text, _ := w.app.pageDraftText(core.DraftKey{TeamID: "T1", ChannelID: "C1"})
	return text
}

// A message of his from another device that comes while a send is on
// its way is not that send's echo, and no answer shows it: slk dropped
// it for good. It shows once the send is answered.
func TestOwnMessageDuringASend_ShowsOnceTheSendIsAnswered(t *testing.T) {
	w := landedWorld(t, "on it")
	const phone = "8000.000001"
	landedHears(w, phone, "from my phone")
	if n := landedShown(w, phone); n != 0 {
		t.Fatalf("the message shows %d times while the send is on its way; slk keeps it until the answer, as it keeps the send's own echo", n)
	}
	landedDo(t, w, swSlackTakes("post"), swSlkHears("post"))
	if n := landedShown(w, phone); n != 1 {
		t.Fatalf("with the send answered, his message from another device shows %d times, want once: slk is owed the messages it kept that no answer accounted for (ownEchoAnswered and sendOwed in internal/ui/sends_landed_fork.go)", n)
	}
	if got := len(w.app.draftSends.echoes) + len(w.app.draftSends.owed); got != 0 {
		t.Errorf("slk still holds %d kept or owed messages", got)
	}
}

// Slack gives a bare link he typed a label of its own, so the echo does
// not read letter for letter as the send did. It is still that send's
// echo: answered with an error, the send is heard as taken.
func TestSendAnsweredWithAnError_EchoWithARelabelledLinkIsItsEcho(t *testing.T) {
	w := landedWorld(t, "see https://linear.app/x")
	landedDo(t, w, swSlackTakesAndErrors("post"))
	ts := w.slack.posts[0].ts
	landedHears(w, ts, "see <https://linear.app/x|X>")
	landedDo(t, w, swSlkHears("post"))
	if n := landedShown(w, ts); n != 1 {
		t.Errorf("the message Slack took shows %d times, want once", n)
	}
	if got := landedBox(w); got != "" {
		t.Errorf("the box holds %q: the text of a message Slack has was put back, to be sent a second time (saidSame in internal/ui/sends_landed_fork.go reads a link as its url)", got)
	}
}

// An echo that does not read as its send did at all (Slack rewrote it
// past what saidSame allows) cannot be told from another device's
// message, so the text comes back; but the message shows, beside the
// box, before he sends the text again.
func TestSendAnsweredWithAnError_EchoThatReadsOtherwiseStillShows(t *testing.T) {
	w := landedWorld(t, "on it")
	landedDo(t, w, swSlackTakesAndErrors("post"))
	ts := w.slack.posts[0].ts
	landedHears(w, ts, "something Slack made of it")
	landedDo(t, w, swSlkHears("post"))
	if got := landedBox(w); got != "on it" {
		t.Errorf("the box holds %q, want the text back: slk cannot tell that Slack has it", got)
	}
	if n := landedShown(w, ts); n != 1 {
		t.Errorf("the message Slack took shows %d times, want once: he must see it before he sends the text again", n)
	}
}

// landedTypes is him typing text in the terminal's box, a key at a time.
func landedTypes(w *swWorld, text string) {
	for _, r := range text {
		w.keys(keyPress(r))
	}
}

// landedPageWrites is the page writing its box of T1/C1 into slk's: he
// changed what the page showed (base) to text.
func landedPageWrites(w *swWorld, base, text string) {
	a, key := w.app, core.DraftKey{TeamID: "T1", ChannelID: "C1"}
	w.update(threadPageActionMsg{act: gui.Action{
		Type: gui.ActionDraft, ID: "d-page", PlaceCounter: a.threadPage.placeCounter(),
		Target: gui.Target{TeamID: key.TeamID, ChannelID: key.ChannelID},
		Args:   &gui.Draft{Page: "page", Seq: a.threadPage.drafts.ack("page", key).Taken + 1, Base: base, Text: text, Typed: true},
	}})
}

// A send is taken and answered with an error, and its text comes back.
// He deletes it and types words that begin as it did. The echo then
// shows Slack has the message, and the text that came back is no longer
// in the box to take out: what he typed since is his, all of it.
func TestSendAnsweredWithAnError_WordsHeTypedInPlaceOfThePutBackTextStay(t *testing.T) {
	const sent, typed = "alpha", "alphabet soup"
	for name, replaces := range map[string]func(w *swWorld){
		"in the terminal's box, a key at a time": func(w *swWorld) {
			landedDo(t, w, swHe(swInsert))
			for range sent {
				w.keys(tea.KeyPressMsg{Code: tea.KeyBackspace})
			}
			landedTypes(w, typed)
		},
		"in the terminal's box, the line deleted at once": func(w *swWorld) {
			landedDo(t, w, swHe(swInsert))
			w.keys(tea.KeyPressMsg{Code: 'u', Mod: tea.ModCtrl})
			landedTypes(w, typed)
		},
		"on the page": func(w *swWorld) {
			landedPageWrites(w, sent, "")
			landedPageWrites(w, "", typed)
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := landedWorld(t, sent)
			landedDo(t, w, swSlackTakesAndErrors("post"), swSlkHears("post"))
			ts := w.slack.posts[0].ts
			if got := landedBox(w); got != sent {
				t.Fatalf("after the error the box holds %q, want the text back (%q)", got, sent)
			}
			replaces(w)
			if got := landedBox(w); got != typed {
				t.Fatalf("before the echo the box holds %q, want what he typed (%q)", got, typed)
			}
			landedHears(w, ts, sent)
			if got := landedBox(w); got != typed {
				t.Errorf("after the echo of %q the box holds %q, want %q: he deleted the text that came back, and these words are his", sent, got, typed)
			}
			if n := landedShown(w, ts); n != 1 {
				t.Errorf("the message Slack took shows %d times, want once", n)
			}
		})
	}
}

// The same, and he presses Enter on what he typed. The echo of the
// first send comes while the second is on its way, and Slack refuses
// the second: all of its text comes back.
func TestSendAnsweredWithAnError_ALaterSendThatBeginsAsItDidComesBackWhole(t *testing.T) {
	const sent, typed = "alpha", "alphabet soup"
	w := landedWorld(t, sent)
	landedDo(t, w, swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swInsert))
	ts := w.slack.posts[0].ts
	for range sent {
		w.keys(tea.KeyPressMsg{Code: tea.KeyBackspace})
	}
	landedTypes(w, typed)
	w.keys(tea.KeyPressMsg{Code: tea.KeyEnter})
	landedHears(w, ts, sent)
	landedDo(t, w, swSlackRefuses("post"), swSlkHears("post"))
	if got := landedBox(w); got != typed {
		t.Errorf("after Slack refused %q the box holds %q, want all of it back: the echo of %q took none of it", typed, got, sent)
	}
}

// The text that came back, sent again with more: it left the box with
// that send, and the first send's echo takes it out of what the second
// puts back when Slack refuses it.
func TestSendAnsweredWithAnError_PutBackTextSentAgainWithMoreDoesNotComeBack(t *testing.T) {
	w := landedWorld(t, "alpha")
	landedDo(t, w, swSlackTakesAndErrors("post"), swSlkHears("post"), swHe(swInsert))
	ts := w.slack.posts[0].ts
	landedTypes(w, " and more")
	w.keys(tea.KeyPressMsg{Code: tea.KeyEnter})
	landedDo(t, w, swHe(swInsert))
	landedTypes(w, "next")
	landedHears(w, ts, "alpha")
	landedDo(t, w, swSlackRefuses("post"), swSlkHears("post"))
	if got, want := landedBox(w), " and more\nnext"; got != want {
		t.Errorf("after Slack refused the second send the box holds %q, want %q: Slack has %q", got, want, "alpha")
	}
}

// A message that reads as a send on its way is that send's echo, though
// an earlier send of the same text was refused: the send that Slack
// took and answered with an error is heard as sent. Taken for the
// refused one's echo, the message showed and "Send failed" was said of
// it when the error came.
func TestRefusedSendSentAgainAndTakenWithAnError_IsNotSaidToHaveFailed(t *testing.T) {
	w := landedWorld(t, "on it")
	landedDo(t, w, swSlackRefuses("post"), swSlkHears("post"))
	if got := w.app.statusbar.Toast(); !strings.Contains(got, "Send failed") {
		t.Fatalf("after Slack refused the first send the toast is %q, want it to say the send failed", got)
	}
	w.app.statusbar.SetToast("")
	landedDo(t, w, swHe(swInsert))
	w.keys(tea.KeyPressMsg{Code: tea.KeyEnter}) // the text that came back, sent again
	landedDo(t, w, swSlackTakesAndErrors("post"))
	ts := w.slack.posts[0].ts
	landedHears(w, ts, "on it")
	landedDo(t, w, swSlkHears("post"))
	if got := w.app.statusbar.Toast(); strings.Contains(got, "failed") {
		t.Errorf("the toast says %q of a message Slack has: its echo came while the send was on its way, so the error is heard as Slack having taken it", got)
	}
	if n := landedShown(w, ts); n != 1 {
		t.Errorf("the message Slack took shows %d times, want once", n)
	}
	if got := landedBox(w); got != "" {
		t.Errorf("the box holds %q, want nothing: Slack has the message", got)
	}
}

// withoutSent takes a sent text out where it begins a line, with the
// line break after it, and leaves what follows on the line.
func TestWithoutSent(t *testing.T) {
	for _, c := range []struct {
		text, sent, want string
		ok               bool
	}{
		{"hello", "hello", "", true},
		{"hello\nmore", "hello", "more", true},
		{"hello and more", "hello", " and more", true},
		{"later\nhello", "hello", "later", true},
		{"later\nhello\nmore", "hello", "later\nmore", true},
		{"two\nlines\nmore", "two\nlines", "more", true},
		{"say hello", "hello", "say hello", false}, // not at the start of a line
		{"helxlo", "hello", "helxlo", false},
		{"hello", "", "hello", false},
	} {
		got, ok := withoutSent(c.text, c.sent)
		if got != c.want || ok != c.ok {
			t.Errorf("withoutSent(%q, %q) = %q, %v; want %q, %v", c.text, c.sent, got, ok, c.want, c.ok)
		}
	}
}
