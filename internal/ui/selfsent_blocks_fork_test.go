package ui

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// What the user typed for testdata/self_sent_reply.json, whose blocks
// are what Slack stores for it. Its mrkdwn fallback differs from the
// blocks: a blank row after each opening line, a nested bullet drawn •,
// and the closing paragraph run onto the nested item.
const selfSentTyped = "here is some feedback from a friend:\n\nthree notes on the garden:\n\n" +
	"- water the tomatoes every morning before it gets hot\n" +
	"- move the bench under the oak so it gets shade in the afternoon. ideally near the path\n" +
	"  - or we leave the bench where it is and plant a hedge beside it.\n\n" +
	"the second note is a bit unclear. explain it simply"

const (
	selfSentParentTS = "1700000000.000100"
	selfSentWidth    = 100
)

// selfSentStored is the message as Slack stores it, the way a fresh load
// and the WS echo carry it.
func selfSentStored(t *testing.T) messages.MessageItem {
	t.Helper()
	data, err := os.ReadFile("testdata/self_sent_reply.json")
	if err != nil {
		t.Fatal(err)
	}
	var sm slack.Message
	if err := json.Unmarshal(data, &sm); err != nil {
		t.Fatal(err)
	}
	return messages.MessageItem{TS: sm.Timestamp, UserID: "USELF", UserName: "you", Text: sm.Text, ThreadTS: sm.ThreadTimestamp, Blocks: blockkit.Parse(sm.Blocks)}
}

// sentCopy is the message the send service hands back (cmd/slk's Send
// and SendReply): the mrkdwn and the block client.postMessage sent.
func sentCopy(ts, threadTS string) messages.MessageItem {
	mr, block := mrkdwn.Convert(selfSentTyped)
	return messages.MessageItem{TS: ts, UserID: "USELF", UserName: "you", Text: mr, Blocks: blockkit.ParseSent(block), ThreadTS: threadTS}
}

// bodyRows is the message's body as drawn, from its first line to its
// last; the header rows (time, a placeholder's own clock) are left out.
func bodyRows(t *testing.T, view string) string {
	t.Helper()
	lines := strings.Split(ansi.Strip(view), "\n")
	first, last := -1, -1
	for i, l := range lines {
		if strings.Contains(l, "here is some feedback") && first < 0 {
			first = i
		}
		if strings.Contains(l, "explain it simply") {
			last = i
		}
	}
	if first < 0 || last < first {
		t.Fatalf("message body not in view:\n%s", ansi.Strip(view))
	}
	rows := lines[first : last+1]
	for i, r := range rows {
		rows[i] = strings.TrimRight(r, " │█")
	}
	return strings.Join(rows, "\n")
}

func newSelfSentApp() *App {
	app := NewApp()
	app.SetCurrentUserID("USELF")
	app.activeChannelID = "C1"
	app.threadPanel.SetThread(messages.MessageItem{TS: selfSentParentTS, UserName: "alice", Text: "parent"}, nil, "C1", selfSentParentTS)
	app.threadVisible = true
	app.focusedPanel = PanelThread
	return app
}

// A reply slk sent draws from the rich_text block it sent, which is the
// block Slack stores: the placeholder, the sent copy that replaces it,
// and the copy after Slack's echo draw the rows a fresh load draws.
func TestOwnThreadReplyDrawsLikeAFreshLoad(t *testing.T) {
	stored := selfSentStored(t)
	fresh := newSelfSentApp()
	fresh.threadPanel.SetThread(messages.MessageItem{TS: selfSentParentTS, UserName: "alice", Text: "parent"}, []messages.MessageItem{stored}, "C1", selfSentParentTS)
	want := bodyRows(t, fresh.threadPanel.View(40, selfSentWidth))

	app := newSelfSentApp()
	check := func(step string) {
		t.Helper()
		if got := bodyRows(t, app.threadPanel.View(40, selfSentWidth)); got != want {
			t.Errorf("%s draws\n%s\nwant (fresh load)\n%s", step, got, want)
		}
	}
	app.Update(SendThreadReplyMsg{ChannelID: "C1", ThreadTS: selfSentParentTS, Text: selfSentTyped})
	check("placeholder")
	localTS := app.threadPanel.SelectedReply().TS
	app.Update(ThreadReplySentMsg{ChannelID: "C1", ThreadTS: selfSentParentTS, LocalTS: localTS, Message: sentCopy(stored.TS, selfSentParentTS)})
	check("sent copy")
	app.Update(NewMessageMsg{ChannelID: "C1", Message: stored})
	check("after echo")
}

// The same for a message sent to the channel, in the message pane.
func TestOwnChannelMessageDrawsLikeAFreshLoad(t *testing.T) {
	stored := selfSentStored(t)
	stored.ThreadTS = ""
	fresh := messages.New([]messages.MessageItem{stored}, "general")
	want := bodyRows(t, fresh.View(40, selfSentWidth))

	app := NewApp()
	app.SetCurrentUserID("USELF")
	app.activeChannelID = "C1"
	check := func(step string) {
		t.Helper()
		if got := bodyRows(t, app.messagepane.View(40, selfSentWidth)); got != want {
			t.Errorf("%s draws\n%s\nwant (fresh load)\n%s", step, got, want)
		}
	}
	app.Update(SendMessageMsg{ChannelID: "C1", Text: selfSentTyped})
	check("placeholder")
	localTS := app.messagepane.Messages()[0].TS
	app.Update(MessageSentMsg{ChannelID: "C1", LocalTS: localTS, Message: sentCopy(stored.TS, "")})
	check("sent copy")
	app.Update(NewMessageMsg{ChannelID: "C1", Message: stored})
	check("after echo")
}
