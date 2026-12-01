package ui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// One bot posting under two usernames ("Claude [task A]", "Claude [task
// B]") gives its messages two author IDs, core.BotAuthorID("B1", …). The
// user lookup answers the way cmd/slk's agentUserInfo does: a bot
// sender's ID resolves to a bot named by its username.
func newBotSenderAgentApp(t *testing.T) (*App, *[]agentReportCall, *[]string) {
	t.Helper()
	a, calls, _, tabNames := newAgentTestAppWithTab(t)
	userInfo := a.agentSidebar.userInfo
	a.agentSidebar.userInfo = func(id string) (string, bool, bool) {
		if _, username, ok := strings.Cut(id, "/"); ok {
			return username, true, true
		}
		return userInfo(id)
	}
	a.SetAgentThreadMarks(fakeAgentMarks{{"T1", "C1", "100.0"}: true})
	var requests int
	a.SetAgentTabRelabeler(func(teamID, channelID, threadTS, transcript, taskID string, retitleGen uint64, reviewOpen bool) {
		requests++
	})
	t.Cleanup(func() {
		if requests > 1 {
			t.Errorf("tab label requested %d times, want once for one agent", requests)
		}
	})
	return a, calls, tabNames
}

var (
	taskA = core.BotAuthorID("B1", "Claude [task A]")
	taskB = core.BotAuthorID("B1", "Claude [task B]")
)

// A marked thread whose agent was found under one username stays the
// same agent when a load finds the bot first under its other username:
// the tracked thread is not reset (its unread replies and tab label
// survive) and the bot's replies under either name are the agent's side.
func TestAgentThreadBotUnderTwoUsernamesIsOneAgent(t *testing.T) {
	a, calls, tabNames := newBotSenderAgentApp(t)
	parent := messages.MessageItem{TS: "100.0", Text: "the ingest retries keep failing", UserID: "UHUMAN"}
	newest := messages.MessageItem{TS: "103.0", ThreadTS: "100.0", Text: "looking now", UserID: taskB}

	// A first load holds only the newest reply.
	a.setThreadPanel(parent, []messages.MessageItem{newest}, "C1", "100.0")
	a.threadVisible = true
	if !a.agentSidebar.thread.active {
		t.Fatal("marked thread with a bot reply not tracked")
	}
	agent := lastReport(t, calls).agent

	// A reply lands unread.
	a.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Message: messages.MessageItem{
		TS: "104.0", ThreadTS: "100.0", Text: "found it", UserID: taskA,
	}})
	if a.agentSidebar.unreadTotal() != 1 {
		t.Fatalf("unread = %d, want 1", a.agentSidebar.unreadTotal())
	}

	// The full load finds the bot first under task A's name.
	a.setThreadPanel(parent, []messages.MessageItem{
		{TS: "101.0", ThreadTS: "100.0", Text: "starting", UserID: taskA},
		newest,
		{TS: "104.0", ThreadTS: "100.0", Text: "found it", UserID: taskA},
	}, "C1", "100.0")

	if got := core.AuthorBotID(a.agentSidebar.thread.botUserID); got != "B1" {
		t.Errorf("tracked bot = %q, want B1", got)
	}
	if a.agentSidebar.unreadTotal() != 1 {
		t.Errorf("unread = %d after the reload, want the reply still unread", a.agentSidebar.unreadTotal())
	}
	if len(*tabNames) != 1 {
		t.Errorf("tab named %d times (%+v), want once", len(*tabNames), *tabNames)
	}
	for _, c := range (*calls)[1:] {
		if c.agent != agent {
			t.Errorf("reported as agent %q after %q: %+v", c.agent, agent, *calls)
			break
		}
	}
	for _, id := range []string{taskA, taskB} {
		if a.agentAuthorIsHuman(id) {
			t.Errorf("judge reads %q as a human", id)
		}
		if !a.isThreadAgent(id) {
			t.Errorf("%q is not the thread's agent", id)
		}
	}
	if got := lastReport(t, calls); got.working {
		t.Errorf("agent's own reply reads working: %+v", got)
	}
}
