package claudesession

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

// The fake's "work in steps": a command keeps its output, an edit its
// line diff and counts, TodoWrite its list, each from the stream.
func TestTranscript_ToolFacts(t *testing.T) {
	tr, _ := replay(t, "steps", nil)
	byTool := map[string][]Item{}
	for _, it := range tr.Items {
		if it.Kind == ItemTool {
			byTool[it.Tool] = append(byTool[it.Tool], it)
		}
	}
	bash := byTool["Bash"]
	if len(bash) != 3 || !bash[0].HasOutput || !strings.HasSuffix(bash[0].Output, "ok  \texample.com/project/internal/cache\t0.412s") || strings.Count(bash[0].Output, "\n") != 17 {
		t.Errorf("go test's output: %+v", bash)
	}
	if !bash[1].Failed || !strings.Contains(bash[1].Output, "unreachable code") {
		t.Errorf("go vet failed with its output: %+v", bash[1])
	}
	edit := byTool["Edit"]
	if len(edit) != 1 || edit[0].Added != 2 || edit[0].Removed != 1 || edit[0].Diff != " func Hit(key string) bool {\n-\treturn m[key] != nil\n+\te := m[key]\n+\treturn e != nil && !e.stale()\n }" {
		t.Errorf("the edit's lines: %+v", edit)
	}
	todos := byTool["TodoWrite"]
	if len(todos) != 3 || len(todos[0].Todos) != 4 || todos[0].Todos[1] != (Todo{Text: "Fix the stale entry", Status: "in_progress"}) || todos[2].Todos[3].Status != "completed" {
		t.Errorf("the to-do lists: %+v", todos)
	}
	if byTool["Read"][0].HasOutput || byTool["Read"][0].Output != "" {
		t.Errorf("a Read keeps its output: %+v", byTool["Read"][0])
	}
}

// What a call keeps is capped: output lines and characters, diff lines,
// to-dos and their words; only the newest maxRichItems items keep any.
func TestTranscript_ToolFactsAreCapped(t *testing.T) {
	long := strings.Repeat("line\n", 100)
	if out := outputText(mustJSON(long)); strings.Count(out, "\n") != maxOutputLines || !strings.HasSuffix(out, "… 60 more lines") {
		t.Errorf("100 lines kept as %q", out)
	}
	if out := outputText(mustJSON(strings.Repeat("x", 10000))); len([]rune(out)) != maxOutputRunes {
		t.Errorf("10,000 characters kept as %d", len([]rune(out)))
	}
	if out := outputText(json.RawMessage(`[{"type":"text","text":"a"},{"type":"image"},{"type":"text","text":"b"}]`)); out != "a\nb" {
		t.Errorf("a list of blocks kept as %q", out)
	}
	var it Item
	it.toolFacts("Write", map[string]any{"content": long})
	if it.Added != 100 || strings.Count(it.Diff, "\n") != maxDiffLines || !strings.HasSuffix(it.Diff, "… 40 more lines") {
		t.Errorf("a write of 100 lines: +%d, %d diff lines", it.Added, strings.Count(it.Diff, "\n"))
	}
	var big Item
	big.toolFacts("Edit", map[string]any{"old_string": strings.Repeat("a\n", 400), "new_string": strings.Repeat("b\n", 400)})
	if big.Added != 400 || big.Removed != 400 {
		t.Errorf("a 400-line edit counts +%d -%d", big.Added, big.Removed)
	}
	var todos []any
	for i := range 80 {
		todos = append(todos, map[string]any{"content": strings.Repeat("w", 500), "status": fmt.Sprint(i)})
	}
	var td Item
	td.toolFacts("TodoWrite", map[string]any{"todos": todos})
	if len(td.Todos) != maxTodos || len([]rune(td.Todos[0].Text)) != maxTodoRunes || td.Todos[0].Status != "pending" {
		t.Errorf("80 to-dos kept as %d, the first %+v", len(td.Todos), td.Todos[0])
	}
	tr := NewTranscript(fixtureKey, "/work", "first", t0)
	for range maxRichItems + 5 {
		tr.add(Item{Kind: ItemTool, Tool: "Bash", Output: "kept", HasOutput: true, Diff: "+x", Todos: []Todo{{Text: "t"}}})
	}
	for i, it := range tr.Items {
		rich := it.HasOutput || it.Diff != "" || it.Todos != nil
		if newest := i >= len(tr.Items)-maxRichItems; rich != (newest && it.Kind == ItemTool) {
			t.Fatalf("item %d of %d keeps its facts: %v", i, len(tr.Items), rich)
		}
	}
}

func mustJSON(s string) json.RawMessage {
	b, _ := json.Marshal(s)
	return b
}
