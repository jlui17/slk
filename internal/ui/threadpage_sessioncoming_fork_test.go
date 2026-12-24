package ui

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// The part says which text is still coming (claudesession, partial.go):
// from a reply's first piece to its whole line the panel has one text
// for it, in one place, marked as coming and with what has come so far;
// the whole line leaves the text there, whole and unmarked.
func TestSessionPanelOf_ATextThatIsStillComing(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}
	events := hostEvents(t, "real-partial", k)
	coming := func(v gui.SessionPanel) (at []int) {
		for i, it := range v.Items {
			if it.Coming {
				at = append(at, i)
			}
		}
		return at
	}
	whole := -1
	for n, e := range events {
		if l := string(e.Line); strings.Contains(l, `"assistant"`) && strings.Contains(l, "The tests pass.") {
			whole = n
			break
		}
	}
	if whole < 20 {
		t.Fatalf("the fixture's first whole text is event %d", whole)
	}
	// Three pieces before the whole line, then the whole line.
	v := sessionPanelOf(base, replayed(t, "real-partial", k, whole-3), fixNow)
	at := coming(v)
	if len(at) != 1 || at[0] != len(v.Items)-1 || v.Items[at[0]].Kind != gui.SessionItemText {
		t.Fatalf("coming at %v of %d items", at, len(v.Items))
	}
	said, place, count := v.Items[at[0]].Text, at[0], len(v.Items)
	if !strings.HasPrefix(said, "The cache kept entries past their time") || strings.Contains(said, "The tests pass.") {
		t.Errorf("the coming text is %q", said)
	}
	v = sessionPanelOf(base, replayed(t, "real-partial", k, whole-2), fixNow)
	if at := coming(v); len(at) != 1 || at[0] != place || len(v.Items) != count || !strings.HasPrefix(v.Items[place].Text, said) || len(v.Items[place].Text) <= len(said) {
		t.Errorf("one more piece: coming at %v of %d items, %q", at, len(v.Items), v.Items[place].Text)
	}
	v = sessionPanelOf(base, replayed(t, "real-partial", k, whole+1), fixNow)
	if at := coming(v); len(at) != 0 || len(v.Items) != count || !strings.HasSuffix(v.Items[place].Text, "The tests pass.") {
		t.Errorf("the whole line: coming at %v of %d items, %q", at, len(v.Items), v.Items[place].Text)
	}
}

// While a text comes the panel is drawn again at most once in
// comingDrawEvery: the reply's first piece draws at once (the text
// appears), each further piece only grows the transcript's text, and
// one draw a little later shows what came meanwhile. Anything else the
// session does draws at once, as it did, and the draw that was on its
// way then has nothing left to draw.
func TestClaudeEvent_ATextThatComesDrawsThePanelAtMostOnceAWhile(t *testing.T) {
	app, _, k, _ := followStarted(t)
	line := func(v map[string]any) claudesession.Event {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return claudesession.Event{Key: sessionKey(k), Line: b}
	}
	stream := func(event map[string]any) claudesession.Event {
		return line(map[string]any{"type": "stream_event", "event": event, "parent_tool_use_id": nil})
	}
	piece := func(text string) claudesession.Event {
		return stream(map[string]any{"type": "content_block_delta", "index": 0, "delta": map[string]any{"type": "text_delta", "text": text}})
	}
	// apply gives the app one event: the sessions' generation after it (the
	// panel is drawn again when it moved), and whether a draw is then due
	// later (comingDrawMsg among what its commands answer).
	apply := func(e claudesession.Event) (gen uint64, later bool) {
		_, cmd := app.Update(ClaudeEventMsg{Event: e})
		for _, m := range drainCmds(cmd) {
			if _, ok := m.(comingDrawMsg); ok {
				later = true
			}
		}
		return app.followGen(), later
	}
	said := func() string {
		its := app.followTranscript(k).Items
		return its[len(its)-1].Text
	}
	apply(stream(map[string]any{"type": "message_start"}))
	before, _ := apply(stream(map[string]any{"type": "content_block_start", "index": 0, "content_block": map[string]any{"type": "text", "text": ""}}))
	first, later := apply(piece("Half a"))
	if first == before || later {
		t.Fatalf("the first piece: generation %d (was %d), a draw later %v; want it drawn at once", first, before, later)
	}
	gen, later := apply(piece(" sentence"))
	if gen != first || !later {
		t.Fatalf("the second piece: generation %d (was %d), a draw later %v; want one draw later and none now", gen, first, later)
	}
	gen, later = apply(piece(", and more"))
	if gen != first || later {
		t.Fatalf("the third piece: generation %d (was %d), a second draw later %v; want the one draw already on its way", gen, first, later)
	}
	if said() != "Half a sentence, and more" {
		t.Errorf("the transcript's text is %q", said())
	}
	app.Update(comingDrawMsg{})
	drawn := app.followGen()
	if drawn == first {
		t.Fatalf("the draw that was due drew nothing")
	}
	// After it, the next piece has its own draw on its way; the whole
	// line draws at once, and that draw then draws nothing more.
	gen, later = apply(piece("."))
	if gen != drawn || !later {
		t.Fatalf("a piece after the draw: generation %d (was %d), a draw later %v", gen, drawn, later)
	}
	whole, _ := apply(line(map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": "Half a sentence, and more."}}}}))
	if whole == drawn {
		t.Fatalf("the whole line did not draw at once")
	}
	app.Update(comingDrawMsg{})
	if app.followGen() != whole {
		t.Errorf("the draw that was on its way drew again after the whole line had")
	}
}

// A Claude Code from before --include-partial-messages refuses the flag
// and exits at once with no line (the host's
// test_a_claude_that_does_not_know_the_flag_ends_with_its_own_words; a
// real claude given an option it does not know ends the same way): the
// panel's stopped card says its exit code and what it wrote.
func TestSessionPanelOf_AClaudeThatDoesNotKnowTheFlagSaysSo(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "go", fixNow)
	code := 1
	tr.Apply(claudesession.Event{Key: sessionKey(k), N: 3, Exit: &claudesession.Exit{Code: &code, Reason: "exited with code 1",
		Stderr: []string{"error: unknown option '--include-partial-messages'"}}}, fixNow)
	v := sessionPanelOf(gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}, tr, fixNow)
	if v.Running || v.Stopped == nil || v.Stopped.Why != "Claude Code exited with code 1." || strings.Join(v.Stopped.Stderr, "|") != "error: unknown option '--include-partial-messages'" {
		t.Errorf("running %v, stopped %+v", v.Running, v.Stopped)
	}
}
