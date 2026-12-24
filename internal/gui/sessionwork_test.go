package gui

import (
	"regexp"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

func workPanel(work ...SessionWork) SessionPanel {
	return SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.2", Running: true, Word: pinned.Word{Text: "Following"}, Work: work}
}

// The line has the transcript's shape: its work's icon, then the words,
// and the chevron at its end, which the page shows on a line that
// opens. One task is on the line by its name, its kind before the name
// when it is not a command; its time stands before its name in the
// markup. Its name is in the line's own face whatever its kind, and
// whole in its title. More are counted on the one line: two kinds, in
// one order whatever order they started in, and how many others, with
// every kind in the title; the line wears the icon of the kind it
// counts first, and their rows follow that order, the oldest first in
// each kind. Nothing running, and a stopped session, draw no line.
func TestSessionWorkHTML_OneTaskByNameMoreCountedByKind(t *testing.T) {
	if got := sessionWorkHTML(workPanel()); got != "" {
		t.Errorf("nothing running: %q", got)
	}
	chev := pinnedIcon("chevron", "sp-chev")
	const head = `<details class="sp-group sp-workfold" data-fold="work" data-one="true"><summary class="sp-sum sp-work">`
	for kind, words := range map[string]string{"command": "", "agent": "agent ", "monitor": "monitor ", "task": "task ", "unheard of": "task "} {
		one := sessionWorkHTML(workPanel(SessionWork{Kind: kind, What: "Review  the cache", Started: "started 3 min ago"}))
		// Each kind has its own icon: a command the tool calls', an
		// agent's task Claude's mark, a monitor a pulse, any other a box.
		icon := map[string]string{"command": sessionIcon("tool", ""), "agent": pinnedIcon("claude", ""), "monitor": sessionIcon("monitor", "")}[kind]
		if icon == "" {
			icon = sessionIcon("task", "")
		}
		if want := head + icon + `<span class="sp-sumw">Running in the background: ` + words + `</span><span class="sp-what"> <span class="sp-n">started 3 min ago</span>` +
			` <span class="sp-task" title="Review  the cache"><span class="sp-w">Review</span>  <span class="sp-w">the</span> <span class="sp-w">cache</span></span></span>` + chev + `</summary></details>`; one != want {
			t.Errorf("one %s:\n%s\nwant\n%s", kind, one, want)
		}
		if strings.Contains(one, "spin") {
			t.Errorf("the line turns: %s", one)
		}
	}
	if away := sessionWorkHTML(workPanel(SessionWork{Kind: "command", What: "make watch"})); strings.Contains(away, "sp-n") {
		t.Errorf("a task slk did not see start has an age: %s", away)
	}
	many := workPanel(SessionWork{Kind: "task", What: "a"}, SessionWork{Kind: "agent", What: "b"}, SessionWork{Kind: "command", What: "c"}, SessionWork{Kind: "command", What: "d"}, SessionWork{Kind: "monitor", What: "e"}, SessionWork{Kind: "unheard of", What: "f"})
	got := sessionWorkHTML(many)
	if !strings.Contains(got, `<details class="sp-group sp-workfold" data-fold="work"><summary class="sp-sum sp-work">`+sessionIcon("tool", "")+
		`<span class="sp-sumw" title="Running in the background: 2 commands, 1 agent, 1 monitor, 2 tasks">Running in the background: `+
		`<span class="sp-counts" data-forms="[&#34;2 commands, 1 agent and 3 others&#34;,&#34;2 commands and 4 others&#34;,&#34;6 tasks&#34;]">2 commands, 1 agent and 3 others</span></span>`+chev+`</summary>`) {
		t.Errorf("many: %s", got)
	}
	// The forms the page chooses from, the longest first: two kinds and
	// the others, one kind and the others, how many tasks. Work of one
	// kind has its count by that kind alone: its noun is the kind's. No
	// form is there twice, and none is a bare number.
	for work, want := range map[string]string{"agent,agent": "2 agents", "monitor,command": "1 command and 1 monitor|1 command and 1 other|2 tasks",
		"task,agent,monitor": "1 agent, 1 monitor and 1 other|1 agent and 2 others|3 tasks"} {
		var ws []SessionWork
		for _, kind := range strings.Split(work, ",") {
			ws = append(ws, SessionWork{Kind: kind, What: "x"})
		}
		if forms, _ := sessionWorkCount(ws); strings.Join(forms, "|") != want {
			t.Errorf("%s: the line's forms are %q, want %q", work, forms, want)
		}
	}
	var rows []string
	for _, r := range strings.Split(got, `<span class="sp-verb">`)[1:] {
		kind, rest, _ := strings.Cut(r, `</span>`)
		_, what, _ := strings.Cut(rest, `<span class="sp-w">`)
		what, _, _ = strings.Cut(what, `</span>`)
		rows = append(rows, kind+" "+what)
	}
	if strings.Join(rows, ", ") != "Command c, Command d, Agent b, Monitor e, Task a, Task f" {
		t.Errorf("rows: %q", rows)
	}
	// A row wears its kind's icon: two commands, a monitor, two tasks, and the agent Claude's mark.
	icons := func(shape string) int {
		return strings.Count(got, `<summary class="sp-sum">`+sessionIcon(shape, "")+`<span class="sp-verb">`)
	}
	if n := icons("tool"); n != 2 || icons("monitor") != 1 || icons("task") != 2 || !strings.Contains(got, `<summary class="sp-sum">`+pinnedIcon("claude", "")+`<span class="sp-verb">Agent</span>`) {
		t.Errorf("the rows' icons (%d with the tool calls' icon): %s", n, got)
	}
	many.Running = false
	if got := sessionWorkHTML(many); got != "" {
		t.Errorf("stopped: %q", got)
	}
	unknown := workPanel()
	unknown.WorkUnknown = true
	if got := sessionWorkHTML(unknown); got != `<p class="sp-work" data-known="false">`+sessionWorkUnknownIcon+`<span class="sp-sumw">Running in the background: not known, slk missed lines</span></p>` {
		t.Errorf("not known: %q", got)
	}
}

// What ended is set as the background line sets it, in the line's own
// face whatever its kind, under its kind's icon.
func TestSessionWorkEndHTML_ANameIsInTheLinesFace(t *testing.T) {
	words := `<span class="sp-task" title="Review the cache"><span class="sp-w">Review</span> <span class="sp-w">the</span> <span class="sp-w">cache</span></span>` + pinnedIcon("chevron", "sp-chev") + `</summary></details>`
	for kind, want := range map[string]string{
		"agent":   pinnedIcon("claude", "") + `<span class="sp-endw">Background agent finished:</span> ` + words,
		"command": sessionIcon("tool", "") + `<span class="sp-endw">Background command finished:</span> ` + words,
		"monitor": sessionIcon("monitor", "") + `<span class="sp-endw">Background monitor finished:</span> ` + words,
		"task":    sessionIcon("task", "") + `<span class="sp-endw">Background task finished:</span> ` + words,
	} {
		got := sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background " + kind + " finished", Detail: "Review the cache", WorkKind: kind}, 1)
		if !strings.HasSuffix(got, want) {
			t.Errorf("%s:\n%s\nwant it to end\n%s", kind, got, want)
		}
	}
}

// An end is a line in the same shape: its work's icon, then the words,
// a colon and the name, each word its own span, and at its end the
// chevron for the page to show when the name is cut; with no name the
// words stand alone. One that failed has the failure's triangle at the
// start of its words, and the same icon before them as any end. Its fold is
// keyed by its place in the transcript.
func TestSessionWorkEndHTML_HasTheLinesShapes(t *testing.T) {
	chev := pinnedIcon("chevron", "sp-chev")
	got := sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background monitor finished", Detail: "tail -f x", WorkKind: "monitor"}, 7)
	if want := `<details class="sp-group sp-workend" data-fold="w7"><summary class="sp-sum">` + sessionIcon("monitor", "") +
		`<span class="sp-endw">Background monitor finished:</span> <span class="sp-task" title="tail -f x"><span class="sp-w">tail</span> <span class="sp-w">-f</span> <span class="sp-w">x</span></span>` + chev + `</summary></details>`; got != want {
		t.Errorf("finished:\n%s\nwant\n%s", got, want)
	}
	got = sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background command failed", Detail: "make", Failed: true, WorkKind: "command"}, 9)
	if want := `<details class="sp-group sp-workend" data-fold="w9" data-failed="true"><summary class="sp-sum">` + sessionIcon("tool", "") +
		`<span class="sp-endw sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `Background command failed:</span> <span class="sp-task" title="make"><span class="sp-w">make</span></span>` + chev + `</summary></details>`; got != want {
		t.Errorf("failed:\n%s\nwant\n%s", got, want)
	}
	if got := sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background command stopped"}, 2); !strings.HasSuffix(got, `<span class="sp-endw">Background command stopped</span>`+chev+`</summary></details>`) {
		t.Errorf("no name: %s", got)
	}
	panel := workPanel()
	panel.Items = []SessionItem{{Kind: SessionItemText, Text: "a"}, {Kind: SessionItemWork, Text: "Background agent stopped", Detail: "b"}}
	if got, _ := sessionItemsHTML(panel); !strings.Contains(got, `<details class="sp-group sp-workend" data-fold="w1">`) {
		t.Errorf("in the transcript: %s", got)
	}
}

// A run of tool calls names a Monitor call in its title as it names a
// command and an agent, where it was one more "other tool"; the row
// says the command and the agent, which rank before it.
func TestSessionToolSummary_NamesAMonitor(t *testing.T) {
	run := []SessionItem{{Kind: SessionItemTool, Tool: "Bash"}, {Kind: SessionItemTool, Tool: "Agent"}, {Kind: SessionItemTool, Tool: "Monitor"}, {Kind: SessionItemTool, Tool: "Monitor"}, {Kind: SessionItemTool, Tool: "mcp x"}}
	if forms, whole, icon := sessionToolSummary(run); whole != "Ran 1 command, started 1 agent, started 2 monitors, used 1 other tool" || forms[0] != "Ran 1 command, started 1 agent and performed 3 other actions" || icon != "tool" {
		t.Errorf("%q, %q, %q", forms, whole, icon)
	}
}

// What a task is, and an end's words, are the session's text: marks in
// them are escaped on the line, in a row and in an end.
func TestSessionWork_TheSessionsTextIsEscaped(t *testing.T) {
	hostile := `"><img src=x onerror=alert(1)></code><script>alert(1)</script>`
	for name, got := range map[string]string{
		"one":  sessionWorkHTML(workPanel(SessionWork{Kind: "command", What: hostile, Started: hostile})),
		"many": sessionWorkHTML(workPanel(SessionWork{Kind: hostile, What: hostile, Started: hostile}, SessionWork{Kind: "agent", What: hostile})),
		"end":  sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background command finished " + hostile, Detail: hostile}, 3),
		"fail": sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: hostile, Detail: hostile, Failed: true}, 4),
	} {
		text := strings.NewReplacer(`<span class="sp-w">`, "", `</span>`, "").Replace(got)
		if strings.Contains(got, "<img") || strings.Contains(got, "<script") || !strings.Contains(text, "&lt;img src=x onerror=alert(1)&gt;") {
			t.Errorf("%s: %s", name, got)
		}
	}
}

// A row of the list is a tool call's line: the work's icon, its kind,
// its name on the one line, word by word, with its title, when it
// started, and the chevron at its end for the page to show when the
// name is cut. It holds nothing under its line: open, the line wraps to
// the name whole. Its fold's key is of the work's ID: two rows of one name
// have two keys, and a row keeps its key when the work before it ends.
func TestSessionWorkHTML_ARowIsAToolCallsLine(t *testing.T) {
	a := SessionWork{ID: "task-a", Kind: "command", What: "npm run dev", Started: "started 3 min ago"}
	b := SessionWork{ID: "task-b", Kind: "command", What: "npm run dev"}
	got := sessionWorkHTML(workPanel(a, b))
	row := `<details class="sp-call" data-fold="b` + "KEY" + `"><summary class="sp-sum">` + sessionIcon("tool", "") +
		`<span class="sp-verb">Command</span><span class="sp-what">AGE <span class="sp-det" title="npm run dev"><span class="sp-w">npm</span> <span class="sp-w">run</span> <span class="sp-w">dev</span></span></span>` + pinnedIcon("chevron", "sp-chev") + `</summary></details>`
	keys := regexp.MustCompile(`data-fold="b([0-9a-f]{8})"`).FindAllStringSubmatch(got, -1)
	if len(keys) != 2 || keys[0][1] == keys[1][1] {
		t.Fatalf("the rows' keys: %v in %s", keys, got)
	}
	want := strings.NewReplacer("KEY", keys[0][1], "AGE", ` <span class="sp-n">started 3 min ago</span>`).Replace(row) + strings.NewReplacer("KEY", keys[1][1], "AGE", "").Replace(row)
	if !strings.HasSuffix(got, `<div class="sp-calls">`+want+`</div></details>`) {
		t.Errorf("rows:\n%s\nwant them\n%s", got, want)
	}
	// The first work ended and another started: the second keeps its key.
	later := sessionWorkHTML(workPanel(b, SessionWork{ID: "task-c", Kind: "command", What: "make"}))
	if !strings.Contains(later, `data-fold="b`+keys[1][1]+`"><summary class="sp-sum">`) || strings.Contains(later, keys[0][1]) {
		t.Errorf("after the first ended: %s", later)
	}
	if strings.Contains(got, "<code") || strings.Contains(got, "<b>") {
		t.Errorf("a row has a bold name or the code face: %s", got)
	}
	if strings.Contains(got, "sp-callbody") || strings.Contains(got, "sp-whole") {
		t.Errorf("a row says its name again under its line: %s", got)
	}
}

// While a turn runs with work in the background, the line of what runs
// now is the transcript's last, under the background line: the turn's
// end takes the last line away, and the background line stays where it
// stood.
func TestSessionWorkHTML_TheLineOfWhatRunsNowIsUnderIt(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Work = []SessionWork{{Kind: "command", What: "make watch"}}
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "a"}, {Kind: SessionItemText, Text: "On it."}, tool("Bash", "go test")}
	got := turnTalk(v)
	if !strings.Contains(got, `<div class="sp-text"><p>On it.</p></div><details class="sp-group sp-workfold" data-fold="work" data-one="true">`) ||
		!strings.Contains(got, sessionChevron+`</summary></details><p class="sp-working">`) || !strings.HasSuffix(got, `<span class="sp-det" title="go test">go test</span></p></div>`) {
		t.Errorf("the line of what runs now is not the last, under the background line:\n%s", got)
	}
	// With no call running it says that it thinks, in the same place.
	v.Items = v.Items[:2]
	if got := turnTalk(v); !strings.Contains(got, sessionChevron+`</summary></details><p class="sp-working">`) || !strings.HasSuffix(got, `<span class="sp-verb">Thinking</span></p></div>`) {
		t.Errorf("the line that says it thinks is not the last, under the background line:\n%s", got)
	}
}
