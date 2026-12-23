package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

func tool(name, detail string) SessionItem {
	return SessionItem{Kind: SessionItemTool, Tool: name, Detail: detail}
}

// A run of tool calls folds under one row that counts every call by
// kind, files once each, and the tools it has no words for as other.
func TestSessionGroups_SummaryCountsEveryCall(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		{Kind: SessionItemText, Text: "Looking."},
		tool("Read", "/a.go"), tool("Read", "/b.go"), tool("Read", "/a.go"), tool("Bash", "go test"), tool("Bash", "go vet"),
		tool("Grep", "func Hit"), tool("Edit", "/a.go"), tool("kiosk lookup", "owners"), tool("TodoWrite", ""), tool("WebFetch", "https://e.com"),
		{Kind: SessionItemText, Text: "Done."},
	}
	got := renderSessionPanel(v)
	if want := `<details class="sp-group" data-fold="g1"><summary class="sp-sum">`; !strings.Contains(got, want) {
		t.Fatalf("no group keyed g1:\n%s", got)
	}
	if want := `<span class="sp-sumw">Read 2 files, edited 1 file, ran 2 commands, searched 1 time, fetched 1 page, updated the to-do list, used 1 other tool</span>`; !strings.Contains(got, want) {
		t.Errorf("the summary is not\n%s\n%s", want, got)
	}
	calls := between(got, `<div class="sp-calls">`, `</div></details>`)
	if strings.Count(calls, `<p class="sp-tool">`) != 10 {
		t.Errorf("the open group does not hold the 10 calls' lines:\n%s", calls)
	}
}

// A call that starts an agent wears Claude's mark, as the agent's work
// in the background does; every other call wears the tool calls' icon.
// Its fold's header has the chevron alone, as every fold of calls has.
func TestSessionGroups_AnAgentsCallWearsClaudesMark(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		tool("Agent", "Review the cache"), tool("Task", "Write the tests"), tool("Bash", "go test"), tool("Monitor", "tail -f log"),
		{Kind: SessionItemTool, Tool: "Agent", Detail: "Audit the auth", Failed: true},
	}
	got := renderSessionPanel(v)
	claude, prompt, line := pinnedIcon("claude", ""), sessionIcon("tool", ""), `<p class="sp-tool">`
	for _, want := range []string{
		`<summary class="sp-sum">` + pinnedIcon("chevron", "sp-chev") + `<span class="sp-sumw">Ran 1 command, started 3 agents, started 1 monitor</span>`,
		line + claude + `<b>Agent</b> <code>Review the cache</code></p>`,
		line + claude + `<b>Task</b> <code>Write the tests</code></p>`,
		line + prompt + `<b>Bash</b> <code>go test</code></p>`,
		line + prompt + `<b>Monitor</b> <code>tail -f log</code></p>`,
		line + claude + `<b>Agent</b> <code>Audit the auth</code><span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `failed</span></p>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s:\n%s", want, got)
		}
	}
}

// One call is its line, not a fold; an answer and an error break a run.
func TestSessionGroups_OneCallAndBreaks(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		tool("Read", "/a.go"),
		{Kind: SessionItemText, Text: "x"},
		tool("Bash", "a"), tool("Bash", "b"),
		{Kind: SessionItemAnswer, Text: "Allowed", Tool: "Bash", Detail: "git push"},
		tool("Bash", "c"), tool("Bash", "d"),
		{Kind: SessionItemError, Text: "rate_limit"},
		tool("Bash", "e"),
	}
	got := renderSessionPanel(v)
	if n := strings.Count(got, `<details class="sp-group"`); n != 2 {
		t.Errorf("%d groups, want 2 (the answer and the error each end one):\n%s", n, got)
	}
	for _, h := range []string{`data-fold="g2"`, `data-fold="g5"`, `<p class="sp-answer">Allowed`, `<p class="sp-error">`} {
		if !strings.Contains(got, h) {
			t.Errorf("no %s:\n%s", h, got)
		}
	}
	if strings.Contains(got, `data-fold="g0"`) || strings.Contains(got, `data-fold="g8"`) {
		t.Errorf("a single call was folded:\n%s", got)
	}
}

// A failed call shows on the folded row by its shape and a word.
func TestSessionGroups_FailureShowsThrough(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	failed := tool("Bash", "go vet")
	failed.Failed = true
	v.Items = []SessionItem{tool("Read", "/a.go"), failed, tool("Bash", "go test")}
	sum := between(renderSessionPanel(v), `<summary class="sp-sum">`, `</summary>`)
	if !strings.Contains(sum, `<span class="sp-failed"><svg`) || !strings.Contains(sum, `1 failed</span>`) {
		t.Errorf("the summary row does not show the failure:\n%s", sum)
	}
}

// While a turn runs, the call at the end runs now: it stays below the
// fold of the calls before it. Once the turn ends it folds with them.
func TestSessionGroups_TheRunningCallStaysOut(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{tool("Read", "/a.go"), tool("Read", "/b.go"), tool("Bash", "go test ./...")}
	got := renderSessionPanel(v)
	after := got[strings.Index(got, `</details>`):]
	if !strings.Contains(got, "Read 2 files</span>") || !strings.Contains(after, `<b>Bash</b> <code>go test ./...</code>`) {
		t.Errorf("the running call is not below the fold:\n%s", got)
	}
	v.Ask = &SessionAsk{Request: "r1", Tool: "Bash", Detail: "go test ./..."}
	v.Word = sessionPanelOf(pinned.StateAsks).Word
	if got := renderSessionPanel(v); !strings.Contains(got[strings.Index(got, `</details>`):], `<b>Bash</b>`) {
		t.Errorf("the call the ask is about is folded:\n%s", got)
	}
	v = sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{tool("Read", "/a.go"), tool("Read", "/b.go"), tool("Bash", "go test ./...")}
	if got := renderSessionPanel(v); !strings.Contains(got, "Read 2 files, ran 1 command</span>") {
		t.Errorf("an ended turn's calls are not all in the fold:\n%s", got)
	}
}

// A fold's key is its first item's place in the whole transcript, so it
// stays as earlier items drop from the panel.
func TestSessionGroups_KeysSurviveDrops(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Earlier = 40
	v.Items = []SessionItem{{Kind: SessionItemText, Text: "a"}, {Kind: SessionItemText, Text: "b"}, tool("Read", "/a.go"), tool("Bash", "x")}
	first := renderSessionPanel(v)
	v.Earlier, v.Items = 41, v.Items[1:]
	second := renderSessionPanel(v)
	if !strings.Contains(first, `data-fold="g42"`) || !strings.Contains(second, `data-fold="g42"`) {
		t.Errorf("the group's key moved:\n%s\n%s", first, second)
	}
}

// Only the newest to-do list is drawn, as one checklist where it
// stands; an earlier update is a call in its run.
func TestSessionGroups_TodoListInPlace(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	old := tool("TodoWrite", "")
	old.Todos = []SessionTodo{{Text: "Fix it", Status: "in_progress"}}
	now := tool("TodoWrite", "")
	now.Todos = []SessionTodo{{Text: "Fix it", Status: "completed"}, {Text: "Push <it>", Status: "in_progress"}, {Text: "Tell them", Status: "pending"}}
	v.Items = []SessionItem{tool("Read", "/a"), old, tool("Bash", "x"), {Kind: SessionItemText, Text: "y"}, now}
	got := renderSessionPanel(v)
	if strings.Count(got, `class="sp-todos"`) != 1 {
		t.Fatalf("not one checklist:\n%s", got)
	}
	for _, h := range []string{
		"Read 1 file, ran 1 command, updated the to-do list",
		`To-do list <span class="sp-n">1 of 3 done</span>`,
		`<li data-status="completed"><span class="sp-todomark" role="img" aria-label="Done">`,
		`<li data-status="in_progress"><span class="sp-todomark" role="img" aria-label="In progress">`,
		`Push &lt;it&gt;`, `aria-label="To do"`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("no %s:\n%s", h, got)
		}
	}
}

// A command's output and an edit's lines fold under its line; the
// output is text, never Markdown.
func TestSessionGroups_OutputAndChanges(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	bash := tool("Bash", "go test")
	bash.HasOutput, bash.Output = true, "ok **pkg** <b>x</b>\nPASS"
	edit := tool("Edit", "/a.go")
	edit.Added, edit.Removed, edit.Diff = 2, 1, " func Hit() {\n-\treturn m[k] != nil\n+\te := m[k]\n+\treturn e != nil\n }"
	quiet := tool("Bash", "true")
	quiet.HasOutput = true
	v.Items = []SessionItem{{Kind: SessionItemText, Text: "t"}, bash, edit, quiet}
	got := renderSessionPanel(v)
	for _, h := range []string{
		`<details class="sp-fold" data-fold="o1"><summary class="sp-foldsum">`, `Output <span class="sp-n">2 lines</span></summary><pre class="sp-outtext">ok **pkg** &lt;b&gt;x&lt;/b&gt;` + "\nPASS</pre>",
		`<b>Edit</b> <code>/a.go</code><span class="sp-stat"><span class="sp-add">+2</span> <span class="sp-del">−1</span></span></p>`,
		`<details class="sp-fold" data-fold="d2">`, `<span class="d-del">-	return m[k] != nil</span><span class="d-add">+	e := m[k]</span>`,
		`<p class="sp-noout">No output.</p>`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("no %s:\n%s", h, got)
		}
	}
	if strings.Contains(got, "<strong>") {
		t.Errorf("the output was rendered as Markdown:\n%s", got)
	}
}

// Every string of a call is escaped: names, details, output, lines, to-dos.
func TestSessionGroups_Escapes(t *testing.T) {
	bad := `<script>x</script>"`
	v := sessionPanelOf(pinned.StateFollowing)
	it := tool(bad, bad)
	it.HasOutput, it.Output, it.Diff, it.Added = true, bad, "+"+bad, 1
	todo := tool("TodoWrite", "")
	todo.Todos = []SessionTodo{{Text: bad, Status: bad}}
	v.Items = []SessionItem{it, tool(bad, bad), todo}
	if got := renderSessionPanel(v); strings.Contains(got, "<script>") || strings.Contains(got, `x</script>`) {
		t.Errorf("a call's string is not escaped:\n%s", got)
	}
}
