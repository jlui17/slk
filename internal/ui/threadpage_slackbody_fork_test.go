package ui

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
)

// refusedWithBody is a refusal as slk's client writes it for the calls
// that check Slack's answer themselves (parseOKResponse and its kin):
// one text holding the method, Slack's code and the answer's body.
// TestARefusalGivesSlacksCodeWithoutItsBody (internal/slack) holds that
// the client's calls give this shape.
func refusedWithBody(doing, method, code string) error {
	body := `{"ok":false,"error":"` + code + `","echoed":"what he typed (in brackets)"}`
	return fmt.Errorf(doing+": %w", errors.New(method+": "+code+" (body="+body+")"))
}

// A refusal the client wrote with Slack's body is said on the page with
// Slack's code alone: no method, and nothing of the body.
func TestPageSaysSlacksCodeWithoutItsBody(t *testing.T) {
	if got := slackSaid(refusedWithBody("pressing the button", "blocks.actions", "kiosk_closed")); got != "kiosk_closed" {
		t.Errorf("slackSaid gave %q, want kiosk_closed", got)
	}
	for _, c := range []struct {
		name   string
		awaits string
		settle func(p *threadPage)
		want   string
	}{
		{"press", "k", func(p *threadPage) {
			p.settlePress(pagePressedMsg{key: "k", answer: actionPressedMsg{label: "Approve", err: refusedWithBody("pressing", "blocks.actions", "kiosk_closed")}})
		}, "Slack did not take the press of Approve (kiosk_closed)."},
		{"star", starKey("T1", "C1", 3), func(p *threadPage) {
			p.settleStar(ChannelStarSetMsg{TeamID: "T1", ChannelID: "C1", Seq: 3, Err: refusedWithBody("starring", "stars.add", "channel_not_found")})
		}, "Slack did not change the star (channel_not_found)."},
		{"mark unread", markUnreadKey("C1", "", "1.0"), func(p *threadPage) {
			p.settleMarkUnread(MessageMarkedUnreadMsg{ChannelID: "C1", BoundaryTS: "1.0", Err: refusedWithBody("marking unread", "conversations.mark", "channel_not_found")})
		}, "Slack did not mark it unread (channel_not_found)."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, _ := pageApp(t, nil)
			p := &app.threadPage
			p.outcomes = append(p.outcomes, pageOutcome{Outcome: gui.Outcome{ID: "k", State: gui.Pending}, awaits: c.awaits})
			c.settle(p)
			if o := p.outcomes[len(p.outcomes)-1]; o.State != gui.Failed || o.Reason != c.want {
				t.Errorf("outcome %s %q, want failed %q", o.State, o.Reason, c.want)
			}
		})
	}
}

// No body reaches the page in a sentence slk takes from elsewhere (a
// toast of the terminal's): pageSafeText cuts it.
func TestPageTextHoldsNoBody(t *testing.T) {
	said := "Press failed: " + refusedWithBody("pressing", "blocks.actions", "kiosk_closed").Error() + "."
	if got, want := pageSafeText(said), "Press failed: pressing: blocks.actions: kiosk_closed."; got != want || strings.Contains(got, "echoed") {
		t.Errorf("pageSafeText gave %q, want %q", got, want)
	}
}
