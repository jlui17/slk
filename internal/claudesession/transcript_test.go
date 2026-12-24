package claudesession

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

const fixtureKey = "T1/C1/1700000000.000100"

// fixture reads testdata/<name>.jsonl, the host's events in a scenario
// the fake claude played (tools/claude-host/record_fixtures.py).
func fixture(t *testing.T, name string) []Event {
	t.Helper()
	f, err := os.Open(filepath.Join("testdata", name+".jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var out []Event
	sc := bufio.NewScanner(f)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		var e Event
		if err := json.Unmarshal(sc.Bytes(), &e); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		out = append(out, e)
	}
	return out
}

var t0 = time.Date(2021, 3, 4, 9, 0, 0, 0, time.UTC)

// replay applies events one second apart, calling each after the event
// it follows (slk's own acts, such as an answer).
func replay(t *testing.T, name string, after func(i int, e Event, tr *Transcript)) (*Transcript, []pinned.SessionState) {
	t.Helper()
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	states := []pinned.SessionState{tr.State}
	for i, e := range fixture(t, name) {
		if e.Key != fixtureKey {
			t.Fatalf("event for %q", e.Key)
		}
		tr.Apply(e, t0.Add(time.Duration(i+1)*time.Second))
		if s := tr.State; s != states[len(states)-1] {
			states = append(states, s)
		}
		if after != nil {
			after(i, e, tr)
		}
		if s := tr.State; s != states[len(states)-1] {
			states = append(states, s)
		}
	}
	return tr, states
}

type shown struct {
	Kind   ItemKind
	Text   string
	Tool   string
	Detail string
	Failed bool
}

func items(tr *Transcript) []shown {
	var out []shown
	for _, it := range tr.Items {
		text := it.Text
		if it.Kind == ItemTurnEnd && tr.Key == fixtureKey && strings.HasPrefix(text, "Worked for ") {
			// The fake's turns take what its machine takes.
			text = "Worked for N s"
		}
		out = append(out, shown{it.Kind, text, it.Tool, it.Detail, it.Failed})
	}
	return out
}

func sameItems(t *testing.T, got []shown, want []shown) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("got %d items %+v, want %d %+v", len(got), got, len(want), want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("item %d: got %+v, want %+v", i, got[i], want[i])
		}
	}
}

func sameStates(t *testing.T, got []pinned.SessionState, want ...pinned.SessionState) {
	t.Helper()
	if strings.Join(statesOf(got), " ") != strings.Join(statesOf(want), " ") {
		t.Errorf("states %v, want %v", got, want)
	}
}

func statesOf(ss []pinned.SessionState) []string {
	var out []string
	for _, s := range ss {
		out = append(out, string(s))
	}
	return out
}

func isAsk(e Event) bool {
	return strings.Contains(string(e.Line), `"can_use_tool"`)
}

func TestTranscript_APlainSessionReadsAsItsTurns(t *testing.T) {
	tr, states := replay(t, "plain", nil)
	sameStates(t, states, pinned.StateWorking, pinned.StateFollowing, pinned.StateWorking, pinned.StateFollowing, pinned.StateStopped)
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "first"},
		{Kind: ItemText, Text: "Reading the thread first."},
		{Kind: ItemTool, Tool: "Read", Detail: "/tmp/fake-notes.md"},
		{Kind: ItemTool, Tool: "Bash", Detail: "git status --short"},
		{Kind: ItemText, Text: "Done. You asked: /follow-slack-thread https://example.slack.com/archives/C1/p"},
		{Kind: ItemTurnEnd, Text: "Worked for N s"},
		{Kind: ItemText, Text: "Reading the thread first."},
		{Kind: ItemTool, Tool: "Read", Detail: "/tmp/fake-notes.md"},
		{Kind: ItemTool, Tool: "Bash", Detail: "git status --short"},
		{Kind: ItemText, Text: "Done. You asked: check the build"},
		{Kind: ItemTurnEnd, Text: "Worked for N s"},
	})
	if tr.Exit == nil || !tr.Exit.ByStop || tr.Exit.Reason != "stopped" {
		t.Errorf("exit %+v, want stopped by slk", tr.Exit)
	}
	if s := tr.Session(); s.State != pinned.StateStopped || s.Folder != "/work/project" || !s.StartedAt.Equal(t0) {
		t.Errorf("session %+v", s)
	}
}

func TestTranscript_AnAskWaitsForTheReaderAndTheAnswerShows(t *testing.T) {
	var asked *Ask
	var question string
	tr, states := replay(t, "allow", func(_ int, e Event, tr *Transcript) {
		if isAsk(e) {
			a := *tr.OpenAsk()
			asked, question = &a, tr.Session().Question
			tr.Answered(a.RequestID, true, "", t0)
		}
	})
	sameStates(t, states, pinned.StateWorking, pinned.StateAsks, pinned.StateWorking, pinned.StateFollowing, pinned.StateStopped)
	if asked == nil || asked.Tool != "Bash" || asked.Detail != "make build" {
		t.Fatalf("ask %+v", asked)
	}
	if question != "May it run Bash: make build?" {
		t.Errorf("question %q", question)
	}
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "first"},
		{Kind: ItemTool, Tool: "Bash", Detail: "make build"},
		{Kind: ItemAnswer, Text: "Allowed", Tool: "Bash", Detail: "make build"},
		{Kind: ItemText, Text: `It ran: {"command": "make build", "description": "Build the project"}`},
		{Kind: ItemTurnEnd, Text: "Worked for N s"},
	})
}

func TestTranscript_AWithdrawnAskGivesWayToTheNext(t *testing.T) {
	tr, states := replay(t, "replaced", func(_ int, e Event, tr *Transcript) {
		if isAsk(e) && tr.OpenAsk().Detail == "make test" {
			tr.Answered(tr.OpenAsk().RequestID, false, " not now ", t0)
		}
	})
	sameStates(t, states, pinned.StateWorking, pinned.StateAsks, pinned.StateWorking, pinned.StateAsks, pinned.StateWorking, pinned.StateFollowing, pinned.StateStopped)
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "first"},
		{Kind: ItemTool, Tool: "Bash", Detail: "make build", Failed: true},
		{Kind: ItemTool, Tool: "Bash", Detail: "make test", Failed: true},
		{Kind: ItemAnswer, Text: "Denied: not now", Tool: "Bash", Detail: "make test"},
		{Kind: ItemText, Text: "I did not run it. You said: not now"},
		{Kind: ItemTurnEnd, Text: "Worked for N s"},
	})
}

func TestTranscript_AnInterruptedTurnSaysSo(t *testing.T) {
	tr, states := replay(t, "interrupted", nil)
	sameStates(t, states, pinned.StateWorking, pinned.StateFollowing, pinned.StateStopped)
	got := items(tr)
	if got[len(got)-1].Kind != ItemTurnEnd || !strings.HasPrefix(got[len(got)-1].Text, "Interrupted after ") {
		t.Errorf("last item %+v", got[len(got)-1])
	}
	// The call that ran when he interrupted the turn was stopped: it
	// did not fail.
	if call := tr.Items[2]; call.Failed || !call.Stopped || call.Detail != "sleep 6" {
		t.Errorf("the interrupted call %+v", call)
	}
}

// A call that failed before the turn went on is a failure still when
// the turn is interrupted later: only the calls at the turn's end, which
// ran when it was interrupted, were stopped.
func TestTranscript_ACallThatFailedBeforeTheInterruptStaysFailed(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	call := func(id, cmd string) Event {
		return lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []map[string]any{{"type": "tool_use", "id": id, "name": "Bash", "input": map[string]any{"command": cmd}}}}})
	}
	failed := func(id string) Event {
		return lineEvent(t, map[string]any{"type": "user", "message": map[string]any{"content": []map[string]any{{"type": "tool_result", "tool_use_id": id, "is_error": true, "content": "exit 1"}}}})
	}
	tr.Apply(call("a", "go vet ./..."), t0)
	tr.Apply(failed("a"), t0)
	tr.Apply(textLine(t, "One line to fix."), t0)
	tr.Apply(call("b", "sleep 30"), t0)
	tr.Apply(call("c", "sleep 31"), t0)
	tr.Apply(failed("b"), t0)
	tr.Apply(failed("c"), t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "error_during_execution", "is_error": true, "duration_ms": 4000}), t0)
	got := tr.Items
	if !got[1].Failed || got[1].Stopped {
		t.Errorf("the call that failed before the turn went on: %+v", got[1])
	}
	for _, it := range got[3:5] {
		if it.Failed || !it.Stopped {
			t.Errorf("a call that ran when the turn was interrupted: %+v", it)
		}
	}
}

// A command that failed by itself is a failure still when he interrupts
// a Claude that thinks about it: no call ran then. The transcript knows
// that by claude's reason for the turn's end where it gives one (any but
// "aborted_tools", which testdata/real-interrupted.jsonl has for an
// interrupt during a call), and by a line of Claude's own after the
// call's result, a thought with no words too.
func TestTranscript_ACallThatFailedIsNotStoppedByAnInterruptOfThinking(t *testing.T) {
	call := lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []map[string]any{{"type": "tool_use", "id": "a", "name": "Bash", "input": map[string]any{"command": "go vet ./..."}}}}})
	failed := lineEvent(t, map[string]any{"type": "user", "message": map[string]any{"content": []map[string]any{{"type": "tool_result", "tool_use_id": "a", "is_error": true, "content": "exit 1"}}}})
	thought := lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []map[string]any{{"type": "thinking", "thinking": ""}}}})
	end := func(reason string) Event {
		l := map[string]any{"type": "result", "subtype": "error_during_execution", "is_error": true, "duration_ms": 4000}
		if reason != "" {
			l["terminal_reason"] = reason
		}
		return lineEvent(t, l)
	}
	for _, c := range []struct {
		name    string
		events  []Event
		stopped bool
	}{
		{"claude says no call was aborted", []Event{call, failed, end("aborted_streaming")}, false},
		{"Claude had gone on to think", []Event{call, failed, thought, end("")}, false},
		{"claude says its calls were aborted", []Event{call, failed, end("aborted_tools")}, true},
		{"nothing says", []Event{call, failed, end("")}, true},
	} {
		tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
		for _, e := range c.events {
			tr.Apply(e, t0)
		}
		if it := tr.Items[1]; it.Stopped != c.stopped || it.Failed == c.stopped {
			t.Errorf("%s: failed %v stopped %v, want stopped %v", c.name, it.Failed, it.Stopped, c.stopped)
		}
	}
	// One that failed while another still ran, with Claude's next call
	// after it: the interrupt stopped the two that ran, not it.
	use := func(id string) Event {
		return lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []map[string]any{{"type": "tool_use", "id": id, "name": "Bash", "input": map[string]any{"command": "sleep 30"}}}}})
	}
	fails := func(id string) Event {
		return lineEvent(t, map[string]any{"type": "user", "message": map[string]any{"content": []map[string]any{{"type": "tool_result", "tool_use_id": id, "is_error": true, "content": "exit 1"}}}})
	}
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	for _, e := range []Event{use("ran"), use("failed"), fails("failed"), use("next"), fails("ran"), fails("next"), end("aborted_tools")} {
		tr.Apply(e, t0)
	}
	if ran, failed, next := tr.Items[1], tr.Items[2], tr.Items[3]; !ran.Stopped || !failed.Failed || failed.Stopped || !next.Stopped {
		t.Errorf("ran %+v\nfailed %+v\nnext %+v", ran, failed, next)
	}
}

func TestTranscript_ACrashKeepsItsReasonAndStderr(t *testing.T) {
	tr, states := replay(t, "crash", nil)
	sameStates(t, states, pinned.StateWorking, pinned.StateStopped)
	e := tr.Exit
	if e == nil || e.ByStop || e.Code == nil || *e.Code != 3 || e.Reason != "exited with code 3" {
		t.Fatalf("exit %+v", e)
	}
	if strings.Join(e.Stderr, "|") != "fake: something broke <here>|fake: second line" {
		t.Errorf("stderr %q", e.Stderr)
	}
}

func TestTranscript_UnknownLinesNeitherStopNorShowExceptPlainText(t *testing.T) {
	tr, states := replay(t, "garbage", nil)
	sameStates(t, states, pinned.StateWorking, pinned.StateFollowing, pinned.StateStopped)
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "first"},
		{Kind: ItemNote, Text: "not json at all"},
		{Kind: ItemText, Text: "Said some garbage."},
		{Kind: ItemTurnEnd, Text: "Worked for N s"},
	})
}

func lineEvent(t *testing.T, v any) Event {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return Event{Key: fixtureKey, Line: b}
}

func TestTranscript_ReadsWhatTheFakeDoesNotSay(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "error": "authentication_failed", "message": map[string]any{
		"content": []any{
			map[string]any{"type": "thinking", "thinking": "hidden"},
			map[string]any{"type": "tool_use", "id": "a", "name": "mcp__slack__send_message", "input": map[string]any{"text": "x"}},
			map[string]any{"type": "tool_use", "id": "b", "name": "Grep", "input": map[string]any{"pattern": "func main"}},
			map[string]any{"type": "tool_use", "id": "c", "name": "Bash", "input": map[string]any{"command": "set -e\nmake"}},
		}}}), t0)
	// A text whose turn fails before its whole line: what came of it in
	// pieces (partial.go) is kept.
	tr.Apply(textStart(t), t0)
	tr.Apply(textPiece(t, "Reached the"), t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "error_max_turns", "is_error": true, "duration_ms": 61500,
		"errors": []string{"Reached the turn limit"}}), t0)
	// A stream line slk reads nothing of changes nothing.
	tr.Apply(lineEvent(t, map[string]any{"type": "stream_event", "event": map[string]any{}}), t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "stream_event", "event": "not an object"}), t0)
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "go"},
		{Kind: ItemError, Text: "Claude Code reported an error: the sign-in failed"},
		{Kind: ItemTool, Tool: "slack send_message"},
		{Kind: ItemTool, Tool: "Grep", Detail: "func main"},
		{Kind: ItemTool, Tool: "Bash", Detail: "set -e …"},
		{Kind: ItemText, Text: "Reached the"},
		{Kind: ItemTurnEnd, Text: "Failed after 1 min 2 s: Reached the turn limit"},
	})
	if tr.State != pinned.StateFollowing {
		t.Errorf("state %s", tr.State)
	}
}

func TestTranscript_APromptStartsATurnAndNothingFollowsAStop(t *testing.T) {
	tr, _ := replay(t, "crash", nil)
	gen := tr.Gen
	tr.Prompted("still there?", t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": "late"}}), t0)
	if tr.Gen != gen || tr.State != pinned.StateStopped {
		t.Errorf("a stopped transcript changed: gen %d -> %d, state %s", gen, tr.Gen, tr.State)
	}
	tr = NewTranscript(fixtureKey, "/work/project", "go", t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "success", "duration_ms": 1000}), t0)
	tr.Prompted("next", t0.Add(time.Minute))
	if tr.State != pinned.StateWorking || !tr.Since.Equal(t0.Add(time.Minute)) {
		t.Errorf("after a prompt: %s since %v", tr.State, tr.Since)
	}
}

func TestTranscript_DropsTheOldestPastItsBound(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for i := 0; i < maxItems+5; i++ {
		tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{
			map[string]any{"type": "tool_use", "id": "t" + string(rune('a'+i%26)) + strings.Repeat("x", i/26), "name": "Bash", "input": map[string]any{"command": "true"}},
		}}}), t0)
	}
	if len(tr.Items) > maxItems || tr.Dropped == 0 || len(tr.Items)+tr.Dropped != maxItems+6 {
		t.Errorf("%d items, %d dropped", len(tr.Items), tr.Dropped)
	}
	last := tr.Items[len(tr.Items)-1]
	tr.Apply(lineEvent(t, map[string]any{"type": "user", "message": map[string]any{"content": []any{
		map[string]any{"type": "tool_result", "tool_use_id": last.toolID, "is_error": true}}}}), t0)
	if !tr.Items[len(tr.Items)-1].Failed {
		t.Error("a failed result after a drop marked the wrong call")
	}
}

// A turn that did no work ends with no "Worked for" line: the result of
// a command Claude Code answers itself, as a real session wrote it
// (/context, Claude Code 2.1.355). The session still comes to rest.
func TestTranscript_ATurnThatDidNoWorkHasNoTurnLine(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "/context", t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "success", "duration_ms": 317, "duration_api_ms": 0, "is_error": false, "num_turns": 0}), t0)
	if tr.State != pinned.StateFollowing {
		t.Errorf("state %s", tr.State)
	}
	for _, it := range tr.Items {
		if it.Kind == ItemTurnEnd {
			t.Errorf("a turn line: %q", it.Text)
		}
	}
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "success", "duration_ms": 41600, "is_error": false}), t0)
	if last := tr.Items[len(tr.Items)-1]; last.Kind != ItemTurnEnd || last.Text != "Worked for 42 s" {
		t.Errorf("a turn that worked ends with %+v", last)
	}
}

func TestTurnEnd_WordsATurnByHowItEnded(t *testing.T) {
	for _, c := range []struct {
		l        line
		reported string
		want     string
	}{
		{line{Subtype: "success", DurationMS: 41600}, "", "Worked for 42 s"},
		{line{Subtype: "success", DurationMS: 317}, "", ""},
		{line{Subtype: "success", DurationMS: 540}, "", "Worked for 1 s"},
		{line{Subtype: "error_during_execution", IsError: true, DurationMS: 2600}, "", "Interrupted after 3 s"},
		// A failed turn says why in words, never in claude's code for it:
		// claude's own sentence when the result has one, else what the
		// result's kind means, else the error claude reported in the turn.
		{line{Subtype: "error_max_turns", IsError: true, Errors: []string{"Reached the turn limit"}}, "rate_limit", "Failed after 0 s: Reached the turn limit"},
		{line{Subtype: "error_max_turns", IsError: true, DurationMS: 62000}, "rate_limit", "Failed after 1 min 2 s: the turn limit was reached"},
		{line{Subtype: "error_max_budget_usd", IsError: true}, "", "Failed after 0 s: the spending limit was reached"},
		{line{Subtype: "success", IsError: true, DurationMS: 1000}, "rate_limit", "Failed after 1 s: the rate limit was reached"},
		{line{Subtype: "success", IsError: true, DurationMS: 1000}, "", "Failed after 1 s"},
		{line{Subtype: "error_some_new_kind", IsError: true, DurationMS: 1000}, "", "Failed after 1 s: some new kind"},
	} {
		if got := turnEnd(c.l, c.reported); got != c.want {
			t.Errorf("%+v, reported %q: %q, want %q", c.l, c.reported, got, c.want)
		}
	}
}

// An error claude reports is said in words, and a turn that then ends
// failed with no reason of its own has that error for its reason. The
// next turn does not.
func TestTranscript_AFailedTurnsReasonIsTheErrorClaudeReported(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	failed := map[string]any{"type": "result", "subtype": "success", "is_error": true, "duration_ms": 2000}
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "error": "rate_limit", "message": map[string]any{"content": []any{}}}), t0)
	tr.Apply(lineEvent(t, failed), t0)
	tr.Prompted("again", t0)
	tr.Apply(lineEvent(t, failed), t0)
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "go"},
		{Kind: ItemError, Text: "Claude Code reported an error: the rate limit was reached"},
		{Kind: ItemTurnEnd, Text: "Failed after 2 s: the rate limit was reached"},
		{Kind: ItemPrompt, Text: "again"},
		{Kind: ItemTurnEnd, Text: "Failed after 2 s"},
	})
}

func TestTranscript_AnOpenAskHoldsWaitsForYouUntilItIsAnsweredOrClaudeExits(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "control_request", "request_id": "p1", "request": map[string]any{
		"subtype": "can_use_tool", "tool_name": "Bash", "input": map[string]any{"command": "make"}}}), t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": "still going"}}), t0)
	tr.Prompted("and this", t0)
	if tr.State != pinned.StateAsks || tr.OpenAsk() == nil {
		t.Fatalf("an open ask gave way: %s", tr.State)
	}
	code := 1
	tr.Apply(Event{Key: fixtureKey, Exit: &Exit{Code: &code, Reason: "exited with code 1"}}, t0)
	if tr.State != pinned.StateStopped || tr.OpenAsk() != nil || tr.Session().Question != "" {
		t.Errorf("after the exit: %s, ask %v, question %q", tr.State, tr.OpenAsk(), tr.Session().Question)
	}
}

// An agent's own messages name the Agent call that started it. They are
// not the session's turn: one that comes after the turn ended leaves the
// session between turns, and the agent's model is not the session's.
func TestTranscript_AnAgentsMessageMovesNeitherTheStateNorTheModel(t *testing.T) {
	seen := 0
	tr, _ := replay(t, "agents", func(i int, e Event, tr *Transcript) {
		if !strings.Contains(string(e.Line), `"parent_tool_use_id": "toolu_`) || !strings.Contains(string(e.Line), `"type": "assistant"`) {
			return
		}
		seen++
		if tr.State != pinned.StateFollowing {
			t.Errorf("after an agent's message, past its turn's end: %s", tr.State)
		}
		if tr.Options.Model != "fake-model" {
			t.Errorf("the session's model after an agent's message: %q", tr.Options.Model)
		}
	})
	if seen != 2 {
		t.Fatalf("%d agent messages in the scenario", seen)
	}
	// The agent's call still shows, as a line of the transcript.
	found := false
	for _, it := range items(tr) {
		found = found || (it.Kind == ItemTool && it.Tool == "Read" && it.Detail == "/work/project/internal/cache/cache.go")
	}
	if !found {
		t.Error("the agent's own tool call does not show")
	}
}
