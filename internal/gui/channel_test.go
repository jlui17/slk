package gui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

// chanNow is noon on a Friday; every ts below is that day unless it says
// otherwise.
var chanNow = time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)

// chanTS is the ts of h:m on chanNow's day, days before it.
func chanTS(days, h, m int) string {
	return fmt.Sprintf("%d.000100", time.Date(2026, 12, 4-days, h, m, 0, 0, time.UTC).Unix())
}

func testChannel() Channel {
	return Channel{
		TeamID: "T1", ChannelID: "C1", Name: "kiosk-app", Topic: "Releases & field reports", Type: "channel",
		Messages: []core.MessageItem{
			{TS: chanTS(1, 16, 0), UserID: "U1", UserName: "Rowan", Text: "rc1 is on the kiosks"},
			{TS: chanTS(0, 8, 40), UserID: "U2", UserName: "Tomas", Text: "no restarts overnight"},
			{TS: chanTS(0, 9, 2), UserID: "U3", UserName: "Mei", Text: "the map tiles are in", ReplyCount: 2},
			{TS: chanTS(0, 9, 3), UserID: "U3", UserName: "Mei", Text: "labels look small"},
			{TS: chanTS(0, 9, 20), UserID: "U4", UserName: "Dario", Text: "screen dims after 30 seconds"},
		},
		More: true,
		Now:  chanNow,
	}
}

// The header names a channel with a # and its topic; a direct message
// has no #. Its data-title is the page's title.
func TestChannelHead(t *testing.T) {
	c := testChannel()
	want := `<div class="head-in" data-title="#kiosk-app"><span class="chan"><span class="hash">#</span>kiosk-app</span><span class="topic" title="Releases &amp; field reports">Releases &amp; field reports</span></div>`
	if got := renderChannelHead(c); got != want {
		t.Errorf("channel header:\n got %s\nwant %s", got, want)
	}
	c.Type, c.Name, c.Topic = "dm", "Ines <Okafor>", ""
	want = `<div class="head-in" data-title="Ines &lt;Okafor&gt;"><span class="chan">Ines &lt;Okafor&gt;</span></div>`
	if got := renderChannelHead(c); got != want {
		t.Errorf("direct message header:\n got %s\nwant %s", got, want)
	}
}

// The messages are the thread's, by the thread's renderer, with ids of
// their own; a day divider opens each day; a run continues by the
// terminal's rule; the root names the conversation with no thread and
// says older messages can come.
func TestChannelMessages(t *testing.T) {
	html, _ := renderChannel(testChannel())
	for _, want := range []string{
		`<div class="msgs" data-team="T1" data-thread="C1/" data-more="1" data-you="">`,
		`<div class="day" id="cd-` + chanTS(1, 16, 0) + `">Yesterday</div>`,
		`<div class="day" id="cd-` + chanTS(0, 8, 40) + `">Today</div>`,
		`<article class="msg" id="c-` + chanTS(0, 9, 2) + `">`,
		`<article class="msg cont" id="c-` + chanTS(0, 9, 3) + `">`,
		`no restarts overnight`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("channel lacks %s:\n%s", want, html)
		}
	}
	if strings.Contains(html, `id="m-`) {
		t.Errorf("a channel message has a thread's id, which the thread's parent may hold at once:\n%s", html)
	}
	c := testChannel()
	c.More = false
	if html, _ := renderChannel(c); strings.Contains(html, "data-more") {
		t.Errorf("no older messages can come, but the root says they can:\n%s", html)
	}
	if strings.Contains(html, "data-wide") {
		t.Errorf("the window holds only the newest, but the root says it holds more:\n%s", html)
	}
	c.Wide = true
	if html, _ := renderChannel(c); !strings.Contains(html, `data-wide="1"`) {
		t.Errorf("the window holds more than the newest, but the root does not say so:\n%s", html)
	}
}

// The New line stands before the first unread message, as slk's pane
// draws its own, and a run never crosses it.
func TestChannelNewLine(t *testing.T) {
	c := testChannel()
	c.NewTS = chanTS(0, 9, 3)
	html, _ := renderChannel(c)
	want := `<div class="newline" id="c-new">New</div><article class="msg" id="c-` + chanTS(0, 9, 3) + `">`
	if !strings.Contains(html, want) {
		t.Errorf("the New line is not before the first unread message, starting a run:\n%s", html)
	}
	c.NewTS = ""
	if html, _ := renderChannel(c); strings.Contains(html, "newline") {
		t.Errorf("no unread mark, but a New line:\n%s", html)
	}
}

// Under a thread's parent: its reply count, an amber "new replies" when
// slk knows of unread ones, and when its last reply came when slk knows
// that; a message with no replies, or a reply shown in the channel, has
// no line.
func TestChannelRepliesLine(t *testing.T) {
	parent := chanTS(0, 9, 2)
	for _, c := range []struct {
		name string
		note ThreadNote
		want string
	}{
		{"nothing known", ThreadNote{}, `<button type="button" class="replies">` + turnIcon + `<span>2 replies</span></button>`},
		{"last reply today", ThreadNote{LastReplyTS: chanTS(0, 9, 14)}, `<span>2 replies</span><span class="last">last reply 9:14 AM</span></button>`},
		{"unread, yesterday", ThreadNote{LastReplyTS: chanTS(1, 18, 0), Unread: true}, `<span>2 replies</span><span class="fresh">new replies</span><span class="last">last reply yesterday</span></button>`},
		{"earlier", ThreadNote{LastReplyTS: chanTS(3, 18, 0)}, `<span class="last">last reply Tuesday, December 1st</span>`},
	} {
		ch := testChannel()
		ch.Threads = map[string]ThreadNote{parent: c.note}
		html, _ := renderChannel(ch)
		if !strings.Contains(html, c.want) {
			t.Errorf("%s: lacks %s:\n%s", c.name, c.want, html)
		}
		if strings.Count(html, `class="replies"`) != 1 {
			t.Errorf("%s: want one replies line, under the parent:\n%s", c.name, html)
		}
	}
	ch := testChannel()
	ch.Clock24 = true
	ch.Threads = map[string]ThreadNote{parent: {LastReplyTS: chanTS(0, 14, 7)}}
	if html, _ := renderChannel(ch); !strings.Contains(html, "last reply 14:07</span>") {
		t.Errorf("a 24-hour clock is not followed:\n%s", html)
	}
	ch = testChannel()
	ch.Messages = []core.MessageItem{{TS: chanTS(0, 9, 0), ThreadTS: chanTS(0, 8, 0), Subtype: "thread_broadcast", UserName: "Mei", Text: "also in the channel", ReplyCount: 1}}
	if html, _ := renderChannel(ch); strings.Contains(html, "replies") {
		t.Errorf("a reply shown in the channel has a replies line:\n%s", html)
	}
}

// slk showing a view the page cannot draw says so in one plain line, and
// no conversation shows a line too; neither names a conversation an
// action could act on.
func TestChannelNotice(t *testing.T) {
	html, _ := renderChannel(Channel{Notice: "slk is showing Threads, which this page can't show yet."})
	want := `<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing Threads, which this page can&#39;t show yet.</p></div>`
	if html != want {
		t.Errorf("notice:\n got %s\nwant %s", html, want)
	}
	if html, _ := renderChannel(Channel{}); !strings.Contains(html, `data-thread=""`) || !strings.Contains(html, "No conversation is open") {
		t.Errorf("no conversation:\n%s", html)
	}
}

// The channel box tells the page where a message goes and what slk holds,
// with the placeholder in Slack's words.
func TestChannelBox(t *testing.T) {
	got := renderChannelBox(ChannelBox{TeamID: "T1", ChannelID: "C1", Name: "kiosk-app", Draft: `half "typed"`, Blocked: ""})
	want := `<div data-team="T1" data-thread="C1/" data-draft="half &#34;typed&#34;" data-hold="" data-acks="" data-blocked="" data-placeholder="Message #kiosk-app"></div>`
	if got != want {
		t.Errorf("channel box:\n got %s\nwant %s", got, want)
	}
	if got := renderChannelBox(ChannelBox{TeamID: "T1", ChannelID: "D1", Name: "Ines Okafor", DirectMessage: true}); !strings.Contains(got, `data-placeholder="Message Ines Okafor"`) {
		t.Errorf("a direct message's placeholder has a #:\n%s", got)
	}
	if got := renderChannelBox(ChannelBox{}); got != `<div data-thread=""></div>` {
		t.Errorf("no conversation: %s", got)
	}
}

// BenchmarkRenderChannel is the cost of rendering n channel messages:
// what the page would pay on slk's update loop for each change if it
// drew every loaded message instead of a window.
func BenchmarkRenderChannel(b *testing.B) {
	for _, n := range []int{100, 200, 1000, 5000} {
		b.Run(fmt.Sprintf("messages=%d", n), func(b *testing.B) {
			c := Channel{TeamID: "T1", ChannelID: "C1", Name: "kiosk-app", Now: chanNow, More: true}
			start := chanNow.Add(-time.Duration(n) * time.Minute)
			for i := range n {
				c.Messages = append(c.Messages, core.MessageItem{
					TS: fmt.Sprintf("%d.000100", start.Add(time.Duration(i)*time.Minute).Unix()), UserID: fmt.Sprintf("U%d", i%7), UserName: fmt.Sprintf("Person %d", i%7),
					Text:       fmt.Sprintf("Thanks <@U%d>, I looked at *the totals* in `checkout/totals.ts` and _it_ rounds wrong :thumbsup: see <https://example.com/issues/%d|issue %d>.", i%7, i, i),
					ReplyCount: i % 5 / 4 * 3,
				})
			}
			b.ResetTimer()
			for b.Loop() {
				renderChannel(c)
			}
		})
	}
}
