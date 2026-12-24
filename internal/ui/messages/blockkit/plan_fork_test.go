package blockkit

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"
)

// A task that carries everything a task_card can: details and output as
// rich_text, and two sources.
const taskWithDetailsOutputSources = `{
	"type": "task_card", "task_id": "t1", "title": "Read the runbook", "status": "complete",
	"details": {"type": "rich_text", "elements": [{"type": "rich_text_section", "elements": [
		{"type": "text", "text": "checked "}, {"type": "link", "url": "https://example.test/details", "text": "the details"}]}]},
	"output": {"type": "rich_text", "elements": [{"type": "rich_text_section", "elements": [
		{"type": "text", "text": "found "}, {"type": "link", "url": "https://example.test/output", "text": "the output"}]}]},
	"sources": [
		{"type": "url", "url": "https://example.test/source-a", "text": "Source A"},
		{"type": "url", "url": "https://example.test/source-b", "text": "Source B"}]}`

func planCtx(expanded bool) Context {
	ctx := makeCtx()
	ctx.WrapText = wrapWords
	ctx.Card.Expanded = expanded
	return ctx
}

func planFixtureBlocks(t *testing.T) []Block {
	t.Helper()
	return Parse(loadFixture(t, "plan_checklist.json").Blocks)
}

func renderPlan(t *testing.T, b Block, expanded bool, width int) (RenderResult, []string) {
	t.Helper()
	r := Render([]Block{b}, planCtx(expanded), width)
	lines := plainLines(r)
	for _, l := range lines {
		if w := ansi.StringWidth(l); w > width {
			t.Errorf("line is %d cells, want at most %d: %q", w, width, l)
		}
	}
	return r, lines
}

func TestRenderPlanCollapsedIsTheHeaderOnly(t *testing.T) {
	plan := planFixtureBlocks(t)[0]
	for _, width := range []int{100, 40} {
		r, lines := renderPlan(t, plan, false, width)
		plain := strings.Join(lines, "\n")
		if strings.Contains(plain, "[unsupported block") {
			t.Fatalf("plan drawn as unsupported:\n%s", plain)
		}
		if !strings.HasPrefix(lines[0], "◐ Judging Justin's annotation") {
			t.Errorf("width %d: first row = %q, want the in-progress mark and the title", width, lines[0])
		}
		if !strings.HasSuffix(lines[len(lines)-1], "(1 of 3 done) ▸") {
			t.Errorf("width %d: last row = %q, want the collapsed chevron after the last word", width, lines[len(lines)-1])
		}
		for _, l := range lines[1:] {
			if !strings.HasPrefix(l, "  ") {
				t.Errorf("width %d: header row %q lacks the 2-cell hanging indent", width, l)
			}
		}
		for _, task := range []string{"Record gathered", "A fresh agent", "Post the verdict"} {
			if strings.Contains(plain, task) {
				t.Errorf("width %d: collapsed plan draws the task %q", width, task)
			}
		}
		var every []int
		for i := range lines {
			every = append(every, i)
		}
		if !slices.Equal(foldRowsOf(r), every) {
			t.Errorf("width %d: FoldRows = %v, want every header row %v", width, r.FoldRows, every)
		}
	}
}

func TestRenderPlanExpandedDrawsTheTasksOnAConnector(t *testing.T) {
	plan := planFixtureBlocks(t)[0]
	for _, width := range []int{100, 40} {
		r, lines := renderPlan(t, plan, true, width)
		header := slices.IndexFunc(lines, func(l string) bool { return l == "" })
		if header < 1 || !strings.HasSuffix(lines[header-1], "(1 of 3 done) ▾") {
			t.Fatalf("width %d: want the header ending in the expanded chevron, then one blank row:\n%s", width, strings.Join(lines, "\n"))
		}
		if len(r.FoldRows) != header || r.FoldRows[0].Row != 0 || r.FoldRows[header-1].Row != header-1 {
			t.Errorf("width %d: FoldRows = %v, want exactly the %d header rows", width, r.FoldRows, header)
		}
		marks := []string{"●", "◐", "○"}
		titles := []string{"Record gathered", "A fresh agent", "Post the verdict"}
		task := -1
		for _, l := range lines[header+1:] {
			switch {
			case l == "│":
				if task < 0 || task >= len(marks)-1 {
					t.Errorf("width %d: connector row outside two tasks:\n%s", width, strings.Join(lines, "\n"))
				}
			case task+1 < len(marks) && strings.HasPrefix(l, marks[task+1]+" "+titles[task+1][:6]):
				task++
			case task < 0:
				t.Errorf("width %d: row %q before the first task", width, l)
			case task < len(marks)-1:
				if !strings.HasPrefix(l, "│ ") {
					t.Errorf("width %d: continuation row %q of task %d lacks the connector in column 0", width, l, task+1)
				}
			default:
				if !strings.HasPrefix(l, "  ") {
					t.Errorf("width %d: continuation row %q of the last task must have a blank column 0", width, l)
				}
			}
		}
		if task != len(marks)-1 {
			t.Errorf("width %d: found %d of 3 tasks in order:\n%s", width, task+1, strings.Join(lines, "\n"))
		}
		if got := strings.Count(strings.Join(lines, "\n"), "\n│\n"); got != 2 {
			t.Errorf("width %d: %d connector rows, want one between each two tasks", width, got)
		}
	}
}

func TestRenderPlanHeaderMark(t *testing.T) {
	task := func(status string) TaskCardBlock { return TaskCardBlock{Title: "t", Status: status} }
	for name, tc := range map[string]struct {
		tasks []TaskCardBlock
		want  string
	}{
		"any in progress beats an error": {[]TaskCardBlock{task("complete"), task("error"), task("in_progress")}, "◐"},
		"any pending beats an error":     {[]TaskCardBlock{task("complete"), task("pending"), task("error")}, "◐"},
		"every task pending":             {[]TaskCardBlock{task("pending"), task("pending")}, "◐"},
		"complete and pending":           {[]TaskCardBlock{task("complete"), task("pending")}, "◐"},
		"an error beats complete":        {[]TaskCardBlock{task("complete"), task("error")}, "✗"},
		"every task complete":            {[]TaskCardBlock{task("complete"), task("complete")}, "●"},
		"unknown status":                 {[]TaskCardBlock{task("complete"), task("on_hold")}, "○"},
	} {
		r, lines := renderPlan(t, PlanBlock{Title: "P", Tasks: tc.tasks}, false, 40)
		if want := tc.want + " P ▸"; lines[0] != want {
			t.Errorf("%s: header = %q, want %q", name, lines[0], want)
		}
		if turns := tc.want == "◐"; turns != slices.Equal(r.SpinRows, []int{0}) {
			t.Errorf("%s: SpinRows = %v, want the header row only while its mark turns", name, r.SpinRows)
		}
	}
}

// A turning mark's row goes in SpinRows: the header's and each
// in-progress task's first row, never a pending, complete or failed
// task's, and never a wrapped row under a mark.
func TestRenderPlanSpinRowsAreTheTurningMarks(t *testing.T) {
	plan := PlanBlock{Title: "Fix the flaky test (0 of 3 done)", Tasks: []TaskCardBlock{
		{Title: "Find the cause of the flake in the integration suite", Status: "in_progress"},
		{Title: "Write the fix", Status: "pending"},
		{Title: "Run it", Status: "error"},
	}}
	r, lines := renderPlan(t, plan, true, 30)
	var marks []string
	for _, row := range r.SpinRows {
		marks = append(marks, lines[row])
	}
	if want := []string{"◐ Fix the flaky test (0 of 3", "◐ Find the cause of the flake"}; !slices.Equal(marks, want) {
		t.Errorf("spin rows %v hold %q, want %q:\n%s", r.SpinRows, marks, want, strings.Join(lines, "\n"))
	}
	if r, _ := renderPlan(t, TaskCardBlock{Title: "Alone", Status: "in_progress"}, false, 40); !slices.Equal(r.SpinRows, []int{0}) {
		t.Errorf("a lone in-progress task_card: SpinRows = %v, want its first row", r.SpinRows)
	}
}

func TestRenderPlanChevronStaysWithTheLastWord(t *testing.T) {
	tasks := []TaskCardBlock{{Title: "t"}}
	// "aaaaaaaa bbbbbbbb" fills the 17 cells beside the mark exactly.
	_, lines := renderPlan(t, PlanBlock{Title: "aaaaaaaa bbbbbbbb", Tasks: tasks}, false, 19)
	if want := []string{"○ aaaaaaaa", "  bbbbbbbb ▸"}; !slices.Equal(lines, want) {
		t.Errorf("lines = %q, want %q", lines, want)
	}
}

// A word too long for the chevron to sit beside it, under a wrap that
// hard-breaks long words as the host's does.
func TestRenderPlanChevronWithALongLastWordKeepsEveryLineInTheWidth(t *testing.T) {
	ctx := planCtx(false)
	ctx.WrapText = func(s string, w int) string { return ansi.Wrap(s, w, "") }
	title := "short " + strings.Repeat("x", 30)
	for _, width := range []int{12, 19, 32, 40} {
		lines := plainLines(Render([]Block{PlanBlock{Title: title, Tasks: []TaskCardBlock{{Title: "t"}}}}, ctx, width))
		for _, l := range lines {
			if w := ansi.StringWidth(l); w > width {
				t.Errorf("width %d: line is %d cells: %q", width, w, l)
			}
		}
		if !strings.HasSuffix(lines[len(lines)-1], "▸") || strings.Count(strings.Join(lines, ""), "x") != 30 {
			t.Errorf("width %d: want the whole title and the chevron:\n%s", width, strings.Join(lines, "\n"))
		}
	}
}

func TestRenderTaskTitleWhitespaceCollapses(t *testing.T) {
	_, lines := renderPlan(t, TaskCardBlock{Title: "\n  Title \t here\n", Status: "complete"}, false, 40)
	if len(lines) != 1 || lines[0] != "● Title here" {
		t.Errorf("lines = %q, want one row with no gap after the mark", lines)
	}
}

func TestRenderPlanWithoutATitleStillHasAChevron(t *testing.T) {
	r, lines := renderPlan(t, PlanBlock{Tasks: []TaskCardBlock{{Title: "t", Status: "complete"}}}, false, 40)
	if len(lines) != 1 || lines[0] != "● ▸" || !slices.Equal(foldRowsOf(r), []int{0}) {
		t.Errorf("lines = %q, FoldRows = %v, want the mark and the chevron to toggle", lines, r.FoldRows)
	}
}

func TestRenderPlanWithoutTasksHasNoChevronAndDoesNotFold(t *testing.T) {
	r, lines := renderPlan(t, PlanBlock{Title: "Nothing planned yet"}, true, 40)
	if len(lines) != 1 || lines[0] != "○ Nothing planned yet" || len(r.FoldRows) != 0 {
		t.Errorf("lines = %q, FoldRows = %v", lines, r.FoldRows)
	}
}

func TestRendersBodyCountsPlanAndTaskCard(t *testing.T) {
	for name, blocks := range map[string][]Block{
		"plan":      planFixtureBlocks(t)[:1],
		"task card": {TaskCardBlock{Title: "A task"}},
	} {
		if !RendersBody(blocks) {
			t.Errorf("RendersBody = false for %s, want true", name)
		}
	}
}

func TestRenderTaskStatusMarks(t *testing.T) {
	for status, mark := range map[string]string{
		"in_progress": "◐",
		"complete":    "●",
		"pending":     "○",
		"error":       "✗",
		"":            "○",
		"on_hold":     "○",
	} {
		_, lines := renderPlan(t, TaskCardBlock{Title: "T", Status: status}, false, 40)
		if len(lines) != 1 || lines[0] != mark+" T" {
			t.Errorf("status %q drew %q, want %q", status, lines, mark+" T")
		}
	}
}

func TestRenderTaskTitleIsMutedWhateverTheStatus(t *testing.T) {
	var rests []string
	for status, mark := range map[string]string{"in_progress": "◐", "complete": "●", "pending": "○", "error": "✗"} {
		line := Render([]Block{TaskCardBlock{Title: "plain title", Status: status}}, planCtx(false), 40).Lines[0]
		_, rest, ok := strings.Cut(line, mark)
		if !ok {
			t.Fatalf("no %s mark in %q", status, line)
		}
		rests = append(rests, rest)
	}
	for _, rest := range rests[1:] {
		if rest != rests[0] {
			t.Errorf("title styling differs between statuses: %q vs %q", rests[0], rest)
		}
	}
	if strings.Contains(rests[0], "\x1b[1m") {
		t.Errorf("a task title is bold: %q", rests[0])
	}
}

func TestRenderTaskTitleIsLiteralAndKeepsTheLayout(t *testing.T) {
	ctx := planCtx(false)
	ctx.RenderText = func(string, map[string]string) string { t.Error("a task title went through mrkdwn"); return "" }
	title := "*not bold* and <https://x.test|a link>\nsecond\tline \x1b[31mred"
	lines := plainLines(Render([]Block{TaskCardBlock{Title: title, Status: "complete"}}, ctx, 80))
	if len(lines) != 1 {
		t.Fatalf("lines = %q, want one row: a newline in a title must not start a row", lines)
	}
	for _, want := range []string{"*not bold*", "<https://x.test|a link>"} {
		if !strings.Contains(lines[0], want) {
			t.Errorf("row = %q, want %q drawn literally", lines[0], want)
		}
	}
	if strings.Contains(lines[0], "\x1b") || strings.ContainsAny(lines[0], "\t") {
		t.Errorf("row = %q, control characters reached the screen", lines[0])
	}
}

func TestRenderTopLevelTaskCardIsTheTaskAloneWithItsParts(t *testing.T) {
	blocks := Parse(slackBlocks(t, `[`+taskWithDetailsOutputSources+`]`))
	if _, ok := blocks[0].(TaskCardBlock); !ok {
		t.Fatalf("Parse produced %T, want TaskCardBlock", blocks[0])
	}
	// The card is drawn whether or not the message's fold is open.
	for _, expanded := range []bool{false, true} {
		r, lines := renderPlan(t, blocks[0], expanded, 140)
		if len(r.FoldRows) != 0 {
			t.Errorf("expanded=%v: FoldRows = %v, a lone task does not fold", expanded, r.FoldRows)
		}
		if len(lines) != 4 || lines[0] != "● Read the runbook" ||
			!strings.HasPrefix(lines[1], "  checked ") || !strings.HasPrefix(lines[2], "  found ") || !strings.HasPrefix(lines[3], "  Sources: ") {
			t.Errorf("expanded=%v: lines = %q, want the title, details, output and sources, no chevron and no connector", expanded, lines)
		}
	}
}

func TestRenderPlanTaskPartsDrawOnlyWhenExpanded(t *testing.T) {
	plan := parseTaskJSON(t, taskWithDetailsOutputSources+`,{"type":"task_card","task_id":"t2","title":"Next","status":"pending"}`)
	_, collapsed := renderPlan(t, plan, false, 140)
	for _, l := range collapsed {
		for _, part := range []string{"checked", "found", "Sources"} {
			if strings.Contains(l, part) {
				t.Errorf("collapsed plan draws %q: %q", part, l)
			}
		}
	}
	_, lines := renderPlan(t, plan, true, 140)
	want := []string{
		"● Read the runbook",
		"│ checked <https://example.test/details|the details>",
		"│ found <https://example.test/output|the output>",
		"│ Sources: <https://example.test/source-a|Source A>, <https://example.test/source-b|Source B>",
		"│",
		"○ Next",
	}
	if got := lines[slices.Index(lines, "")+1:]; !slices.Equal(got, want) {
		t.Errorf("task rows:\n got %q\nwant %q", got, want)
	}

	// The last task's parts stand under a blank column 0, not the connector.
	_, last := renderPlan(t, parseTaskJSON(t, taskWithDetailsOutputSources), true, 140)
	for _, l := range last[slices.Index(last, "")+2:] {
		if !strings.HasPrefix(l, "  ") {
			t.Errorf("part of the last task = %q, want a blank column 0", l)
		}
	}
}

func slackBlocks(t *testing.T, blocksJSON string) slack.Blocks {
	t.Helper()
	var set slack.Blocks
	if err := json.Unmarshal([]byte(blocksJSON), &set); err != nil {
		t.Fatal(err)
	}
	return set
}

func parseTaskJSON(t *testing.T, tasks string) PlanBlock {
	t.Helper()
	var set slack.Blocks
	if err := json.Unmarshal([]byte(`[{"type":"plan","title":"P","tasks":[`+tasks+`]}]`), &set); err != nil {
		t.Fatal(err)
	}
	return Parse(set)[0].(PlanBlock)
}

func TestParsePlanKeepsDetailsOutputAndSources(t *testing.T) {
	task := parseTaskJSON(t, taskWithDetailsOutputSources).Tasks[0]
	if task.Title != "Read the runbook" || task.Status != "complete" {
		t.Errorf("task = %+v", task)
	}
	if got := RichTextToDrawnMrkdwn(task.Details); got != "checked <https://example.test/details|the details>" {
		t.Errorf("Details = %q", got)
	}
	if got := RichTextToDrawnMrkdwn(task.Output); got != "found <https://example.test/output|the output>" {
		t.Errorf("Output = %q", got)
	}
	wantSources := []TaskCardSource{{URL: "https://example.test/source-a", Text: "Source A"}, {URL: "https://example.test/source-b", Text: "Source B"}}
	if !reflect.DeepEqual(task.Sources, wantSources) {
		t.Errorf("Sources = %+v, want %+v", task.Sources, wantSources)
	}
}

// cmd/slk/rtm_handler.go re-marshals the decoded slack.Blocks of a
// message_changed event into the cache; a reload decodes them again. The
// plan must parse the same after the trip.
func TestPlanSurvivesTheMessageChangedRemarshal(t *testing.T) {
	raw := `{"blocks":[{"type":"plan","block_id":"p","title":"P (1 of 2 done)","tasks":[` +
		taskWithDetailsOutputSources + `,{"type":"task_card","task_id":"t2","title":"Next","status":"error"}]},
		{"type":"task_card","task_id":"t3","title":"Alone","status":"in_progress"}]}`
	var first struct{ Blocks slack.Blocks }
	if err := json.Unmarshal([]byte(raw), &first); err != nil {
		t.Fatal(err)
	}
	remarshaled, err := json.Marshal(first.Blocks)
	if err != nil {
		t.Fatal(err)
	}
	var again slack.Blocks
	if err := json.Unmarshal(remarshaled, &again); err != nil {
		t.Fatal(err)
	}
	want, got := Parse(first.Blocks), Parse(again)
	if !reflect.DeepEqual(want, got) {
		t.Errorf("parse after the trip differs:\nbefore %+v\nafter  %+v", want, got)
	}
	plan := got[0].(PlanBlock)
	if len(plan.Tasks) != 2 || len(plan.Tasks[0].Sources) != 2 || len(plan.Tasks[0].Details.Elements) == 0 || len(plan.Tasks[0].Output.Elements) == 0 {
		t.Errorf("the trip dropped part of the plan: %+v", plan)
	}
}
