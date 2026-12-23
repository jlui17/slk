package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// What the session runs in the background (docs/fork.md, "What the
// session runs in the background"), where T3 Code has it and in its
// form: one quiet line at the transcript's end, above the box, while
// anything runs there, a rank under the Working line (grey, nothing
// turning). It has the transcript's own two shapes: a line that opens
// nothing is a tool call's line (the tool calls' icon, then the words),
// and a line that opens is a tool fold's (the chevron, then the words).
//
// One task is on the line itself, by its name and when it started, its
// kind before the name when it is not a command. When both do not fit,
// the page drops the time, and the line opens to its time, under the
// name or, when the name is cut too, beside the name whole (session.js,
// data-cut). More are counted by kind and fold under the line, one row
// each in the tool calls' grammar. r or a click opens it. The line goes
// when the work ends, and the end is a line of the transcript that says
// how it ended, in the same two shapes: it opens to its name whole when
// the page finds the name cut.
//
// What and Detail are the session's text: every one is escaped, and none
// is a tag, an attribute or an address.

// SessionWork is one thing the session runs in the background.
type SessionWork struct {
	Kind string // "command", "agent", "monitor" or "task"
	What string // the command, or what the agent or the task does
	// Started is its age ("started 12 min ago"), "" when it started while
	// slk was away.
	Started string
}

// SessionItemWork is the end of work in the background: Text says what
// ended and how, Detail what it was, Failed that it failed.
const SessionItemWork SessionItemKind = "work"

// sessionWorkUnknownIcon is a circled question mark in the panel's icons'
// size and stroke, for the line that does not know what runs: the tool
// icon there would read as one running command.
const sessionWorkUnknownIcon = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M6.4 6.6a1.6 1.6 0 1 1 2.4 1.4c-.5.3-.8.6-.8 1.2M8 11.3v.1"/></svg>`

// sessionWorkKinds is the kinds in the order the line counts them, each
// with its row's label; any other kind is a task.
var sessionWorkKinds = []struct{ kind, label string }{
	{"command", "Command"},
	{"agent", "Agent"},
	{"monitor", "Monitor"},
	{"task", "Task"},
}

// sessionWorkKind is kind as the line names it.
func sessionWorkKind(kind string) string {
	for _, k := range sessionWorkKinds {
		if k.kind == kind {
			return kind
		}
	}
	return "task"
}

// sessionWorkCount is the work counted by kind, "2 commands, 1 agent",
// each count held together so the line wraps between counts only.
func sessionWorkCount(work []SessionWork) string {
	var parts []string
	for _, k := range sessionWorkKinds {
		n := 0
		for _, w := range work {
			if sessionWorkKind(w.Kind) == k.kind {
				n++
			}
		}
		if n > 0 {
			parts = append(parts, strings.ReplaceAll(sessionPlural(n, k.kind), " ", "\u00a0"))
		}
	}
	return strings.Join(parts, ", ")
}

// sessionWorkRows is the work in the line's order: commands, agents,
// monitors, tasks, the oldest first in each.
func sessionWorkRows(work []SessionWork) []SessionWork {
	var out []SessionWork
	for _, k := range sessionWorkKinds {
		for _, w := range work {
			if sessionWorkKind(w.Kind) == k.kind {
				out = append(out, w)
			}
		}
	}
	return out
}

// sessionWorkHTML is the line: nothing with nothing running or once the
// session stopped; that slk does not know, after lines it missed.
//
// One task's line carries both shapes' marks, and the page shows the one
// that fits: the icon while its name and time fit the line, the chevron
// once it drops the time and so opens. Its time stands before its name in
// the markup, so that open it sits at the first line's end with the name
// wrapped around it.
func sessionWorkHTML(v SessionPanel) string {
	const says = "Running in the background: "
	icon, chev := sessionIcon("tool", ""), pinnedIcon("chevron", "sp-chev")
	switch {
	case !v.Running:
		return ""
	case v.WorkUnknown:
		return `<p class="sp-work" data-known="false">` + sessionWorkUnknownIcon + `<span class="sp-sumw">` + says + `not known, slk missed lines</span></p>`
	case len(v.Work) == 0:
		return ""
	}
	rows := sessionWorkRows(v.Work)
	if len(rows) == 1 {
		w, words := rows[0], says
		if kind := sessionWorkKind(w.Kind); kind != "command" {
			words += kind + " "
		}
		return `<details class="sp-group sp-workfold" data-fold="work" data-one="true"><summary class="sp-sum sp-work">` + chev + icon +
			`<span class="sp-sumw">` + words + `</span><span class="sp-what">` + sessionWorkAge(w) + sessionWorkWhatHTML(w) + `</span></summary></details>`
	}
	var b strings.Builder
	b.WriteString(`<details class="sp-group sp-workfold" data-fold="work"><summary class="sp-sum sp-work">` + chev +
		`<span class="sp-sumw">` + esc(says+sessionWorkCount(rows)) + `</span></summary><div class="sp-calls">`)
	for _, w := range rows {
		b.WriteString(`<p class="sp-tool">` + icon + `<b>` + sessionWorkLabel(w.Kind) + `</b>` + sessionWorkWhatHTML(w) + sessionWorkAge(w) + `</p>`)
	}
	b.WriteString(`</div></details>`)
	return b.String()
}

func sessionWorkLabel(kind string) string {
	for _, k := range sessionWorkKinds {
		if k.kind == sessionWorkKind(kind) {
			return k.label
		}
	}
	return ""
}

// sessionWorkWhatHTML is what a task is, each word in its own span: where
// the name wraps, the page breaks it between words only
// (session-work.css), where a browser left to itself breaks a command
// after a hyphen or a slash. An agent's task is the words it is, in the
// line's own face (sp-task); any other is in the code face, as the
// command it is. The end of work (sessionWorkEndHTML) is not told the
// kind, so what ended there is in the code face.
func sessionWorkWhatHTML(w SessionWork) string {
	if w.What == "" {
		return ""
	}
	open, end := ` <code>`, `</code>`
	if sessionWorkKind(w.Kind) == "agent" {
		open, end = ` <span class="sp-task">`, `</span>`
	}
	var b strings.Builder
	b.WriteString(open)
	for i, word := range strings.Split(w.What, " ") {
		if i > 0 {
			b.WriteString(" ")
		}
		if word != "" {
			b.WriteString(`<span class="sp-w">` + esc(word) + `</span>`)
		}
	}
	b.WriteString(end)
	return b.String()
}

func sessionWorkAge(w SessionWork) string {
	if w.Started == "" {
		return ""
	}
	return ` <span class="sp-n">` + esc(w.Started) + `</span>`
}

// sessionWorkEndHTML is the end of work in the background as a line of
// the transcript, the item at index at: the tool icon, or the failure's
// triangle, in the place the background line has its icon, then the
// words (a failure's in amber), a colon as the background line has one,
// and what it was. It carries the chevron too: the page shows it in the
// icon's place when the name is cut (a failure's in amber), and the line
// then opens to the name whole (session.js, fitWork).
func sessionWorkEndHTML(it SessionItem, at int) string {
	mark, words, failed := sessionIcon("tool", ""), `<span class="sp-endw">`, ""
	if it.Failed {
		mark, words, failed = pinnedIcon(string(pinned.ShapeTriangle), ""), `<span class="sp-endw sp-failed">`, ` data-failed="true"`
	}
	text, what := esc(it.Text), sessionWorkWhatHTML(SessionWork{What: it.Detail})
	if what != "" {
		text += ":"
	}
	return fmt.Sprintf(`<details class="sp-group sp-workend" data-fold="w%d"%s><summary class="sp-sum">%s%s%s%s</span>%s</summary></details>`,
		at, failed, pinnedIcon("chevron", "sp-chev"), mark, words, text, what)
}
