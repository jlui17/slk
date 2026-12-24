package claudesession

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Hello names what slk has of each session and returns the host's
// welcome; the replay after it comes on Events, in order.
func TestClient_HelloSaysWhatSlkHasAndTakesTheWelcome(t *testing.T) {
	c, h := newPair(t)
	got := make(chan Welcome, 1)
	go func() {
		w, err := c.Hello(ctx(t), map[string]Since{"T/C/1.2": {Run: "a1b2c3d4", N: 9}})
		if err != nil {
			t.Error(err)
		}
		got <- w
	}()
	req := h.next(t)
	if b, _ := json.Marshal(req["since"]); req["op"] != "hello" || string(b) != `{"T/C/1.2":{"n":9,"run":"a1b2c3d4"}}` {
		t.Errorf("hello %v", req)
	}
	h.send(map[string]any{"reply": req["id"], "ok": true, "protocol": 2, "host_id": "a1b2c3d4", "code": "abc", "sessions": []any{
		map[string]any{"key": "T/C/1.2", "session_id": "0f8fad5b-d9cb-469f-a165-70867728950e", "folder": "/work", "n": 12, "in_turn": true,
			"asks": []any{map[string]any{"type": "control_request", "request_id": "r1"}}, "lost": 0}}})
	h.send(map[string]any{"key": "T/C/1.2", "seq": 40, "n": 10, "text": "after"})
	w := <-got
	if w.HostID != "a1b2c3d4" || len(w.Sessions) != 1 || w.Sessions[0].N != 12 || !w.Sessions[0].InTurn || len(w.Sessions[0].Asks) != 1 {
		t.Errorf("welcome %+v", w)
	}
	// The welcome is on Events too, before the replay that follows it.
	if e := <-c.Events(); e.Welcome == nil || e.Welcome.HostID != "a1b2c3d4" {
		t.Errorf("first on Events %+v, want the welcome", e)
	}
	if e := <-c.Events(); e.N != 10 || e.Text == nil || *e.Text != "after" {
		t.Errorf("event %+v", e)
	}
}

// What another slk does to the session shows here: its prompt, and its
// answer, which closes the ask. This slk's own prompt and answer, which
// show already, come back from the host and add nothing.
func TestTranscript_APromptOrAnswerOfAnotherSlkShowsHere(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	tr := NewTranscript("T/C/1.2", "/work", "hi", now)
	tr.Apply(Event{N: 1, Prompt: &Prompt{Text: "hi"}}, now)
	tr.Prompted("mine", now)
	tr.Apply(Event{N: 2, Prompt: &Prompt{Text: "theirs"}}, now)
	tr.Apply(Event{N: 3, Prompt: &Prompt{Text: "mine"}}, now)
	var prompts []string
	for _, it := range tr.Items {
		if it.Kind == ItemPrompt {
			prompts = append(prompts, it.Text)
		}
	}
	if len(prompts) != 3 || prompts[0] != "hi" || prompts[1] != "mine" || prompts[2] != "theirs" {
		t.Errorf("prompts %q", prompts)
	}
	ask := func(id string) json.RawMessage {
		return json.RawMessage(`{"type":"control_request","request_id":"` + id + `","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"make build"}}}`)
	}
	tr.Apply(Event{N: 4, Line: ask("r1")}, now)
	tr.Apply(Event{N: 5, Answered: &Answered{RequestID: "r1", Text: "not that"}}, now)
	if tr.OpenAsk() != nil || tr.State != pinned.StateWorking || tr.Items[len(tr.Items)-1].Text != "Denied: not that" {
		t.Errorf("after another slk's answer: state %s ask %+v last %+v", tr.State, tr.OpenAsk(), tr.Items[len(tr.Items)-1])
	}
	tr.Apply(Event{N: 6, Line: ask("r2")}, now)
	tr.Answered("r2", true, "", now)
	n := len(tr.Items)
	tr.Apply(Event{N: 7, Answered: &Answered{RequestID: "r2", Allow: true}}, now)
	if len(tr.Items) != n {
		t.Errorf("this slk's own answer came back as a second line: %+v", tr.Items[n:])
	}
	// A prompt the host refused is no echo to wait for.
	tr.Prompted("lost", now)
	tr.Unsent("lost")
	tr.Apply(Event{N: 8, Prompt: &Prompt{Text: "later"}}, now)
	if last := tr.Items[len(tr.Items)-1]; last.Text != "later" {
		t.Errorf("last %+v", last)
	}
}

// slk restarted within seconds of a prompt: its kept items end with the
// prompt, kept before the host's prompt event came. The replay's prompt
// event is that prompt, not a second one; the same words from another
// slk after any other event are. A prompt he sent while a call ran is
// kept before that call, for as long as the call runs.
func TestRestored_AKeptPromptIsNotShownAgainByTheReplay(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	r := Record{SessionID: "0f8fad5b-d9cb-469f-a165-70867728950e", Folder: "/work", State: pinned.StateWorking, StateAt: now, ItemsN: 7, ItemsRun: "r1"}
	count := func(tr *Transcript) int {
		c := 0
		for _, it := range tr.Items {
			if it.Kind == ItemPrompt && it.Text == "fix it" {
				c++
			}
		}
		return c
	}
	tr := Restored("T/C/1.2", r, []Item{{Kind: ItemText, Text: "done"}, {Kind: ItemPrompt, Text: "fix it"}}, now)
	tr.Adopted(HostSession{Key: "T/C/1.2", Run: "r1", N: 8, InTurn: true}, now)
	tr.Apply(Event{N: 8, Prompt: &Prompt{Text: "fix it"}}, now)
	if count(tr) != 1 {
		t.Errorf("the kept prompt and its replayed event show %d times", count(tr))
	}
	text := "working on it"
	tr.Apply(Event{N: 9, Text: &text}, now)
	tr.Apply(Event{N: 10, Prompt: &Prompt{Text: "fix it"}}, now)
	if count(tr) != 2 {
		t.Errorf("another slk's same words show %d times", count(tr))
	}

	tr = Restored("T/C/1.2", r, []Item{{Kind: ItemPrompt, Text: "fix it"}, {Kind: ItemText, Text: "done"}}, now)
	tr.Adopted(HostSession{Key: "T/C/1.2", Run: "r1", N: 8}, now)
	tr.Apply(Event{N: 8, Prompt: &Prompt{Text: "fix it"}}, now)
	if count(tr) != 2 {
		t.Errorf("a prompt the host's events had answered, then the same words again: %d", count(tr))
	}

	// One he sent while a call ran stands before that call (Prompted),
	// and is the kept prompt all the same; one before a call that failed,
	// or before two calls, was there before them and had its event.
	running := Item{Kind: ItemTool, Tool: "Bash", Detail: "sleep 600"}
	tr = Restored("T/C/1.2", r, []Item{{Kind: ItemText, Text: "done"}, {Kind: ItemPrompt, Text: "fix it"}, running}, now)
	tr.Adopted(HostSession{Key: "T/C/1.2", Run: "r1", N: 8, InTurn: true}, now)
	tr.Apply(Event{N: 8, Prompt: &Prompt{Text: "fix it"}}, now)
	if count(tr) != 1 {
		t.Errorf("the prompt kept before the call that ran, and its replayed event, show %d times", count(tr))
	}
	failed := running
	failed.Failed = true
	for name, kept := range map[string][]Item{
		"before a failed call": {{Kind: ItemPrompt, Text: "fix it"}, failed},
		"before two calls":     {{Kind: ItemPrompt, Text: "fix it"}, running, running},
	} {
		tr = Restored("T/C/1.2", r, kept, now)
		tr.Adopted(HostSession{Key: "T/C/1.2", Run: "r1", N: 8, InTurn: true}, now)
		tr.Apply(Event{N: 8, Prompt: &Prompt{Text: "fix it"}}, now)
		if count(tr) != 2 {
			t.Errorf("%s, then the same words again: %d", name, count(tr))
		}
	}
}

// An event the transcript has seen (a replay of one slk had) changes
// nothing; the host's note is a line of the panel.
func TestTranscript_SkipsWhatItSawAndShowsTheHostsNote(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	tr := NewTranscript("T/C/1.2", "/work", "hi", now)
	text := "one"
	tr.Apply(Event{N: 1, Text: &text}, now)
	tr.Apply(Event{N: 1, Text: &text}, now)
	note := "Interrupted: nobody answered for 30 min while slk was away."
	tr.Apply(Event{N: 2, Note: &note}, now)
	if len(tr.Items) != 3 || tr.Items[1].Text != "one" || tr.Items[2].Kind != ItemInfo || tr.Items[2].Text != note || tr.Seen != 2 {
		t.Errorf("items %+v seen %d", tr.Items, tr.Seen)
	}
}

// A restored session the host still ran is taken up again: it runs as
// the host says, with its open ask once, and says what it no longer has.
func TestAdopted(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	r := Record{SessionID: "0f8fad5b-d9cb-469f-a165-70867728950e", Folder: "/work", State: pinned.StateWorking, StateAt: now, ItemsN: 7, ItemsRun: "a1b2c3d4",
		Options: Options{Model: "opus", Effort: "high", Mode: "auto", Where: "folder", Chrome: "off"}}
	tr := Restored("T/C/1.2", r, []Item{{Kind: ItemPrompt, Text: "hi"}}, now)
	if tr.Seen != 7 {
		t.Fatalf("seen %d", tr.Seen)
	}
	ask := json.RawMessage(`{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"make build"}}}`)
	// Another slk set Plan while this one was away: the welcome names it.
	tr.Adopted(HostSession{Key: "T/C/1.2", Run: "a1b2c3d4", InTurn: true, Asks: []json.RawMessage{ask}, Lost: 3, Options: map[string]string{"mode": "plan"}}, now)
	if tr.Options.Mode != "plan" || tr.Options.Model != "opus" {
		t.Errorf("options %+v", tr.Options)
	}
	tr.Apply(Event{N: 8, Line: ask}, now)
	if tr.State != pinned.StateAsks || tr.Exit != nil || len(tr.Asks) != 1 || tr.Asks[0].Detail != "make build" {
		t.Errorf("state %v exit %+v asks %+v", tr.State, tr.Exit, tr.Asks)
	}
	if last := tr.Items[len(tr.Items)-1]; last.Text != "3 lines while slk was away are not shown." {
		t.Errorf("last item %+v", last)
	}
	code := 0
	tr.Apply(Event{N: 9, Exit: &Exit{Code: &code, Reason: "exited with code 0"}}, now)
	if tr.State != pinned.StateStopped {
		t.Errorf("an exit in the replay does not end it: %v", tr.State)
	}
}
