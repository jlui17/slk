package claudesession

import (
	"encoding/json"
	"fmt"
	"time"
)

// What the session runs in the background (docs/fork.md, "What the
// session runs in the background"): the commands it left there, its
// background agents, its monitors and its other background tasks, from
// Claude Code's task lines (system lines of subtype task_started,
// task_updated, task_notification and background_tasks_changed).
//
// background_tasks_changed is the whole set of what runs in the
// background, sent at every change: slk replaces what it held with it,
// so an end slk missed is put right at the next change. The other lines
// say one task started or ended. What a turn itself waits for (a command
// or an agent in the foreground) is its tool call's line and never here.

// WorkKind is what a piece of work is, as the panel names it.
type WorkKind string

const (
	WorkCommand WorkKind = "command" // a shell command
	WorkAgent   WorkKind = "agent"   // a subagent
	WorkMonitor WorkKind = "monitor" // a watch the Monitor tool started
	WorkTask    WorkKind = "task"    // any other background task
)

// Work is one thing the session runs in the background.
type Work struct {
	ID   string   `json:"id"` // Claude Code's task_id
	Kind WorkKind `json:"kind"`
	// What is what its tool call's line says (a command, an agent's
	// description), or with no call Claude Code's description of it, in
	// one line. It is the session's text: the panel shows it as text only.
	What string `json:"what"`
	// Since is when it started: Claude Code's time for it where the set
	// gives one, else when slk saw it start; zero when it started while
	// slk was away and no set said when, so the panel says no time for it.
	Since time.Time `json:"since"`
	// Gone says the set no longer lists it and its end has not come yet:
	// it no longer shows, and its end still gets its line.
	Gone bool `json:"gone,omitempty"`
}

// WorkState is what slk knows of the session's background work. Unknown
// says slk missed lines and has not been told the whole set since.
type WorkState struct {
	Tasks   []Work `json:"tasks,omitempty"`
	Unknown bool   `json:"unknown,omitempty"`
}

// Running is the work that runs now, oldest first.
func (w WorkState) Running() []Work {
	var out []Work
	for _, t := range w.Tasks {
		if !t.Gone {
			out = append(out, t)
		}
	}
	return out
}

// workTrack is Transcript's part of the work.
type workTrack struct {
	Work WorkState
	// replayTo is the N of the last event the host had when slk took the
	// session up: an event up to it is a replay, whose time slk did not
	// see. live says the event being applied is not one.
	replayTo uint64
	live     bool
}

// maxWork bounds the work slk tracks for one session.
const maxWork = 64

// taskLine is the fields slk reads of Claude Code's task lines.
type taskLine struct {
	TaskID         string `json:"task_id"`
	ToolUseID      string `json:"tool_use_id"`
	TaskType       string `json:"task_type"`
	Description    string `json:"description"`
	IsBackgrounded bool   `json:"is_backgrounded"`
	Ambient        bool   `json:"ambient"`
	Status         string `json:"status"` // task_notification
	Patch          *struct {
		Status string `json:"status"`
	} `json:"patch"` // task_updated
	Tasks *[]struct {
		TaskID      string `json:"task_id"`
		TaskType    string `json:"task_type"`
		Description string `json:"description"`
		Ambient     bool   `json:"ambient"`
		StartTime   int64  `json:"start_time"` // ms since 1970; from 2.1.355
	} `json:"tasks"` // background_tasks_changed
}

// workLine records a task line of subtype; any other subtype is not one.
// A task Claude Code marks ambient is its own housekeeping and never
// shows.
func (t *Transcript) workLine(subtype string, raw json.RawMessage, now time.Time) {
	var l taskLine
	switch subtype {
	case "task_started", "task_updated", "task_notification", "background_tasks_changed":
		if json.Unmarshal(raw, &l) != nil {
			return
		}
	default:
		return
	}
	switch subtype {
	case "task_started":
		// The set names a background task before its start does; before
		// Claude Code sent sets, the start alone says so.
		w := t.workOf(l.TaskID)
		if l.TaskID == "" || l.Ambient || (w == nil && !l.IsBackgrounded) {
			return
		}
		tool, what := "", oneLine(l.Description)
		if i, ok := t.tools[l.ToolUseID]; ok && i < len(t.Items) && t.Items[i].toolID == l.ToolUseID {
			tool = t.Items[i].Tool
			if d := t.Items[i].Detail; d != "" {
				what = d
			}
		}
		if w == nil {
			if w = t.addWork(Work{ID: l.TaskID, Since: t.sawAt(now)}); w == nil {
				return
			}
		} else if w.Gone {
			// It runs again under its id: a resumed agent.
			w.Gone, w.Since = false, t.sawAt(now)
		}
		w.Kind = workKind(l.TaskType, tool)
		if what != "" {
			w.What = what
		}
	case "background_tasks_changed":
		if l.Tasks == nil {
			return
		}
		// After lines slk missed, a task the set names may have run for
		// long: slk has no start time for it unless the set gives one.
		since := t.sawAt(now)
		if t.Work.Unknown {
			since = time.Time{}
		}
		listed := map[string]bool{}
		for _, e := range *l.Tasks {
			if e.TaskID == "" || e.Ambient {
				continue
			}
			listed[e.TaskID] = true
			w := t.workOf(e.TaskID)
			if w == nil {
				// Its start, which names its tool call, comes after.
				w = t.addWork(Work{ID: e.TaskID, Kind: workKind(e.TaskType, ""), What: oneLine(e.Description), Since: startOf(e.StartTime, since, now)})
			}
			if w != nil {
				w.Gone = false
			}
		}
		for i := range t.Work.Tasks {
			if w := &t.Work.Tasks[i]; !listed[w.ID] {
				w.Gone = true
			}
		}
		t.Work.Unknown = false
	case "task_updated":
		if l.Patch != nil {
			switch l.Patch.Status {
			case "completed", "failed", "killed":
				t.workEnded(l.TaskID, l.Patch.Status, now)
			}
		}
	case "task_notification":
		t.workEnded(l.TaskID, l.Status, now)
	}
}

// workKind names Claude Code's task type: a local_bash task is a command,
// or a monitor when the Monitor tool started it.
func workKind(taskType, tool string) WorkKind {
	switch taskType {
	case "local_agent", "remote_agent", "in_process_teammate":
		return WorkAgent
	case "monitor_mcp", "monitor_ws":
		return WorkMonitor
	case "local_bash":
		if tool == "Monitor" {
			return WorkMonitor
		}
		return WorkCommand
	}
	return WorkTask
}

// startOf is when a task the set names started: Claude Code's own time
// for it where the set gives one (ms, never later than now), else since.
func startOf(ms int64, since, now time.Time) time.Time {
	if ms <= 0 {
		return since
	}
	if at := time.UnixMilli(ms); at.Before(now) {
		return at
	}
	return now
}

// sawAt is now for an event slk saw as it came, zero for a replayed one.
func (t *Transcript) sawAt(now time.Time) time.Time {
	if t.live {
		return now
	}
	return time.Time{}
}

func (t *Transcript) workOf(id string) *Work {
	for i := range t.Work.Tasks {
		if t.Work.Tasks[i].ID == id {
			return &t.Work.Tasks[i]
		}
	}
	return nil
}

// addWork tracks w, making room past maxWork by forgetting the oldest
// task whose end never came; nil when all maxWork still run.
func (t *Transcript) addWork(w Work) *Work {
	if len(t.Work.Tasks) >= maxWork {
		forgot := false
		for i, old := range t.Work.Tasks {
			if old.Gone {
				t.Work.Tasks = append(t.Work.Tasks[:i:i], t.Work.Tasks[i+1:]...)
				forgot = true
				break
			}
		}
		if !forgot {
			return nil
		}
	}
	w.ID = cut(w.ID, maxOption)
	t.Work.Tasks = append(t.Work.Tasks, w)
	return &t.Work.Tasks[len(t.Work.Tasks)-1]
}

func (t *Transcript) dropWork(id string) {
	for i, w := range t.Work.Tasks {
		if w.ID == id {
			t.Work.Tasks = append(t.Work.Tasks[:i:i], t.Work.Tasks[i+1:]...)
			return
		}
	}
}

// workEndWords is how a task's end reads, by Claude Code's status for it.
var workEndWords = map[string]string{"completed": "finished", "failed": "failed", "stopped": "stopped", "killed": "stopped"}

// workEnded records that task id ended how Claude Code says, with a line
// in the transcript: the first of its end lines writes it and the task is
// forgotten, so the second finds none.
func (t *Transcript) workEnded(id, how string, now time.Time) {
	w := t.workOf(id)
	if w == nil {
		return
	}
	if word := workEndWords[how]; word != "" {
		t.add(Item{Kind: ItemWorkEnd, Text: fmt.Sprintf("Background %s %s", w.Kind, word), Detail: w.What, WorkKind: w.Kind, Failed: how == "failed", At: now})
	}
	t.dropWork(id)
}

// missed records that n lines of the session never reached slk: a line
// says so, and the work slk tracked may have ended or more may run, so
// slk forgets it and says it does not know until Claude Code sends the
// whole set again.
func (t *Transcript) missed(n int, now time.Time) {
	if n <= 0 {
		return
	}
	t.add(Item{Kind: ItemInfo, Text: fmt.Sprintf("%d lines while slk was away are not shown.", n), At: now})
	t.Work = WorkState{Unknown: true}
}

// Rejoined takes the host's word on a session slk kept showing across a
// lost connection: its events up to s.N are a replay, and the host no
// longer had s.Lost of the lines since.
func (t *Transcript) Rejoined(s HostSession, now time.Time) {
	t.replayTo = s.N
	t.missed(s.Lost, now)
	// partial.go: the host keeps no pieces of a text, and with lines lost
	// the text's whole line may be one of them.
	if s.Lost > 0 {
		t.comingSaid()
	} else {
		t.comingMissed()
	}
}
