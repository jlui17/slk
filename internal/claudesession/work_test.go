package claudesession

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// running is the work that runs, one "kind what" each.
func running(tr *Transcript) []string {
	var out []string
	for _, w := range tr.Work.Running() {
		out = append(out, string(w.Kind)+" "+w.What)
	}
	return out
}

func sameWork(t *testing.T, when string, tr *Transcript, want ...string) {
	t.Helper()
	if got := running(tr); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("%s: runs\n%s\nwant\n%s", when, strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// subtypeOf is the subtype of e's system line, "" for any other event.
func subtypeOf(e Event) string {
	var l line
	if e.Line == nil || json.Unmarshal(e.Line, &l) != nil || l.Type != "system" {
		return ""
	}
	return l.Subtype
}

func isResult(e Event) bool {
	var l line
	return e.Line != nil && json.Unmarshal(e.Line, &l) == nil && l.Type == "result"
}

// workEnds is the lines the transcript wrote for work that ended.
func workEnds(tr *Transcript) []shown {
	var out []shown
	for _, it := range items(tr) {
		if it.Kind == ItemWorkEnd {
			out = append(out, it)
		}
	}
	return out
}

// A command left in the background shows from its start, by its command
// (not the description Claude Code gives the task), runs on after its
// turn ended, and ends with a line that says how.
func TestWork_ABackgroundCommandRunsPastItsTurnAndEnds(t *testing.T) {
	results := 0
	tr, _ := replay(t, "background", func(i int, e Event, tr *Transcript) {
		switch {
		case subtypeOf(e) == "task_started":
			sameWork(t, "started", tr, "command npm run dev")
			// The set names it a second before its start does.
			if w := tr.Work.Running()[0]; !w.Since.Equal(t0.Add(time.Duration(i) * time.Second)) {
				t.Errorf("started: %+v", w)
			}
		case isResult(e):
			if results++; results == 1 {
				sameWork(t, "after its turn", tr, "command npm run dev")
				if tr.State != pinned.StateFollowing {
					t.Errorf("after its turn: %s", tr.State)
				}
			}
		case subtypeOf(e) == "task_notification":
			sameWork(t, "ended", tr)
		}
	})
	sameItems(t, workEnds(tr), []shown{{Kind: ItemWorkEnd, Text: "Background command finished", Detail: "npm run dev"}})
	if len(tr.Work.Tasks) != 0 {
		t.Errorf("still tracked: %+v", tr.Work.Tasks)
	}
}

// A command that fails says so in words.
func TestWork_AFailedCommandSaysSo(t *testing.T) {
	tr, _ := replay(t, "background-failed", nil)
	sameItems(t, workEnds(tr), []shown{{Kind: ItemWorkEnd, Text: "Background command failed", Detail: "make deploy ENV=staging", Failed: true}})
	sameWork(t, "ended", tr)
}

// Two agents in the background: both show, the first ends and the second
// still runs, then none.
func TestWork_TwoAgentsEndOneAfterTheOther(t *testing.T) {
	ends := 0
	tr, _ := replay(t, "agents", func(i int, e Event, tr *Transcript) {
		switch {
		case isResult(e) && ends == 0:
			sameWork(t, "both", tr, "agent Review the cache code", "agent Write the cache tests")
		case subtypeOf(e) == "task_notification":
			if ends++; ends == 1 {
				sameWork(t, "the first ended", tr, "agent Write the cache tests")
			}
		}
	})
	sameWork(t, "ended", tr)
	sameItems(t, workEnds(tr), []shown{
		{Kind: ItemWorkEnd, Text: "Background agent finished", Detail: "Review the cache code"},
		{Kind: ItemWorkEnd, Text: "Background agent finished", Detail: "Write the cache tests"},
	})
}

// An end keeps the kind of the work that ended: the page sets an agent's
// task as words and a command in the code face.
func TestWork_AnEndKeepsTheKindOfItsWork(t *testing.T) {
	tr, _ := replay(t, "background-work", func(int, Event, *Transcript) {})
	var got []WorkKind
	for _, it := range tr.Items {
		if it.Kind == ItemWorkEnd {
			got = append(got, it.WorkKind)
		}
	}
	if want := []WorkKind{WorkAgent, WorkCommand, WorkMonitor, WorkCommand}; fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("the ends' kinds: got %v, want %v", got, want)
	}
}

// Commands, a monitor and an agent in the background show by kind, and
// each end says how. The agent the turn itself waits for is its tool
// call's line and never shows here. A command of hostile marks is kept
// as the text it is.
func TestWork_EveryKindShowsAndEndsInItsWords(t *testing.T) {
	hostile := `echo "<img src=x onerror=alert(1)>" && cat '</code></p><script>alert(1)</script>' && sleep 600`
	all := []string{"command npm run dev", "command " + hostile, "monitor tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR", `agent Audit the <b>auth</b> module & its "tokens"`}
	results, starts := 0, 0
	tr, _ := replay(t, "background-work", func(i int, e Event, tr *Transcript) {
		switch {
		case subtypeOf(e) == "task_started":
			if starts++; starts == 1 {
				sameWork(t, "the turn's own agent", tr)
			}
		case isResult(e):
			if results++; results == 1 {
				sameWork(t, "after the turn", tr, all...)
			}
		}
	})
	sameWork(t, "ended", tr)
	sameItems(t, workEnds(tr), []shown{
		{Kind: ItemWorkEnd, Text: "Background agent finished", Detail: `Audit the <b>auth</b> module & its "tokens"`},
		{Kind: ItemWorkEnd, Text: "Background command failed", Detail: hostile, Failed: true},
		{Kind: ItemWorkEnd, Text: "Background monitor finished", Detail: "tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR"},
		{Kind: ItemWorkEnd, Text: "Background command stopped", Detail: "npm run dev"},
	})
}

// work is a transcript in a turn, for lines made by hand.
func work(t *testing.T) *Transcript {
	t.Helper()
	tr := NewTranscript(fixtureKey, "/work", "go", t0)
	return tr
}

func sys(t *testing.T, subtype string, fields map[string]any) Event {
	t.Helper()
	l := map[string]any{"type": "system", "subtype": subtype}
	for k, v := range fields {
		l[k] = v
	}
	return lineEvent(t, l)
}

func task(id, taskType, description string) map[string]any {
	return map[string]any{"task_id": id, "task_type": taskType, "description": description}
}

// The set of what runs in the background is the whole of it: an end slk
// never got is put right by the next set, with no line for an end it did
// not see; and an end with no set after it ends the task too.
func TestWork_TheNextSetCorrectsAMissedEnd(t *testing.T) {
	tr := work(t)
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b1", "local_bash", "npm run dev"), task("b2", "local_bash", "make watch")}}), t0)
	sameWork(t, "two", tr, "command npm run dev", "command make watch")
	// b1 ended; neither its task_updated nor its task_notification came.
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b2", "local_bash", "make watch")}}), t0)
	sameWork(t, "after the set", tr, "command make watch")
	if got := workEnds(tr); len(got) != 0 {
		t.Errorf("a line for an end slk did not see: %+v", got)
	}
	// b2's end comes, and no set after it.
	tr.Apply(sys(t, "task_notification", map[string]any{"task_id": "b2", "status": "completed"}), t0)
	sameWork(t, "after the end", tr)
	// A set that names a task slk never saw start shows it.
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("a9", "local_agent", "Review")}}), t0)
	sameWork(t, "a task it never saw start", tr, "agent Review")
	// An empty set empties it; a line with no set is not one.
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{}), t0)
	sameWork(t, "a line with no set", tr, "agent Review")
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{}}), t0)
	sameWork(t, "an empty set", tr)
}

// Both end lines of a task write one line; a task back under its id (a
// resumed agent) shows again.
func TestWork_ATasksEndIsOneLineAndAResumedAgentShowsAgain(t *testing.T) {
	tr := work(t)
	start := func() {
		tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("a1", "local_agent", "Agent A")}}), t0)
		tr.Apply(sys(t, "task_started", map[string]any{"task_id": "a1", "task_type": "local_agent", "description": "Agent A", "is_backgrounded": true, "spawn_depth": 1}), t0)
	}
	end := func(patch, status string) {
		tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{}}), t0)
		tr.Apply(sys(t, "task_updated", map[string]any{"task_id": "a1", "patch": map[string]any{"status": patch}}), t0)
		tr.Apply(sys(t, "task_notification", map[string]any{"task_id": "a1", "status": status}), t0)
	}
	start()
	end("completed", "completed")
	start()
	sameWork(t, "resumed", tr, "agent Agent A")
	end("killed", "stopped")
	sameItems(t, workEnds(tr), []shown{
		{Kind: ItemWorkEnd, Text: "Background agent finished", Detail: "Agent A"},
		{Kind: ItemWorkEnd, Text: "Background agent stopped", Detail: "Agent A"},
	})
}

// Claude Code before background_tasks_changed (2.1.203) sends no set:
// a task whose start says it runs in the background shows until its end.
// What a turn waits for (an agent or a command in the foreground) never
// shows, nor does Claude Code's own housekeeping.
func TestWork_WithNoSetAStartThatSaysBackgroundShows(t *testing.T) {
	tr := work(t)
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "a1", "task_type": "local_agent", "description": "Read file 1"}), t0)
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "b2", "task_type": "local_bash", "description": "go test ./...", "is_backgrounded": false}), t0)
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "d3", "task_type": "dream", "description": "housekeeping", "ambient": true, "is_backgrounded": true}), t0)
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{map[string]any{"task_id": "d3", "task_type": "dream", "description": "housekeeping", "ambient": true}}}), t0)
	sameWork(t, "nothing in the background", tr)
	tr = work(t)
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "b4", "task_type": "local_bash", "description": "npm run dev", "is_backgrounded": true}), t0)
	sameWork(t, "a start that says so", tr, "command npm run dev")
	tr.Apply(sys(t, "task_notification", map[string]any{"task_id": "a1", "status": "completed"}), t0)
	tr.Apply(sys(t, "task_notification", map[string]any{"task_id": "b4", "status": "completed"}), t0)
	sameWork(t, "ended", tr)
	sameItems(t, workEnds(tr), []shown{{Kind: ItemWorkEnd, Text: "Background command finished", Detail: "npm run dev"}})
}

// A monitor is a command the Monitor tool started; a task of a kind slk
// has no name for is a task. A long description is cut to one line.
func TestWork_KindsByTaskTypeAndTool(t *testing.T) {
	tr := work(t)
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{
		map[string]any{"type": "tool_use", "id": "toolu_m", "name": "Monitor", "input": map[string]any{"description": "Watch", "command": "tail -f log"}}}}}), t0)
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b1", "local_bash", "Watch")}}), t0)
	sameWork(t, "before its start", tr, "command Watch")
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "b1", "tool_use_id": "toolu_m", "task_type": "local_bash", "description": "Watch", "is_backgrounded": true}), t0)
	long := strings.Repeat("x", 400) + "\nsecond line"
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "w1", "task_type": "local_workflow", "description": long, "is_backgrounded": true}), t0)
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "r1", "task_type": "remote_agent", "description": "Remote review", "is_backgrounded": true}), t0)
	tr.Apply(sys(t, "task_started", map[string]any{"task_id": "m1", "task_type": "monitor_mcp", "description": "Watch the queue", "is_backgrounded": true}), t0)
	got := tr.Work.Running()
	if len(got) != 4 || got[0].Kind != WorkMonitor || got[0].What != "tail -f log" || got[1].Kind != WorkTask || got[2].Kind != WorkAgent || got[3].Kind != WorkMonitor {
		t.Fatalf("%+v", got)
	}
	if n := len([]rune(got[1].What)); n > maxDetail || strings.Contains(got[1].What, "\n") {
		t.Errorf("a long description: %d runes %q", n, got[1].What)
	}
}

// slk tracks no more than maxWork tasks of a session.
func TestWork_IsBounded(t *testing.T) {
	tr := work(t)
	for i := range maxWork + 20 {
		tr.Apply(sys(t, "task_started", map[string]any{"task_id": fmt.Sprintf("b%d", i), "task_type": "local_bash", "description": "sleep", "is_backgrounded": true}), t0)
	}
	if n := len(tr.Work.Tasks); n != maxWork {
		t.Errorf("%d tasks", n)
	}
}

// The work ends with the process: an exit, and a continue (a new
// process), leave none.
func TestWork_EndsWithTheProcess(t *testing.T) {
	tr := work(t)
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b1", "local_bash", "npm run dev")}}), t0)
	tr.Apply(Event{Exit: &Exit{Reason: "stopped"}}, t0)
	sameWork(t, "after the exit", tr)
	tr = work(t)
	tr.Apply(Event{N: 1, Started: &Started{Run: "r1"}}, t0)
	tr.Apply(sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b1", "local_bash", "npm run dev")}}), t0)
	tr.Apply(Event{N: 2, Started: &Started{Run: "r2"}}, t0)
	sameWork(t, "after a new run", tr)
}

// midway is the "agents" scenario up to its turn's end, with both agents
// running, as slk keeps it: its record, items and work.
func midway(t *testing.T) (events []Event, at int, rec Record, kept []byte) {
	t.Helper()
	events = fixture(t, "agents")
	tr := NewTranscript(fixtureKey, "/work/project", "two agents", t0)
	for i, e := range events {
		tr.Apply(e, t0.Add(time.Duration(i+1)*time.Second))
		if isResult(e) {
			at = i + 1
			break
		}
	}
	sameWork(t, "kept", tr, "agent Review the cache code", "agent Write the cache tests")
	kept, err := EncodeItems(tr.Items, tr.Work, tr.Prompts)
	if err != nil {
		t.Fatal(err)
	}
	return events, at, Record{State: tr.State, StateAt: tr.Since, ItemsRun: tr.Run, ItemsN: tr.Seen}, kept
}

// After a restart slk shows the work it kept with the items, each with
// the time it started, and the host's replay goes on from there: the
// first agent's end, which came while slk was away, takes it out.
func TestWork_ComesBackAfterARestartAndTheReplayEndsIt(t *testing.T) {
	events, at, rec, kept := midway(t)
	its, w, _, err := DecodeItems(kept)
	if err != nil {
		t.Fatal(err)
	}
	later := t0.Add(time.Hour)
	tr := Restored(fixtureKey, rec, its, later)
	tr.Work = w
	last := events[len(events)-3] // the last line before the stop's answer and the exit
	tr.Adopted(HostSession{Key: fixtureKey, Run: rec.ItemsRun, N: last.N}, later)
	sameWork(t, "taken up", tr, "agent Review the cache code", "agent Write the cache tests")
	for _, x := range tr.Work.Running() {
		if x.Since.IsZero() || !x.Since.Before(later) {
			t.Errorf("%s started %v", x.What, x.Since)
		}
	}
	ends := 0
	for _, e := range events[at : len(events)-2] {
		tr.Apply(e, later)
		if subtypeOf(e) == "task_notification" {
			if ends++; ends == 1 {
				sameWork(t, "the first ended in the replay", tr, "agent Write the cache tests")
			}
		}
	}
	sameWork(t, "after the replay", tr)
	if got := workEnds(tr); len(got) != 2 {
		t.Errorf("end lines: %+v", got)
	}
}

// A task that started while slk was away has no start time slk saw: the
// replay gives it none, and an event after the replay its own.
func TestWork_AReplayedStartHasNoTime(t *testing.T) {
	events := fixture(t, "agents")
	s := HostSession{Key: fixtureKey, Run: events[0].Started.Run, N: 9} // the first agent's start is in the replay
	tr := Joined(fixtureKey, s, t0)
	tr.Adopted(s, t0)
	for i, e := range events {
		tr.Apply(e, t0.Add(time.Duration(i+1)*time.Second))
		if isResult(e) {
			break
		}
	}
	got := tr.Work.Running()
	if len(got) != 2 || !got[0].Since.IsZero() || got[1].Since.IsZero() {
		t.Errorf("%+v", got)
	}
}

// When the host no longer has lines slk missed, the work slk kept may
// have ended and more may run: slk forgets it and says it does not know,
// until Claude Code sends the whole set again. The same holds for a
// session slk kept showing across a lost connection.
func TestWork_IsNotKnownAfterLostLinesUntilTheNextSet(t *testing.T) {
	_, _, rec, kept := midway(t)
	its, w, _, _ := DecodeItems(kept)
	tr := Restored(fixtureKey, rec, its, t0)
	tr.Work = w
	tr.Adopted(HostSession{Key: fixtureKey, Run: rec.ItemsRun, N: 5000, Lost: 40}, t0)
	if !tr.Work.Unknown || len(tr.Work.Tasks) != 0 {
		t.Errorf("after lost lines: %+v", tr.Work)
	}
	if last := tr.Items[len(tr.Items)-1]; last.Kind != ItemInfo || last.Text != "40 lines while slk was away are not shown." {
		t.Errorf("%+v", last)
	}
	tr.Apply(Event{N: 4000, Line: sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b7", "local_bash", "make watch")}}).Line}, t0)
	if tr.Work.Unknown {
		t.Error("still not known after the set")
	}
	sameWork(t, "after the set", tr, "command make watch")

	live := work(t)
	live.Apply(Event{N: 1, Started: &Started{Run: "r1"}}, t0)
	live.Apply(Event{N: 2, Line: sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b1", "local_bash", "npm run dev")}}).Line}, t0)
	live.Rejoined(HostSession{Run: "r1", N: 2}, t0)
	sameWork(t, "rejoined with nothing lost", live, "command npm run dev")
	live.Rejoined(HostSession{Run: "r1", N: 4000, Lost: 12}, t0)
	if !live.Work.Unknown || len(live.Work.Tasks) != 0 {
		t.Errorf("rejoined after lost lines: %+v", live.Work)
	}
	// The set that ends the not knowing names tasks that may have run for
	// long: slk has no start time for them, though the set itself came now.
	live.Apply(Event{N: 4001, Line: sys(t, "background_tasks_changed", map[string]any{"tasks": []any{task("b1", "local_bash", "npm run dev")}}).Line}, t0)
	if got := live.Work.Running(); live.Work.Unknown || len(got) != 1 || !got[0].Since.IsZero() {
		t.Errorf("the set after lost lines: %+v", live.Work)
	}
}

// A session taken up under another run (a new process) runs none of the
// work slk kept.
func TestWork_AnotherRunHasNoneOfTheKeptWork(t *testing.T) {
	_, _, rec, kept := midway(t)
	its, w, _, _ := DecodeItems(kept)
	tr := Restored(fixtureKey, rec, its, t0)
	tr.Work = w
	tr.Adopted(HostSession{Key: fixtureKey, Run: "another", N: 3}, t0)
	sameWork(t, "another run", tr)
	if tr.Work.Unknown {
		t.Error("not known, for a run slk sees from its start")
	}
}

// The recordings named real-* are Claude Code 2.1.355 run through slk's
// host, cut down to what the repo may hold: every line in its order, a
// task line whole, any other line down to the fields slk reads, with the
// folder and the session's id replaced. The other recordings are the
// fake's, which plays 2.1.281's order.

// taskLines is the task lines of the events so far, by subtype.
func taskLines(order []string, e Event) []string {
	switch s := subtypeOf(e); s {
	case "task_started", "task_updated", "task_notification", "background_tasks_changed":
		return append(order, s)
	}
	return order
}

// On 2.1.355 the set names a background command before its start does,
// and at its end the set comes after the two end lines (the fake's
// recordings have it first): the command shows by its command from its
// start, past its turn, and its end is one line.
func TestWork_RealBackgroundCommandEndsOnce(t *testing.T) {
	var order []string
	results := 0
	tr, _ := replay(t, "real-background", func(i int, e Event, tr *Transcript) {
		order = taskLines(order, e)
		switch {
		case subtypeOf(e) == "background_tasks_changed" && len(order) == 1:
			sameWork(t, "named by the set", tr, "command Sleep for 20 seconds in the background")
		case subtypeOf(e) == "task_started":
			sameWork(t, "started", tr, "command sleep 20")
		case isResult(e):
			if results++; results == 1 {
				sameWork(t, "after its turn", tr, "command sleep 20")
				if tr.State != pinned.StateFollowing {
					t.Errorf("after its turn: %s", tr.State)
				}
			}
		case subtypeOf(e) == "task_updated":
			sameWork(t, "ended", tr)
		}
	})
	if got, want := strings.Join(order, " "), "background_tasks_changed task_started task_updated task_notification background_tasks_changed"; got != want {
		t.Errorf("task lines\n%s\nwant\n%s", got, want)
	}
	sameItems(t, workEnds(tr), []shown{{Kind: ItemWorkEnd, Text: "Background command finished", Detail: "sleep 20"}})
	if len(tr.Work.Tasks) != 0 || tr.Work.Unknown {
		t.Errorf("after its end: %+v", tr.Work)
	}
}

// An interrupt while a background command runs and the turn waits for
// another: the command the turn waits for starts with is_backgrounded
// false and its "stopped" line is not background work's, no set comes at
// the interrupt, and the background command runs on and ends later.
func TestWork_RealInterruptLeavesTheBackgroundCommandRunning(t *testing.T) {
	var order []string
	results := 0
	tr, _ := replay(t, "real-interrupted", func(i int, e Event, tr *Transcript) {
		order = taskLines(order, e)
		switch {
		case subtypeOf(e) == "task_started":
			sameWork(t, "started", tr, "command sleep 45")
		case isResult(e):
			if results++; results == 1 {
				sameWork(t, "interrupted", tr, "command sleep 45")
				if got := workEnds(tr); len(got) != 0 {
					t.Errorf("interrupted: end lines %+v", got)
				}
				if tr.State != pinned.StateFollowing {
					t.Errorf("interrupted: %s", tr.State)
				}
				// The command the turn waited for was stopped, and did
				// not fail; the one it had put in the background was done.
				for _, it := range tr.Items {
					if it.Kind == ItemTool && (it.Failed || it.Stopped != (it.Detail == "sleep 30")) {
						t.Errorf("interrupted: the call %q failed %t, stopped %t", it.Detail, it.Failed, it.Stopped)
					}
				}
			}
		}
	})
	if got, want := strings.Join(order, " "), "background_tasks_changed task_started task_started task_notification task_updated task_notification background_tasks_changed"; got != want {
		t.Errorf("task lines\n%s\nwant\n%s", got, want)
	}
	sameItems(t, workEnds(tr), []shown{{Kind: ItemWorkEnd, Text: "Background command finished", Detail: "sleep 45"}})
	sameWork(t, "ended", tr)
}

// From 2.1.355 the set says when each task started, so a task slk first
// hears of in a replay, or from the set after lost lines, has its start
// time all the same. A time ahead of slk's clock is taken as now.
func TestWork_TheSetsStartTimeIsATasksStart(t *testing.T) {
	events := fixture(t, "real-background")
	started := time.UnixMilli(1797958761824) // the recording's start_time
	now := started.Add(10 * time.Minute)
	s := HostSession{Key: fixtureKey, Run: events[0].Started.Run, N: 36} // up to its turn's end
	tr := Joined(fixtureKey, s, now)
	tr.Adopted(s, now)
	for _, e := range events[:36] {
		tr.Apply(e, now)
	}
	if got := tr.Work.Running(); len(got) != 1 || !got[0].Since.Equal(started) {
		t.Errorf("replayed: %+v, want since %s", got, started)
	}

	lost := work(t)
	lost.Apply(Event{N: 1, Started: &Started{Run: "r1"}}, now)
	lost.Rejoined(HostSession{Run: "r1", N: 4000, Lost: 12}, now)
	b1 := task("b1", "local_bash", "npm run dev")
	b1["start_time"] = started.UnixMilli()
	b2 := task("b2", "local_bash", "make watch")
	b2["start_time"] = now.Add(time.Minute).UnixMilli()
	lost.Apply(Event{N: 4001, Line: sys(t, "background_tasks_changed", map[string]any{"tasks": []any{b1, b2}}).Line}, now)
	if got := lost.Work.Running(); len(got) != 2 || !got[0].Since.Equal(started) || !got[1].Since.Equal(now) {
		t.Errorf("after lost lines: %+v", got)
	}
}
