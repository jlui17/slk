package claudesession

import (
	"encoding/json"
	"fmt"
	"strings"
)

// What the panel shows of a tool call past its one line, from fields the
// stream already carries: a command's output (the tool_result's text),
// an edit's lines (Edit's old_string and new_string, MultiEdit's edits,
// Write's content) and the to-do list (TodoWrite's todos). Each is
// capped, and only the newest maxRichItems items keep theirs: the panel
// draws no more than that.
const (
	maxOutputLines = 40
	maxOutputRunes = 4000
	maxDiffLines   = 60
	maxDiffSide    = 300 // lines of a side the line diff compares; past it, all of each side
	maxTodos       = 50
	maxTodoRunes   = 200
	maxRichItems   = 200
	maxWhole       = 2000
)

// Todo is one entry of TodoWrite's list.
type Todo struct {
	Text   string
	Status string // "pending", "in_progress" or "completed"
}

// toolFacts fills it from the tool call's input: an edit's diff and
// counts, the to-do list.
func (it *Item) toolFacts(name string, in map[string]any) {
	switch name {
	case "Bash":
		// The line has the command's first line, cut (toolLine): the
		// command whole is kept beside it when that is not all of it.
		if whole := cut(strings.TrimSpace(str(in["command"])), maxWhole); whole != it.Detail {
			it.Whole = whole
		}
	case "Edit":
		it.diff([][2]string{{str(in["old_string"]), str(in["new_string"])}})
	case "MultiEdit":
		var pairs [][2]string
		if edits, ok := in["edits"].([]any); ok {
			for _, e := range edits {
				if m, ok := e.(map[string]any); ok {
					pairs = append(pairs, [2]string{str(m["old_string"]), str(m["new_string"])})
				}
			}
		}
		it.diff(pairs)
	case "Write":
		it.diff([][2]string{{"", str(in["content"])}})
	case "TodoWrite":
		it.Todos = []Todo{}
		todos, _ := in["todos"].([]any)
		for _, t := range todos {
			m, ok := t.(map[string]any)
			if !ok || len(it.Todos) == maxTodos {
				continue
			}
			status := str(m["status"])
			if status != "in_progress" && status != "completed" {
				status = "pending"
			}
			text := strings.Join(strings.Fields(str(m["content"])), " ")
			it.Todos = append(it.Todos, Todo{Text: cut(text, maxTodoRunes), Status: status})
		}
	}
}

// result keeps a command's output from its tool_result block.
func (it *Item) result(b block) {
	if it.Tool != "Bash" {
		return
	}
	it.Output = outputText(b.Content)
	it.HasOutput = true
}

// outputText is a tool_result's text, its first maxOutputLines lines and
// maxOutputRunes characters; a line says how many more there were.
func outputText(raw json.RawMessage) string {
	var s string
	if json.Unmarshal(raw, &s) != nil {
		var parts []block
		if json.Unmarshal(raw, &parts) == nil {
			var texts []string
			for _, p := range parts {
				if p.Type == "text" {
					texts = append(texts, p.Text)
				}
			}
			s = strings.Join(texts, "\n")
		}
	}
	s = strings.TrimRight(s, "\n")
	lines := strings.Split(s, "\n")
	more := 0
	if len(lines) > maxOutputLines {
		more = len(lines) - maxOutputLines
		lines = lines[:maxOutputLines]
	}
	out := cut(strings.Join(lines, "\n"), maxOutputRunes)
	if more > 0 {
		out += fmt.Sprintf("\n… %d more lines", more)
	}
	return out
}

// diff sets the lines the pairs' edits remove and add, and their counts.
func (it *Item) diff(pairs [][2]string) {
	var lines []string
	for _, p := range pairs {
		d := lineDiff(splitLines(p[0]), splitLines(p[1]))
		for _, l := range d {
			switch l[0] {
			case '+':
				it.Added++
			case '-':
				it.Removed++
			}
		}
		lines = append(lines, d...)
	}
	if len(lines) > maxDiffLines {
		more := len(lines) - maxDiffLines
		lines = append(lines[:maxDiffLines:maxDiffLines], fmt.Sprintf(" … %d more lines", more))
	}
	for i, l := range lines {
		lines[i] = cut(l, 400)
	}
	it.Diff = strings.Join(lines, "\n")
}

func splitLines(s string) []string {
	if s == "" {
		return nil
	}
	return strings.Split(strings.TrimSuffix(s, "\n"), "\n")
}

// lineDiff is b against a, line by line: each line of both, "-" for one
// only a has, "+" for one only b has, " " for one both keep. Sides past
// maxDiffSide lines are not compared: all of a is removed, all of b
// added.
func lineDiff(a, b []string) []string {
	var out []string
	if len(a) > maxDiffSide || len(b) > maxDiffSide {
		for _, l := range a {
			out = append(out, "-"+l)
		}
		for _, l := range b {
			out = append(out, "+"+l)
		}
		return out
	}
	// lcs[i][j]: the longest common run of a[i:] and b[j:].
	lcs := make([][]int, len(a)+1)
	for i := range lcs {
		lcs[i] = make([]int, len(b)+1)
	}
	for i := len(a) - 1; i >= 0; i-- {
		for j := len(b) - 1; j >= 0; j-- {
			if a[i] == b[j] {
				lcs[i][j] = lcs[i+1][j+1] + 1
			} else {
				lcs[i][j] = max(lcs[i+1][j], lcs[i][j+1])
			}
		}
	}
	i, j := 0, 0
	for i < len(a) || j < len(b) {
		switch {
		case i < len(a) && j < len(b) && a[i] == b[j]:
			out = append(out, " "+a[i])
			i, j = i+1, j+1
		case i < len(a) && (j == len(b) || lcs[i+1][j] >= lcs[i][j+1]):
			out = append(out, "-"+a[i])
			i++
		default:
			out = append(out, "+"+b[j])
			j++
		}
	}
	return out
}

// thin drops what the items past the newest maxRichItems keep beyond
// their line.
func (t *Transcript) thin() {
	if n := len(t.Items) - maxRichItems - 1; n >= 0 {
		it := &t.Items[n]
		it.Output, it.HasOutput, it.Diff, it.Todos, it.Whole = "", false, "", nil, ""
	}
}

func str(v any) string {
	s, _ := v.(string)
	return s
}
