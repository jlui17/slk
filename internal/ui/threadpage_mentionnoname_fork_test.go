package ui

import (
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
)

// A join that carries a name for a channel slk has no name for is
// refused in words that hold no empty name: slk says it does not know
// the channel's name, and nothing is joined.
func TestPageChannelMentionJoinUnderANameSlkHasNoneFor(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	app.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: "6.0", UserID: "U2", UserName: "Owen", Text: "everyone please read <#C41|announcements>"},
	}})
	before := moveState(app)
	settleMoves(app, pageAct(t, app, joinMention("o1", "6.0", "C41", "announcements")))
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused That mention calls the channel #announcements, but slk does not know that channel's name yet. Nothing was joined."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
	if len(*calls) != 0 || moveState(app) != before {
		t.Errorf("calls %v, left %s (was %s)", *calls, moveState(app), before)
	}
}
