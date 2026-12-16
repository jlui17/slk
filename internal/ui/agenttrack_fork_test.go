package ui

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/pinsbookmarks"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// agentCallLog records, in one ordered list, everything slk hands herdr
// and the judge for agent threads: each state report, each synthetic
// completion, each tab label and each verdict request.
type agentCallLog struct {
	lines  []string
	judged []judgeCall
}

func recordAgentCalls(a *App) *agentCallLog {
	log := &agentCallLog{}
	a.SetAgentReporter(
		func(agent, displayName, title string, state AgentState, status string) {
			log.lines = append(log.lines, fmt.Sprintf("report %s %s %q %s %q", agent, displayName, title, state, status))
		},
		func(agent, displayName, title, status string) {
			log.lines = append(log.lines, fmt.Sprintf("unread %s %s %q %q", agent, displayName, title, status))
		},
		func(label string) { log.lines = append(log.lines, fmt.Sprintf("tab %q", label)) },
		a.agentSidebar.userInfo,
	)
	a.SetAgentWorkingJudge(func(teamID, channelID, threadTS, key, message string, earlier []string, author tablabel.Author, post string) {
		log.judged = append(log.judged, judgeCall{teamID, channelID, threadTS, key, message, earlier, author, post})
		log.lines = append(log.lines, fmt.Sprintf("judge %s/%s/%s %s %s %q earlier=%d post=%q", teamID, channelID, threadTS, key, author, message, len(earlier), post))
	})
	return log
}

// answer is the verdict for the log's judge call n.
func (l *agentCallLog) answer(t *testing.T, n int, state AgentState) AgentWorkingVerdictMsg {
	t.Helper()
	return verdictFor(t, &l.judged, n, state)
}

// playAgentThreadDay drives one invented day of two agent threads
// through App.Update: every event the tracked agent thread takes (a
// reply, an agent's post and its verdict, a failed verdict and its
// retry, a reaction, an edit, a deletion, read and unread marks, an
// assistant's turn, a socket drop, herdr's reconnect and the tab's
// focus, a bot_message author resolving, a post of the user's Claude
// Code, an event of another workspace), then a switch to a second agent
// thread and a non-agent thread opened after it.
func playAgentThreadDay(t *testing.T, a *App, log *agentCallLog) {
	t.Helper()
	reply := func(ts, user, text string) NewMessageMsg {
		return NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: ts, ThreadTS: "100.0", UserID: user, Text: text}}
	}
	root := messages.MessageItem{TS: "100.0", UserID: "UHUMAN", Text: "<@UBOT> look at the night build of the kiosk"}
	a.setThreadPanel(root, []messages.MessageItem{
		{TS: "100.5", ThreadTS: "100.0", UserID: "UBOT", Text: "on it"},
	}, "C1", "100.0")
	a.threadVisible = true
	steps := []tea.Msg{
		reply("101.0", "UHUMAN", "and the label printer too"),
		agentReacts("101.0", "eyes"),
		reply("102.0", "UBOT", "the printer driver is pinned to an old release"),
	}
	for _, m := range steps {
		a.Update(m)
	}
	a.Update(log.answer(t, len(log.judged)-1, AgentIdle))
	a.Update(reply("103.0", "UHUMAN", "can you bump it?"))
	a.Update(agentReacts("103.0", "thumbsup"))
	a.Update(log.answer(t, len(log.judged)-1, AgentWorking))
	a.Update(AssistantStatusMsg{ChannelID: "C1", ThreadTS: "100.0", BotUserID: "UBOT", Status: "is thinking…"})
	a.Update(reply("104.0", "UBOT", "○ bump the driver\n○ your merge word"))
	a.Update(AssistantStatusMsg{ChannelID: "C1", ThreadTS: "100.0", BotUserID: "UBOT", Status: ""})
	a.Update(failureFor(t, &log.judged, len(log.judged)-1))
	a.Update(log.answer(t, len(log.judged)-1, AgentBlocked))
	a.Update(ThreadMarkedRemoteMsg{ChannelID: "C1", ThreadTS: "100.0", LastRead: "104.0", Read: true})
	a.Update(reply("105.0", "UHUMAN", "merge it"))
	a.Update(editedAgentReply("104.0", "○ bump the driver\n✓ your merge word"))
	a.Update(WSMessageDeletedMsg{ChannelID: "C1", TS: "105.0"})
	a.Update(ThreadMarkedRemoteMsg{ChannelID: "C1", ThreadTS: "100.0", LastRead: "103.0", Read: false})
	a.Update(AssistantStatusMsg{ChannelID: "C1", ThreadTS: "100.0", BotUserID: "UBOT", Status: "is merging…"})
	a.Update(ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateReconnecting)})
	a.Update(ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateConnected)})
	a.Update(HerdrConnectedMsg{})
	a.Update(HerdrTabViewMsg{Viewed: false})
	a.Update(HerdrTabViewMsg{Viewed: true})
	a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "106.0", ThreadTS: "100.0", UserID: "B0BOT/printer", Text: "driver 4.2 is out"}})
	a.Update(UserResolvedMsg{TeamID: "T1", UserID: "B0BOT/printer", IsBot: true})
	a.Update(usersClaudeCodePost("107.0", "merged the driver bump"))
	a.Update(log.answer(t, len(log.judged)-1, AgentIdle))
	a.Update(NewMessageMsg{TeamID: "T2", ChannelID: "C1", Message: messages.MessageItem{TS: "108.0", ThreadTS: "100.0", UserID: "UHUMAN", Text: "elsewhere"}})
	a.Update(WSMessageDeletedMsg{ChannelID: "C1", TS: "107.0"})

	// A second agent thread, rooted by the bot, replaces the first.
	second := messages.MessageItem{TS: "200.0", UserID: "UBOT", Text: "nightly report: two kiosks offline"}
	a.setThreadPanel(second, []messages.MessageItem{}, "C1", "200.0")
	a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "201.0", ThreadTS: "200.0", UserID: "UHUMAN", Text: "which ones?"}})
	a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "202.0", ThreadTS: "200.0", UserID: "UBOT", Text: "kiosk 3 and kiosk 7"}})
	a.Update(log.answer(t, len(log.judged)-1, AgentIdle))
	// A thread with no agent leaves tracking where it is.
	a.setThreadPanel(messages.MessageItem{TS: "300.0", UserID: "UHUMAN", Text: "lunch?"}, []messages.MessageItem{}, "C1", "300.0")
	a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "203.0", ThreadTS: "200.0", UserID: "UHUMAN", Text: "thanks"}})
	a.Update(ThreadMarkedRemoteMsg{ChannelID: "C1", ThreadTS: "200.0", LastRead: "203.0", Read: true})
}

// agentThreadDayCalls is what playAgentThreadDay sends herdr and the
// judge, recorded at 67084ea7, before agentTrack: the refactor, and
// pinned threads with no thread pinned, must send exactly this.
var agentThreadDayCalls = []string{
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" idle ""`,
	`tab "look at the night build of th…"`,
	`judge T1/C1/100.0 100.5|a|d335fb5d agent "on it" earlier=1 post=""`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "1 unread reply"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working ""`,
	`judge T1/C1/100.0 102.0|a|fd8824c8 agent "the printer driver is pinned to an old release" earlier=3 post=""`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" idle "2 unread replies"`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "3 unread replies"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working ""`,
	`judge T1/C1/100.0 103.0|h|ab63539c user "can you bump it?" earlier=0 post=""`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working "is thinking…"`,
	`judge T1/C1/100.0 104.0|a|bdf699bb agent "○ bump the driver ○ your merge word" earlier=5 post=""`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working ""`,
	`judge T1/C1/100.0 104.0|a|bdf699bb agent "○ bump the driver ○ your merge word" earlier=5 post=""`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" blocked "4 unread replies"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" blocked ""`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" blocked "1 unread reply"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working ""`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" idle ""`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "1 unread reply"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working "is merging…"`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "1 unread reply"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" idle "1 unread reply"`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "1 unread reply"`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "2 unread replies"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" working ""`,
	`judge T1/C1/100.0 106.0|a|bff95241 agent "driver 4.2 is out" earlier=5 post=""`,
	`judge T1/C1/100.0 107.0|c|859f0fba user's Claude Code "merged the driver bump *Sent using* @U0AJPPX8SE8" earlier=5 post="merged the driver bump *Sent using* @U0AJPPX8SE8"`,
	`report slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" idle "3 unread replies"`,
	`unread slack-claude @Claude "#z-claude-dreams @Claude look at the night build of the kiosk" "2 unread replies"`,
	`report slack-claude @Claude "#z-claude-dreams nightly report: two kiosks offline" idle ""`,
	`tab "nightly report: two kiosks of…"`,
	`judge T1/C1/200.0 200.0|a|f8f74fc3 agent "nightly report: two kiosks offline" earlier=0 post=""`,
	`unread slack-claude @Claude "#z-claude-dreams nightly report: two kiosks offline" "1 unread reply"`,
	`report slack-claude @Claude "#z-claude-dreams nightly report: two kiosks offline" working ""`,
	`judge T1/C1/200.0 202.0|a|b91fec66 agent "kiosk 3 and kiosk 7" earlier=2 post=""`,
	`report slack-claude @Claude "#z-claude-dreams nightly report: two kiosks offline" idle "2 unread replies"`,
	`unread slack-claude @Claude "#z-claude-dreams nightly report: two kiosks offline" "3 unread replies"`,
	`report slack-claude @Claude "#z-claude-dreams nightly report: two kiosks offline" working ""`,
}

// With no thread pinned, slk sends herdr and the judge exactly what it
// sent before agentTrack and pinned threads: the same reports, in the
// same order, with the same words, and the same tab labels.
func TestAgentThreadReportsWithNoPinsAreUnchanged(t *testing.T) {
	a, _, _ := newAgentTestApp(t)
	log := recordAgentCalls(a)
	playAgentThreadDay(t, a, log)
	if got, want := strings.Join(log.lines, "\n"), strings.Join(agentThreadDayCalls, "\n"); got != want {
		t.Errorf("calls differ from the recording.\ngot:\n%s\n\nwant:\n%s", got, want)
	}
}

// Outside herdr no agent-thread user lookup is installed. A message whose
// mention names a user slk's name map does not know is still flattened,
// to the raw id, where it used to crash slk: in Slack's pins of a
// conversation (p) and in the links picker's previews.
func TestFlattenWithoutHerdrKeepsAnUnknownMention(t *testing.T) {
	a := newHarnessApp(t)
	rows := a.pinRows([]pinsbookmarks.Pin{{TS: "1700000000.000100", UserID: "U1", Text: "<@UNOBODY> the kiosk labels"}})
	if got := rows[0].Text; got != "@UNOBODY the kiosk labels" {
		t.Errorf("pinned message reads %q; want %q", got, "@UNOBODY the kiosk labels")
	}
}
