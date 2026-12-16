package ui

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// What the user typed for testdata/self_sent_reply.json. The fixture's
// block is the one upstream's mrkdwn.Convert builds for this text and
// its text the mrkdwn slk sends with it (blockkit.RichTextToMrkdwn),
// on the assumption that Slack stores the block unchanged; that is not
// verified live. Before the merge the fixture held what Slack stored for
// the old converter's block, two sections and no blank rows; the
// draw-path half of that (neighbouring sections on rows of their own)
// is pinned by blockkit's
// TestRichTextToDrawnMrkdwn_NeighbouringElementsDrawOnTheirOwnRows. The
// mrkdwn fallback differs from the block as drawn: its list items read
// "- ", where the block draws • and ◦.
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
	mr, blocks := convertForPlaceholder(selfSentTyped)
	return messages.MessageItem{TS: ts, UserID: "USELF", UserName: "you", Text: mr, Blocks: blocks, ThreadTS: threadTS}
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

// The placeholder's text is the mrkdwn slk sends (blockkit.RichTextToMrkdwn,
// as client.postMessage builds it), not the drawn form: a style inside a
// word carries no zero-width space and a nested bullet no ◦. Only the
// placeholder's blocks are drawn.
func TestPlaceholderTextIsTheSentMrkdwn(t *testing.T) {
	const typed = "un**believ**able\n\n- first\n  - nested"
	app := NewApp()
	app.SetCurrentUserID("USELF")
	app.activeChannelID = "C1"
	app.Update(SendMessageMsg{ChannelID: "C1", Text: typed})
	msgs := app.messagepane.Messages()
	if len(msgs) != 1 {
		t.Fatalf("messages = %d, want the placeholder", len(msgs))
	}
	text := msgs[0].Text
	if strings.Contains(text, "\u200b") || strings.Contains(text, "◦") {
		t.Errorf("placeholder text = %q, want no zero-width space and no ◦", text)
	}
	if !strings.Contains(text, "believ") || !strings.Contains(text, "nested") {
		t.Errorf("placeholder text = %q, want the typed words", text)
	}
	if len(msgs[0].Blocks) == 0 {
		t.Error("placeholder has no blocks to draw from")
	}
}

// A send converts the typed text into its placeholder inside App.Update,
// so the conversion's time is time the terminal cannot redraw or read a
// key. "~_*" sixteen times held Update for over three minutes before
// mrkdwn's parseMemo; each send must now return at once.
func TestSendOfUnclosedMarkersReturnsAtOnce(t *testing.T) {
	text := strings.Repeat("~_*", 16)
	for _, c := range []struct {
		name string
		msg  any
	}{
		{"channel send", SendMessageMsg{ChannelID: "C1", Text: text}},
		{"thread send", SendThreadReplyMsg{ChannelID: "C1", ThreadTS: "1700000000.000100", Text: text}},
	} {
		t.Run(c.name, func(t *testing.T) {
			app := newThreadBroadcastApp(t)
			done := make(chan time.Duration, 1)
			go func() {
				start := time.Now()
				app.Update(c.msg)
				done <- time.Since(start)
			}()
			select {
			case took := <-done:
				t.Logf("Update returned after %v", took)
				if took > 200*time.Millisecond {
					t.Errorf("Update took %v, want at most 200ms", took)
				}
			case <-time.After(2 * time.Second):
				t.Fatal("Update has not returned after 2s")
			}
		})
	}
}
