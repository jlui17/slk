package blocks

import "github.com/slack-go/slack"

// ListOffsets returns, for each ordered rich_text_list in elements, how
// many items Slack's app counts before its first: 0 for a list that
// starts at 1.
//
// Slack draws a run of adjacent lists as one nested list, as its own
// composer sends it: one rich_text_list per run of items at one indent.
// So an ordered list numbers on from the list before it at its indent
// when only deeper lists come between (a bot's reply carries no offset
// for it), and restarts when anything else does; an explicit offset wins.
func ListOffsets(elements []slack.RichTextElement) map[*slack.RichTextList]int {
	type level struct {
		drawn   bool
		ordered bool
		next    int // how many items the level's next ordered list has before it
	}
	offsets := map[*slack.RichTextList]int{}
	var run []level
	for _, e := range elements {
		l, ok := e.(*slack.RichTextList)
		if !ok {
			run = nil
			continue
		}
		indent := max(0, l.Indent)
		for len(run) <= indent {
			run = append(run, level{})
		}
		run = run[:indent+1]
		lv := &run[indent]
		ordered := l.Style == slack.RTEListOrdered
		if !lv.drawn || lv.ordered != ordered || l.Offset > 0 {
			*lv = level{drawn: true, ordered: ordered, next: l.Offset}
		}
		if ordered {
			offsets[l] = lv.next
			lv.next += len(l.Elements)
		}
	}
	return offsets
}
