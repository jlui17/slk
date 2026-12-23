package ui

import (
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
)

// He presses Enter and types on. The draft tick saves nothing of the
// conversation before Slack has answered the send, and saves what he
// typed once it has: a save that reached Slack before the send would be
// the draft the send marks sent.
func TestDraftTick_SavesNothingWhileASendIsOnItsWayFromTheBox(t *testing.T) {
	a, calls, _ := draftSyncApp(t, nil)
	a.Update(SendMessageMsg{ChannelID: "C1", Text: "first"})
	if len(a.draftSends.onTheirWay) != 1 {
		t.Fatalf("%d sends are on their way after Enter, want 1", len(a.draftSends.onTheirWay))
	}
	localTS := a.draftSends.onTheirWay[0].localTS
	a.compose.SetValue("second")
	tick(t, a)
	tick(t, a)
	if len(*calls) != 0 {
		t.Fatalf("with the send on its way slk called Slack about the draft: %s", ops(*calls))
	}

	a.Update(MessageSentMsg{ChannelID: "C1", LocalTS: localTS, Message: messages.MessageItem{TS: "5.000001", Text: "first"}})
	tick(t, a)
	tick(t, a)
	if got, want := ops(*calls), `save C1/ "second"`; got != want {
		t.Errorf("once the send is answered slk's calls about the draft are: %s; want: %s", got, want)
	}
}
