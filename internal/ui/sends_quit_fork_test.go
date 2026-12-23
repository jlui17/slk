package ui

import (
	"errors"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// The read at quit (sends_quit_fork.go), on the walk's world: the walk
// quits with a Slack that answers every read (swWorld.restart), and
// these hold what a read that fails or is late leaves.

var quitC1 = core.DraftKey{TeamID: "T1", ChannelID: "C1"}

// quitWorld is a walk world where a send of "on it" from T1/C1 was
// taken by Slack and answered with an error: the text is back in the
// box, and nothing has shown slk the message.
func quitWorld(t *testing.T) *swWorld {
	t.Helper()
	w := landedWorld(t, "on it")
	landedDo(t, w, swSlackTakesAndErrors("post"), swSlkHears("post"))
	if got := landedBox(w); got != "on it" {
		t.Fatalf("after a send answered with an error the box holds %q, want %q back", got, "on it")
	}
	return w
}

func quitSlackAnswers(w *swWorld) HisMessagesSince {
	return func(key core.DraftKey, since string) ([]messages.MessageItem, error) {
		return w.slack.hisSince(key, since, ""), nil
	}
}

func TestQuit_TheTextOfASendSlackHasLeavesItsDraft(t *testing.T) {
	w := quitWorld(t)
	changed := w.app.DraftsLessSentText(time.Second, quitSlackAnswers(w))
	if len(changed) != 1 || changed[0].Key != quitC1 || changed[0].Text != "" {
		t.Fatalf("Slack has the message of the failed send, and the drafts to save again are %+v, want the draft of T1/C1 discarded: saved as it is, the next slk offers the text again beside its message (DraftsLessSentText in internal/ui/sends_quit_fork.go)", changed)
	}
	if got := landedBox(w); got != "" {
		t.Errorf("the box still holds %q", got)
	}
}

func TestQuit_ASendSlackDoesNotHaveKeepsItsText(t *testing.T) {
	w := landedWorld(t, "on it")
	landedDo(t, w, swSlackRefuses("post"), swSlkHears("post"))
	if changed := w.app.DraftsLessSentText(time.Second, quitSlackAnswers(w)); len(changed) != 0 {
		t.Fatalf("Slack refused the send and has no message of it, and quit changes drafts: %+v", changed)
	}
	if got := landedBox(w); got != "on it" {
		t.Errorf("the box holds %q, want %q: he has not sent it", got, "on it")
	}
}

func TestQuit_AReadThatFailsKeepsTheText(t *testing.T) {
	w := quitWorld(t)
	changed := w.app.DraftsLessSentText(time.Second, func(core.DraftKey, string) ([]messages.MessageItem, error) {
		return nil, errors.New("slack is down")
	})
	if len(changed) != 0 {
		t.Fatalf("the read failed and quit changes drafts: %+v", changed)
	}
	if got := landedBox(w); got != "on it" {
		t.Fatalf("the read failed and the box holds %q, want %q kept: slk cannot tell that Slack has the message, and his words must not be lost", got, "on it")
	}
}

// One time limit holds for all the reads: the first box's is answered
// and its text leaves, the second's never is, and quit goes on when
// the time is up with that text kept.
func TestQuit_AReadThatIsLateKeepsTheText(t *testing.T) {
	w := quitWorld(t)
	landedDo(t, w, swHe(swOpenConv, swC2), swHe(swInsert))
	w.app.compose.SetValue("see you there")
	landedDo(t, w, swHe(swEnter), swSlackTakesAndErrors("post"), swSlkHears("post"))
	c2 := core.DraftKey{TeamID: "T1", ChannelID: "C2"}

	never := make(chan struct{})
	t.Cleanup(func() { close(never) })
	start := time.Now()
	changed := w.app.DraftsLessSentText(50*time.Millisecond, func(key core.DraftKey, since string) ([]messages.MessageItem, error) {
		if key == c2 {
			<-never
		}
		return w.slack.hisSince(key, since, ""), nil
	})
	if took := time.Since(start); took > 2*time.Second {
		t.Fatalf("quit waited %s for a read that never ends, want its limit of 50ms", took)
	}
	if len(changed) != 1 || changed[0].Key != quitC1 || changed[0].Text != "" {
		t.Errorf("the drafts to save again are %+v, want the draft of T1/C1 discarded: its read was answered in time", changed)
	}
	if got, _ := w.app.pageDraftText(c2); got != "see you there" {
		t.Fatalf("the read of T1/C2 was late and its box holds %q, want %q kept", got, "see you there")
	}
}

func TestQuit_WithNoFailedSendInABoxSlackIsNotAsked(t *testing.T) {
	w := landedWorld(t, "on it")
	landedDo(t, w, swSlackTakes("post"), swSlkHears("post"))
	asked := false
	w.app.DraftsLessSentText(time.Second, func(core.DraftKey, string) ([]messages.MessageItem, error) {
		asked = true
		return nil, nil
	})
	if asked {
		t.Fatal("no failed send has its text in a box, and quit asked Slack for his messages")
	}
}
