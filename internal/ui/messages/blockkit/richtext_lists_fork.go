package blockkit

import (
	"strconv"
	"strings"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core/blocks"
)

// listHeads returns, for each rich_text_list in elements, what goes
// before each of its items: the indent and the marker ("   ◦ ").
//
// Slack draws a run of adjacent lists as one nested list, so an ordered
// list numbers on from the list before it at its indent
// (blocks.ListOffsets), and a deeper list starts where its parent item's
// text starts. The markers cycle by indent as Slack's do: •, ◦, ▪ and
// 1., a., i.
func listHeads(elements []slack.RichTextElement) map[*slack.RichTextList][]string {
	heads := map[*slack.RichTextList][]string{}
	offsets := blocks.ListOffsets(elements)
	// textCols is, by indent, where the text of the run's last item at
	// that level starts: 0 with none drawn.
	var textCols []int
	for _, e := range elements {
		l, ok := e.(*slack.RichTextList)
		if !ok {
			textCols = nil
			continue
		}
		indent := max(0, l.Indent)
		for len(textCols) <= indent {
			textCols = append(textCols, 0)
		}
		textCols = textCols[:indent+1]
		pad := 2 * indent
		if indent > 0 && textCols[indent-1] > 0 {
			pad = textCols[indent-1]
		}
		for i := range l.Elements {
			marker := bulletMarker(indent)
			if l.Style == slack.RTEListOrdered {
				marker = orderedMarker(indent, offsets[l]+i+1)
			}
			head := strings.Repeat(" ", pad) + marker + " "
			textCols[indent] = len([]rune(head))
			heads[l] = append(heads[l], head)
		}
	}
	return heads
}

func bulletMarker(indent int) string {
	return []string{"•", "◦", "▪"}[indent%3]
}

func orderedMarker(indent, n int) string {
	switch indent % 3 {
	case 1:
		return alphaNumeral(n) + "."
	case 2:
		return romanNumeral(n) + "."
	}
	return strconv.Itoa(n) + "."
}

// alphaNumeral counts a, b, ..., z, aa, ab, ... as CSS lower-alpha does.
func alphaNumeral(n int) string {
	s := ""
	for ; n > 0; n = (n - 1) / 26 {
		s = string(rune('a'+(n-1)%26)) + s
	}
	return s
}

func romanNumeral(n int) string {
	var b strings.Builder
	for _, d := range []struct {
		value  int
		digits string
	}{
		{1000, "m"}, {900, "cm"}, {500, "d"}, {400, "cd"}, {100, "c"}, {90, "xc"},
		{50, "l"}, {40, "xl"}, {10, "x"}, {9, "ix"}, {5, "v"}, {4, "iv"}, {1, "i"},
	} {
		for ; n >= d.value; n -= d.value {
			b.WriteString(d.digits)
		}
	}
	return b.String()
}
