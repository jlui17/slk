package ui

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// namelessMention is mentionApp with a message that mentions C41, a
// channel slk has no name for, under the label its author wrote, and
// with Slack asked for a channel's name through answer. asked is each
// question that reached Slack.
func namelessMention(t *testing.T, answer func() (string, error)) (app *App, pageURL string, calls *moveCalls, asked *[]string) {
	t.Helper()
	app, pageURL, calls = mentionApp(t)
	asked = new([]string)
	app.SetChannelNameAtSlack(func(team, id string) (string, error) {
		*asked = append(*asked, team+" "+id)
		return answer()
	})
	app.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: "6.0", UserID: "U2", UserName: "Owen", Text: "everyone please read <#C41|announcements> and <#C7|launch-retro>"},
	}})
	app.Update(threadPageNoopMsg{})
	if want := `data-channel="C41" data-name="">#announcements</button>`; !strings.Contains(channelPage(t, pageURL), want) {
		t.Fatalf("the page lacks %s", want)
	}
	return app, pageURL, calls, asked
}

// A mention of a channel slk has no name for costs Slack nothing while
// it is only loaded and drawn. A click on it asks Slack what the channel
// is called, once: the outcome waits on the answer, then asks for the
// reader's yes naming the channel by Slack's name, never the label, and
// the Join under that name joins it. A click on a mention slk has a
// name for asks Slack nothing, and so does a second click on this one.
func TestPageChannelMentionClickAsksSlackForTheName(t *testing.T) {
	app, pageURL, calls, asked := namelessMention(t, func() (string, error) { return "roof-deck", nil })
	if len(*asked) != 0 {
		t.Fatalf("a mention loaded and drawn asked Slack %v, want nothing", *asked)
	}
	settleMoves(app, pageAct(t, app, openMention("o0", "6.0", "C7", false)))
	if got, want := pageOutcomeOf(t, pageURL, "o0"), "refused You are not in that channel. slk joins it only after you confirm."; got != want || len(*asked) != 0 {
		t.Fatalf("a click on a mention slk has a name for: outcome %q, want %q; Slack was asked %v, want nothing", got, want, *asked)
	}

	before := moveState(app)
	msgs := pageAct(t, app, openMention("o1", "6.0", "C41", false))
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "pending " {
		t.Errorf("before Slack answers: outcome %q, want pending", got)
	}
	// The same click again while Slack has not answered asks nothing more.
	if again := pageAct(t, app, openMention("o1b", "6.0", "C41", false)); len(again) != 0 || len(*asked) != 1 {
		t.Errorf("a second click while slk waits on Slack: sent %v, Slack was asked %v; want nothing sent and the one question", again, *asked)
	}
	if got, want := pageOutcomeOf(t, pageURL, "o1b"), "refused "+sameChangeWaits; got != want {
		t.Errorf("a second click while slk waits on Slack: outcome %q, want %q", got, want)
	}
	settleMoves(app, msgs)
	if !slices.Equal(*asked, []string{"T1 C41"}) {
		t.Errorf("the click asked Slack %v, want once for C41 in T1", *asked)
	}
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused You are not in #roof-deck. slk joins it only after you confirm."; got != want {
		t.Errorf("once Slack answered: outcome %q, want %q", got, want)
	}
	if want := `data-channel="C41" data-name="roof-deck">#announcements</button>`; !strings.Contains(channelPage(t, pageURL), want) {
		t.Errorf("the page lacks %s", want)
	}
	if len(*calls) != 0 || moveState(app) != before {
		t.Errorf("the question joined or moved: calls %v, left %s (was %s)", *calls, moveState(app), before)
	}

	// A second click: slk has the name now.
	settleMoves(app, pageAct(t, app, openMention("o2", "6.0", "C41", false)))
	if got, want := pageOutcomeOf(t, pageURL, "o2"), "refused You are not in that channel. slk joins it only after you confirm."; got != want || len(*asked) != 1 {
		t.Errorf("a second click: outcome %q, want %q; Slack was asked %v, want the one question", got, want, *asked)
	}
	settleMoves(app, pageAct(t, app, joinMention("o3", "6.0", "C41", "roof-deck")))
	if got := pageOutcomeOf(t, pageURL, "o3"); got != "done " || !slices.Equal(*calls, moveCalls{"join C41", "fetch C41"}) || app.activeChannelID != "C41" || len(*asked) != 1 {
		t.Errorf("the Join under Slack's name: outcome %q, calls %v, active %s, Slack was asked %v", got, *calls, app.activeChannelID, *asked)
	}
	// The joined channel is listed under the name he said yes to, not
	// the label the mention's author wrote.
	rows := app.sidebar.Items()
	if i := slices.IndexFunc(rows, func(it sidebar.ChannelItem) bool { return it.ID == "C41" }); i < 0 {
		t.Errorf("after the join the sidebar does not list C41")
	} else if rows[i].Name != "roof-deck" {
		t.Errorf("after the join the sidebar lists C41 as %q, want roof-deck", rows[i].Name)
	}
}

// Slack's answer is for the workspace the click was in: the same channel
// id answered for another workspace leaves this workspace's open
// waiting, and teaches this workspace no name.
func TestPageChannelMentionNameIsItsWorkspaces(t *testing.T) {
	app, pageURL, calls, _ := namelessMention(t, func() (string, error) { return "roof-deck", nil })
	msgs := pageAct(t, app, openMention("o1", "6.0", "C41", false))
	app.Update(pageMentionNamedMsg{at: gui.Target{TeamID: "T2", ChannelID: "C1", MessageTS: "6.0"}, id: "C41", name: "dock-schedule"})
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "pending " || app.channelNames["C41"] != "" {
		t.Errorf("after another workspace's answer for the same id: outcome %q, want pending; slk's name %q, want none", got, app.channelNames["C41"])
	}
	settleMoves(app, msgs)
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused You are not in #roof-deck. slk joins it only after you confirm."; got != want || len(*calls) != 0 {
		t.Errorf("after this workspace's answer: outcome %q, want %q; calls %v, want none", got, want, *calls)
	}
}

// An answer that comes after slk went elsewhere (another workspace,
// another conversation, the thread closed) asks for no yes, joins
// nothing and moves nothing: the open ends saying so.
func TestPageChannelMentionNameArrivesAfterSlkMoved(t *testing.T) {
	for _, c := range []struct {
		name   string
		thread bool // the mention is in a reply of the open thread
		move   func(*App)
	}{
		{"another workspace", false, func(a *App) { a.activeTeamID = "T2" }},
		{"another conversation", false, func(a *App) {
			a.Update(ChannelSelectedMsg{ID: "C2", Name: "launch-checklist", Type: "channel"})
		}},
		{"the thread closed", true, func(a *App) { a.CloseThread() }},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, calls, asked := namelessMention(t, func() (string, error) { return "roof-deck", nil })
			act := openMention("o1", "6.0", "C41", false)
			if c.thread {
				app.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"},
					[]messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "it is in <#C41|announcements>"}}, "C1", "1.0")
				act.Target.ThreadTS, act.Target.MessageTS = "1.0", "2.0"
			}
			msgs := pageAct(t, app, act)
			if got := pageOutcomeOf(t, pageURL, "o1"); got != "pending " || len(*asked) != 1 {
				t.Fatalf("the click: outcome %q, want pending; Slack was asked %v, want once", got, *asked)
			}
			c.move(app)
			*calls = nil
			before := moveState(app)
			settleMoves(app, msgs)
			if got, want := pageOutcomeOf(t, pageURL, "o1"), "failed slk no longer shows that message, so nothing was asked and nothing was joined."; got != want {
				t.Errorf("the answer after slk moved: outcome %q, want %q", got, want)
			}
			if len(*calls) != 0 || moveState(app) != before {
				t.Errorf("the answer after slk moved: calls %v, want none; left %s (was %s)", *calls, moveState(app), before)
			}
		})
	}
}

// When Slack will not say what the channel is called, slk says so and
// asks for no yes: nothing is joined. Each later click asks Slack again.
func TestPageChannelMentionClickSlackWillNotNameTheChannel(t *testing.T) {
	app, pageURL, calls, asked := namelessMention(t, func() (string, error) { return "", errors.New("channel_not_found") })
	before := moveState(app)
	for _, id := range []string{"o1", "o2"} {
		settleMoves(app, pageAct(t, app, openMention(id, "6.0", "C41", false)))
		if got, want := pageOutcomeOf(t, pageURL, id), "failed Slack did not tell slk that channel's name (channel_not_found). Nothing was joined."; got != want {
			t.Errorf("%s: outcome %q, want %q", id, got, want)
		}
	}
	if !slices.Equal(*asked, []string{"T1 C41", "T1 C41"}) || len(*calls) != 0 || moveState(app) != before {
		t.Errorf("Slack was asked %v, want once a click; calls %v, left %s (was %s)", *asked, *calls, moveState(app), before)
	}
}
