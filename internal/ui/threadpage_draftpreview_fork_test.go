package ui

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

func draftPreviewOf(id string, seq uint64, text string) gui.Action {
	return gui.Action{Type: gui.ActionDraftPreview, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &gui.DraftPreviewAsk{Seq: seq, Text: text}}
}

// The preview of a box's text is drawn exactly as the message the page
// shows once that text is sent: the same conversion and the same
// renderer, so a mention, a style and a link look the same before and
// after. The terminal's own preview and box stay as they were.
func TestPageDraftPreviewIsTheSentMessage(t *testing.T) {
	const text = "Ship the *kiosk* build to @nadia, see [the notes](https://example.com/r12) :tada:"
	// Slack never answers the send here, so the page shows the message as
	// slk shows it while it is being sent: slk's own conversion of it.
	app, _, pageURL := pageApp(t, func(replyCall) tea.Msg { return nil })
	before := terminalOf(app)
	update(app, pageActOnly(t, app, draftPreviewOf("d1", 7, text))) // the conversion's answer
	part := fetchPart(t, pageURL, "draft-preview")
	m := regexp.MustCompile(`^<div data-team="T1" data-channel="C1" data-thread="1.0" data-seq="7"><div class="body">(.*)</div></div>$`).FindStringSubmatch(part)
	if m == nil {
		t.Fatalf("the part is %q", part)
	}
	preview := m[1]
	if after := terminalOf(app); after != before || app.threadCompose.PreviewOn() {
		t.Errorf("the preview changed the terminal:\nbefore %+v\nafter  %+v (its preview on: %v)", before, after, app.threadCompose.PreviewOn())
	}

	update(app, pageAct(t, app, reply(text)))
	sent := regexp.MustCompile(`<article class="msg[^"]*pending[^"]*" id="m-local:[^"]*" data-timeline-row-kind="message">.*?<div class="body">(.*?)</div></div></article>`).FindStringSubmatch(pageThread(t, pageURL))
	if sent == nil {
		t.Fatalf("no reply being sent in the thread: %s", pageThread(t, pageURL))
	}
	if preview != sent[1] {
		t.Errorf("the preview draws\n%s\nthe sent message draws\n%s", preview, sent[1])
	}
	for _, want := range []string{"<strong>kiosk</strong>", `>the notes</a>`} {
		if !strings.Contains(preview, want) {
			t.Errorf("the preview has no %q: %s", want, preview)
		}
	}
}

// What the preview says instead of a body is what the terminal's says,
// for the same text in the box.
func TestPageDraftPreviewNoteIsTheTerminals(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	for i, text := range []string{"/remind me at 5", "", "   ", "hello", " /not a command"} {
		app.threadCompose.SetValue(text)
		want := app.draftPreviewNote(&app.threadCompose, PanelThread)
		if got := pageDraftPreviewNote(text, false, false); got != want {
			t.Errorf("%q: the page notes %q, the terminal %q", text, got, want)
		}
		pageActOnly(t, app, draftPreviewOf("n", uint64(i+1), text))
		if part := fetchPart(t, pageURL, "draft-preview"); want != "" && !strings.Contains(part, `<p class="dp-note">`+want+`</p>`) {
			t.Errorf("%q: the part is %q, want the note %q", text, part, want)
		}
	}
	if got := pageDraftPreviewNote("a caption", true, false); got != "caption is sent as typed" {
		t.Errorf("with files the page notes %q", got)
	}
}

// No text the page sends for a preview holds slk's update loop: Update
// returns at once and the conversion runs off it, and a text that takes
// longer than pagePreviewWait gets a sentence. The texts are the ones
// that took the mrkdwn parser seconds to minutes before its fix, and
// 40,000 characters of the worst of them still take it 170 to 430 ms.
// Update runs as in TestSendOfUnclosedMarkersReturnsAtOnce: in its own
// goroutine, so a regression fails here instead of hanging the test.
func TestPageDraftPreviewNeverHoldsSlk(t *testing.T) {
	wait := pagePreviewWait
	pagePreviewWait = 100 * time.Millisecond
	t.Cleanup(func() { pagePreviewWait = wait })
	for _, c := range []struct{ name, text string }{
		{"~_* sixteen times", strings.Repeat("~_*", 16)},
		{"markers of every kind, none closed", "a *b _c ~d *e _f ~g *h _i ~j *k _l ~m *n _o ~p"},
		{"~a_ 512 times", strings.Repeat("~a_", 512)},
		{"40,000 characters of *a", strings.Repeat("*a ", 13333)},
		{"40,000 characters of ~_*", strings.Repeat("~_*", 13333)},
		{"one character past a message", strings.Repeat("a", pagePreviewMaxRunes+1)},
	} {
		app, _, pageURL := pageApp(t, nil)
		type step struct {
			took time.Duration
			cmd  tea.Cmd
		}
		done := make(chan step, 1)
		go func() {
			start := time.Now()
			_, cmd := app.Update(threadPageActionMsg{act: draftPreviewOf("d1", 1, c.text)})
			done <- step{time.Since(start), cmd}
		}()
		var s step
		select {
		case s = <-done:
		case <-time.After(2 * time.Second):
			t.Fatalf("%s: Update has not returned after 2s", c.name)
		}
		if s.took > 50*time.Millisecond {
			t.Errorf("%s: Update took %v, want at most 50ms", c.name, s.took)
		}
		start := time.Now()
		for _, m := range drainCmds(s.cmd) {
			if pm, ok := m.(pagePreviewMsg); ok {
				app.Update(pm) // a skipped one answers with a wait for its end, not run here
			}
		}
		answered := time.Since(start)
		part := fetchPart(t, pageURL, "draft-preview")
		t.Logf("%s (%d characters): Update %v, answered after %v: %.120s", c.name, len(c.text), s.took.Round(time.Microsecond), answered.Round(time.Millisecond), part)
		if answered > pagePreviewWait+400*time.Millisecond || !strings.Contains(part, `data-seq="1"`) {
			t.Errorf("%s: answered after %v with %q", c.name, answered, part)
		}
	}
}

// newest ask converts once that one ends.
func TestPageDraftPreviewConvertsOneAtATime(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	wait := pagePreviewWait
	pagePreviewWait = 20 * time.Millisecond
	release := make(chan struct{})
	var mu sync.Mutex
	var startedAll []string
	started := func() []string {
		mu.Lock()
		defer mu.Unlock()
		return slices.Clone(startedAll)
	}
	previewConvert = func(text string) (string, []blockkit.Block) {
		mu.Lock()
		startedAll = append(startedAll, text)
		mu.Unlock()
		if text == "slow" {
			<-release
		}
		return text, nil
	}
	t.Cleanup(func() { pagePreviewWait, previewConvert = wait, convertForPlaceholder })
	note := func() string {
		m := regexp.MustCompile(`data-seq="(\d+)">(?:<p class="dp-note">(.*)</p>|<div class="body">(.*)</div>)</div>$`).FindStringSubmatch(fetchPart(t, pageURL, "draft-preview"))
		if m == nil {
			return fetchPart(t, pageURL, "draft-preview")
		}
		return m[1] + " " + m[2] + m[3]
	}

	var rest tea.Cmd
	for _, m := range pageActOnly(t, app, draftPreviewOf("d1", 1, "slow")) {
		_, rest = app.Update(m)
	}
	if got := note(); got != "1 "+previewTooSlow || rest == nil {
		t.Fatalf("a slow conversion: %q", got)
	}
	update(app, pageActOnly(t, app, draftPreviewOf("d2", 2, "fast")))
	update(app, pageActOnly(t, app, draftPreviewOf("d3", 3, "newest")))
	if got := note(); got != "3 "+previewWaiting || len(started()) != 1 {
		t.Fatalf("asks behind it: %q, conversions started %q", got, started())
	}
	close(release)
	settleMoves(app, drainCmds(rest))
	if got := note(); got != "3 <p>newest</p>" || !slices.Equal(started(), []string{"slow", "newest"}) {
		t.Errorf("once it ended: %q, conversions started %q", got, started())
	}
	update(app, pageActOnly(t, app, draftPreviewOf("d4", 4, strings.Repeat("é", pagePreviewMaxRunes+1))))
	if got := note(); got != "4 "+previewTooLong || len(started()) != 2 {
		t.Errorf("a text longer than a message: %q, conversions started %d", got, len(started()))
	}
}

// previewBody is the body the draft-preview part draws for the ask seq.
func previewBody(t *testing.T, pageURL string, seq int) string {
	t.Helper()
	part := fetchPart(t, pageURL, "draft-preview")
	m := regexp.MustCompile(`^<div data-team="T1" data-channel="C1" data-thread="1.0" data-seq="` + strconv.Itoa(seq) + `"><div class="body">(.*)</div></div>$`).FindStringSubmatch(part)
	if m == nil {
		t.Fatalf("the part is %q", part)
	}
	return m[1]
}

// The page draws a message he has just sent from the preview's answer
// until slk shows its own (box.js). For every style the two are the same
// bytes, so under one set of styles the words stand at the same pixels
// before slk shows the message and after.
func TestPageDraftPreviewIsThePlaceholderInEveryStyle(t *testing.T) {
	for _, c := range []struct{ name, text string }{
		{"plain, two lines", "The totals are right now.\nThe export is next."},
		{"bold", "The fix is *live* now."},
		{"italic", "It was _not_ the cache."},
		{"strike", "Due ~Monday~ Tuesday."},
		{"inline code", "Run `make receipts` first."},
		{"a code block", "Before:\n```\ntotal := 0\nfor _, r := range rows {\n```\nafter."},
		{"a quote", "> the totals are wrong\n> since Monday\nFixed."},
		{"bullets", "- one\n- two\n    - two and a half\n- three"},
		{"a numbered list", "1. first\n2. second\n3. third"},
		{"a link", "See [the notes](https://example.com/r12)."},
		{"a mention and an emoji", "Thanks @nadia :tada:"},
		{"every style in one", "*bold* _slanted_ ~struck~ `code`\n> quoted *bold*\n- item with `code`"},
	} {
		app, _, pageURL := pageApp(t, func(replyCall) tea.Msg { return nil })
		update(app, pageActOnly(t, app, draftPreviewOf("d1", 3, c.text)))
		preview := previewBody(t, pageURL, 3)
		update(app, pageAct(t, app, reply(c.text)))
		sent := regexp.MustCompile(`(?s)<article class="msg[^"]*pending[^"]*" id="m-local:[^"]*" data-timeline-row-kind="message">.*?<div class="body">(.*?)</div></div></article>`).FindStringSubmatch(pageThread(t, pageURL))
		if sent == nil {
			t.Fatalf("%s: no reply being sent in the thread: %s", c.name, pageThread(t, pageURL))
		}
		if preview != sent[1] {
			t.Errorf("%s: the preview draws\n%s\nthe message being sent draws\n%s", c.name, preview, sent[1])
		}
	}
}

// An edit's save reads as the saved message will: the same body with the
// edited mark where slk draws it, for a text that starts like a command
// too.
func TestPageDraftPreviewOfAnEditCarriesTheEditedMark(t *testing.T) {
	for text, want := range map[string]string{
		"Can you check the totals *once more*?": `<strong>once more</strong>?<span class="edited">(edited)</span></p>`,
		"/shrug is not a command here":          `/shrug is not a command here<span class="edited">(edited)</span></p>`,
	} {
		app, _, pageURL := pageApp(t, nil)
		act := draftPreviewOf("d1", 4, text)
		act.Args.(*gui.DraftPreviewAsk).Edited = true
		update(app, pageActOnly(t, app, act))
		if body := previewBody(t, pageURL, 4); !strings.HasSuffix(body, want) {
			t.Errorf("%q as an edit draws %s, want it to end %s", text, body, want)
		}
	}
}

// A preview ask is a read. Whatever its text names (a person, a channel
// and an emoji slk does not know), all it runs is its own conversion: it
// posts nothing, and slk's box, its draft, the terminal and every other
// part of the page stay as they were. The box asks on each change of its
// text (box.js), so an ask must cost Slack nothing.
func TestPageDraftPreviewIsARead(t *testing.T) {
	for _, edited := range []bool{false, true} {
		t.Run(map[bool]string{false: "of a reply", true: "of an edit"}[edited], func(t *testing.T) { previewIsARead(t, edited) })
	}
}

func previewIsARead(t *testing.T, edited bool) {
	app, posted, pageURL := pageApp(t, nil)
	update(app, pageAct(t, app, gui.Action{Type: gui.ActionDraft, ID: "w1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &gui.Draft{Page: "p1", Seq: 1, Text: "half typed"}}))
	parts := func() string { return pageThread(t, pageURL) }
	before, partsBefore := terminalOf(app), parts()
	draftBefore, _ := app.threadCompose.SlotText("T1", "C1", "1.0")
	ask := draftPreviewOf("d1", 9, "ask <@U999> and @nobody in #nowhere and <#C999> :not-an-emoji: https://example.com/x")
	ask.Args.(*gui.DraftPreviewAsk).Edited = edited
	_, cmd := app.Update(pageActionMsg(app, ask))
	for _, m := range drainCmds(cmd) {
		switch m.(type) {
		case pagePreviewMsg, threadPageReaderMsg: // its conversion's end, and the listener started again
			app.Update(m)
		default:
			t.Errorf("the ask ran %T: %+v", m, m)
		}
	}
	if !strings.Contains(fetchPart(t, pageURL, "draft-preview"), `data-seq="9"`) {
		t.Fatalf("the ask got no answer: %s", fetchPart(t, pageURL, "draft-preview"))
	}
	if len(*posted) != 0 {
		t.Errorf("the ask posted to Slack: %+v", *posted)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the ask changed the terminal:\nbefore %+v\nafter  %+v", before, after)
	}
	if draft, _ := app.threadCompose.SlotText("T1", "C1", "1.0"); draft != draftBefore || draft != "half typed" {
		t.Errorf("slk's draft for the box is %q, was %q", draft, draftBefore)
	}
	if after := parts(); after != partsBefore {
		t.Errorf("the ask changed the page's thread, box or outcomes:\nbefore %s\nafter  %s", partsBefore, after)
	}
}

// What one ask costs slk's loop, measured: the ask's own Update (it
// translates the box's mentions, as a send does) and the Update that
// draws its answer. The box asks on each change of a text of up to
// pagePreviewEachChange characters (box.js, askEach) and of a longer one
// only when the typing rests: the cost grows faster than the text.
func TestPageDraftPreviewCostOnTheLoop(t *testing.T) {
	const pagePreviewEachChange = 1000
	line := "The *receipts* screen shows `last week` totals for _every_ kiosk, see [the notes](https://example.com/r12) and ask @nadia :tada:\n"
	for _, n := range []int{1, 7, 30, 300} {
		text := strings.Repeat(line, n)
		app, _, pageURL := pageApp(t, nil)
		start := time.Now()
		_, cmd := app.Update(pageActionMsg(app, draftPreviewOf("d1", 1, text)))
		asked := time.Since(start)
		var drew time.Duration
		for _, m := range drainCmds(cmd) {
			if pm, ok := m.(pagePreviewMsg); ok {
				start = time.Now()
				app.Update(pm)
				drew = time.Since(start)
			}
		}
		part := fetchPart(t, pageURL, "draft-preview")
		t.Logf("%d characters: the ask held the loop %v, drawing its answer %v (a part of %d bytes)", len(text), asked.Round(time.Microsecond), drew.Round(time.Microsecond), len(part))
		if len(text) <= pagePreviewEachChange && asked+drew > 25*time.Millisecond {
			t.Errorf("%d characters, asked on each change: an ask held the loop %v", len(text), asked+drew)
		}
	}
}
