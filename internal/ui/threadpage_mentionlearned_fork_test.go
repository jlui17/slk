package ui

import (
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
)

// A name slk learns for a channel it had none for (Slack's answer to a
// lookup or to a channel search, told to the UI as ChannelResolvedMsg)
// reaches a mention the page already drew under its author's label: the
// question can name the channel, and the join under that name joins it.
func TestPageChannelMentionTakesANameSlkLearns(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	app.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: "6.0", UserID: "U2", UserName: "Owen", Text: "everyone please read <#C41|announcements>"},
	}})
	if want := `data-channel="C41" data-name="">#announcements</button>`; !strings.Contains(channelPage(t, pageURL), want) {
		t.Fatalf("before slk has a name the page lacks %s", want)
	}
	app.Update(ChannelResolvedMsg{TeamID: app.activeTeamID, ChannelID: "C41", Name: "roof-deck"})
	app.Update(threadPageNoopMsg{})
	if want := `data-channel="C41" data-name="roof-deck">#announcements</button>`; !strings.Contains(channelPage(t, pageURL), want) {
		t.Fatalf("once slk has the name the page lacks %s", want)
	}
	settleMoves(app, pageAct(t, app, joinMention("o1", "6.0", "C41", "roof-deck")))
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "done " || !slices.Equal(*calls, moveCalls{"join C41", "fetch C41"}) || app.activeChannelID != "C41" {
		t.Errorf("a join under the learned name: outcome %q, calls %v, active %s", got, *calls, app.activeChannelID)
	}
}
