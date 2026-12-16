package gui

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/pinned"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes".

var (
	waitsWord   = pinned.Word{Kind: pinned.KindAgentWaits, Text: "Waits for you", Shape: pinned.ShapePause, Tone: pinned.ToneAmber, Weight: 600}
	workingWord = pinned.Word{Kind: pinned.KindWorking, Text: "Working", Shape: pinned.ShapeArc, Tone: pinned.ToneBlue, Weight: 600}
	doneWord    = pinned.Word{Kind: pinned.KindDone, Text: "Done", Shape: pinned.ShapeCheck, Tone: pinned.ToneInk, Weight: 600}
	timeWord    = pinned.Word{Kind: pinned.KindTime, Text: "2h", Shape: pinned.ShapeNone, Tone: pinned.ToneGrey, Weight: 400}
)

// A pinned thread's replies line ends with its row's word and "Pinned";
// a time says nothing beside "Pinned"; a thread not pinned has neither;
// a pinned root with no replies has the line all the same.
func TestRepliesLine_SaysPinned(t *testing.T) {
	for _, c := range []struct {
		n    ThreadNote
		want []string
		not  []string
	}{
		{ThreadNote{Pinned: true, Word: waitsWord}, []string{`<span class="pw"><span class="st" data-tone="amber"`, "Waits for you", `<span class="pinmark">`, "Pinned</span>"}, nil},
		{ThreadNote{Pinned: true, Word: timeWord}, []string{"Pinned</span>"}, []string{`class="pw"`}},
		{ThreadNote{}, nil, []string{"pinmark", `class="pw"`}},
	} {
		got := pinnedRepliesWords(c.n)
		for _, w := range c.want {
			if !strings.Contains(got, w) {
				t.Errorf("%+v: no %q in %s", c.n, w, got)
			}
		}
		for _, w := range c.not {
			if strings.Contains(got, w) {
				t.Errorf("%+v: %q in %s", c.n, w, got)
			}
		}
	}
	ch := pickerChannel()
	html, _ := renderChannel(ch)
	if !strings.Contains(html, `data-none`) || !strings.Contains(html, "No replies yet") {
		t.Errorf("a pinned root with no replies has no replies line:\n%s", html)
	}
}

// The preview names its thread (data-key) and says what it is: its one
// main button ("Pin and open", or "Open" when pinned), none when the
// channel is not joined, where the refusal's words are instead; it
// escapes every string slk hands it.
func TestRenderThreadPreview(t *testing.T) {
	bad := `<img src=x onerror=alert(1)>"&`
	v := pickerPreview("1764774000.000100", "Fix the label wrap", 3, false)
	html, _ := renderThreadPreview(v)
	for _, w := range []string{`data-key="C1/1764774000.000100"`, `data-state="ready"`, `data-draft="Fix the label wrap"`, "Pin and open<kbd>↵</kbd>", "3 replies", previewFoot, `id="p-1764774000.000100"`} {
		if !strings.Contains(html, w) {
			t.Errorf("no %q in %s", w, html)
		}
	}
	v.Pinned, v.Word = true, waitsWord
	html, _ = renderThreadPreview(v)
	for _, w := range []string{"Open<kbd>↵</kbd>", "Already pinned", "Waits for you", `data-draft="Already pinned: Fix the label wrap"`, " data-pinned"} {
		if !strings.Contains(html, w) {
			t.Errorf("pinned: no %q in %s", w, html)
		}
	}
	v.NotMember = "Join #kiosk-app first. slk gets no live news from a channel you have not joined."
	html, _ = renderThreadPreview(v)
	if strings.Contains(html, "pv-go") || !strings.Contains(html, `class="pv-why"`) || !strings.Contains(html, " data-refused") {
		t.Errorf("not joined: %s", html)
	}
	v = pickerPreview("1764774000.000100", bad, 0, false)
	v.Channel, v.People = bad, bad
	html, _ = renderThreadPreview(v)
	if strings.Contains(html, "<img") || strings.Contains(html, `onerror=alert(1)>"`) {
		t.Errorf("an untrusted string is not escaped: %s", html)
	}
	if !strings.Contains(html, "No replies yet") {
		t.Errorf("a thread with no replies: %s", html)
	}
	none, _ := renderThreadPreview(ThreadPreview{})
	if !strings.Contains(none, `data-key=""`) || !strings.Contains(none, previewNothing) {
		t.Errorf("no thread: %s", none)
	}
}

// The Inbox marks a pinned row and writes each count for both looks,
// with the t3 look's note when a row is left out.
func TestInbox_PinnedRowsAndCounts(t *testing.T) {
	in := inboxOf()
	in.Waiting[0].Pinned = true
	html, _ := renderInbox(in)
	for _, w := range []string{` data-pinned`, `<span class="n all">3</span><span class="n out">2</span>`, `<span class="count all">3 wait for you`, `<span class="count out">2 wait for you`, inboxPinnedHint} {
		if !strings.Contains(html, w) {
			t.Errorf("no %q in %s", w, html)
		}
	}
	html, _ = renderInbox(inboxOf())
	if strings.Contains(html, "data-pinned") || strings.Contains(html, inboxPinnedHint) || strings.Contains(html, `class="n all"`) {
		t.Errorf("an Inbox with nothing pinned draws as before: %s", html)
	}
	if got := inboxRowCount(4, 3); got != `<span class="pill all" aria-label="4 wait for you">4</span><span class="pill out" aria-label="3 wait for you">3</span>` {
		t.Errorf("the list's count: %s", got)
	}
}

// ---------- The fixtures of tools/pagetest/picker.mjs ----------

// pickerAt is the ts of a message posted d before viewsNow.
func pickerAt(d time.Duration) string { return viewTS(viewsNow.Add(-d)) }

var pickerUsers = map[string]string{"U1": "Mei-Lin Castell", "U2": "Dario Whitlock", "U3": "Ines Okafor", "U9": "Rowan Ashby", "UBOT": "Claude"}

// pickerMessages is #kiosk-app: roots, some with replies, some pinned.
func pickerMessages() []core.MessageItem {
	m := func(d time.Duration, user, text string, replies int) core.MessageItem {
		return core.MessageItem{TS: pickerAt(d), UserID: user, UserName: pickerUsers[user], Text: text, ReplyCount: replies}
	}
	app := m(90*time.Minute, "", "Build *4.8.2-rc1* passed: 212 tests ran and none failed.", 1)
	app.UserName, app.BotID = "Dockhand", "B1"
	return []core.MessageItem{
		m(4*24*time.Hour, "U2", "Rain warning before unlock: can we close this out this week?", 1),
		m(26*time.Hour, "U1", "What does a rider see when their ride was queued while the kiosk was offline for more than ten minutes?", 2),
		m(100*time.Minute, "U2", "Should the kiosk show a rain warning before a rider unlocks a bike?", 3),
		app,
		m(58*time.Minute, "U1", "The new map tiles are in. Can someone fix how the Harbor Loop labels wrap at small sizes? _Lighthouse Point_ breaks onto three lines on the kiosk.", 3),
		m(13*time.Minute, "U3", "Kiosks at *Dockside* lose queued rentals when they are offline for more than ten minutes. <@UBOT> can you keep them?", 1),
		m(5*time.Minute, "U9", "Who has the spare kiosk keys this week?", 0),
	}
}

func pickerChannel() Channel {
	msgs := pickerMessages()
	notes := map[string]ThreadNote{
		msgs[0].TS: {LastReplyTS: pickerAt(4*24*time.Hour - 5*time.Hour), Pinned: true, Word: doneWord},
		msgs[1].TS: {LastReplyTS: pickerAt(26*time.Hour - 85*time.Minute), Pinned: true, Word: doneWord},
		msgs[2].TS: {LastReplyTS: pickerAt(11 * time.Minute), Unread: true},
		msgs[3].TS: {LastReplyTS: pickerAt(84 * time.Minute)},
		msgs[4].TS: {LastReplyTS: pickerAt(2 * time.Minute), Pinned: true, Word: waitsWord},
		msgs[5].TS: {LastReplyTS: pickerAt(10 * time.Minute), Pinned: true, Word: workingWord},
		msgs[6].TS: {Pinned: true, Word: timeWord},
	}
	return Channel{TeamID: "T1", ChannelID: "C1", Name: "kiosk-app", Topic: "Rental kiosks: the app, the screens and the field reports", Type: "channel",
		Messages: msgs, Threads: notes, UserNames: pickerUsers, ChannelNames: map[string]string{"C1": "kiosk-app"}, Now: viewsNow, SelfID: "U9"}
}

// pickerPreview is the preview of #kiosk-app's thread ts, with n replies.
func pickerPreview(ts, title string, n int, loading bool) ThreadPreview {
	var root core.MessageItem
	for _, m := range pickerMessages() {
		if m.TS == ts {
			root = m
		}
	}
	if root.TS == "" {
		root = core.MessageItem{TS: ts, UserID: "U1", Text: title}
	}
	var replies []core.MessageItem
	texts := []string{"I can cut the longest labels to two lines, or keep one line and shrink the type to 11px. Which do you want?", "Two lines. Keep the type size.", "On it. Reading the label renderer first."}
	for i := 0; i < n && !loading; i++ {
		who := []string{"UBOT", "U9", "UBOT"}[i%3]
		replies = append(replies, core.MessageItem{TS: pickerAt(time.Duration(50-10*i) * time.Minute), ThreadTS: ts, UserID: who, UserName: pickerUsers[who], Text: texts[i%3]})
	}
	people := "1 person"
	if n > 0 {
		people = "2 people and Claude"
	}
	return ThreadPreview{TeamID: "T1", ChannelID: "C1", ThreadTS: ts, Loading: loading, Title: title, Channel: "kiosk-app", Glyph: "hash", Replies: n, People: people,
		Thread: Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: ts, Parent: root, Replies: replies, UserNames: pickerUsers, Now: viewsNow, SelfID: "U9"}}
}

// pickerFixtures is every part picker.mjs serves, by file name.
func pickerFixtures() map[string]string {
	out := map[string]string{}
	ch := pickerChannel()
	out["channel-head.html"] = renderChannelHead(ch)
	out["channel.html"], _ = renderChannel(ch)
	msgs := pickerMessages()
	for i, m := range msgs {
		v := pickerPreview(m.TS, plainLine(m.Text), m.ReplyCount, false)
		if n := ch.Threads[m.TS]; n.Pinned {
			v.Pinned, v.Word = true, n.Word
		}
		out[fmt.Sprintf("preview-%d.html", i)], _ = renderThreadPreview(v)
	}
	loading, _ := renderThreadPreview(pickerPreview(msgs[2].TS, plainLine(msgs[2].Text), 3, true))
	out["preview-loading.html"] = loading
	out["preview-none.html"], _ = renderThreadPreview(ThreadPreview{})
	// A thread in a channel the reader has not joined, from the Inbox.
	away := pickerPreview(pickerAt(3*time.Hour), "Archive the winter rental rates", 0, false)
	away.ChannelID, away.Channel, away.Thread.ChannelID = "C7", "rentals-archive", "C7"
	away.NotMember = "Join #rentals-archive first. slk gets no live news from a channel you have not joined."
	out["preview-away.html"], _ = renderThreadPreview(away)
	// The Inbox: one row that waits is a pinned thread, left out in t3.
	in := inboxOf()
	in.Waiting[0].ThreadTS, in.Waiting[0].ChannelID, in.Waiting[0].Pinned = msgs[4].TS, "C1", true
	in.Waiting[0].Note = "Fix the label wrap"
	in.Waiting = append(in.Waiting, InboxRow{ChannelID: "C7", ThreadTS: pickerAt(3 * time.Hour), MessageTS: pickerAt(3 * time.Hour), Conv: "rentals-archive", ConvType: "channel",
		Reason: InboxMention, WhoID: "U2", Text: "<@U9> can we archive the winter rental rates?", When: pickerAt(3 * time.Hour), Ask: pickerAt(3 * time.Hour)})
	out["inbox.html"], _ = renderInbox(in)
	out["list.html"] = renderList(List{TeamID: "T1", Workspace: "Tidewater Bikes", Views: []ListView{
		{Name: "inbox", Label: "Inbox", Count: len(in.Waiting), Waits: true, Pinned: 1},
		{Name: "threads", Label: "Threads", Count: 1},
	}, Sections: []ListSection{
		{Key: "S1", Name: "Channels", Rows: []ListRow{
			{ID: "C1", Name: "kiosk-app", Type: "channel", Open: true},
			{ID: "C5", Name: "field-ops", Type: "channel"},
			{ID: "C6", Name: "design-crit", Type: "channel", Unread: true},
			{ID: "C2", Name: "launch-checklist", Type: "private"},
			{ID: "C3", Name: "docs", Type: "channel"},
			{ID: "C4", Name: "ops", Type: "channel", Unread: true},
		}},
		{Key: "S2", Name: "Direct messages", Rows: []ListRow{
			{ID: "D1", Name: "Ines Okafor", Type: "dm", Presence: "active"},
			{ID: "D2", Name: "Dario Whitlock", Type: "dm", Presence: "away"},
		}},
	}})
	return out
}

// TestPickerFixtures holds tools/pagetest/fixture/picker to what slk
// renders; write them again with
//
//	tools/go.sh test ./internal/gui -run TestPickerFixtures -args -write-fixtures
func TestPickerFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "picker")
	if *writeFixtures {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for name, html := range pickerFixtures() {
		path := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != html {
			t.Errorf("%s is not what slk renders (err %v); write it again with -write-fixtures", name, err)
		}
	}
}
