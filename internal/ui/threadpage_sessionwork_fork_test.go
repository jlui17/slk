package ui

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// workReplay applies to tr the events of the scenario name from index at
// up to n, each at its own time: the first from before fixNow, each next
// half a minute later, so the work's ages differ.
func workReplay(t *testing.T, tr *claudesession.Transcript, name string, k pinned.Key, at, n int, from time.Duration) *claudesession.Transcript {
	t.Helper()
	for i, e := range hostEvents(t, name, k)[:n] {
		if i >= at {
			tr.Apply(e, fixAgo(from).Add(time.Duration(i)*30*time.Second))
		}
	}
	return tr
}

func workReplayed(t *testing.T, name string, k pinned.Key, n int, from time.Duration) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "/follow-slack-thread "+followLinkOf(k), fixAgo(25*time.Minute))
	return workReplay(t, tr, name, k, 0, n, from)
}

// workRestarted is the "agents" scenario as slk shows it after a
// restart in its middle: both agents ran when slk quit, slk kept its
// items and its work, the host ran on, and slk took the session up with
// lost of its lines gone from the host. With none lost, the replay then
// brings the first agent's end and the turn Claude Code started for it.
func workRestarted(t *testing.T, k pinned.Key, lost int) *claudesession.Transcript {
	t.Helper()
	was := workReplayed(t, "agents", k, 15, 20*time.Minute)
	b, err := claudesession.EncodeItems(was.Items, was.Work, was.Prompts)
	if err != nil {
		t.Fatal(err)
	}
	items, work, _, err := claudesession.DecodeItems(b)
	if err != nil {
		t.Fatal(err)
	}
	tr := claudesession.Restored(sessionKey(k), claudesession.Record{SessionID: "0f8fad5b-d9cb-469f-a165-70867728950e", Folder: "/work/project",
		Options: fixtureChoice, StartedAt: fixAgo(25 * time.Minute), State: was.State, StateAt: was.Since, ItemsRun: was.Run, ItemsN: was.Seen}, items, fixAgo(2*time.Minute))
	tr.Work = work
	tr.Adopted(claudesession.HostSession{Key: sessionKey(k), Run: was.Run, N: 24, Lost: lost}, fixAgo(2*time.Minute))
	if lost > 0 {
		return tr
	}
	for _, e := range hostEvents(t, "agents", k)[15:24] {
		tr.Apply(e, fixAgo(2*time.Minute))
	}
	return tr
}

// workLongCommand is a command no line of the panel holds whole.
const workLongCommand = `docker compose -f deploy/staging.yml up --build --remove-orphans api worker scheduler 2>&1 | tee /tmp/staging-up.log | grep -E "ERROR|WARN|listening"`

// workLongWord is a command no line holds whole, whose first word is
// too long to stand beside a start time in the panel's column.
const workLongWord = `/opt/kiosk/bin/kiosk-sync-all-shelves --since yesterday --verbose --dry-run --report /tmp/kiosk-sync.txt`

// workOneLong is the first n events of the "background" scenario with
// command as its command: at 11 it is left running with its turn ended,
// at 16 it has ended and the session has said so.
func workOneLong(t *testing.T, k pinned.Key, n int, command string) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "/follow-slack-thread "+followLinkOf(k), fixAgo(25*time.Minute))
	long, err := json.Marshal(command)
	if err != nil {
		t.Fatal(err)
	}
	for i, e := range hostEvents(t, "background", k)[:n] {
		e.Line = bytes.ReplaceAll(e.Line, []byte(`"npm run dev"`), long)
		tr.Apply(e, fixAgo(14*time.Minute).Add(time.Duration(i)*30*time.Second))
	}
	return tr
}

// workFailures is the fake's "work in background" to its end, where the
// agent and the monitor failed as one command did, and the session's
// words say so.
func workFailures(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "/follow-slack-thread "+followLinkOf(k), fixAgo(25*time.Minute))
	for i, e := range hostEvents(t, "background-work", k)[:50] {
		if i >= 30 { // the ends
			for was, is := range map[string]string{`"completed"`: `"failed"`, "The audit has two findings.": "The audit failed: it could not read the auth module.",
				"The deploy log ended with no error.": "The monitor failed: the deploy log is gone."} {
				e.Line = bytes.ReplaceAll(e.Line, []byte(was), []byte(is))
			}
		}
		tr.Apply(e, fixAgo(20*time.Minute).Add(time.Duration(i)*30*time.Second))
	}
	return tr
}

// workAgentFailed is the "agents" scenario where the second Agent call
// failed and started nothing: the first agent runs alone.
func workAgentFailed(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "/follow-slack-thread "+followLinkOf(k), fixAgo(25*time.Minute))
	for i, e := range hostEvents(t, "agents", k)[:15] {
		switch {
		case i == 10 || i == 11: // the second agent's start
			continue
		case i == 12: // its call's result
			e.Line = bytes.Replace(e.Line, []byte(`"is_error": false`), []byte(`"is_error": true`), 1)
		}
		e.N = tr.Seen + 1
		tr.Apply(e, fixAgo(20*time.Minute).Add(time.Duration(i)*30*time.Second))
	}
	return tr
}

// workTaskEnded is the "background" scenario with a task that is no
// command, agent or monitor started beside its command, then ended: the
// fake's end of the command and the turn that reports it, as the task's.
// The command runs on.
func workTaskEnded(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := workReplayed(t, "background", k, 11, 14*time.Minute)
	workAdd(t, tr, k, fixAgo(9*time.Minute), workTask{ID: "w9", Type: "local_workflow", Description: "Nightly search index rebuild"})
	for _, e := range hostEvents(t, "background", k)[13:16] {
		e.N = tr.Seen + 1
		e.Line = bytes.ReplaceAll(e.Line, []byte("b000003ea"), []byte("w9"))
		e.Line = bytes.ReplaceAll(e.Line, []byte("The dev server exited: code 0."), []byte("The search index is rebuilt."))
		tr.Apply(e, fixAgo(2*time.Minute))
	}
	return tr
}

// workEndThenTools is workOneLong with its command ended, then a turn
// the reader asked for that read files: an end with tool calls under it.
func workEndThenTools(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := workOneLong(t, k, 16, workLongCommand)
	steps := hostEvents(t, "steps", k)
	for _, e := range append([]claudesession.Event{{Key: sessionKey(k), Prompt: &claudesession.Prompt{Text: "Now look at the cache"}}}, append(steps[3:12:12], steps[31])...) {
		e.N = tr.Seen + 1
		tr.Apply(e, fixAgo(3*time.Minute))
	}
	return tr
}

// workNoTime is the "background" scenario where slk lost the host as the
// command started and got its start in the replay: the command runs, and
// slk did not see when it started.
func workNoTime(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := workReplayed(t, "background", k, 6, 14*time.Minute)
	tr.Rejoined(claudesession.HostSession{Key: sessionKey(k), Run: tr.Run, N: 11}, fixAgo(10*time.Minute))
	return workReplay(t, tr, "background", k, 6, 11, 14*time.Minute)
}

// workLong is the fake's "work in background" with its four tasks
// running, then five more of every kind as Claude Code names them: the
// set, then each start. The first of them started while slk had lost the
// host, so it has no start time; two are of types slk has no name for.
func workLong(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := workReplayed(t, "background-work", k, 30, 20*time.Minute)
	add := func(at time.Time, more workTask) {
		t.Helper()
		workAdd(t, tr, k, at, more)
	}
	n := tr.Seen
	tr.Rejoined(claudesession.HostSession{Key: sessionKey(k), Run: tr.Run, N: n + 2}, fixAgo(6*time.Minute))
	add(fixAgo(6*time.Minute), workTask{ID: "b9", Type: "local_bash", Description: "make watch"})
	add(fixAgo(5*time.Minute), workTask{ID: "a9", Type: "local_agent", Description: "Compare the three caching strategies in the design notes and say which one fits the kiosk's offline mode"})
	add(fixAgo(4*time.Minute), workTask{ID: "m9", Type: "monitor_mcp", Description: "Watch the staging queue for stuck jobs"})
	add(fixAgo(3*time.Minute), workTask{ID: "w9", Type: "local_workflow", Description: "Nightly search index rebuild"})
	add(fixAgo(2*time.Minute), workTask{ID: "x9", Type: "mcp_task", Description: "Export the March orders to the warehouse sheet"})
	return tr
}

// workTask is a task as Claude Code's lines name it.
type workTask struct {
	ID          string `json:"task_id"`
	Type        string `json:"task_type"`
	Description string `json:"description"`
	Background  bool   `json:"is_backgrounded,omitempty"`
	Kind        string `json:"type,omitempty"`
	Subtype     string `json:"subtype,omitempty"`
}

// workAdd has Claude Code start more in the background at at: the set of
// all that runs, then more's own start.
func workAdd(t *testing.T, tr *claudesession.Transcript, k pinned.Key, at time.Time, more workTask) {
	t.Helper()
	var set []workTask
	for _, w := range tr.Work.Running() {
		set = append(set, workTask{ID: w.ID, Type: "local_bash", Description: w.What})
	}
	set = append(set, more)
	more.Kind, more.Subtype, more.Background = "system", "task_started", true
	for _, v := range []any{map[string]any{"type": "system", "subtype": "background_tasks_changed", "tasks": set}, more} {
		line, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		tr.Apply(claudesession.Event{Key: sessionKey(k), N: tr.Seen + 1, Line: line}, at)
	}
}

// workAges is a session three days old whose background work started
// over that time: a command at its start, an agent five hours ago, a
// monitor within the hour and a task just now.
func workAges(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "/follow-slack-thread "+followLinkOf(k), fixAgo(3*24*time.Hour+10*time.Minute))
	workReplay(t, tr, "background", k, 0, 11, 3*24*time.Hour+5*time.Minute)
	workAdd(t, tr, k, fixAgo(5*time.Hour+20*time.Minute), workTask{ID: "a9", Type: "local_agent", Description: "Index the photo archive"})
	workAdd(t, tr, k, fixAgo(59*time.Minute), workTask{ID: "m9", Type: "monitor_mcp", Description: "Watch the staging queue for stuck jobs"})
	workAdd(t, tr, k, fixAgo(20*time.Second), workTask{ID: "w9", Type: "local_workflow", Description: "Nightly search index rebuild"})
	return tr
}

// workCounts is as much as slk tracks, every kind in two digits: no
// line of the panel holds its counts.
func workCounts(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := workReplayed(t, "background", k, 11, 14*time.Minute)
	for _, kind := range []struct {
		n          int
		id, typ, d string
	}{{21, "b", "local_bash", "make watch-%d"}, {14, "a", "local_agent", "Review module %d"}, {12, "m", "monitor_mcp", "Watch queue %d"}, {16, "w", "local_workflow", "Rebuild index %d"}} {
		for i := 1; i <= kind.n; i++ {
			workAdd(t, tr, k, fixAgo(9*time.Minute), workTask{ID: fmt.Sprintf("%s%d", kind.id, i), Type: kind.typ, Description: fmt.Sprintf(kind.d, i)})
		}
	}
	return tr
}

// sessionWorkStates is the session page fixtures' states of background
// work (tools/pagetest/session-work.mjs), each a transcript.
func sessionWorkStates(t *testing.T, k pinned.Key) map[string]*claudesession.Transcript {
	t.Helper()
	return map[string]*claudesession.Transcript{
		// One command whose name no line holds, running and then ended; one
		// slk did not see start.
		"work-onelong":      workOneLong(t, k, 11, workLongCommand),
		"work-onelongended": workOneLong(t, k, 16, workLongCommand),
		"work-onelongword":  workOneLong(t, k, 11, workLongWord),
		"work-endthentools": workEndThenTools(t, k),
		"work-notime":       workNoTime(t, k),
		// Two agents left in the background, their turn ended.
		"work-agents": workReplayed(t, "agents", k, 15, 20*time.Minute),
		// The same, where the second Agent call failed.
		"work-agentfailed": workAgentFailed(t, k),
		// Nine tasks of every kind; work of every age; as much as slk tracks.
		"work-long":   workLong(t, k),
		"work-ages":   workAges(t, k),
		"work-counts": workCounts(t, k),
		// One command left in the background, its turn ended; then it failed.
		"work-one":    workReplayed(t, "background", k, 11, 14*time.Minute),
		"work-failed": workReplayed(t, "background-failed", k, 16, 14*time.Minute),
		// The fake's "work in background": its turn still working with three
		// tasks started; its turn ended with four; the agent ended; all ended,
		// one failed and one stopped.
		"work-working": workReplayed(t, "background-work", k, 24, 20*time.Minute),
		"work-many":    workReplayed(t, "background-work", k, 30, 20*time.Minute),
		"work-some":    workReplayed(t, "background-work", k, 35, 20*time.Minute),
		"work-ended":   workReplayed(t, "background-work", k, 50, 20*time.Minute),
		// The same to its end, where the agent and the monitor failed too.
		"work-failures": workFailures(t, k),
		// A task of no other kind ended while a command runs.
		"work-taskended": workTaskEnded(t, k),
		// slk restarted while two agents ran, and the host ran on.
		"work-reconnected": workRestarted(t, k, 0),
		"work-unknown":     workRestarted(t, k, 40),
	}
}

// workWhat is what a task is as the panel draws it on the background
// line and on an end's: in the line's own face, whole in its title, each
// word in its own span.
func workWhat(what string) string {
	return `<span class="sp-task" title="` + html.EscapeString(what) + `">` + workWords(what) + `</span>`
}

func workWords(what string) string {
	var words []string
	for _, w := range strings.Split(what, " ") {
		words = append(words, `<span class="sp-w">`+html.EscapeString(w)+`</span>`)
	}
	return strings.Join(words, " ")
}

// The fixtures of background work are in the states they are named for:
// one task is on the line by its name, its kind before it when it is not
// a command; more are counted on one line, two kinds and how many
// others, with their rows under the line in its order; an end says how in words; the line never turns; and the
// session's text is escaped wherever it shows.
func TestSessionWorkFixtures_ShowTheirStates(t *testing.T) {
	all := sessionPageFixtures(t)
	const says = `<span class="sp-sumw">Running in the background: `
	const toolIcon = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 5 3 3-3 3M8.5 11.5h4"/></svg>`
	// Each kind of work has its own icon: an agent's is Claude's mark, a
	// monitor's a pulse, a task's a box, a command's the tool calls'.
	const claudeIcon = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4"/></svg>`
	const monitorIcon = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 8.5h2.6l1.7-4.3 3.2 7.6 1.6-3.3h3.3"/></svg>`
	const taskIcon = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><circle cx="8" cy="8" r="1.2"/></svg>`
	kindIcon := map[string]string{"Command": toolIcon, "Agent": claudeIcon, "Monitor": monitorIcon, "Task": taskIcon}
	const one = `<details class="sp-group sp-workfold" data-fold="work" data-one="true"><summary class="sp-sum sp-work">`
	const many = `<details class="sp-group sp-workfold" data-fold="work"><summary class="sp-sum sp-work">`
	// Every line that can open ends with the chevron.
	const chevron = `<svg class="i sp-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg>`
	// One task's line: its words, then its time and its name.
	oneLine := func(words, what, age string) string {
		if age != "" {
			age = ` <span class="sp-n">` + age + `</span>`
		}
		icon, name := toolIcon, workWhat(what)
		if words == "agent " {
			icon = claudeIcon
		}
		return icon + says + words + `</span><span class="sp-what">` + age + ` ` + name + `</span>` + chevron + `</summary></details>`
	}
	// More than one: the icon of the kind counted first, then two counts
	// and how many others, with every kind in the title; the line holds
	// its shorter forms (shorter) for the page to choose the first that
	// fits whole.
	counts := func(icon, short, whole string, shorter ...string) string {
		forms, err := json.Marshal(append([]string{short}, shorter...))
		if err != nil {
			t.Fatal(err)
		}
		return many + icon + `<span class="sp-sumw" title="Running in the background: ` + whole + `">Running in the background: <span class="sp-counts" data-forms="` +
			html.EscapeString(string(forms)) + `">` + short + `</span></span>` + chevron + `</summary><div class="sp-calls">`
	}
	row := func(kind, what, age string) string {
		if age != "" {
			age = ` <span class="sp-n">` + age + `</span>`
		}
		icon := kindIcon[kind]
		// A row is a tool call's line, with nothing under it; its fold's
		// key is of the work's ID, which keyless leaves out.
		return `<details class="sp-call" data-fold="b"><summary class="sp-sum">` + icon +
			`<span class="sp-verb">` + kind + `</span><span class="sp-what">` + age + ` <span class="sp-det" title="` + html.EscapeString(what) + `">` + workWords(what) + `</span></span>` + chevron + `</summary></details>`
	}
	keyless := func(session string) string {
		return regexp.MustCompile(`data-fold="b[0-9a-f]{8}"`).ReplaceAllString(session, `data-fold="b"`)
	}
	// The transcript's own call of a tool, as its line says it: an agent's
	// wears Claude's mark too.
	call := func(tool, what string) string {
		icon, verb := map[string]string{"Bash": toolIcon, "Agent": claudeIcon, "Monitor": monitorIcon}[tool], map[string]string{"Bash": "Ran", "Agent": "Ran an agent:", "Monitor": "Started a monitor:"}[tool]
		return icon + `<span class="sp-verb">` + verb + `</span> <span class="sp-det" title="` + html.EscapeString(what) + `">` + workWords(what) + `</span>`
	}
	const triangle = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/></svg>`
	hostile := `echo "<img src=x onerror=alert(1)>" && cat '</code></p><script>alert(1)</script>' && sleep 600`
	// An end that did not fail: its work's icon, the words, a colon, what it was.
	ended := func(text, what string) string {
		icon, name := kindIcon[map[string]string{"command": "Command", "agent": "Agent", "monitor": "Monitor", "task": "Task"}[strings.Fields(text)[1]]], workWhat(what)
		return icon + `<span class="sp-endw">` + text + `:</span> ` + name + chevron + `</summary></details>`
	}
	// An end that failed: the same marks, then the failure's triangle at
	// the start of its words.
	const failedEnd = `data-failed="true"><summary class="sp-sum">`
	const failedWords = toolIcon + `<span class="sp-endw sp-failed"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/>`
	failed := func(what string) string {
		return `</svg>Background command failed:</span> ` + workWhat(what) + chevron + `</summary></details>`
	}
	for name, want := range map[string][]string{
		"work-one":          {`data-state="following"`, one, oneLine("", "npm run dev", "started 11 min ago")},
		"work-onelong":      {one, oneLine("", workLongCommand, "started 11 min ago")},
		"work-onelongword":  {one, oneLine("", workLongWord, "started 11 min ago")},
		"work-onelongended": {`data-state="following"`, `<details class="sp-group sp-workend" data-fold="w`, ended("Background command finished", workLongCommand), "The dev server exited: code 0."},
		"work-notime":       {`data-state="following"`, one, oneLine("", "npm run dev", "")},
		"work-failed":       {`data-state="following"`, failedEnd, failedWords, failed("make deploy ENV=staging"), "The deploy failed: exit code 2."},
		"work-working":      {`data-state="session-working"`, `class="sp-working"`, counts(toolIcon, "2 commands and 1 monitor", "2 commands, 1 monitor", "2 commands and 1 other", "3")},
		"work-many": {`data-state="following"`, counts(toolIcon, "2 commands, 1 agent and 1 other", "2 commands, 1 agent, 1 monitor", "2 commands and 2 others", "4"), `<span class="sp-sumw" title="Ran 2 commands, started 1 monitor, started 1 agent"><span class="sp-counts" data-forms="[&#34;Ran 2 commands, started 1 agent and performed 1 other action&#34;,&#34;Ran 2 commands and performed 2 other actions&#34;,&#34;Performed 4 actions&#34;]">Ran 2 commands, started 1 agent and performed 1 other action</span></span>`,
			call("Bash", "npm run dev"), call("Agent", `Audit the <b>auth</b> module & its "tokens"`), call("Monitor", "tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR"),
			row("Command", "npm run dev", "started 13 min ago") + row("Command", hostile, "started 11 min ago") +
				row("Agent", `Audit the <b>auth</b> module & its "tokens"`, "started 7 min ago") + row("Monitor", "tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR", "started 9 min ago")},
		"work-agents": {counts(claudeIcon, "2 agents", "2 agents", "2"), `>Started 2 agents</span>`, call("Agent", "Review the cache code") + chevron + `</summary>`, call("Agent", "Write the cache tests") + chevron + `</summary>`,
			row("Agent", "Review the cache code", "started 17 min ago") + row("Agent", "Write the cache tests", "started 15 min ago")},
		"work-agentfailed": {`>Started 2 agents</span></span><span class="sp-failed">`, call("Agent", "Review the cache code") + chevron + `</summary>`,
			call("Agent", "Write the cache tests") + ` <span class="sp-failed">` + triangle + `failed</span>` + chevron + `</summary>`, one, oneLine("agent ", "Review the cache code", "started 17 min ago")},
		"work-long": {counts(toolIcon, "3 commands, 2 agents and 4 others", "3 commands, 2 agents, 2 monitors, 2 tasks", "3 commands and 6 others", "9"), row("Command", "make watch", ""),
			row("Agent", "Compare the three caching strategies in the design notes and say which one fits the kiosk's offline mode", "started 5 min ago"),
			row("Monitor", "Watch the staging queue for stuck jobs", "started 4 min ago"),
			row("Task", "Nightly search index rebuild", "started 3 min ago") + row("Task", "Export the March orders to the warehouse sheet", "started 2 min ago") + `</div></details>`},
		"work-ages": {counts(toolIcon, "1 command, 1 agent and 2 others", "1 command, 1 agent, 1 monitor, 1 task", "1 command and 3 others", "4"),
			row("Command", "npm run dev", "started 3 d ago") + row("Agent", "Index the photo archive", "started 5 h ago") +
				row("Monitor", "Watch the staging queue for stuck jobs", "started 59 min ago") + row("Task", "Nightly search index rebuild", "started a moment ago")},
		"work-counts": {counts(toolIcon, "22 commands, 14 agents and 28 others", "22 commands, 14 agents, 12 monitors, 16 tasks", "22 commands and 42 others", "64")},
		"work-some":   {counts(toolIcon, "2 commands and 1 monitor", "2 commands, 1 monitor", "2 commands and 1 other", "3"), ended("Background agent finished", `Audit the <b>auth</b> module & its "tokens"`), "The audit has two findings."},
		"work-ended": {`data-state="following"`, failedEnd, failed(hostile), ended("Background monitor finished", "tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR"),
			ended("Background command stopped", "npm run dev"), "I stopped the dev server."},
		"work-failures": {`data-state="following"`, failedWords, claudeIcon + `<span class="sp-endw sp-failed">`, `</svg>Background agent failed:</span> ` + workWhat(`Audit the <b>auth</b> module & its "tokens"`), failed(hostile),
			`</svg>Background monitor failed:</span> ` + workWhat("tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR"), "The monitor failed: the deploy log is gone.",
			ended("Background command stopped", "npm run dev")},
		"work-taskended":    {`data-state="following"`, ended("Background task finished", "Nightly search index rebuild"), "The search index is rebuilt.", one, oneLine("", "npm run dev", "started 11 min ago")},
		"work-endthentools": {`data-state="following"`, ended("Background command finished", workLongCommand), "Now look at the cache", `>Read 3 files and searched 1 time</span>`},
		"work-reconnected": {`data-state="following"`, ended("Background agent finished", "Review the cache code"),
			one, oneLine("agent ", "Write the cache tests", "started 15 min ago")},
		"work-unknown": {`data-state="following"`, "40 lines while slk was away are not shown.", `<p class="sp-work" data-known="false"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/>`, says + `not known, slk missed lines</span></p>`},
	} {
		for _, w := range want {
			if !strings.Contains(keyless(all[name].session), w) {
				t.Errorf("%s: no %s", name, w)
			}
		}
	}
	for name, not := range map[string][]string{
		"work-ended":        {`sp-work"`, "sp-workfold"},
		"work-failed":       {`sp-work"`, "sp-workfold"},
		"work-onelongended": {`sp-work"`, "sp-workfold"},
		"work-endthentools": {`sp-work"`, "sp-workfold"},
		"work-failures":     {`sp-work"`, "sp-workfold", "finished"},
		"work-unknown":      {"sp-workfold"},
		"following":         {"sp-work"},
		"work-many":         {"<img", "<script", "<b>auth"},
	} {
		for _, w := range not {
			if strings.Contains(all[name].session, w) {
				t.Errorf("%s: has %s", name, w)
			}
		}
	}
	// Only the Working line turns.
	for name, f := range all {
		if !strings.HasPrefix(name, "work-") {
			continue
		}
		for _, part := range strings.Split(f.session, `sp-work"`)[1:] {
			if end := strings.Index(part, "</summary>"); end >= 0 && strings.Contains(part[:end], "spin") {
				t.Errorf("%s: the background line turns", name)
			}
		}
	}
}

// A session that stopped runs nothing: a copy slk restored keeps the
// work it had and shows none of it, until the host says it still runs.
func TestSessionWorkOf_AStoppedSessionShowsNone(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}
	was := workReplayed(t, "agents", k, 15, 20*time.Minute)
	if v := sessionPanelOf(base, was, fixNow); len(v.Work) != 2 || v.Work[0].ID == "" || v.Work[0] != (gui.SessionWork{ID: v.Work[0].ID, Kind: "agent", What: "Review the cache code", Started: "started 17 min ago"}) {
		t.Fatalf("running: %+v", v.Work)
	}
	tr := claudesession.Restored(sessionKey(k), claudesession.Record{State: was.State, ItemsRun: was.Run, ItemsN: was.Seen}, was.Items, fixNow)
	tr.Work = was.Work
	if v := sessionPanelOf(base, tr, fixNow); len(v.Work) != 0 || v.WorkUnknown {
		t.Errorf("restored, stopped: %+v", v.Work)
	}
	tr.Adopted(claudesession.HostSession{Key: sessionKey(k), Run: was.Run, N: 15}, fixNow)
	if v := sessionPanelOf(base, tr, fixNow); len(v.Work) != 2 {
		t.Errorf("taken up: %+v", v.Work)
	}
	all := workReplayed(t, "agents", k, 31, 20*time.Minute) // to its exit
	if v := sessionPanelOf(base, all, fixNow); len(v.Work) != 0 || v.Stopped == nil {
		t.Errorf("exited: %+v", v.Work)
	}
}

// slk quit while two agents ran in the background and the host ran on.
// After the restart the stopped copy shows no work; the welcome takes
// the session up with the work slk kept, and the events slk missed end
// the first agent.
func TestRestart_TheBackgroundWorkComesBackAndTheReplayEndsWhatEnded(t *testing.T) {
	store := newFakeRecords()
	app, _, k, pageURL, _ := recordApp(t, store)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	events := counted(t, "agents", k, "r1")
	play(t, app, events[:15]) // its turn ended with both agents running: kept at n 15
	if v := panelOf(app, k); len(v.Work) != 2 {
		t.Fatalf("before the restart: %+v", v.Work)
	}

	again, _, _, _, _ := recordApp(t, store)
	if v := panelOf(again, k); len(v.Work) != 0 || v.Running {
		t.Fatalf("restored, before the welcome: running %v work %+v", v.Running, v.Work)
	}
	welcome(again, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: store.recs[k].SessionID, N: 24})
	v := panelOf(again, k)
	if len(v.Work) != 2 || v.Work[0].What != "Review the cache code" || v.Work[0].Started == "" || v.WorkUnknown {
		t.Fatalf("after the welcome: %+v", v.Work)
	}
	play(t, again, events[15:24])
	v = panelOf(again, k)
	if len(v.Work) != 1 || v.Work[0].What != "Write the cache tests" {
		t.Errorf("after the replay: %+v", v.Work)
	}
	ended := 0
	for _, it := range v.Items {
		if it.Kind == gui.SessionItemWork && it.Text == "Background agent finished" && it.Detail == "Review the cache code" {
			ended++
		}
	}
	if ended != 1 {
		t.Errorf("%d end lines for the first agent", ended)
	}
}

// slk lost the host and found it again, and the host no longer had some
// of the lines since: the panel says it does not know what runs in the
// background, until Claude Code names the whole set again.
func TestHostBack_WithLinesLostTheBackgroundWorkIsNotKnown(t *testing.T) {
	app, _, k, now := followStarted(t)
	events := counted(t, "agents", k, "r1")
	play(t, app, events[:15])
	app.Update(ClaudeHostLostMsg{})
	*now = now.Add(5 * time.Second)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", N: 5000, Lost: 40})
	v := panelOf(app, k)
	if !v.WorkUnknown || len(v.Work) != 0 || !v.Running {
		t.Fatalf("after the welcome: unknown %v work %+v", v.WorkUnknown, v.Work)
	}
	if last := v.Items[len(v.Items)-1]; last.Text != "40 lines while slk was away are not shown." {
		t.Errorf("last line %+v", last)
	}
	set := events[19] // the set after the first agent's end: one agent
	set.N = 5001
	play(t, app, []claudesession.Event{set})
	if v := panelOf(app, k); v.WorkUnknown || len(v.Work) != 1 || v.Work[0].What != "Write the cache tests" || v.Work[0].Started != "" {
		t.Errorf("after the next set: unknown %v work %+v", v.WorkUnknown, v.Work)
	}
}
