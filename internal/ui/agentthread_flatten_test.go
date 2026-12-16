package ui

import (
	"context"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
)

// Outside herdr slk installs no agent-thread user lookup, so a mention
// of a user slk's name map does not know keeps its id: "@UNOBODY".
// These open each view that flattens a message's mrkdwn outside an agent
// thread, through App.Update, on such a message.

// The pins of a conversation (p).
func TestPinsWithAnUnknownMentionOutsideHerdr(t *testing.T) {
	a, f, _ := pinsApp(t)
	if a.agentSidebar.userInfo != nil {
		t.Fatal("the test app has an agent-thread user lookup; want none, as outside herdr")
	}
	f.pins["C1"][0].Text = "<@UNOBODY> has the rollback steps"
	openChannel(t, a, "C1", "checkout")
	_, cmd := a.Update(keyPress('p'))
	land(t, a, cmd, 2)
	if s := screenText(a); !strings.Contains(s, "@UNOBODY has the rollback steps") {
		t.Errorf("pins dialog:\n%s\nwant the pin as \"@UNOBODY has the rollback steps\"", s)
	}
}

// The links picker's preview of a linked Slack message (o, and c).
func TestLinkPreviewWithAnUnknownMentionOutsideHerdr(t *testing.T) {
	app := linkPreviewTestApp(t)
	if app.agentSidebar.userInfo != nil {
		t.Fatal("the test app has an agent-thread user lookup; want none, as outside herdr")
	}
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		Preview: func(context.Context, ids.ChannelID, ids.MessageTS, ids.ThreadTS) (string, string, error) {
			return "matt", "<@UNOBODY> deploy is done", nil
		},
	}))
	msgs := drainCmd(pressO(app))
	if len(msgs) != 1 {
		t.Fatalf("preview msgs = %#v, want 1", msgs)
	}
	app.Update(msgs[0])
	if got := app.linkPicker.Items()[0].Display; got != "@UNOBODY deploy is done" {
		t.Errorf("preview row %q; want %q", got, "@UNOBODY deploy is done")
	}
}
