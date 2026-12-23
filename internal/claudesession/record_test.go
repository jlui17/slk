package claudesession

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

func TestNewSessionID_IsAVersion4UUIDTheHostTakes(t *testing.T) {
	seen := map[string]bool{}
	for range 200 {
		id := NewSessionID()
		if !ValidSessionID(id) || seen[id] {
			t.Fatalf("%q", id)
		}
		seen[id] = true
	}
	for _, bad := range []string{"", "0F8FAD5B-D9CB-469F-A165-70867728950E", "0f8fad5b-d9cb-169f-a165-70867728950e", "../../etc/passwd",
		"0f8fad5b-d9cb-469f-a165-70867728950e\n", "--resume", "0f8fad5b-d9cb-469f-a165-70867728950e.jsonl"} {
		if ValidSessionID(bad) {
			t.Errorf("%q passes", bad)
		}
	}
}

// The items slk keeps come back as they were, a tool's facts included;
// a copy in another format is none.
func TestItems_KeptAndReadBack(t *testing.T) {
	at := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	items := []Item{
		{Kind: ItemPrompt, Text: "fix it", At: at},
		{Kind: ItemTool, Tool: "Bash", Detail: "go test", Output: "ok", HasOutput: true, Failed: true, At: at, toolID: "toolu_1"},
		{Kind: ItemTool, Tool: "Edit", Added: 2, Removed: 1, Diff: "-a\n+b", Todos: []Todo{{Text: "x", Status: "completed"}}, At: at},
	}
	work := WorkState{Tasks: []Work{{ID: "b1", Kind: WorkCommand, What: "npm run dev", Since: at}}}
	b, err := EncodeItems(items, work)
	if err != nil {
		t.Fatal(err)
	}
	got, gotWork, err := DecodeItems(b)
	if err != nil || len(got) != 3 {
		t.Fatalf("%v %v", got, err)
	}
	if !reflect.DeepEqual(gotWork, work) {
		t.Errorf("work\n got %+v\nwant %+v", gotWork, work)
	}
	items[1].toolID = ""
	for i := range items {
		w, _ := json.Marshal(items[i])
		g, _ := json.Marshal(got[i])
		if string(w) != string(g) {
			t.Errorf("item %d\n got %s\nwant %s", i, g, w)
		}
	}
	if got, _, err := DecodeItems([]byte(`{"v":99,"items":[{"Kind":1,"Text":"x"}]}`)); err != nil || got != nil {
		t.Errorf("another version: %v %v", got, err)
	}
	if got, _, err := DecodeItems(nil); err != nil || got != nil {
		t.Errorf("none: %v %v", got, err)
	}
	// A copy kept before slk tracked work has none.
	if got, w, err := DecodeItems([]byte(`{"v":1,"items":[{"Kind":1,"Text":"x"}]}`)); err != nil || len(got) != 1 || len(w.Tasks) != 0 || w.Unknown {
		t.Errorf("a copy without work: %v %+v %v", got, w, err)
	}
}

// A session slk restores is stopped. One no slk saw stop says what it
// was doing when slk last saw it, and ends with a line there; one that had
// stopped keeps slk's sentence for it.
func TestRestored(t *testing.T) {
	at := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	items := []Item{{Kind: ItemPrompt, Text: "fix it", At: at}}
	rec := Record{SessionID: NewSessionID(), Folder: "/work", Worktree: "slack-c1-1", StartedAt: at, State: pinned.StateWorking, StateAt: at.Add(time.Minute)}
	for state, want := range map[pinned.SessionState]string{
		pinned.StateWorking:   "Stopped while slk was away. It was working when slk last saw it.",
		pinned.StateAsks:      "Stopped while slk was away. It was waiting for you when slk last saw it.",
		pinned.StateFollowing: "Stopped while slk was away. It was between turns when slk last saw it.",
	} {
		rec.State = state
		tr := Restored("T1/C1/1.2", rec, append([]Item(nil), items...), at.Add(time.Hour))
		if tr.State != pinned.StateStopped || tr.Exit == nil || tr.Exit.Words != want || !tr.Since.Equal(rec.StateAt) {
			t.Errorf("%s: %s %+v %v", state, tr.State, tr.Exit, tr.Since)
		}
		if n := len(tr.Items); n != 2 || tr.Items[1].Kind != ItemInfo || tr.Items[1].Text != "slk last saw it here." {
			t.Errorf("%s: items %+v", state, tr.Items)
		}
		if tr.Folder != "/work/.claude/worktrees/slack-c1-1" {
			t.Errorf("folder %q", tr.Folder)
		}
	}
	rec.Ended = "Stopped by you."
	tr := Restored("T1/C1/1.2", rec, items, at)
	if tr.Exit.Words != "Stopped by you." || len(tr.Items) != 1 {
		t.Errorf("%+v %+v", tr.Exit, tr.Items)
	}
}

// What claude said of the last run is not said of the one Continue
// starts: a session that ran fast says nothing of its speed, continued,
// until claude answers again (the row then says what was asked).
func TestContinued_ForgetsWhatClaudeSaidOfTheLastRun(t *testing.T) {
	at := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	tr := NewTranscript("T1/C1/1.2", "/w", "first", at)
	tr.Apply(Event{Key: "T1/C1/1.2", N: 1, Started: &Started{Folder: "/w", Run: "r1", Options: map[string]string{"model": "fable", "fast": "on"}}}, at)
	tr.Apply(Event{Key: "T1/C1/1.2", N: 2, Line: []byte(`{"type":"control_response","response":{"subtype":"success","response":{"fast_mode_state":"on"}}}`)}, at)
	tr.Apply(Event{Key: "T1/C1/1.2", N: 3, Line: []byte(`{"type":"system","subtype":"init","model":"claude-fable-5-2","mcp_servers":[{"name":"claude-in-chrome","status":"connected"}]}`)}, at)
	tr.Apply(Event{Key: "T1/C1/1.2", N: 4, Exit: &Exit{}}, at)
	if tr.State != pinned.StateStopped || tr.Fast != "on" || tr.Chrome != "connected" {
		t.Fatalf("the stopped session: %s, fast %q, chrome %q", tr.State, tr.Fast, tr.Chrome)
	}
	tr.Continued("", at)
	if tr.Fast != "" || tr.Chrome != "" || tr.Init {
		t.Errorf("continued: fast %q, chrome %q, init %v; want nothing said yet", tr.Fast, tr.Chrome, tr.Init)
	}
}

// Continue brings a stopped session back: waiting for a prompt, or
// working on the message slk sends with it. A running one is left be.
func TestContinued(t *testing.T) {
	at := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	tr := Restored("T1/C1/1.2", Record{State: pinned.StateFollowing}, nil, at)
	tr.Continued("", at)
	if tr.State != pinned.StateFollowing || tr.Exit != nil || tr.Items[len(tr.Items)-1].Text != "Continued. It waits for your prompt." {
		t.Errorf("%s %+v %+v", tr.State, tr.Exit, tr.Items)
	}
	n := len(tr.Items)
	tr.Continued("again", at)
	if len(tr.Items) != n {
		t.Errorf("a running session continued again")
	}
	tr = Restored("T1/C1/1.2", Record{State: pinned.StateWorking, ItemsRun: "r1", ItemsN: 40}, nil, at)
	tr.Continued("Continue.", at)
	last := tr.Items[len(tr.Items)-2:]
	if tr.State != pinned.StateWorking || last[0].Text != "Continued." || last[1].Kind != ItemPrompt || last[1].Text != "Continue." {
		t.Errorf("%s %+v", tr.State, last)
	}
	// The resumed run counts its events from 1 again: none is skipped.
	tr.Apply(Event{N: 1, Started: &Started{Run: "r2"}}, at)
	if tr.Run != "r2" || tr.Seen != 1 {
		t.Errorf("after the resume's first event: run %q seen %d", tr.Run, tr.Seen)
	}
}

// A resume names the session and passes the options again, with no
// first message unless slk sends one.
func TestClient_ResumeNamesTheSessionAndPassesTheOptions(t *testing.T) {
	c, h := newPair(t)
	id := "0f8fad5b-d9cb-469f-a165-70867728950e"
	for _, message := range []string{"", "Continue."} {
		done := make(chan error, 1)
		go func() {
			done <- c.Resume(ctx(t), "T/C/1.2", []string{"claude"}, "/work", message, Options{Model: "opus", Effort: "high", Mode: "plan", Where: "worktree", Chrome: "off"}, "slack-c-12", id)
		}()
		req := h.next(t)
		first, has := req["first_message"]
		if req["op"] != "start" || req["resume"] != id || req["session_id"] != nil || req["worktree"] != "slack-c-12" || has != (message != "") || has && first != message {
			t.Errorf("%q: %v", message, req)
		}
		if opts, _ := json.Marshal(req["options"]); !strings.Contains(string(opts), `"mode":"plan"`) {
			t.Errorf("options %s", opts)
		}
		h.send(map[string]any{"reply": req["id"], "ok": true})
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
}
