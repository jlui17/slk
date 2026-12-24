package blockkit

import (
	"fmt"
	"strings"
	"unicode"

	"charm.land/lipgloss/v2"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/ui/styles"
)

func parsePlan(p *slack.PlanBlock) PlanBlock {
	out := PlanBlock{Title: p.Title}
	for i := range p.Tasks {
		out.Tasks = append(out.Tasks, parseTaskCard(&p.Tasks[i]))
	}
	return out
}

func parseTaskCard(t *slack.TaskCardBlock) TaskCardBlock {
	out := TaskCardBlock{Title: t.Title, Status: string(t.Status)}
	if t.Details != nil {
		out.Details = RichTextBlock{Elements: t.Details.Elements}
	}
	if t.Output != nil {
		out.Output = RichTextBlock{Elements: t.Output.Elements}
	}
	for _, s := range t.Sources {
		out.Sources = append(out.Sources, TaskCardSource{URL: s.URL, Text: s.Text})
	}
	return out
}

const (
	planCollapsedChevron = "▸" // the glyphs the attachment fold row uses
	planExpandedChevron  = "▾"
	// taskConnector joins one task's mark to the next task's mark.
	taskConnector = "│"
	// taskIndent is the cells a task's text sits right of its mark.
	taskIndent = 2
)

// appendPlan draws a plan as Slack does: no box, a header (the status
// mark, the title and a chevron) that the message's fold (z, or a click
// on the header) opens onto one row per task. The fold state is the
// attachment cards' (ctx.Card.Expanded), and the header rows are
// reported in FoldRows for the click.
func appendPlan(out *RenderResult, p PlanBlock, ctx Context, width int) {
	chevron := ""
	if len(p.Tasks) > 0 {
		chevron = planCollapsedChevron
		if ctx.Card.Expanded {
			chevron = planExpandedChevron
		}
	}
	header := planHeaderLines(p.Title, chevron, ctx, max(width-taskIndent, 1))
	if chevron != "" {
		for i := range header {
			out.FoldRows = append(out.FoldRows, FoldRow{Row: len(out.Lines) + i, Container: -1})
		}
	}
	appendMarkedRows(out, planStatus(p.Tasks), mutedRows(header), " ")
	if chevron == "" || !ctx.Card.Expanded {
		return
	}
	out.Lines = append(out.Lines, "")
	for i, t := range p.Tasks {
		last := i == len(p.Tasks)-1
		lead := taskConnector
		if last {
			lead = " "
		}
		appendTask(out, t, ctx, width, lead)
		if !last {
			out.Lines = append(out.Lines, dividerStyle().Render(taskConnector))
		}
	}
}

// appendTask draws a task's mark and title, then its details, output and
// sources, each indented under the title. lead is what stands in column
// 0 of every row after the first: the connector, or a space.
func appendTask(out *RenderResult, t TaskCardBlock, ctx Context, width int, lead string) {
	bodyW := max(width-taskIndent, 1)
	rows := mutedRows(wrapLiteral(t.Title, ctx, bodyW))
	for _, rt := range []RichTextBlock{t.Details, t.Output} {
		if mrkdwn := RichTextToDrawnMrkdwn(rt); mrkdwn != "" {
			for _, l := range renderTextLines(mrkdwn, ctx, bodyW) {
				rows = append(rows, styles.MessageText.Render(l))
			}
		}
	}
	if len(t.Sources) > 0 {
		links := make([]string, len(t.Sources))
		for i, s := range t.Sources {
			links[i] = sourceMrkdwn(s)
		}
		rows = append(rows, renderTextLinesMuted("Sources: "+strings.Join(links, ", "), ctx, bodyW)...)
	}
	appendMarkedRows(out, t.Status, rows, lead)
}

// appendMarkedRows draws rows beside the mark of status: the mark and a
// space before the first, lead and a space before each of the others.
// An in-progress mark turns while it is on screen, so its row goes in
// SpinRows.
func appendMarkedRows(out *RenderResult, status string, rows []string, lead string) {
	if status == string(slack.TaskCardStatusInProgress) {
		out.SpinRows = append(out.SpinRows, len(out.Lines))
	}
	mark := taskMark(status)
	gap := mutedStyle().Render(" ")
	for i, row := range rows {
		prefix := mark
		if i > 0 {
			prefix = dividerStyle().Render(lead)
		}
		out.Lines = append(out.Lines, prefix+gap+row)
	}
}

// mutedRows draws plain text rows in the muted text color.
func mutedRows(rows []string) []string {
	muted := mutedStyle()
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i] = muted.Render(r)
	}
	return out
}

// planHeaderLines wraps a plan's title, the chevron after its last word.
// The chevron wraps with that word when the line has no room for it. A
// last line that is one unbroken word, and a plan with no title, have the
// chevron alone on a row.
func planHeaderLines(title, chevron string, ctx Context, width int) []string {
	lines := wrapLiteral(title, ctx, width)
	if chevron == "" {
		return lines
	}
	last := strings.TrimRight(lines[len(lines)-1], " ")
	lines[len(lines)-1] = last
	switch {
	case last == "":
		lines[len(lines)-1] = chevron
	case lipgloss.Width(last)+1+lipgloss.Width(chevron) <= width:
		lines[len(lines)-1] = last + " " + chevron
	default:
		before, word, found := cutLastWord(last)
		if found {
			lines[len(lines)-1] = before
			lines = append(lines, word+" "+chevron)
		} else {
			lines = append(lines, chevron)
		}
	}
	return lines
}

func cutLastWord(s string) (before, word string, found bool) {
	i := strings.LastIndex(s, " ")
	if i < 0 {
		return s, "", false
	}
	return strings.TrimRight(s[:i], " "), s[i+1:], true
}

// planStatus is the status a plan's header shows, by Slack's rule: in
// progress while any task is in progress or pending, else error if any
// task failed, else complete once every task is. A plan the rule leaves
// open (no tasks, or a status slk does not know) gets no status, which
// draws as pending, like such a task's own row.
func planStatus(tasks []TaskCardBlock) string {
	failed, complete := false, 0
	for _, t := range tasks {
		switch t.Status {
		case string(slack.TaskCardStatusInProgress), string(slack.TaskCardStatusPending):
			return string(slack.TaskCardStatusInProgress)
		case string(slack.TaskCardStatusError):
			failed = true
		case string(slack.TaskCardStatusComplete):
			complete++
		}
	}
	switch {
	case failed:
		return string(slack.TaskCardStatusError)
	case len(tasks) > 0 && complete == len(tasks):
		return string(slack.TaskCardStatusComplete)
	}
	return ""
}

// PlanSpinFrames are the in-progress mark's frames, turning clockwise.
// A render draws frame 0; the pane swaps in the others as it draws
// (messages/planspin_fork.go).
var PlanSpinFrames = [...]string{"◐", "◓", "◑", "◒"}

// taskMark is a status's mark, styled. Slack draws a complete task and a
// pending one as the same filled dot, told apart only by shade; here
// every status has a shape of its own, because a status never rests on
// color alone, so pending is hollow. A status slk does not know draws as
// pending.
func taskMark(status string) string {
	switch status {
	case string(slack.TaskCardStatusInProgress):
		return lipgloss.NewStyle().Foreground(styles.Primary).Background(styles.Background).Render(PlanSpinFrames[0])
	case string(slack.TaskCardStatusComplete):
		return styles.MessageText.Render("●")
	case string(slack.TaskCardStatusError):
		return lipgloss.NewStyle().Foreground(styles.Warning).Background(styles.Background).Render("✗")
	}
	return mutedStyle().Render("○")
}

// sourceMrkdwn is a task source as a mrkdwn link, named by its text.
func sourceMrkdwn(s TaskCardSource) string {
	if s.Text == "" {
		return "<" + s.URL + ">"
	}
	escaped := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(s.Text)
	return fmt.Sprintf("<%s|%s>", s.URL, escaped)
}

// renderTextLinesMuted is renderTextLines with plain text drawn muted.
func renderTextLinesMuted(text string, ctx Context, width int) []string {
	rendered := ctx.renderMutedText(text, width)
	if ctx.WrapText != nil {
		rendered = ctx.WrapText(rendered, width)
	}
	return strings.Split(rendered, "\n")
}

// wrapLiteral wraps a plain string Slack sent as it is: no mrkdwn, and
// control characters (a newline, a tab, an escape sequence) become spaces
// so the text cannot add a row or restyle the screen, and runs of
// whitespace become one space, so a leading newline leaves no gap.
func wrapLiteral(s string, ctx Context, width int) []string {
	s = literalText(s)
	if ctx.WrapText != nil {
		s = ctx.WrapText(s, width)
	}
	return strings.Split(s, "\n")
}

// literalText is s on one line, as wrapLiteral wraps it.
func literalText(s string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)), " ")
}
