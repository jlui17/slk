package claudesession

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

func textLine(t *testing.T, text string) Event {
	t.Helper()
	return lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": text}})
}

func resultLine(t *testing.T, ms int) Event {
	t.Helper()
	return lineEvent(t, map[string]any{"type": "result", "subtype": "success", "duration_ms": ms})
}

// A turn runs from the prompt that set the session working: the
// transcript says where its first item stands and when it started, an
// ask in it moves neither, and its end keeps how far back it began.
func TestTurn_RunsFromItsPromptToItsResult(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	if at, since, ok := tr.Turn(); !ok || at != 0 || !since.Equal(t0) {
		t.Fatalf("a new session's turn: item %d since %v, %t", at, since, ok)
	}
	tr.Apply(textLine(t, "On it."), t0.Add(time.Second))
	tr.Apply(lineEvent(t, map[string]any{"type": "control_request", "request_id": "r1", "request": map[string]any{"subtype": "can_use_tool", "tool_name": "Bash", "input": map[string]any{"command": "make"}}}), t0.Add(2*time.Second))
	tr.Answered("r1", true, "", t0.Add(3*time.Second))
	if at, since, ok := tr.Turn(); !ok || at != 0 || !since.Equal(t0) || tr.State != pinned.StateWorking {
		t.Errorf("after an ask: item %d since %v, %t, state %s", at, since, ok, tr.State)
	}
	tr.Apply(resultLine(t, 4000), t0.Add(4*time.Second))
	end := tr.Items[len(tr.Items)-1]
	if end.Kind != ItemTurnEnd || end.Span != len(tr.Items)-1 {
		t.Errorf("the turn's end %+v of %d items: its span is not the way back to the prompt", end, len(tr.Items))
	}
	if _, _, ok := tr.Turn(); ok {
		t.Error("a turn runs after its result")
	}
}

// A prompt sent while a turn runs waits for the turn's end: it starts no
// turn where it stands, and the turn Claude Code then takes it in starts
// at that turn's own first line.
func TestTurn_AQueuedPromptStartsNoTurnWhereItStands(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	tr.Apply(textLine(t, "On it."), t0.Add(time.Second))
	tr.Prompted("and the tests", t0.Add(2*time.Second))
	if at, since, _ := tr.Turn(); at != 0 || !since.Equal(t0) {
		t.Errorf("a queued prompt moved the turn to item %d, since %v", at, since)
	}
	tr.Apply(textLine(t, "Done with the first."), t0.Add(3*time.Second))
	tr.Apply(resultLine(t, 3000), t0.Add(4*time.Second))
	if end := tr.Items[4]; end.Kind != ItemTurnEnd || end.Span != 4 {
		t.Fatalf("the first turn's end: %+v", end)
	}
	tr.Apply(textLine(t, "Now the tests."), t0.Add(5*time.Second))
	if at, since, ok := tr.Turn(); !ok || at != 5 || !since.Equal(t0.Add(5*time.Second)) {
		t.Errorf("the turn that took the queued prompt: item %d since %v, %t", at, since, ok)
	}
	tr.Apply(resultLine(t, 2000), t0.Add(6*time.Second))
	if end := tr.Items[6]; end.Kind != ItemTurnEnd || end.Span != 1 {
		t.Errorf("the second turn's end: %+v", end)
	}
}

// A turn's first item dropped from the transcript's start: the turn says
// so with an index before the first, and its end's span still reaches
// past the items kept.
func TestTurn_KeepsItsPlaceAsTheOldestItemsDrop(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for i := 0; i < maxItems+5; i++ {
		tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{
			map[string]any{"type": "tool_use", "id": "t" + strings.Repeat("x", i), "name": "Bash", "input": map[string]any{"command": "true"}},
		}}}), t0)
	}
	if at, _, ok := tr.Turn(); !ok || at != -tr.Dropped {
		t.Errorf("the turn's first item: %d, %t, with %d dropped", at, ok, tr.Dropped)
	}
	tr.Apply(resultLine(t, 2000), t0)
	if end := tr.Items[len(tr.Items)-1]; end.Span != tr.Dropped+len(tr.Items)-1 {
		t.Errorf("the end's span %d, with %d items and %d dropped", end.Span, len(tr.Items), tr.Dropped)
	}
}

// A session slk takes up in a turn it did not see start: the turn has
// its place, where slk's own items end, and no start time.
func TestTurn_OneTakenUpHasNoStartTime(t *testing.T) {
	tr := Restored(fixtureKey, Record{StartedAt: t0}, []Item{{Kind: ItemPrompt, Text: "first"}, {Kind: ItemText, Text: "On it."}}, t0)
	tr.Adopted(HostSession{Run: "r1", InTurn: true}, t0.Add(time.Minute))
	if at, since, ok := tr.Turn(); !ok || at != 2 || !since.IsZero() {
		t.Errorf("a turn taken up: item %d since %v, %t", at, since, ok)
	}
}

// A turn the host's replay tells of began while slk was away: it has
// its place and no start time, where counting from the replay said
// "Working for 3 s" of a turn that had worked for an hour. A turn that
// begins with an event slk sees as it comes starts then.
func TestTurn_OneTheReplayTellsOfHasNoStartTime(t *testing.T) {
	tr := Restored(fixtureKey, Record{StartedAt: t0, ItemsN: 2, ItemsRun: "r1"}, []Item{{Kind: ItemPrompt, Text: "first"}, {Kind: ItemText, Text: "On it."}}, t0)
	back := t0.Add(time.Hour)
	tr.Adopted(HostSession{Run: "r1", N: 4, InTurn: true}, back)
	ended := resultLine(t, 4000)
	ended.N = 3
	tr.Apply(ended, back)
	tr.Apply(Event{N: 4, Prompt: &Prompt{Text: "next"}}, back)
	if at, since, ok := tr.Turn(); !ok || at != 3 || !since.IsZero() {
		t.Errorf("a turn the replay began: item %d since %v, %t", at, since, ok)
	}
	ended.N = 5
	tr.Apply(ended, back.Add(time.Minute))
	tr.Apply(Event{N: 6, Prompt: &Prompt{Text: "and then"}}, back.Add(2*time.Minute))
	if at, since, ok := tr.Turn(); !ok || at != 5 || !since.Equal(back.Add(2*time.Minute)) {
		t.Errorf("a turn slk saw begin: item %d since %v, %t", at, since, ok)
	}
}

// A command's line has its first line, cut: the command whole is kept
// beside it when that is not all of it, and goes with the rest of what
// an old item keeps past its line.
func TestToolFacts_ACommandLongerThanItsLineIsKeptWhole(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	bash := func(id, command string) {
		tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{
			map[string]any{"type": "tool_use", "id": id, "name": "Bash", "input": map[string]any{"command": command}},
		}}}), t0)
	}
	long := "go test " + strings.Repeat("./internal/cache/... ", 12)
	bash("a", "go vet ./...")
	bash("b", "cd /work/project &&\n  make build")
	bash("c", long)
	if it := tr.Items[1]; it.Whole != "" {
		t.Errorf("a command its line holds keeps a copy: %q", it.Whole)
	}
	if it := tr.Items[2]; it.Detail != "cd /work/project && …" || it.Whole != "cd /work/project &&\n  make build" {
		t.Errorf("a command of two lines: line %q, whole %q", it.Detail, it.Whole)
	}
	if it := tr.Items[3]; !strings.HasSuffix(it.Detail, "…") || it.Whole != strings.TrimSpace(long) {
		t.Errorf("a command past the line's bound: line %q, whole %q", it.Detail, it.Whole)
	}
	for i := 0; i < maxRichItems+1; i++ {
		bash("n"+strings.Repeat("x", i), "true")
	}
	if it := tr.Items[2]; it.Whole != "" {
		t.Errorf("an old item keeps its command whole: %q", it.Whole)
	}
}

func TestTook_WordsSecondsAndMinutes(t *testing.T) {
	for d, want := range map[time.Duration]string{0: "0 s", 12 * time.Second: "12 s", 65 * time.Second: "1 min 5 s", 3600 * time.Second: "60 min 0 s"} {
		if got := Took(d); got != want {
			t.Errorf("%v: %q, want %q", d, got, want)
		}
	}
}

// A search's line says what it looks for, and where when it names a
// place, where it named the place alone.
func TestToolLine_ASearchSaysWhatItLooksFor(t *testing.T) {
	for want, in := range map[string]map[string]any{
		"func Hit in internal": {"pattern": "func Hit", "path": "internal"},
		"func Hit":             {"pattern": "func Hit"},
		"**/*.go in /work":     {"pattern": "**/*.go", "path": "/work"},
	} {
		if _, got := toolLine("Grep", in); got != want {
			t.Errorf("%v: %q, want %q", in, got, want)
		}
	}
}

// A message the reader sends while a call runs stands before that call:
// the call is the transcript's last line while it runs (the panel's line
// that says what runs now), so the message has from the start the place
// it keeps, and the call's result still finds the call.
func TestPrompted_AMessageSentWhileACallRunsStandsBeforeIt(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	tr.Apply(textLine(t, "On it."), t0.Add(time.Second))
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{
		map[string]any{"type": "tool_use", "id": "a", "name": "Bash", "input": map[string]any{"command": "make test"}},
	}}}), t0.Add(2*time.Second))
	tr.Prompted("and the docs", t0.Add(3*time.Second))
	kinds := func() string {
		var out []string
		for _, it := range tr.Items {
			out = append(out, map[ItemKind]string{ItemPrompt: "prompt", ItemText: "text", ItemTool: "tool"}[it.Kind]+" "+it.Text+it.Detail)
		}
		return strings.Join(out, " | ")
	}
	if got, want := kinds(), "prompt first | text On it. | prompt and the docs | tool make test"; got != want {
		t.Fatalf("items:\n%s\nwant\n%s", got, want)
	}
	if at, since, _ := tr.Turn(); at != 0 || !since.Equal(t0) {
		t.Errorf("the turn moved to item %d, since %v", at, since)
	}
	tr.Apply(lineEvent(t, map[string]any{"type": "user", "message": map[string]any{"content": []any{
		map[string]any{"type": "tool_result", "tool_use_id": "a", "is_error": true}}}}), t0.Add(4*time.Second))
	if !tr.Items[3].Failed || tr.Items[2].Failed {
		t.Errorf("the call's result went to the wrong item: %s", kinds())
	}
	// With no call running, a message stands at the end.
	tr.Apply(textLine(t, "The tests fail."), t0.Add(5*time.Second))
	tr.Prompted("show me", t0.Add(6*time.Second))
	if last := tr.Items[len(tr.Items)-1]; last.Kind != ItemPrompt || last.Text != "show me" {
		t.Errorf("after text, the message is not last: %s", kinds())
	}
}

// The transcript counts the reader's prompts, the page's sign that slk
// has drawn a message he just sent: each prompt of his counts once,
// wherever it stands, a message slk sent by itself does not, and the
// count goes on when the transcript drops its oldest items, his first
// prompt among them.
func TestPrompts_CountTheReadersPromptsPastWhatIsDropped(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	if tr.Prompts != 1 {
		t.Fatalf("a new session's first prompt: %d", tr.Prompts)
	}
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{
		map[string]any{"type": "tool_use", "id": "a", "name": "Bash", "input": map[string]any{"command": "make test"}},
	}}}), t0)
	tr.Prompted("sent while the call runs", t0)
	if tr.Prompts != 2 {
		t.Errorf("a prompt placed before a running call: %d", tr.Prompts)
	}
	for i := 0; i < maxItems+5; i++ {
		tr.Apply(textLine(t, "A line."), t0)
	}
	if tr.Dropped == 0 || tr.Items[0].Kind == ItemPrompt {
		t.Fatalf("nothing was dropped: %d dropped, first item %+v", tr.Dropped, tr.Items[0])
	}
	tr.Prompted("after the drop", t0)
	if tr.Prompts != 3 {
		t.Errorf("past the drop: %d", tr.Prompts)
	}
	lost := lostTranscript(t, pinned.StateWorking)
	n := lost.Prompts
	lost.LoseNow(t0)
	lost.Continued("Continue where you left off.", true, t0)
	if lost.Prompts != n {
		t.Errorf("slk's own message counted as the reader's: %d, was %d", lost.Prompts, n)
	}
}

// A turn's end says whether the turn failed: one claude ended with an
// error, not one the reader interrupted and not one that ended well.
func TestTurnFailed_IsTheEndOfATurnThatEndedWithAnError(t *testing.T) {
	for _, c := range []struct {
		l    line
		want bool
	}{
		{line{Subtype: "error_max_turns", IsError: true, DurationMS: 61500, Errors: []string{"Reached the turn limit"}}, true},
		{line{Subtype: "success", IsError: true, DurationMS: 1000}, true},
		{line{Subtype: "success", DurationMS: 12000}, false},
		{line{Subtype: "error_during_execution", DurationMS: 3000}, false},
	} {
		it := Item{Kind: ItemTurnEnd, Text: turnEnd(c.l, "")}
		if got := TurnFailed(it); got != c.want {
			t.Errorf("%q: failed %v, want %v", it.Text, got, c.want)
		}
	}
	if TurnFailed(Item{Kind: ItemText, Text: "Failed after 1 s: x"}) {
		t.Error("a text that starts with the words is a failed turn")
	}
}
