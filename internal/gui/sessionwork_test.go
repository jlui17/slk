package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

func workPanel(work ...SessionWork) SessionPanel {
	return SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.2", Running: true, Word: pinned.Word{Text: "Following"}, Work: work}
}

// The line has the transcript's two shapes. One that opens nothing is a
// tool call's line: the tool icon, then the words. One that opens is a
// tool fold's: the chevron, then the words, and no icon. One task is on
// the line by its name, its kind before the name when it is not a
// command, and carries both marks for the page to show the one that
// fits; its time stands before its name in the markup. More are counted
// by kind in one order, whatever order they started in, and their rows
// follow that order, the oldest first in each kind. Nothing running, and
// a stopped session, draw no line.
func TestSessionWorkHTML_OneTaskByNameMoreCountedByKind(t *testing.T) {
	if got := sessionWorkHTML(workPanel()); got != "" {
		t.Errorf("nothing running: %q", got)
	}
	chev := pinnedIcon("chevron", "sp-chev")
	const head = `<details class="sp-group sp-workfold" data-fold="work" data-one="true"><summary class="sp-sum sp-work">`
	for kind, words := range map[string]string{"command": "", "agent": "agent ", "monitor": "monitor ", "task": "task ", "unheard of": "task "} {
		one := sessionWorkHTML(workPanel(SessionWork{Kind: kind, What: "Review  the cache", Started: "started 3 min ago"}))
		// A command is in the code face, under the tool calls' icon; an
		// agent's task is words, under Claude's mark.
		icon, open, end := sessionIcon("tool", ""), `<code>`, `</code>`
		if kind == "agent" {
			icon, open, end = pinnedIcon("claude", ""), `<span class="sp-task">`, `</span>`
		}
		if want := head + chev + icon + `<span class="sp-sumw">Running in the background: ` + words + `</span><span class="sp-what"> <span class="sp-n">started 3 min ago</span>` +
			` ` + open + `<span class="sp-w">Review</span>  <span class="sp-w">the</span> <span class="sp-w">cache</span>` + end + `</span></summary></details>`; one != want {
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
	// Each count is held together by a no-break space.
	if !strings.Contains(got, `<details class="sp-group sp-workfold" data-fold="work"><summary class="sp-sum sp-work">`+chev+"<span class=\"sp-sumw\">Running in the background: 2\u00a0commands, 1\u00a0agent, 1\u00a0monitor, 2\u00a0tasks</span></summary>") {
		t.Errorf("many: %s", got)
	}
	var rows []string
	for _, r := range strings.Split(got, `<p class="sp-tool">`)[1:] {
		rows = append(rows, strings.NewReplacer("<b>", "", "</b>", "", "<code>", "", "</code>", "", `<span class="sp-task">`, "", `<span class="sp-w">`, "", "</span>", "").Replace(r[strings.Index(r, "<b>"):strings.Index(r, "</p>")]))
	}
	if strings.Join(rows, ", ") != "Command c, Command d, Agent b, Monitor e, Task a, Task f" {
		t.Errorf("rows: %q", rows)
	}
	// The agent's row wears Claude's mark, every other the tool calls' icon.
	if n := strings.Count(got, `<p class="sp-tool">`+sessionIcon("tool", "")+`<b>`); n != 5 || !strings.Contains(got, `<p class="sp-tool">`+pinnedIcon("claude", "")+`<b>Agent</b>`) {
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

// What ended is set as the background line sets it: an agent's task as
// words, in the line's own face, under Claude's mark, and any other work
// in the code face, under the tool calls' icon.
func TestSessionWorkEndHTML_AnAgentsTaskIsWords(t *testing.T) {
	words := `<span class="sp-w">Review</span> <span class="sp-w">the</span> <span class="sp-w">cache</span>`
	for kind, want := range map[string]string{
		"agent":   pinnedIcon("claude", "") + `<span class="sp-endw">Background agent finished:</span> <span class="sp-task">` + words + `</span></summary></details>`,
		"command": sessionIcon("tool", "") + `<span class="sp-endw">Background command finished:</span> <code>` + words + `</code></summary></details>`,
		"monitor": sessionIcon("tool", "") + `<span class="sp-endw">Background monitor finished:</span> <code>` + words + `</code></summary></details>`,
	} {
		got := sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background " + kind + " finished", Detail: "Review the cache", WorkKind: kind}, 1)
		if !strings.HasSuffix(got, want) {
			t.Errorf("%s:\n%s\nwant it to end\n%s", kind, got, want)
		}
	}
}

// An end is a line in the same two shapes: the chevron for the page to
// show when the name is cut, then the tool icon, then the words, a colon
// and the name, each word its own span; with no name the words stand
// alone. One that failed has the failure's triangle at the start of its
// words, and the same two marks before them as any end. Its fold is
// keyed by its place in the transcript.
func TestSessionWorkEndHTML_HasTheLinesShapes(t *testing.T) {
	chev := pinnedIcon("chevron", "sp-chev")
	got := sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background monitor finished", Detail: "tail -f x"}, 7)
	if want := `<details class="sp-group sp-workend" data-fold="w7"><summary class="sp-sum">` + chev + sessionIcon("tool", "") +
		`<span class="sp-endw">Background monitor finished:</span> <code><span class="sp-w">tail</span> <span class="sp-w">-f</span> <span class="sp-w">x</span></code></summary></details>`; got != want {
		t.Errorf("finished:\n%s\nwant\n%s", got, want)
	}
	got = sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background command failed", Detail: "make", Failed: true}, 9)
	if want := `<details class="sp-group sp-workend" data-fold="w9" data-failed="true"><summary class="sp-sum">` + chev + sessionIcon("tool", "") +
		`<span class="sp-endw sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `Background command failed:</span> <code><span class="sp-w">make</span></code></summary></details>`; got != want {
		t.Errorf("failed:\n%s\nwant\n%s", got, want)
	}
	if got := sessionWorkEndHTML(SessionItem{Kind: SessionItemWork, Text: "Background command stopped"}, 2); !strings.HasSuffix(got, `<span class="sp-endw">Background command stopped</span></summary></details>`) {
		t.Errorf("no name: %s", got)
	}
	panel := workPanel()
	panel.Items = []SessionItem{{Kind: SessionItemText, Text: "a"}, {Kind: SessionItemWork, Text: "Background agent stopped", Detail: "b"}}
	if got := sessionItemsHTML(panel); !strings.Contains(got, `<details class="sp-group sp-workend" data-fold="w1">`) {
		t.Errorf("in the transcript: %s", got)
	}
}

// A run of tool calls names a Monitor call as it names a command and an
// agent, where it was one more "other tool".
func TestSessionToolSummary_NamesAMonitor(t *testing.T) {
	run := []SessionItem{{Kind: SessionItemTool, Tool: "Bash"}, {Kind: SessionItemTool, Tool: "Agent"}, {Kind: SessionItemTool, Tool: "Monitor"}, {Kind: SessionItemTool, Tool: "Monitor"}, {Kind: SessionItemTool, Tool: "mcp x"}}
	if got := sessionToolSummary(run); got != "Ran 1 command, started 1 agent, started 2 monitors, used 1 other tool" {
		t.Errorf("%q", got)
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
