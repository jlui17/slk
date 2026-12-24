package gui

import "strings"

// A text that is still coming is drawn without the head of a table
// that is not a table yet (docs/fork.md, "A reply grows in place"). A
// table is two lines before it is one: its head, a line of bars, and
// the rule row under it. Drawn as they came, the head stood as a line
// of bars in the text's ink until the rule row was whole, and then
// jumped into a table. Held back, the table is there in one step, as a
// block that starts.

// comingShown is what the panel draws of text, a text that is still
// coming: text without its last line when that starts with a bar and
// may be a table's head, and without the rule row under that head while
// the row is being written. What is held shows as the text it is at the
// first character that makes it no table (a line under the head that is
// no rule row, a blank line), and when the text is no longer coming.
// A row of a table that stands is not held, nor a bar in a code block.
func comingShown(text string) string {
	at := strings.LastIndexByte(text, '\n') + 1
	cur, above := text[at:], text[:at]
	if fenceOpen(above) {
		return text
	}
	if at > 0 && ruleSoFar(cur) {
		headAt := strings.LastIndexByte(above[:at-1], '\n') + 1
		if head := above[headAt : at-1]; startsWithBar(head) && !isRule(head) && !ruleInRun(above[:headAt]) {
			return text[:headAt]
		}
	}
	if startsWithBar(cur) && !ruleInRun(above) {
		return above
	}
	return text
}

// startsWithBar says whether line may be a table's row as a model
// writes one: a bar after at most three spaces (four are a code block).
func startsWithBar(line string) bool {
	rest := strings.TrimLeft(line, " ")
	return len(line)-len(rest) < 4 && strings.HasPrefix(rest, "|")
}

// ruleSoFar says whether line has only what a rule row has: it may be
// one, or become one. Its end may be the first half of a CRLF.
func ruleSoFar(line string) bool {
	return strings.Trim(line, "|-: \t\r") == ""
}

// isRule says whether line is a rule row.
func isRule(line string) bool {
	return ruleSoFar(line) && strings.Contains(line, "-")
}

// ruleInRun says whether the lines text ends with, back to the last
// blank one, hold a rule row: the line after them is then a row of
// their table and no head.
func ruleInRun(text string) bool {
	lines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
	for i := len(lines) - 1; i >= 0 && strings.TrimSpace(lines[i]) != ""; i-- {
		if isRule(lines[i]) {
			return true
		}
	}
	return false
}

// fenceOpen says whether text ends inside a fenced code block. A block
// ends at a fence of the character that opened it, at least as long and
// with nothing after it: a shorter fence, or one of the other character,
// is a line of its code.
func fenceOpen(text string) bool {
	opened := "" // the fence of the block a line is in, "" outside one
	for _, line := range strings.Split(text, "\n") {
		l := strings.TrimLeft(line, " ")
		run := l[:len(l)-len(strings.TrimLeft(l, "`"))]
		if run == "" {
			run = l[:len(l)-len(strings.TrimLeft(l, "~"))]
		}
		if len(run) < 3 {
			continue
		}
		if opened == "" {
			opened = run
		} else if run[0] == opened[0] && len(run) >= len(opened) && strings.TrimSpace(l[len(run):]) == "" {
			opened = ""
		}
	}
	return opened != ""
}

// shown is the text of a SessionItemText as the panel draws it.
func (it SessionItem) shown() string {
	if it.Coming {
		return comingShown(it.Text)
	}
	return it.Text
}
