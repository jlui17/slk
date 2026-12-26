package gui

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/gammons/slk/internal/pinned"
)

// The transcript's tool calls as T3 Code's chat timeline draws them
// (docs/fork.md, "The session panel's tool calls"): a call is one quiet
// line, the icon of what it does and a sentence ("Ran go test ./..."),
// and a run of two or more between two other items folds into one row
// that says two of its kinds and how many other actions ("Edited 1
// file, ran 2 commands and performed 3 other actions"); the reader
// opens either with a click or o. Every line keeps its icon at its
// start; one that opens has a chevron at its end, which the page shows
// under the pointer, under the keys and while the line is open
// (session-tools.css). A call's line opens in place: its words wrap to
// what it acts on, whole, said once, and under them is what it holds
// past the line, a command's output, an edit's lines. What needs the
// reader never folds: the ask's card is in the dock, an answer or an
// error breaks a run, and a failed call shows on its line and on its
// run's row by a triangle and a word. A call that ran when the reader
// interrupted the turn was stopped, and says so in the line's own ink:
// his interrupt is no failure.
//
// A turn has one tasks row (sessionTasksOf): it stands where the turn's
// first to-do update came, says the list as the last update left it
// ("Tasks 3/4" and the step in progress) and opens to the list. It is a
// status, the one line of the transcript whose words a later line of
// the session rewrites; no update is a line of its own, none is under a
// run's row and no row counts one.
//
// The reader's answer to an ask stands before the call it answered
// (sessionAnswersFirst): "Allowed: run git push" is above the run it
// allowed.
//
// While a turn runs, one line at the transcript's end says what it does
// now (sessionNowHTML): the call at the end, in the present, or that it
// thinks. Every line of a call has one height, so that line becomes the
// finished call's in place and the next one comes under it: nothing
// above the transcript's end moves as a turn goes on. It is the
// transcript's last line, under the line of the background work
// (sessionwork.go): the turn's end takes the last line away, and no
// line that stays changes its place.
//
// Every fold names its key in data-fold, from the item's place in the
// whole transcript (Earlier and its index), which a redraw keeps: the
// page keeps which folds the reader opened (session.js).

// SessionTodo is one entry of the to-do list.
type SessionTodo struct {
	Text   string
	Status string // "pending", "in_progress" or "completed"
}

// sessionItemsHTML is the transcript's items: tool calls in runs, every
// other item as its line, each turn's line where the turn began
// (sessionturns.go), and at the end what a running turn does now.
func sessionItemsHTML(v SessionPanel) (lines, now string) {
	items := sessionAnswersFirst(v.Items)
	// A turn runs: its last call, at the transcript's end, runs now (or
	// waits on the ask).
	live := v.Word.Kind == pinned.KindSessionWorking || v.Ask != nil
	lost := -1
	for i, it := range items {
		if it.Kind == SessionItemLost {
			lost = i
		}
	}
	tasks := sessionTasksOf(items)
	asked, behind := sessionAskedAt(v, items)
	// The call at the end runs now. One that has failed is done: it has
	// its line, with the failure on it.
	runs := func(k int) bool {
		it := items[k]
		return live && k == len(items)-1 && it.Kind == SessionItemTool && !it.denied && it.Tool != sessionTasksTool && !it.Failed && !it.Stopped
	}
	said := sessionSaidByLine(v, items)                                                                // sessionturns.go
	above, under, shut, folded := sessionTurnsAt(v, items, said, len(items) > 0 && runs(len(items)-1)) // sessionturns.go
	var b strings.Builder
	for i := 0; i < len(items); {
		b.WriteString(shut[i])
		if !folded[i] {
			b.WriteString(PartLine)
		}
		b.WriteString(above[i])
		switch {
		case said[i]:
		case i == lost:
			b.WriteString(sessionLostHTML(items[i], v.Halted != nil))
		case items[i].Kind == SessionItemWork:
			b.WriteString(sessionWorkEndHTML(items[i], i)) // sessionwork.go
		case items[i].Kind == SessionItemYou && (items[i].BySlk || items[i].Note != ""):
			b.WriteString(sessionYouHTML(items[i], v.Earlier+i)) // sessionpanel.go
		case items[i].Kind == SessionItemAnswer:
			b.WriteString(sessionAnswerHTML(v, items[i]))
		case items[i].Kind != SessionItemTool:
			b.WriteString(sessionItemHTML(items[i]))
		default:
			// A run ends where a turn's line stands above the next call,
			// where a turn's fold ends, and at the turn's tasks row.
			j := i + 1
			for j < len(items) && items[j].Kind == SessionItemTool && above[j] == "" && shut[j] == "" {
				j++
			}
			var run []SessionItem
			var ats []int
			flush := func() {
				b.WriteString(sessionRunHTML(v, ats, run))
				run, ats = nil, nil
			}
			for k := i; k < j; k++ {
				switch it := items[k]; {
				case it.denied:
				case it.Tool == sessionTasksTool:
					if last, ok := tasks[k]; ok {
						flush()
						b.WriteString(sessionCallHTML(v, items[last], v.Earlier+k))
					}
				case it.Failed || it.Stopped:
					// It is done: it has its line, with how it ended on it.
					run, ats = append(run, it), append(ats, v.Earlier+k)
				case k >= asked && k < behind:
					// It has not run: it waits on the open ask, or behind
					// the call that does. The line at the end says so.
				case runs(k):
					now = sessionNowHTML(v, &items[k], false)
				default:
					run, ats = append(run, it), append(ats, v.Earlier+k)
				}
			}
			flush()
			i = j - 1
		}
		b.WriteString(under[i])
		i++
	}
	b.WriteString(shut[len(items)] + PartLine)
	b.WriteString(above[len(items)])
	if now == "" && live {
		now = sessionNowHTML(v, nil, len(items) > 0 && items[len(items)-1].Coming)
	}
	return b.String(), now
}

// sessionAnswersFirst is items with each of the reader's answers before
// the call it answered. The transcript has the answer after the call
// that asked; the panel says "Allowed: run git push" above the run it
// allowed. The call is the nearest one before the answer, in its turn,
// with its tool and what it acts on that has no answer yet: a message's
// later calls, which wait behind the one that asks, stand between the
// two. A call he
// denied did not run: his answer's line says so, and the call has no
// line of its own.
func sessionAnswersFirst(items []SessionItem) []SessionItem {
	out := append([]SessionItem(nil), items...)
	for i := 1; i < len(out); i++ {
		a := out[i]
		if a.Kind != SessionItemAnswer {
			continue
		}
		for j := i - 1; j >= 0 && !sessionTurnStart(out[j]); j-- {
			c := out[j]
			if c.Kind != SessionItemTool || c.Tool != a.Tool || c.Detail != a.Detail || sessionAnswered(out, j) {
				continue
			}
			c.denied = !strings.HasPrefix(a.Text, "Allowed")
			copy(out[j+2:i+1], out[j+1:i])
			out[j], out[j+1] = a, c
			break
		}
	}
	return out
}

// sessionTurnStart says a turn's calls end at it, looking back: the
// reader's message, or the end of the turn before. An answer and an ask
// look for their call no further.
func sessionTurnStart(it SessionItem) bool {
	return it.Kind == SessionItemYou || it.Kind == SessionItemTurn || it.Kind == SessionItemInfo
}

// sessionAnswered says the call at j stands under the reader's answer
// to it (sessionAnswersFirst).
func sessionAnswered(items []SessionItem, j int) bool {
	return j > 0 && items[j-1].Kind == SessionItemAnswer && items[j-1].Tool == items[j].Tool && items[j-1].Detail == items[j].Detail
}

// sessionAskedAt is the calls that wait on the open ask, items[asked:behind]:
// the call the ask is about (the last one of this turn with its tool
// and what it acts on that has no answer and no result's failure), and
// the calls that stand straight after it, which the same message made
// and Claude Code has not come to. None of them has run, so none is
// drawn as done; the line at the transcript's end says what the ask
// wants (sessionNowHTML). Both are len(items) with no ask, and when the
// ask's call is not among the items.
func sessionAskedAt(v SessionPanel, items []SessionItem) (asked, behind int) {
	if v.Ask == nil {
		return len(items), len(items)
	}
	for k := len(items) - 1; k >= 0 && !sessionTurnStart(items[k]); k-- {
		if it := items[k]; it.Kind != SessionItemTool || it.Tool != v.Ask.Tool || it.Detail != v.Ask.Detail || it.Failed || it.Stopped || sessionAnswered(items, k) {
			continue
		}
		behind = k + 1
		for behind < len(items) && items[behind].Kind == SessionItemTool {
			behind++
		}
		return k, behind
	}
	return len(items), len(items)
}

// sessionTasksTool is the tool whose call updates the to-do list.
const sessionTasksTool = "TodoWrite"

// sessionTasksOf is each turn's tasks row: the index of the turn's first
// to-do update, where the row stands, to the index of its last, whose
// list the row shows. A turn is from the reader's message, or the end
// of the turn before, to the next.
func sessionTasksOf(items []SessionItem) map[int]int {
	rows := map[int]int{}
	first := -1
	for i, it := range items {
		switch {
		case it.Kind == SessionItemYou || it.Kind == SessionItemTurn || it.Kind == SessionItemInfo:
			first = -1
		case it.Kind == SessionItemTool && it.Tool == sessionTasksTool && it.Todos != nil:
			if first < 0 {
				first = i
			}
			rows[first] = i
		}
	}
	return rows
}

// sessionNowHTML is the line at the transcript's end that says what a
// running turn does now: the call that runs (its sentence in the
// present, as T3 Code holds it until the next line comes), or with none
// that it thinks, or while a text comes (writes) that it writes, each
// after the turning arc, the one thing that turns in the transcript.
// While an ask is open the line says what the ask
// wants to do, under that tool's icon, and nothing turns: the card in
// the dock asks. It is worded from the ask, the one thing that says
// which call waits: the transcript's last call may be another (a
// message's later call, another agent's). It has a finished call's
// height, which takes its place.
func sessionNowHTML(v SessionPanel, call *SessionItem, writes bool) string {
	arc := pinnedIcon(string(pinned.ShapeArc), "spin")
	switch {
	case v.Ask != nil:
		asked := SessionItem{Kind: SessionItemTool, Tool: v.Ask.Tool, Detail: v.Ask.Detail}
		return `<p class="sp-tool sp-wants">` + sessionToolIcon(asked.Tool) + sessionCallWords(v, asked, sessionCallWants, false) + `</p>`
	case call != nil:
		return `<p class="sp-working">` + arc + sessionCallWords(v, *call, sessionCallRuns, false) + `</p>`
	}
	verb := "Thinking"
	if writes {
		verb = "Writing"
	}
	return `<p class="sp-working">` + arc + `<span class="sp-verb">` + verb + `</span></p>`
}

// sessionChevron is the mark of a line that opens, the last thing on it.
var sessionChevron = pinnedIcon("chevron", "sp-chev")

// sessionRunHTML is a run of finished tool calls, the transcript's
// items at ats: one call as its line, more under their summary row,
// which wears the icon of what it says first.
func sessionRunHTML(v SessionPanel, ats []int, run []SessionItem) string {
	var calls strings.Builder
	for k, it := range run {
		calls.WriteString(sessionCallHTML(v, it, ats[k]))
	}
	if len(run) < 2 {
		return calls.String()
	}
	failed := 0
	for _, it := range run {
		if it.Failed {
			failed++
		}
	}
	forms, whole, icon := sessionToolSummary(run)
	var b strings.Builder
	fmt.Fprintf(&b, `<details class="sp-group" data-fold="g%d"><summary class="sp-sum">%s<span class="sp-sumw" title="%s">%s</span>`, ats[0], sessionIcon(icon, ""), esc(whole), sessionFormsHTML(forms))
	if failed > 0 {
		b.WriteString(`<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + fmt.Sprintf("%d failed", failed) + `</span>`)
	}
	b.WriteString(sessionChevron + `</summary><div class="sp-calls">` + calls.String() + `</div></details>`)
	return b.String()
}

// The three sentences a call has: what it did, what it does now, and
// what it wants to do while it waits on the reader's answer.
const (
	sessionCallRan = iota
	sessionCallRuns
	sessionCallWants
)

// sessionCallWords is a call's sentence: the verb, which a narrow line
// never cuts, then what it acts on, which the line cuts at its end with
// an ellipsis (session-tools.css) and whose title holds it whole; a
// space parts the line's pieces, for one who copies or hears it. A file
// in the folder the session runs in is named from that folder, as T3
// Code names it; the title has its whole path. An update of the to-do
// list says how many are done and the step in progress. A call the
// reader's interrupt stopped says "Stopped", not that it ran; a to-do
// update it stopped is the tasks row all the same.
//
// opens says the line is one that opens (a finished call's): what it
// acts on is then set word by word, for the opened line to wrap between
// words (sessionWordsHTML), and a command that is more than its one
// line is there whole too, which the open line shows in the one line's
// place.
func sessionCallWords(v SessionPanel, it SessionItem, form int, opens bool) string {
	verb, detail, whole := sessionToolVerb(it.Tool, form), sessionCallDetail(v, it), it.Detail
	if it.Stopped && form == sessionCallRan && it.Tool != sessionTasksTool {
		verb = sessionStoppedVerb(it.Tool)
	}
	if it.Whole != "" {
		whole = it.Whole
	}
	if it.Todos != nil {
		done, step := 0, ""
		for _, t := range it.Todos {
			switch t.Status {
			case "completed":
				done++
			case "in_progress":
				if step == "" {
					step = "· " + t.Text
				}
			}
		}
		verb, detail, whole = fmt.Sprintf("Tasks %d/%d", done, len(it.Todos)), step, step
	}
	out := `<span class="sp-verb">` + esc(verb) + `</span>`
	if detail == "" {
		return out
	}
	in := esc(detail)
	switch {
	case opens && it.Whole != "":
		in = `<span class="sp-shut">` + in + `</span><span class="sp-open">` + sessionWordsHTML(it.Whole) + `</span>`
	case opens:
		in = sessionWordsHTML(detail)
	}
	return out + ` <span class="sp-det" title="` + esc(whole) + `">` + in + `</span>`
}

// sessionWordsHTML is text with each of its words in a span of its own
// and the space between them as it is: where an opened line wraps, the
// page breaks it between words only (session-tools.css), where a
// browser left to itself breaks a command after a hyphen or a slash.
func sessionWordsHTML(text string) string {
	const space = " \t\n"
	var b strings.Builder
	for text != "" {
		word := text
		if at := strings.IndexAny(text, space); at >= 0 {
			word = text[:at]
		}
		if word != "" {
			b.WriteString(`<span class="sp-w">` + esc(word) + `</span>`)
		}
		text = text[len(word):]
		gap := len(text) - len(strings.TrimLeft(text, space))
		b.WriteString(esc(text[:gap]))
		text = text[gap:]
	}
	return b.String()
}

// sessionCallHTML is one finished tool call, the transcript's item at: a
// line that opens (data-fold c and its place). Its line starts with the
// call's icon and ends with the chevron, which the page leaves out of a
// line that opens nothing. It opens when it holds more than the line
// (data-opens: output, an edit's lines, the to-do list, a command longer
// than its line), and when the page finds the line cut (data-cut,
// session.js). Open, the line wraps to what it acts on, whole, and what
// it holds past the line is under it.
func sessionCallHTML(v SessionPanel, it SessionItem, at int) string {
	var body strings.Builder
	switch {
	case it.HasOutput && it.Output == "":
		body.WriteString(`<p class="sp-noout">No output.</p>`)
	case it.HasOutput:
		body.WriteString(`<pre class="sp-outtext">` + esc(it.Output) + `</pre>`)
	}
	if it.Diff != "" {
		body.WriteString(sessionDiffHTML(it.Diff))
	}
	if it.Todos != nil {
		// No process runs a halted or stopped session: nothing of it is
		// in progress.
		body.WriteString(sessionTodosHTML(it.Todos, v.Halted != nil || v.Stopped != nil))
	}
	more := ""
	if it.HasOutput || it.Diff != "" || it.Todos != nil || it.Whole != "" {
		more = ` data-opens="true"`
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<details class="sp-call" data-fold="c%d"%s><summary class="sp-sum">%s%s`, at, more, sessionToolIcon(it.Tool), sessionCallWords(v, it, sessionCallRan, true))
	if it.Added > 0 || it.Removed > 0 {
		fmt.Fprintf(&b, ` <span class="sp-stat"><span class="sp-add">+%d</span> <span class="sp-del">−%d</span></span>`, it.Added, it.Removed)
	}
	if it.Failed {
		b.WriteString(` <span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `failed</span>`)
	}
	b.WriteString(sessionChevron + `</summary>`)
	if body.Len() > 0 {
		b.WriteString(`<div class="sp-callbody">` + body.String() + `</div>`)
	}
	b.WriteString(`</details>`)
	return b.String()
}

// sessionAgentTools is the tools whose call starts an agent.
var sessionAgentTools = []string{"Task", "Agent"}

// sessionTools is how the panel words each tool Claude Code reports: in
// a run's summary its phrase for one call and for more, whether it
// counts the distinct things it acted on (files) rather than its calls,
// and its rank among the kinds a summary names (sessionToolSummary);
// on a call's line its icon and its verb, done, running and wanted. A
// tool with no row here is "another tool" (sessionOtherTool). TodoWrite
// has its icon alone: its calls are the turn's tasks row, which no run
// counts and no verb says.
var sessionTools = []struct {
	tools            []string
	one, more        string
	distinct         bool
	rank             int
	icon             string
	ran, runs, wants string
}{
	{[]string{"Read"}, "read 1 file", "read %d files", true, 1, "eye", "Read", "Reading", "Wants to read"},
	{[]string{"Edit", "MultiEdit"}, "edited 1 file", "edited %d files", true, 0, "pen", "Edited", "Editing", "Wants to edit"},
	{[]string{"Write"}, "wrote 1 file", "wrote %d files", true, 0, "pen", "Wrote", "Writing", "Wants to write"},
	{[]string{"NotebookEdit"}, "edited 1 notebook", "edited %d notebooks", true, 0, "pen", "Edited", "Editing", "Wants to edit"},
	{[]string{"Bash"}, "ran 1 command", "ran %d commands", false, 0, "tool", "Ran", "Running", "Wants to run"},
	{[]string{"Grep", "Glob"}, "searched 1 time", "searched %d times", false, 1, "search", "Searched", "Searching", "Wants to search"},
	{[]string{"WebFetch"}, "fetched 1 page", "fetched %d pages", false, 1, "globe", "Fetched", "Fetching", "Wants to fetch"},
	{[]string{"WebSearch"}, "searched the web 1 time", "searched the web %d times", false, 1, "globe", "Searched the web for", "Searching the web for", "Wants to search the web for"},
	{sessionAgentTools, "started 1 agent", "started %d agents", false, 0, "claude", "Ran an agent:", "Running an agent:", "Wants to run an agent:"},
	{[]string{"Monitor"}, "started 1 monitor", "started %d monitors", false, 1, "monitor", "Started a monitor:", "Starting a monitor:", "Wants to start a monitor:"},
	{[]string{sessionTasksTool}, "", "", false, 2, "list", "", "", ""},
}

// sessionOtherRank is the rank of a tool the table has no row for.
const sessionOtherRank = 2

// sessionAnswerHTML is the reader's answer to an ask, a line in a
// call's shape: his mark, slk's word for the answer ("Allowed",
// "Denied"), then what was asked as the ask's own line said it without
// its "Wants to" ("run git push origin fix-cache") and, after a denial,
// his words. It is cut at the line's end as a call is, whole in its
// title.
func sessionAnswerHTML(v SessionPanel, it SessionItem) string {
	answer, words, _ := strings.Cut(it.Text, ": ")
	asked := SessionItem{Tool: it.Tool, Detail: it.Detail}
	verb := strings.TrimPrefix(sessionToolVerb(it.Tool, sessionCallWants), "Wants to ")
	detail, whole := verb, verb
	if it.Detail != "" {
		detail, whole = verb+" "+sessionCallDetail(v, asked), verb+" "+it.Detail
	}
	if words != "" {
		detail, whole = detail+" · "+words, whole+" · "+words
	}
	return `<p class="sp-tool sp-answer">` + pinnedIcon("person", "") + `<span class="sp-verb">` + esc(answer) + `:</span> <span class="sp-det" title="` + esc(whole) + `">` + esc(detail) + `</span></p>`
}

// sessionCallDetail is what a call acts on as its line names it: a file
// in the folder the session runs in from that folder.
func sessionCallDetail(v SessionPanel, it SessionItem) string {
	if in, ok := strings.CutPrefix(it.Detail, strings.TrimSuffix(v.Folder, "/")+"/"); ok && v.Folder != "" && in != "" && sessionToolActsOnFiles(it.Tool) {
		return in
	}
	return it.Detail
}

// sessionToolVerb is tool's verb in one of a call's three sentences; a
// tool the panel has no words for is used, by its name.
func sessionToolVerb(tool string, form int) string {
	for _, w := range sessionTools {
		if containsString(w.tools, tool) {
			return [...]string{w.ran, w.runs, w.wants}[form]
		}
	}
	return [...]string{"Used ", "Using ", "Wants to use "}[form] + tool
}

// sessionStoppedVerb is the verb of a call of tool's that the reader's
// interrupt stopped: "Stopped" where it would have said "Ran", as T3
// Code says of a command, and "Stopped reading" and the like for the
// rest; "Stopped" alone for a tool the table gives no verb.
func sessionStoppedVerb(tool string) string {
	runs := sessionToolVerb(tool, sessionCallRuns)
	if rest, ok := strings.CutPrefix(runs, "Running"); ok || runs == "" {
		return "Stopped" + rest
	}
	return "Stopped " + strings.ToLower(runs[:1]) + runs[1:]
}

// sessionToolActsOnFiles says tool's calls each act on one file, which
// a run counts once however often it is acted on.
func sessionToolActsOnFiles(tool string) bool {
	for _, w := range sessionTools {
		if containsString(w.tools, tool) {
			return w.distinct
		}
	}
	return false
}

// sessionToolIcon is a tool call's icon, by what the call does: a prompt
// for a command, an eye for a read, a pen for an edit, a glass for a
// search, a globe for the web, a list for the to-do list, a wrench for
// any other tool. A call that starts an agent or a monitor wears the
// mark that work wears in the background (sessionWorkIcon), so the call
// and the row of what it started, which can stand a few lines apart,
// look alike.
func sessionToolIcon(tool string) string {
	for _, w := range sessionTools {
		if containsString(w.tools, tool) {
			return sessionIcon(w.icon, "")
		}
	}
	return sessionIcon("wrench", "")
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

// sessionTodosHTML is the to-do list an opened update shows: each entry
// with its state's shape (a check done, an open arc in progress, a ring
// to do) and its words. idle says no process runs the session: the
// entry it left in progress is one still to do, so nothing in a halted
// or stopped panel wears the mark of work going on.
func sessionTodosHTML(todos []SessionTodo, idle bool) string {
	var b strings.Builder
	b.WriteString(`<ul class="sp-todos" aria-label="To-do list">`)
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
	b.WriteString(`</ul>`)
	return b.String()
}

// sessionToolSummary is a run's summary row in words. whole counts
// every call by kind, the kinds in the order they came: "Read 3 files,
// ran 2 commands, used 1 other tool"; the row's title holds it. forms
// are what the row may say, the longest first (sessionFormsHTML). The
// first is T3 Code's form: two kinds and how many other actions the
// run performed, "Edited 1 file, ran 2 commands and performed 4 other
// actions". The two are chosen as T3 Code chooses them: by rank (what
// changes something, a command, an edit, an agent, before what reads or
// searches, and a tool the panel has no words for last), then by which
// came first, and they are said in the order they came. Then the first
// of them and the other actions, "Edited 1 file and performed 6 other
// actions"; then the actions counted, "Performed 7 actions". icon is
// the icon of the kind the forms say first.
func sessionToolSummary(run []SessionItem) (forms []string, whole, icon string) {
	type count struct {
		words, icon string
		calls       int // the calls the words count, a file read twice counted twice
		rank, first int // first is the run's index of its first call
	}
	var parts []count
	known := map[string]bool{}
	for _, w := range sessionTools {
		n, calls, first := 0, 0, -1
		seen := map[string]bool{}
		for i, it := range run {
			if !containsString(w.tools, it.Tool) {
				continue
			}
			known[it.Tool] = true
			calls++
			if first < 0 {
				first = i
			}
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
			parts = append(parts, count{w.one, w.icon, calls, w.rank, first})
		case n > 1:
			parts = append(parts, count{fmt.Sprintf(w.more, n), w.icon, calls, w.rank, first})
		}
	}
	other, first := 0, -1
	for i, it := range run {
		if !known[it.Tool] {
			other++
			if first < 0 {
				first = i
			}
		}
	}
	switch {
	case other == 1:
		parts = append(parts, count{"used 1 other tool", "wrench", other, sessionOtherRank, first})
	case other > 1:
		parts = append(parts, count{fmt.Sprintf("used %d other tools", other), "wrench", other, sessionOtherRank, first})
	}
	words := func(parts []count) []string {
		var out []string
		for _, p := range parts {
			out = append(out, p.words)
		}
		return out
	}
	upper := func(s string) string { return strings.ToUpper(s[:1]) + s[1:] }
	came := func(c []count) { sort.Slice(c, func(i, j int) bool { return c[i].first < c[j].first }) }
	came(parts)
	whole = upper(strings.Join(words(parts), ", "))
	top := append([]count(nil), parts...)
	sort.SliceStable(top, func(i, j int) bool { return top[i].rank < top[j].rank })
	if len(top) <= 2 {
		came(top)
		forms = append(forms, strings.Join(words(top), " and "))
	} else {
		top = top[:2]
		came(top)
		forms = append(forms, fmt.Sprintf("%s, %s and performed %s", top[0].words, top[1].words, sessionPlural(len(run)-top[0].calls-top[1].calls, "other action")))
	}
	if len(parts) > 1 {
		forms = append(forms, top[0].words+" and performed "+sessionPlural(len(run)-top[0].calls, "other action"))
	}
	forms = sessionShorter(append(forms, "performed "+sessionPlural(len(run), "action")))
	for i := range forms {
		forms[i] = upper(forms[i])
	}
	return forms, whole, top[0].icon
}

// sessionShorter is forms without those that are no shorter than the
// one kept before them: a form the page falls back to has to need less
// room, or the line would say less and be cut all the same ("Read 12
// files" has no "Performed 12 actions" after it).
func sessionShorter(forms []string) []string {
	out := forms[:1]
	for _, f := range forms[1:] {
		if utf8.RuneCountInString(f) < utf8.RuneCountInString(out[len(out)-1]) {
			out = append(out, f)
		}
	}
	return out
}

// sessionFormsHTML is the words of a line that never wraps and never
// cuts a clause: the first of forms, in a span that holds them all
// (data-forms). The page says the first that fits the line whole
// (session.js, fitForms); only the last can end in an ellipsis.
func sessionFormsHTML(forms []string) string {
	all, _ := json.Marshal(forms) // strings marshal
	return `<span class="sp-counts" data-forms="` + esc(string(all)) + `">` + esc(forms[0]) + `</span>`
}

func containsString(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
