package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

func tool(name, detail string) SessionItem {
	return SessionItem{Kind: SessionItemTool, Tool: name, Detail: detail}
}

// callLine is a finished call's line as the panel draws it, up to what
// it acts on: its icon, the verb, then what it acts on, word by word.
// lineEnd ends a line: the chevron, the last thing on it.
func callLine(icon, verb, detail string) string {
	out := `<summary class="sp-sum">` + icon + `<span class="sp-verb">` + verb + `</span>`
	if detail != "" {
		out += ` <span class="sp-det" title="` + esc(detail) + `">` + sessionWordsHTML(detail) + `</span>`
	}
	return out
}

var lineEnd = pinnedIcon("chevron", "sp-chev") + `</summary>`

// A run of tool calls folds under one row that says two of its kinds
// and how many other actions it performed, files once each, under the
// icon of the kind it says first; the row's title counts every call by
// kind, in the order the kinds came, as the row says its two. The two
// are what changes something (a command, an edit, an agent) before what
// reads or searches, then what came first, said in the order they came:
// not the two largest counts. The row holds the shorter forms the page
// may say where the sentence does not fit its line, each shorter than
// the one before: the first kind and the other actions, then the
// actions counted.
func TestSessionGroups_SummaryIsTwoKindsByRank(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		{Kind: SessionItemText, Text: "Looking."},
		tool("Read", "/a.go"), tool("Read", "/b.go"), tool("Read", "/a.go"), tool("Bash", "go test"), tool("Bash", "go vet"),
		tool("Grep", "func Hit"), tool("Edit", "/a.go"), tool("kiosk lookup", "owners"), tool("WebFetch", "https://e.com"),
		{Kind: SessionItemText, Text: "Done."},
	}
	got := renderSessionPanel(v)
	if want := `<details class="sp-group" data-fold="g1"><summary class="sp-sum">` + sessionIcon("tool", "") +
		`<span class="sp-sumw" title="Read 2 files, ran 2 commands, searched 1 time, edited 1 file, used 1 other tool, fetched 1 page">` +
		`<span class="sp-counts" data-forms="[&#34;Ran 2 commands, edited 1 file and performed 6 other actions&#34;,&#34;Ran 2 commands and performed 7 other actions&#34;,&#34;Performed 9 actions&#34;]">` +
		`Ran 2 commands, edited 1 file and performed 6 other actions</span></span>` + lineEnd; !strings.Contains(got, want) {
		t.Errorf("the row is not\n%s\n%s", want, got)
	}
	calls := between(got, `<div class="sp-calls">`, `</div></details><div class="sp-text">`)
	if strings.Count(calls, `<details class="sp-call"`) != 9 {
		t.Errorf("the open group does not hold the 9 calls' lines:\n%s", calls)
	}
	for items, want := range map[string]string{
		"Read,Read":                          "Read 2 files",
		"Bash,Read,Bash":                     "Ran 2 commands and read 1 file",
		"Read,Bash,Grep":                     "Read 1 file, ran 1 command and performed 1 other action",
		"Grep,Grep,Grep,Read,Bash":           "Searched 3 times, ran 1 command and performed 1 other action",
		"Read,Read,Read,Grep,Grep,Edit,Bash": "Edited 1 file, ran 1 command and performed 5 other actions",
		"kiosk ping,Read,kiosk lookup,Agent": "Read 1 file, started 1 agent and performed 2 other actions",
		"kiosk ping,kiosk lookup":            "Used 2 other tools",
	} {
		v.Items = nil
		for i, name := range strings.Split(items, ",") {
			v.Items = append(v.Items, tool(name, string(rune('a'+i))))
		}
		if got := between(renderSessionPanel(v), `<span class="sp-sumw" title="`, `</span>`); !strings.HasSuffix(got, `">`+want) {
			t.Errorf("%s: the summary is %q, want %q", items, got, want)
		}
	}
	// The forms, the longest first; one that is no shorter than the one
	// before it is left out.
	for items, want := range map[string]string{
		"Read,Read":                          "Read 2 files",
		"Bash,Read,Bash":                     "Ran 2 commands and read 1 file|Performed 3 actions",
		"Read,Read,Read,Grep,Grep,Edit,Bash": "Edited 1 file, ran 1 command and performed 5 other actions|Edited 1 file and performed 6 other actions|Performed 7 actions",
	} {
		var run []SessionItem
		for i, name := range strings.Split(items, ",") {
			run = append(run, tool(name, string(rune('a'+i))))
		}
		if forms, _, _ := sessionToolSummary(run); strings.Join(forms, "|") != want {
			t.Errorf("%s: the forms are %q, want %q", items, forms, want)
		}
	}
}

// A call is one quiet sentence: its icon by what it does, a verb, then
// what it acts on in the line's own face, with a title that holds it
// whole. No tool name in bold, no code face.
func TestSessionCalls_ACallIsOneSentence(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	failed := tool("Agent", "Audit the auth")
	failed.Failed = true
	v.Items = []SessionItem{
		tool("Bash", "go test"), tool("Read", "/a.go"), tool("Edit", "/a.go"), tool("Write", "/b.go"), tool("NotebookEdit", "/n.ipynb"),
		tool("Grep", "func Hit"), tool("Glob", "*.go"), tool("WebFetch", "https://e.com"), tool("WebSearch", "go 1.26"),
		tool("Agent", "Review the cache"), tool("Task", "Write the tests"), tool("Monitor", "tail -f log"), tool("kiosk lookup", "owners"), tool("kiosk ping", ""),
		failed,
	}
	got := renderSessionPanel(v)
	claude, prompt := pinnedIcon("claude", ""), sessionIcon("tool", "")
	for _, want := range []string{
		`<summary class="sp-sum">` + prompt + `<span class="sp-sumw" title="`, // the row wears the icon of what it says first
		callLine(prompt, "Ran", "go test"),
		callLine(sessionIcon("eye", ""), "Read", "/a.go"),
		callLine(sessionIcon("pen", ""), "Edited", "/a.go"),
		callLine(sessionIcon("pen", ""), "Wrote", "/b.go"),
		callLine(sessionIcon("pen", ""), "Edited", "/n.ipynb"),
		callLine(pinnedIcon("search", ""), "Searched", "func Hit"),
		callLine(pinnedIcon("search", ""), "Searched", "*.go"),
		callLine(sessionIcon("globe", ""), "Fetched", "https://e.com"),
		callLine(sessionIcon("globe", ""), "Searched the web for", "go 1.26"),
		callLine(claude, "Ran an agent:", "Review the cache") + lineEnd + `</details>`, // it holds nothing past its line
		callLine(claude, "Ran an agent:", "Write the tests"),
		callLine(sessionIcon("monitor", ""), "Started a monitor:", "tail -f log"), // a monitor's own icon, as its row in the background list has
		callLine(sessionIcon("wrench", ""), "Used kiosk lookup", "owners"),
		callLine(sessionIcon("wrench", ""), "Used kiosk ping", "") + lineEnd,
		callLine(claude, "Ran an agent:", "Audit the auth") + ` <span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `failed</span>` + lineEnd,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s:\n%s", want, got)
		}
	}
	talk := between(got, `data-slot="talk">`, `<div class="sp-card"`)
	if strings.Contains(talk, "<b>") || strings.Contains(talk, "<code>") {
		t.Errorf("a call's line has a bold name or the code face:\n%s", talk)
	}
}

// One call is its line, not a fold of calls; an answer and an error
// break a run.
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
	for _, h := range []string{`data-fold="g2"`, `data-fold="g5"`, `<p class="sp-tool sp-answer">` + pinnedIcon("person", "") + `<span class="sp-verb">Allowed:</span> <span class="sp-det" title="run git push">run git push</span></p>`, `<p class="sp-error">`, `<div class="sp-talk" data-slot="talk"><details class="sp-call" data-fold="c0">`} {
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

// While a turn runs, one line at the transcript's end says what it does
// now, with the turning arc: the call at the end, in the present, or
// that it thinks. The calls before it fold, and once the turn ends that
// call folds with them. A call that waits on the reader's answer says
// what it wants to do, and nothing turns.
func TestSessionCalls_OneLineSaysWhatRunsNow(t *testing.T) {
	arc := pinnedIcon(string(pinned.ShapeArc), "spin")
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{tool("Read", "/a.go"), tool("Read", "/b.go"), tool("Bash", "go test ./...")}
	got := renderSessionPanel(v)
	if want := `">Read 2 files</span></span>` + lineEnd; !strings.Contains(got, want) {
		t.Errorf("the calls before the running one are not folded:\n%s", got)
	}
	if want := `</details><p class="sp-working">` + arc + `<span class="sp-verb">Running</span> <span class="sp-det" title="go test ./...">go test ./...</span></p></div><div class="sp-card"`; !strings.Contains(got, want) {
		t.Errorf("the transcript does not end with the running call's line\n%s\n%s", want, got)
	}
	if n := strings.Count(got, "spin"); n != 2 { // the head's word, and the line
		t.Errorf("%d turning arcs, want the head's and the line's:\n%s", n, got)
	}
	// The call at the end failed: it is done, on its own line with the
	// failure, and the turn thinks.
	v.Items[2].Failed = true
	got = renderSessionPanel(v)
	if want := `<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `1 failed</span>` + lineEnd; !strings.Contains(got, want) || !strings.Contains(got, `</details><p class="sp-working">`+arc+`<span class="sp-verb">Thinking</span></p></div>`) {
		t.Errorf("a failed call at the end is not a finished line with its failure, over Thinking:\n%s", got)
	}
	v.Items[2].Failed = false
	v.Items = append(v.Items, SessionItem{Kind: SessionItemText, Text: "Tests pass."})
	got = renderSessionPanel(v)
	if want := `<p class="sp-working">` + arc + `<span class="sp-verb">Thinking</span></p></div><div class="sp-card"`; !strings.Contains(got, want) || !strings.Contains(got, `">Read 2 files and ran 1 command</span>`) {
		t.Errorf("after its text the transcript does not end with Thinking over the folded calls:\n%s", got)
	}
	v.Items = v.Items[:3]
	v.Ask = &SessionAsk{Request: "r1", Tool: "Bash", Detail: "go test ./..."}
	v.Word = sessionPanelOf(pinned.StateAsks).Word
	got = renderSessionPanel(v)
	if want := `</details><p class="sp-tool sp-wants">` + sessionIcon("tool", "") + `<span class="sp-verb">Wants to run</span> <span class="sp-det" title="go test ./...">go test ./...</span></p></div><div class="sp-card"`; !strings.Contains(got, want) {
		t.Errorf("the call the ask is about does not say what it wants\n%s\n%s", want, got)
	}
	if strings.Contains(between(got, `data-slot="talk">`, `<div class="sp-card"`), "spin") {
		t.Errorf("something turns while it waits for the reader:\n%s", got)
	}
	v = sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{tool("Read", "/a.go"), tool("Read", "/b.go"), tool("Bash", "go test ./...")}
	if got := renderSessionPanel(v); !strings.Contains(got, `">Read 2 files and ran 1 command</span>`) || strings.Contains(got, "sp-working") {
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
	for _, key := range []string{`data-fold="g42"`, `data-fold="c42"`, `data-fold="c43"`} {
		if !strings.Contains(first, key) || !strings.Contains(second, key) {
			t.Errorf("the key %s moved:\n%s\n%s", key, first, second)
		}
	}
}

// A turn has one tasks row: where its first to-do update came, with the
// list as its last update left it, how many are done of how many and the
// step in progress. It opens to the list. No later update is a line, no
// run of calls holds or counts one, and the next turn has its own row.
func TestSessionCalls_ATurnHasOneTasksRow(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	old := tool("TodoWrite", "")
	old.Todos = []SessionTodo{{Text: "Fix it", Status: "in_progress"}}
	now := tool("TodoWrite", "")
	now.Todos = []SessionTodo{{Text: "Fix it", Status: "completed"}, {Text: "Push <it>", Status: "in_progress"}, {Text: "Tell them", Status: "pending"}}
	done := tool("TodoWrite", "")
	done.Todos = []SessionTodo{{Text: "Fix it", Status: "completed"}}
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "a"}, tool("Read", "/a"), old, tool("Bash", "x"), now, tool("Bash", "y"), {Kind: SessionItemTurn},
		{Kind: SessionItemYou, Text: "b"}, done,
	}
	got := renderSessionPanel(v)
	list := sessionIcon("list", "")
	for _, h := range []string{
		`<details class="sp-call" data-fold="c1">` + callLine(sessionIcon("eye", ""), "Read", "/a") + lineEnd + `</details>` + // the row ends the run before it
			`<details class="sp-call" data-fold="c2" data-opens="true">` + callLine(list, "Tasks 1/3", "· Push <it>") + lineEnd +
			`<div class="sp-callbody"><ul class="sp-todos" aria-label="To-do list"><li data-status="completed"><span class="sp-todomark" role="img" aria-label="Done">`,
		`<li data-status="in_progress"><span class="sp-todomark" role="img" aria-label="In progress">`, `aria-label="To do"`,
		// The calls after it are one run, the later update between them no part of it.
		`</ul></div></details><details class="sp-group" data-fold="g3"><summary class="sp-sum">` + sessionIcon("tool", "") + `<span class="sp-sumw" title="Ran 2 commands"><span class="sp-counts" data-forms="[&#34;Ran 2 commands&#34;]">Ran 2 commands</span></span>` + lineEnd,
		`<details class="sp-call" data-fold="c5">`,
		`<details class="sp-call" data-fold="c8" data-opens="true">` + callLine(list, "Tasks 1/1", "") + lineEnd,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("no %s:\n%s", h, got)
		}
	}
	if n := strings.Count(got, `class="sp-todos"`); n != 2 || strings.Contains(got, `data-fold="c4"`) || strings.Contains(got, "to-do list") || strings.Contains(got, "other action") {
		t.Errorf("%d lists, want one for each turn, and no update a line or counted:\n%s", n, got)
	}
	// The update that runs now is in the row at once, and the turn thinks.
	v = sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{tool("Bash", "x"), old, tool("Bash", "y"), now}
	got = renderSessionPanel(v)
	if want := `<p class="sp-working">` + pinnedIcon(string(pinned.ShapeArc), "spin") + `<span class="sp-verb">Thinking</span></p>`; !strings.Contains(got, callLine(list, "Tasks 1/3", "· Push <it>")) || !strings.Contains(got, `data-fold="c1" data-opens="true"`) || !strings.Contains(got, want) {
		t.Errorf("a running update is not in the turn's row, over Thinking:\n%s", got)
	}
}

// The reader's answer to an ask stands before the call it answered:
// the call that was allowed runs under "Allowed", then is done there.
// A call he denied has no line: his answer says what did not run.
func TestSessionAnswer_StandsBeforeTheCallItAnswered(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{tool("Read", "/a"), tool("Bash", "git push"), {Kind: SessionItemAnswer, Text: "Allowed", Tool: "Bash", Detail: "git push"}}
	answer := `<p class="sp-tool sp-answer">` + pinnedIcon("person", "") + `<span class="sp-verb">Allowed:</span> <span class="sp-det" title="run git push">run git push</span></p>`
	got := renderSessionPanel(v)
	if want := `</details>` + answer + `<p class="sp-working">` + pinnedIcon(string(pinned.ShapeArc), "spin") + `<span class="sp-verb">Running</span> <span class="sp-det" title="git push">git push</span></p></div>`; !strings.Contains(got, want) {
		t.Errorf("the allowed call does not run under his answer\n%s\n%s", want, got)
	}
	v.Items = append(v.Items, SessionItem{Kind: SessionItemText, Text: "Pushed."})
	got = renderSessionPanel(v)
	if want := answer + `<details class="sp-call" data-fold="c2">` + callLine(sessionIcon("tool", ""), "Ran", "git push") + lineEnd; !strings.Contains(got, want) {
		t.Errorf("the allowed call is not a line under his answer\n%s\n%s", want, got)
	}
	denied := tool("Bash", "git push")
	denied.Failed = true
	v.Items = []SessionItem{tool("Read", "/a"), denied, {Kind: SessionItemAnswer, Text: "Denied: not yet", Tool: "Bash", Detail: "git push"}, {Kind: SessionItemText, Text: "I did not push."}}
	got = renderSessionPanel(v)
	if !strings.Contains(got, `<span class="sp-verb">Denied:</span> <span class="sp-det" title="run git push · not yet">run git push · not yet</span></p><div class="sp-text">`) || strings.Contains(got, "sp-failed") || strings.Contains(got, `<span class="sp-verb">Ran</span>`) {
		t.Errorf("a denied call has a line, or reads as a failure:\n%s", got)
	}
}

// The line that waits on the reader is the open ask's own: what the card
// asks about, whichever call the transcript ends with. The call the ask
// is about has not run, nor has the call behind it in the same message:
// neither has a line. His answer then stands before the call it
// answered, wherever in the message that call was, and the calls he has
// answered are lines while the next one waits.
func TestSessionAnswer_TheWaitingLineIsTheAsksAndNoCallBehindItIsDone(t *testing.T) {
	pen := sessionIcon("pen", "")
	wants := func(file string) string {
		return `<p class="sp-tool sp-wants">` + pen + `<span class="sp-verb">Wants to edit</span> <span class="sp-det" title="` + file + `">` + file + `</span></p></div><div class="sp-card"`
	}
	allowed := func(file string) string {
		return `<p class="sp-tool sp-answer">` + pinnedIcon("person", "") + `<span class="sp-verb">Allowed:</span> <span class="sp-det" title="edit ` + file + `">edit ` + file + `</span></p>`
	}
	said := SessionItem{Kind: SessionItemText, Text: "Two edits."}
	v := sessionPanelOf(pinned.StateAsks)
	v.Items = []SessionItem{said, tool("Edit", "/a.go"), tool("Edit", "/b.go")}
	v.Ask = &SessionAsk{Request: "r1", Tool: "Edit", Detail: "/a.go"}
	got := renderSessionPanel(v)
	if talk := between(got, `data-slot="talk">`, `<div class="sp-card"`); !strings.Contains(got, wants("/a.go")) || strings.Contains(talk, "Edited") || strings.Contains(talk, "b.go") {
		t.Errorf("the waiting line is not the ask's, or a call that has not run has a line:\n%s", got)
	}
	// He allowed the first: his answer stands before it, past the call
	// behind it, and the second asks.
	answer := SessionItem{Kind: SessionItemAnswer, Text: "Allowed", Tool: "Edit", Detail: "/a.go"}
	v.Items = append(v.Items, answer)
	v.Ask = &SessionAsk{Request: "r2", Tool: "Edit", Detail: "/b.go"}
	got = renderSessionPanel(v)
	if want := allowed("/a.go") + `<details class="sp-call" data-fold="c2">` + callLine(pen, "Edited", "/a.go") + lineEnd + `</details>` + wants("/b.go"); !strings.Contains(got, want) {
		t.Errorf("his answer does not stand before the call it answered, over the next one's ask\n%s\n%s", want, got)
	}
	// Both answered: each answer before its call, and the turn goes on.
	v = sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{said, tool("Edit", "/a.go"), tool("Edit", "/b.go"), answer, {Kind: SessionItemAnswer, Text: "Allowed", Tool: "Edit", Detail: "/b.go"}, {Kind: SessionItemText, Text: "Edited both."}}
	got = renderSessionPanel(v)
	if want := allowed("/a.go") + `<details class="sp-call" data-fold="c2">` + callLine(pen, "Edited", "/a.go") + lineEnd + `</details>` + allowed("/b.go") + `<details class="sp-call" data-fold="c4">` + callLine(pen, "Edited", "/b.go") + lineEnd + `</details>`; !strings.Contains(got, want) {
		t.Errorf("each answer does not stand before its call\n%s\n%s", want, got)
	}
	// An ask whose call the transcript does not end with (an agent's,
	// with another agent's call after it) still says what it wants, and
	// that call is no line.
	v = sessionPanelOf(pinned.StateAsks)
	v.Items = []SessionItem{said, tool("Edit", "/a.go"), {Kind: SessionItemText, Text: "The other agent reads."}, tool("Read", "/c.go")}
	v.Ask = &SessionAsk{Request: "r1", Tool: "Edit", Detail: "/a.go"}
	got = renderSessionPanel(v)
	if talk := between(got, `data-slot="talk">`, `<div class="sp-card"`); !strings.Contains(got, wants("/a.go")) || strings.Contains(talk, "Edited") || strings.Contains(talk, "Wants to read") {
		t.Errorf("an ask about a call that is not the last:\n%s", got)
	}
	// An answer looks for its call in its own turn, as the ask does: a
	// call of the turn before with the same words is not the one.
	v = sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{tool("Edit", "/a.go"), {Kind: SessionItemTurn}, {Kind: SessionItemYou, Text: "again"}, answer, {Kind: SessionItemText, Text: "Done."}}
	got = renderSessionPanel(v)
	if at, call := strings.Index(got, allowed("/a.go")), strings.Index(got, callLine(pen, "Edited", "/a.go")); at < call || call < 0 {
		t.Errorf("his answer stands before a call of the turn before (answer at %d, call at %d):\n%s", at, call, got)
	}
}

// A call that ran when the reader interrupted the turn says "Stopped",
// in the line's own ink with no failure's mark, and its run counts no
// failure: his own interrupt is not one.
func TestSessionCalls_AStoppedCallIsNoFailure(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	stopped := func(name, detail string) SessionItem {
		it := tool(name, detail)
		it.Stopped = true
		return it
	}
	v.Items = []SessionItem{stopped("Bash", "sleep 6"), stopped("Read", "/a.go"), stopped("Agent", "Audit it"), stopped("kiosk ping", "")}
	got := renderSessionPanel(v)
	for _, want := range []string{
		callLine(sessionIcon("tool", ""), "Stopped", "sleep 6") + lineEnd,
		callLine(sessionIcon("eye", ""), "Stopped reading", "/a.go") + lineEnd,
		callLine(pinnedIcon("claude", ""), "Stopped an agent:", "Audit it") + lineEnd,
		callLine(sessionIcon("wrench", ""), "Stopped using kiosk ping", "") + lineEnd,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s:\n%s", want, got)
		}
	}
	if strings.Contains(got, "sp-failed") {
		t.Errorf("a stopped call wears a failure's mark:\n%s", got)
	}
}

// A to-do update the reader's interrupt stopped is still its turn's
// tasks row, which says how many are done and never "Stopped": the row
// has no verb to say stopped of, and the panel is drawn. A tool with no
// running verb of its own is "Stopped".
func TestSessionCalls_AStoppedTasksUpdateIsTheTasksRow(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	update := tool("TodoWrite", "")
	update.Stopped = true
	update.Todos = []SessionTodo{{Text: "a", Status: "pending"}}
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "go"}, update}
	got := renderSessionPanel(v)
	if want := callLine(sessionIcon("list", ""), "Tasks 0/1", "") + lineEnd; !strings.Contains(got, want) {
		t.Errorf("no %s:\n%s", want, got)
	}
	if got := sessionStoppedVerb("TodoWrite"); got != "Stopped" {
		t.Errorf("the stopped verb of a tool with no verb: %q", got)
	}
}

// A call's line opens to what it holds past the line: a command's
// output, an edit's lines. What it acts on is on the line alone, which
// wraps to it whole when open: nothing under the line says it again. The
// output is text, never Markdown. A call with nothing past its line says
// so to the page, which lets it open only when the line cuts it.
func TestSessionCalls_ALineOpensToItsOutputAndChanges(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	bash := tool("Bash", "go test")
	bash.HasOutput, bash.Output = true, "ok **pkg** <b>x</b>\nPASS"
	edit := tool("Edit", "/a.go")
	edit.Added, edit.Removed, edit.Diff = 2, 1, " func Hit() {\n-\treturn m[k] != nil\n+\te := m[k]\n+\treturn e != nil\n }"
	quiet := tool("Bash", "true")
	quiet.HasOutput = true
	v.Items = []SessionItem{{Kind: SessionItemText, Text: "t"}, bash, edit, quiet, tool("Read", "/a.go")}
	got := renderSessionPanel(v)
	for _, h := range []string{
		`<details class="sp-call" data-fold="c1" data-opens="true">` + callLine(sessionIcon("tool", ""), "Ran", "go test") + lineEnd + `<div class="sp-callbody"><pre class="sp-outtext">ok **pkg** &lt;b&gt;x&lt;/b&gt;` + "\nPASS</pre></div></details>",
		callLine(sessionIcon("pen", ""), "Edited", "/a.go") + ` <span class="sp-stat"><span class="sp-add">+2</span> <span class="sp-del">−1</span></span>` + lineEnd + `<div class="sp-callbody"><div class="md-code sp-diff">`,
		`<span class="d-del">-	return m[k] != nil</span><span class="d-add">+	e := m[k]</span>`,
		`<div class="sp-callbody"><p class="sp-noout">No output.</p></div></details>`,
		`<details class="sp-call" data-fold="c4">` + callLine(sessionIcon("eye", ""), "Read", "/a.go") + lineEnd + `</details>`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("no %s:\n%s", h, got)
		}
	}
	if strings.Contains(got, "<strong>") || strings.Contains(got, "sp-fold\"") || strings.Contains(got, "sp-whole") {
		t.Errorf("the output was rendered as Markdown, or folds under a line of its own, or the line's words are said again under it:\n%s", got)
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
	if got := renderSessionPanel(v); strings.Contains(got, "<script>") || strings.Contains(got, `x</script>`) || strings.Contains(got, `script>""`) {
		t.Errorf("a call's string is not escaped:\n%s", got)
	}
}

// A command longer than its line: the shut line has its first line,
// cut, and the open line has it whole in that line's place, word by
// word with the command's own spaces and line ends between them; the
// title has it whole, and the line says it opens. Nothing under the
// line says the command again.
func TestSessionCalls_ALongCommandOpensToItWhole(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	long := tool("Bash", "cd /work/project && …")
	long.Whole = "cd /work/project &&\n  make \"build\""
	v.Items = []SessionItem{long}
	got := renderSessionPanel(v)
	w := func(word string) string { return `<span class="sp-w">` + word + `</span>` }
	if want := `<details class="sp-call" data-fold="c0" data-opens="true"><summary class="sp-sum">` + sessionIcon("tool", "") +
		`<span class="sp-verb">Ran</span> <span class="sp-det" title="cd /work/project &amp;&amp;` + "\n" + `  make &#34;build&#34;"><span class="sp-shut">cd /work/project &amp;&amp; …</span>` +
		`<span class="sp-open">` + w("cd") + " " + w("/work/project") + " " + w("&amp;&amp;") + "\n  " + w("make") + " " + w("&#34;build&#34;") + `</span></span>` + lineEnd + `</details>`; !strings.Contains(got, want) {
		t.Errorf("no\n%s\n%s", want, got)
	}
}

// A file in the folder the session runs in is named from that folder on
// its call's line; the title has its whole path. A
// file elsewhere, and a command that names the folder, stay as they are.
func TestSessionCalls_AFileIsNamedFromTheSessionsFolder(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{tool("Read", "/src/kiosk/internal/cache.go"), tool("Edit", "/src/kiosk-old/a.go"), tool("Bash", "/src/kiosk/run.sh"), tool("Read", "/src/kiosk/")}
	got := renderSessionPanel(v)
	for _, want := range []string{
		`<span class="sp-verb">Read</span> <span class="sp-det" title="/src/kiosk/internal/cache.go"><span class="sp-w">internal/cache.go</span></span>` + lineEnd + `</details>`,
		`<span class="sp-det" title="/src/kiosk-old/a.go"><span class="sp-w">/src/kiosk-old/a.go</span></span>`,
		`<span class="sp-det" title="/src/kiosk/run.sh"><span class="sp-w">/src/kiosk/run.sh</span></span>`,
		`<span class="sp-det" title="/src/kiosk/"><span class="sp-w">/src/kiosk/</span></span>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s:\n%s", want, got)
		}
	}
}

// A stretch's line stands where the stretch began: under the message
// that started it, or above its first item. A running one's line has
// its time in a part of its own, with when it started and when slk drew
// it, for the page to count on from; one that ended or waits has words
// alone. A line above a call ends the run of calls before it.
func TestSessionTurns_ALineStandsWhereItsStretchBegan(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "first"}, tool("Read", "/a.go"), {Kind: SessionItemTurn},
		tool("Bash", "go test"), {Kind: SessionItemText, Text: "On it."},
	}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 12 s", End: 2}, {At: 3, Text: "Working for", Took: "5 s", Since: 1700000000, Now: 1700000005, End: 5, Live: true, Key: 3}}
	got := between(renderSessionPanel(v), `data-slot="talk">`, `<div class="sp-card"`)
	turn := `<summary class="sp-turn" tabindex="-1"><span>Working for <span class="sp-took" data-since="1700000000" data-now="1700000005">5 s</span></span></summary>`
	if want := `<div class="sp-you"><p>first</p></div><details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span>Worked for 12 s</span>` + sessionChevron + `</summary><div class="sp-turnwork"><details class="sp-call" data-fold="c1">`; !strings.HasPrefix(got, want) {
		t.Errorf("the ended stretch's line is not under its prompt:\n%s", got)
	}
	if want := `</details></div></details><details class="sp-turnfold" data-fold="t3" data-live="true" open>` + turn + `<div class="sp-turnwork"><details class="sp-call" data-fold="c3">`; !strings.Contains(got, want) || strings.Contains(got, "sp-group") {
		t.Errorf("the running stretch's line is not between the two calls, each its own line:\n%s", got)
	}
	if strings.Count(got, `class="sp-turn"`) != 2 {
		t.Errorf("the turn's end, moved to where its stretch began, still draws where it stood:\n%s", got)
	}
	v.Items, v.Turns = v.Items[:1], []SessionTurn{{At: 1, Text: "Working for 10 s", End: 1, Live: true, Key: 1}}
	if got := between(renderSessionPanel(v), `data-slot="talk">`, `<div class="sp-card"`); !strings.HasPrefix(got, `<div class="sp-you"><p>first</p></div><details class="sp-turnfold" data-fold="t1" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for 10 s</span></summary><div class="sp-turnwork"></div></details>`) {
		t.Errorf("a stretch with no item yet has no line after the last item:\n%s", got)
	}
}

// The reader's answer to an ask says what was asked as the ask's own
// line said it, without its "Wants to": a file under the session's
// folder from that folder, whole in the title; a tool slk has no words
// for by its name; and nothing is bold or in the code face.
func TestSessionAnswer_SaysWhatWasAskedInTheLinesFace(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Folder = "/src/kiosk"
	v.Items = []SessionItem{
		{Kind: SessionItemAnswer, Text: "Allowed", Tool: "Edit", Detail: "/src/kiosk/internal/cache.go"},
		{Kind: SessionItemAnswer, Text: "Denied", Tool: "kiosk lookup", Detail: "owners"},
		{Kind: SessionItemAnswer, Text: "Allowed", Tool: "Bash"},
	}
	got := between(renderSessionPanel(v), `data-slot="talk">`, `<div class="sp-card"`)
	for _, want := range []string{
		`<span class="sp-verb">Allowed:</span> <span class="sp-det" title="edit /src/kiosk/internal/cache.go">edit internal/cache.go</span></p>`,
		`<span class="sp-verb">Denied:</span> <span class="sp-det" title="use kiosk lookup owners">use kiosk lookup owners</span></p>`,
		`<span class="sp-verb">Allowed:</span> <span class="sp-det" title="run">run</span></p>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s:\n%s", want, got)
		}
	}
	if strings.Contains(got, "<b>") || strings.Contains(got, "<code>") {
		t.Errorf("an answer has a bold name or the code face:\n%s", got)
	}
}
