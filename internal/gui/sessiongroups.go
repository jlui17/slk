package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// The transcript's tool calls as T3 Code's chat timeline draws them
// (docs/fork.md, "The session panel's tool calls"): a run of two or more
// tool calls between two other items folds into one summary row that
// says what happened ("Read 3 files, ran 2 commands"); the reader opens
// it with a click or o. What needs the reader never folds: the ask's
// card is in the dock, an answer or an error breaks a run, a failed call
// shows on the summary row by a triangle and a word, and the call that
// runs now stays below its fold. A command's output and an edit's lines
// fold under its line. The newest to-do list is one checklist where its
// latest update stands.
//
// Every fold names its key in data-fold, from the item's place in the
// whole transcript (Earlier and its index), which a redraw keeps: the
// page keeps which folds the reader opened (session.js).

// SessionTodo is one entry of the to-do list.
type SessionTodo struct {
	Text   string
	Status string // "pending", "in_progress" or "completed"
}

// sessionItemsHTML is the transcript's items: tool calls in runs, the
// newest to-do list as a checklist, every other item as its line.
func sessionItemsHTML(v SessionPanel) string {
	items := v.Items
	// A turn runs: its last call, at the transcript's end, runs now (or
	// waits on the ask).
	live := v.Word.Kind == pinned.KindSessionWorking || v.Ask != nil
	// No process runs a halted or stopped session: nothing of it is in
	// progress, and the line where slk lost it waits for the reader.
	idle := v.Halted != nil || v.Stopped != nil
	todo, lost := -1, -1
	for i, it := range items {
		if it.Kind == SessionItemTool && it.Todos != nil {
			todo = i
		}
		if it.Kind == SessionItemLost {
			lost = i
		}
	}
	var b strings.Builder
	for i := 0; i < len(items); {
		switch {
		case i == todo:
			b.WriteString(sessionTodosHTML(items[i].Todos, idle))
			i++
			continue
		case i == lost:
			b.WriteString(sessionLostHTML(items[i], v.Halted != nil))
			i++
			continue
		case items[i].Kind == SessionItemWork:
			b.WriteString(sessionWorkEndHTML(items[i], i)) // sessionwork.go
			i++
			continue
		case items[i].Kind == SessionItemYou && (items[i].BySlk || items[i].Note != ""):
			b.WriteString(sessionYouHTML(items[i], v.Earlier+i)) // sessionpanel.go
			i++
			continue
		case items[i].Kind != SessionItemTool:
			b.WriteString(sessionItemHTML(items[i]))
			i++
			continue
		}
		j := i
		for j < len(items) && items[j].Kind == SessionItemTool && j != todo {
			j++
		}
		run, now := items[i:j], -1
		if live && j == len(items) {
			run, now = run[:len(run)-1], j-1
		}
		b.WriteString(sessionRunHTML(v.Earlier+i, run))
		if now >= 0 {
			b.WriteString(sessionToolHTML(items[now], v.Earlier+now))
		}
		i = j
	}
	return b.String()
}

// sessionRunHTML is a run of tool calls from the transcript's item at:
// one call as its line, more under their summary row.
func sessionRunHTML(at int, run []SessionItem) string {
	if len(run) < 2 {
		var b strings.Builder
		for k, it := range run {
			b.WriteString(sessionToolHTML(it, at+k))
		}
		return b.String()
	}
	failed := 0
	for _, it := range run {
		if it.Failed {
			failed++
		}
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<details class="sp-group" data-fold="g%d"><summary class="sp-sum">%s<span class="sp-sumw">%s</span>`, at, pinnedIcon("chevron", "sp-chev"), esc(sessionToolSummary(run)))
	if failed > 0 {
		b.WriteString(`<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + fmt.Sprintf("%d failed", failed) + `</span>`)
	}
	b.WriteString(`</summary><div class="sp-calls">`)
	for k, it := range run {
		b.WriteString(sessionToolHTML(it, at+k))
	}
	b.WriteString(`</div></details>`)
	return b.String()
}

// sessionToolHTML is one tool call: its line (its name, what it acts
// on, an edit's counts, a failure), then its output or its lines folded.
func sessionToolHTML(it SessionItem, at int) string {
	var b strings.Builder
	b.WriteString(`<p class="sp-tool">` + sessionToolIcon(it.Tool) + `<b>` + esc(it.Tool) + `</b>` + sessionDetailHTML(it.Detail))
	if it.Added > 0 || it.Removed > 0 {
		fmt.Fprintf(&b, `<span class="sp-stat"><span class="sp-add">+%d</span> <span class="sp-del">−%d</span></span>`, it.Added, it.Removed)
	}
	if it.Failed {
		b.WriteString(`<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `failed</span>`)
	}
	b.WriteString(`</p>`)
	if it.HasOutput {
		if it.Output == "" {
			b.WriteString(`<p class="sp-noout">No output.</p>`)
		} else {
			fmt.Fprintf(&b, `<details class="sp-fold" data-fold="o%d"><summary class="sp-foldsum">%sOutput <span class="sp-n">%s</span></summary><pre class="sp-outtext">%s</pre></details>`,
				at, pinnedIcon("chevron", "sp-chev"), esc(sessionPlural(strings.Count(it.Output, "\n")+1, "line")), esc(it.Output))
		}
	}
	if it.Diff != "" {
		fmt.Fprintf(&b, `<details class="sp-fold" data-fold="d%d"><summary class="sp-foldsum">%sChanges</summary>%s</details>`, at, pinnedIcon("chevron", "sp-chev"), sessionDiffHTML(it.Diff))
	}
	return b.String()
}

// sessionAgentTools is the tools whose call starts an agent.
var sessionAgentTools = []string{"Task", "Agent"}

// sessionToolIcon is a tool call's icon: the tool calls' own, but for a
// call that starts an agent the mark an agent's work in the background
// wears (sessionWorkIcon), so the call and the row of what it started,
// which can stand a few lines apart, look alike.
func sessionToolIcon(tool string) string {
	if containsString(sessionAgentTools, tool) {
		return sessionWorkIcon("agent")
	}
	return sessionIcon("tool", "")
}

// sessionDiffHTML is an edit's lines in the Markdown's diff block: a
// removed line (-) and an added one (+) keep their sign and their ground.
func sessionDiffHTML(diff string) string {
	var b strings.Builder
	b.WriteString(`<div class="md-code sp-diff"><pre><code>`)
	for _, line := range strings.Split(diff, "\n") {
		cls := "d-ctx"
		switch {
		case strings.HasPrefix(line, "+"):
			cls = "d-add"
		case strings.HasPrefix(line, "-"):
			cls = "d-del"
		}
		b.WriteString(`<span class="` + cls + `">` + esc(line) + `</span>`)
	}
	b.WriteString(`</code></pre></div>`)
	return b.String()
}

// sessionTodosHTML is the to-do list: each entry with its state's shape
// (a check done, an open arc in progress, a ring to do) and its words.
// idle says no process runs the session: the entry it left in progress
// is one still to do, so nothing in a halted or stopped panel wears the
// mark of work going on.
func sessionTodosHTML(todos []SessionTodo, idle bool) string {
	done := 0
	for _, t := range todos {
		if t.Status == "completed" {
			done++
		}
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="sp-todos" role="group" aria-label="To-do list"><p class="sp-todoh">To-do list <span class="sp-n">%d of %d done</span></p><ul>`, done, len(todos))
	for _, t := range todos {
		shape, word, status := pinned.ShapeRing, "To do", t.Status
		switch {
		case status == "completed":
			shape, word = pinned.ShapeCheck, "Done"
		case status == "in_progress" && idle:
			status = "pending"
		case status == "in_progress":
			shape, word = pinned.ShapeArc, "In progress"
		}
		fmt.Fprintf(&b, `<li data-status="%s"><span class="sp-todomark" role="img" aria-label="%s">%s</span><span>%s</span></li>`, esc(status), word, pinnedIcon(string(shape), ""), esc(t.Text))
	}
	b.WriteString(`</ul></div>`)
	return b.String()
}

// sessionToolWords is how a run's summary words each tool Claude Code
// reports: its phrase for one and for more, and whether it counts the
// distinct things it acted on (files) rather than its calls.
var sessionToolWords = []struct {
	tools     []string
	one, more string
	distinct  bool
}{
	{[]string{"Read"}, "read 1 file", "read %d files", true},
	{[]string{"Edit", "MultiEdit"}, "edited 1 file", "edited %d files", true},
	{[]string{"Write"}, "wrote 1 file", "wrote %d files", true},
	{[]string{"NotebookEdit"}, "edited 1 notebook", "edited %d notebooks", true},
	{[]string{"Bash"}, "ran 1 command", "ran %d commands", false},
	{[]string{"Grep", "Glob"}, "searched 1 time", "searched %d times", false},
	{[]string{"WebFetch"}, "fetched 1 page", "fetched %d pages", false},
	{[]string{"WebSearch"}, "searched the web 1 time", "searched the web %d times", false},
	{sessionAgentTools, "started 1 agent", "started %d agents", false},
	{[]string{"Monitor"}, "started 1 monitor", "started %d monitors", false},
	{[]string{"TodoWrite"}, "updated the to-do list", "updated the to-do list %d times", false},
}

// sessionToolSummary is a run's summary row in words, every call
// counted: "Read 3 files, ran 2 commands, used 1 other tool".
func sessionToolSummary(run []SessionItem) string {
	var parts []string
	known := map[string]bool{}
	for _, w := range sessionToolWords {
		n := 0
		seen := map[string]bool{}
		for _, it := range run {
			if !containsString(w.tools, it.Tool) {
				continue
			}
			known[it.Tool] = true
			if w.distinct && it.Detail != "" {
				if seen[it.Detail] {
					continue
				}
				seen[it.Detail] = true
			}
			n++
		}
		switch {
		case n == 1:
			parts = append(parts, w.one)
		case n > 1:
			parts = append(parts, fmt.Sprintf(w.more, n))
		}
	}
	other := 0
	for _, it := range run {
		if !known[it.Tool] {
			other++
		}
	}
	switch {
	case other == 1:
		parts = append(parts, "used 1 other tool")
	case other > 1:
		parts = append(parts, fmt.Sprintf("used %d other tools", other))
	}
	s := strings.Join(parts, ", ")
	return strings.ToUpper(s[:1]) + s[1:]
}

func containsString(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
