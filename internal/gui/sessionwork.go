package gui

import (
	"fmt"
	"hash/fnv"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// What the session runs in the background (docs/fork.md, "What the
// session runs in the background"), where T3 Code has it and in its
// form: one quiet line at the transcript's end, above the box, while
// anything runs there, a rank under the line that says what runs now
// (grey, nothing turning). It has the transcript's own shape: its
// work's icon, then the words, and on a line that opens a chevron at
// the line's end (sessiongroups.go). The icon is the work's kind's: the
// tool calls' for a command, Claude's mark for an agent, a pulse for a
// monitor, a box for a task (sessionWorkIcon).
//
// One task is on the line itself, by its name and when it started, its
// kind before the name when it is not a command. When both do not fit,
// the page drops the time, and the line opens to its time, under the
// name or, when the name is cut too, beside the name whole (session.js,
// data-cut). More are counted and fold under the line: the line is one
// line whatever runs, as a run's row is, with two counts and how many
// others ("3 commands, 2 agents and 4 others") and every kind in its
// title. No count is cut: where the line is too narrow for that, the
// page says the first shorter form that fits whole (sessionWorkCount).
// Each has a row under it, which is a tool call's line
// (sessiongroups.go): its kind, its name on that one line, cut at the
// line's end, and when it started; a row whose name is cut opens in
// place, its name wrapped whole around its time, to the row's end. A
// row names its work's kind where a
// call's line has a verb: it is a thing that runs, which the line above
// it counted by that kind, and not an act that is done. r or a click
// opens the list. The line goes when the work ends, and the end is a
// line of the transcript that says how it ended, in the same shape: it
// opens to its name whole when the page finds the name cut. A name is
// in the line's own face and ink, as what a tool call acts on is, and
// whole in its title.
//
// What and Detail are the session's text: every one is escaped, and none
// is a tag or an address.

// SessionWork is one thing the session runs in the background.
type SessionWork struct {
	Kind string // "command", "agent", "monitor" or "task"
	What string // the command, or what the agent or the task does
	// Started is its age ("12 min ago"), "" when it started while slk was
	// away.
	Started string
	// ID tells it from the other work across draws (Claude Code's task
	// id): a row the reader opened stays open by it.
	ID string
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

// sessionWorkCount is the work counted by kind. whole names every kind:
// "3 commands, 2 agents, 2 monitors, 2 tasks". forms are what the line
// may say, the longest first, and the page says the first that fits the
// line whole (session.js, fitForms), so no count is cut inside a clause:
// the first two kinds and how many others, as a run's row says its
// calls (sessionToolSummary), "3 commands, 2 agents and 4 others"; the
// first kind and the others, "3 commands and 6 others"; how many in
// all, "9 tasks", Claude Code's own word for whatever runs in the
// background. Each is shorter than the one before it (sessionShorter).
// Work of one kind is counted by that kind alone, "9 commands": the
// line never says a bare number.
//
// The others are "others" here and "performed 4 other actions" in a
// run's row: this line lists things, that one says acts, and each ends
// its own list.
func sessionWorkCount(work []SessionWork) (forms []string, whole string) {
	var parts []string
	var counts []int
	for _, k := range sessionWorkKinds {
		n := 0
		for _, w := range work {
			if sessionWorkKind(w.Kind) == k.kind {
				n++
			}
		}
		if n > 0 {
			parts, counts = append(parts, sessionPlural(n, k.kind)), append(counts, n)
		}
	}
	whole = strings.Join(parts, ", ")
	if len(parts) <= 2 {
		forms = append(forms, strings.Join(parts, " and "))
	} else {
		forms = append(forms, parts[0]+", "+parts[1]+" and "+sessionPlural(len(work)-counts[0]-counts[1], "other"))
	}
	if len(parts) > 1 {
		forms = append(forms, parts[0]+" and "+sessionPlural(len(work)-counts[0], "other"), sessionPlural(len(work), "task"))
	}
	return sessionShorter(forms), whole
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

// sessionWorkIcon is the mark of work of one kind, on its line, its row
// and its end: a kind has its own, so a list of rows does not read as
// so many commands. A command wears the tool calls' icon, which reads
// as a prompt; an agent is a Claude at work and wears Claude's mark,
// the panel's own; a monitor a pulse; a task a box. The transcript's
// own calls that start an agent and a monitor wear the same
// (sessionToolIcon).
func sessionWorkIcon(kind string) string {
	switch sessionWorkKind(kind) {
	case "command":
		return sessionIcon("tool", "")
	case "agent":
		return pinnedIcon("claude", "")
	case "monitor":
		return sessionIcon("monitor", "")
	}
	return sessionIcon("task", "")
}

// sessionWorkHTML is the line: nothing with nothing running or once the
// session stopped; that slk does not know, after lines it missed.
//
// A line of more than one wears the icon of the kind it counts first.
// One task's line has its chevron only once the page drops its time and
// it so opens. Its time stands before its name in the markup, so that
// open it sits at the first line's end with the name wrapped around it.
func sessionWorkHTML(v SessionPanel) string {
	const says = "Running in the background: "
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
		return `<details class="sp-group sp-workfold" data-fold="work" data-one="true"><summary class="sp-sum sp-work">` + sessionWorkIcon(w.Kind) +
			`<span class="sp-sumw">` + words + `</span><span class="sp-what">` + sessionWorkAge(w) + sessionWorkWhatHTML(w) + `</span>` + sessionChevron + `</summary></details>`
	}
	forms, whole := sessionWorkCount(rows)
	var b strings.Builder
	b.WriteString(`<details class="sp-group sp-workfold" data-fold="work"><summary class="sp-sum sp-work">` + sessionWorkIcon(rows[0].Kind) +
		`<span class="sp-sumw" title="` + esc(says+whole) + `">` + says + sessionFormsHTML(forms) + `</span>` + sessionChevron + `</summary><div class="sp-calls">`)
	for _, w := range rows {
		b.WriteString(sessionWorkRowHTML(w))
	}
	b.WriteString(`</div></details>`)
	return b.String()
}

// sessionWorkRowHTML is one row of the list: a tool call's line
// (sessionCallHTML) that says the work's kind, its name and when it
// started. It holds nothing its line does not say, so it opens only
// when the page finds its name cut (session.js, fitCalls): then in
// place, its name wrapped whole. Its time stands before its name in the
// markup, as the one task's does on the line, so that open it sits at
// the first line's end and the name's other lines run under it to the
// row's end. Its fold's key is of the work's ID
// (data-fold b…), so the row the reader opened is the one that stays
// open as other work ends.
func sessionWorkRowHTML(w SessionWork) string {
	id := fnv.New32a()
	id.Write([]byte(w.ID))
	what := ""
	if w.What != "" {
		what = ` <span class="sp-det" title="` + esc(w.What) + `">` + sessionWordsHTML(w.What) + `</span>`
	}
	return fmt.Sprintf(`<details class="sp-call" data-fold="b%08x"><summary class="sp-sum">%s<span class="sp-verb">%s</span><span class="sp-what">%s%s</span>%s</summary></details>`,
		id.Sum32(), sessionWorkIcon(w.Kind), sessionWorkLabel(w.Kind), sessionWorkAge(w), what, sessionChevron)
}

func sessionWorkLabel(kind string) string {
	for _, k := range sessionWorkKinds {
		if k.kind == sessionWorkKind(kind) {
			return k.label
		}
	}
	return ""
}

// sessionWorkWhatHTML is what a task is, on the background line and on
// an end's, in the line's own face (sp-task) and whole in its title,
// each word in its own span (sessionWordsHTML).
func sessionWorkWhatHTML(w SessionWork) string {
	if w.What == "" {
		return ""
	}
	return ` <span class="sp-task" title="` + esc(w.What) + `">` + sessionWordsHTML(w.What) + `</span>`
}

func sessionWorkAge(w SessionWork) string {
	if w.Started == "" {
		return ""
	}
	return ` <span class="sp-n">` + esc(w.Started) + `</span>`
}

// sessionWorkEndHTML is the end of work in the background as a line of
// the transcript, the item at index at: its work's icon in the place
// the background line has its icon, then the words, a colon as the
// background line has one, and what it was, set as that line sets it.
// One that failed has the failure's triangle at the start of its words,
// both in amber, as a failed tool call has it beside its word: that is
// its one mark, whether its name fits the line or is cut. It ends with
// the chevron, which the page leaves out until the name is cut: the
// line then opens to the name whole (session.js, fitWork).
func sessionWorkEndHTML(it SessionItem, at int) string {
	mark, words, failed := sessionWorkIcon(it.WorkKind), `<span class="sp-endw">`, ""
	if it.Failed {
		words, failed = `<span class="sp-endw sp-failed">`+pinnedIcon(string(pinned.ShapeTriangle), ""), ` data-failed="true"`
	}
	text, what := esc(it.Text), sessionWorkWhatHTML(SessionWork{Kind: it.WorkKind, What: it.Detail})
	if what != "" {
		text += ":"
	}
	return fmt.Sprintf(`<details class="sp-group sp-workend" data-fold="w%d"%s><summary class="sp-sum">%s%s%s</span>%s%s</summary></details>`,
		at, failed, mark, words, text, what, sessionChevron)
}
