package messages

import (
	"strings"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// EditBoxSource is EditSource for the edit box (`E`): the same text,
// with an invisible mrkdwn.StyleEdge between each style marker and a
// word rune it touches, so a style that starts or ends inside a word
// survives saving, as it does in the Slack app. mrkdwn.Convert drops
// them again. Drafts take EditSource, which has none.
func EditBoxSource(msg MessageItem) string {
	marked := make([]blocks.Block, len(msg.Blocks))
	for i, b := range msg.Blocks {
		if rt, ok := b.(blockkit.RichTextBlock); ok {
			b = blockkit.MarkStyleEdges(rt)
		}
		marked[i] = b
	}
	msg.Blocks = marked
	return EditSource(msg)
}

// StripStyleEdges removes the style edges from composer text that
// leaves for $EDITOR, where an editor would show each one (vim draws
// U+FEFF as <feff>).
func StripStyleEdges(s string) string {
	return strings.ReplaceAll(s, mrkdwn.StyleEdge, "")
}

// RestoreStyleEdges puts original's style edges back into edited, the
// text $EDITOR returned for original with its edges stripped: each edge
// whose two neighbours came back unchanged and side by side goes back
// between them. An edge where the user changed the text around it is
// lost, and the markers beside it go out as typed.
func RestoreStyleEdges(original, edited string) string {
	if !strings.Contains(original, mrkdwn.StyleEdge) {
		return edited
	}
	edge := []rune(mrkdwn.StyleEdge)[0]
	var old []rune
	edgeBefore := map[int]bool{}
	for _, r := range original {
		if r == edge {
			edgeBefore[len(old)] = true
			continue
		}
		old = append(old, r)
	}
	text := []rune(StripStyleEdges(edited))
	at := alignRunes(old, text)
	keep := map[int]bool{}
	for k := range edgeBefore {
		if k > 0 && k < len(old) && at[k-1] >= 0 && at[k] == at[k-1]+1 {
			keep[at[k]] = true
		}
	}
	var b strings.Builder
	for j, r := range text {
		if keep[j] {
			b.WriteRune(edge)
		}
		b.WriteRune(r)
	}
	return b.String()
}

// alignRunes maps each rune of old to its place in text, or -1 where the
// edit changed it: lines are matched by their longest common
// subsequence, and in each changed line (or stretch of lines, when the
// edit changed the line count) the runes it starts and ends with are
// matched.
func alignRunes(old, text []rune) []int {
	at := make([]int, len(old))
	for i := range at {
		at[i] = -1
	}
	oldStarts, textStarts := lineStarts(old), lineStarts(text)
	oldLines, textLines := len(oldStarts)-1, len(textStarts)-1
	pairs := append(matchLines(old, oldStarts, text, textStarts), [2]int{oldLines, textLines})
	oldSpan := func(from, to int) (int, int) { return min(oldStarts[from], len(old)), min(oldStarts[to], len(old)) }
	textSpan := func(from, to int) (int, int) { return min(textStarts[from], len(text)), min(textStarts[to], len(text)) }
	i, j := 0, 0
	for _, p := range pairs {
		// A changed stretch of as many lines as it replaced aligns line
		// by line, so edits on two neighbouring lines keep the edges of
		// both; otherwise it aligns as one stretch.
		if p[0]-i == p[1]-j {
			for k := 0; k < p[0]-i; k++ {
				os, oe := oldSpan(i+k, i+k+1)
				ts, te := textSpan(j+k, j+k+1)
				alignEnds(old[os:oe], text[ts:te], at[os:oe], ts)
			}
		} else {
			os, oe := oldSpan(i, p[0])
			ts, te := textSpan(j, p[1])
			alignEnds(old[os:oe], text[ts:te], at[os:oe], ts)
		}
		if p[0] < oldLines {
			os, oe := oldSpan(p[0], p[0]+1)
			ts, _ := textSpan(p[1], p[1]+1)
			for x := 0; x < oe-os && ts+x < len(text); x++ {
				at[os+x] = ts + x
			}
		}
		i, j = p[0]+1, p[1]+1
	}
	return at
}

// lineStarts returns where each line of s starts, and one past the end
// as if s ended in a newline.
func lineStarts(s []rune) []int {
	starts := []int{0}
	for i, r := range s {
		if r == '\n' {
			starts = append(starts, i+1)
		}
	}
	return append(starts, len(s)+1)
}

// matchLines returns the line pairs (old, text) of a longest common
// subsequence of equal lines, in order; none for texts too long to
// compare line by line, which then align as one changed stretch.
func matchLines(old []rune, oldStarts []int, text []rune, textStarts []int) [][2]int {
	line := func(s []rune, starts []int, i int) string {
		return string(s[starts[i]:min(starts[i+1]-1, len(s))])
	}
	n, m := len(oldStarts)-1, len(textStarts)-1
	if n*m > 1<<20 {
		return nil
	}
	lcs := make([][]int, n+1)
	for i := range lcs {
		lcs[i] = make([]int, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		for j := m - 1; j >= 0; j-- {
			if line(old, oldStarts, i) == line(text, textStarts, j) {
				lcs[i][j] = lcs[i+1][j+1] + 1
			} else {
				lcs[i][j] = max(lcs[i+1][j], lcs[i][j+1])
			}
		}
	}
	var pairs [][2]int
	for i, j := 0, 0; i < n && j < m; {
		switch {
		case line(old, oldStarts, i) == line(text, textStarts, j):
			pairs = append(pairs, [2]int{i, j})
			i, j = i+1, j+1
		case lcs[i+1][j] >= lcs[i][j+1]:
			i++
		default:
			j++
		}
	}
	return pairs
}

// alignEnds matches the runes old and text start with and end with,
// writing text's index (offset by base) into at.
func alignEnds(old, text []rune, at []int, base int) {
	p := 0
	for p < len(old) && p < len(text) && old[p] == text[p] {
		at[p] = base + p
		p++
	}
	for s := 0; s < len(old)-p && s < len(text)-p && old[len(old)-1-s] == text[len(text)-1-s]; s++ {
		at[len(old)-1-s] = base + len(text) - 1 - s
	}
}
