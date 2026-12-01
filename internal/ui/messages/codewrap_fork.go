package messages

import (
	"github.com/charmbracelet/x/ansi"
	"github.com/rivo/uniseg"
)

// wrapCodeLine breaks a code line longer than limit cells into rows: at
// the last space that fits, which no row starts with, or, in a run with
// no space that fits, at limit. The line's own leading indentation
// stays on its first row. line may carry the highlighter's colours;
// they are kept, and ReopenSGRAcrossRows carries them across rows.
func wrapCodeLine(line string, limit int) []string {
	plain := ansi.Strip(line)
	if limit <= 0 || ansi.StringWidth(plain) <= limit {
		return []string{line}
	}
	// The cell each grapheme starts at, whether it is a space, and the
	// line's width.
	var starts []int
	var spaces []bool
	at, state := 0, -1
	for rest := plain; rest != ""; {
		var cluster string
		var w int
		cluster, rest, w, state = uniseg.FirstGraphemeClusterInString(rest, state)
		starts, spaces = append(starts, at), append(spaces, cluster == " ")
		at += w
	}
	total := at
	cellAt := func(i int) int {
		if i < len(starts) {
			return starts[i]
		}
		return total
	}
	indent := 0 // graphemes of leading indentation, never a break
	for indent < len(spaces) && spaces[indent] {
		indent++
	}
	var rows []string
	from := 0 // the grapheme the row starts at
	for total-cellAt(from) > limit {
		end := from
		for end < len(starts) && cellAt(end+1)-cellAt(from) <= limit {
			end++
		}
		next := end // a hard break: the row is every grapheme that fits
		for i := end; i > max(from, indent); i-- {
			if spaces[i] {
				end, next = i, i
				for next < len(spaces) && spaces[next] {
					next++
				}
				break
			}
		}
		if end == from { // not even one grapheme fits
			end, next = from+1, from+1
		}
		rows = append(rows, ansi.Cut(line, cellAt(from), cellAt(end)))
		from = next
	}
	if from == len(starts) { // the break took the line's trailing spaces
		return rows
	}
	return append(rows, ansi.Cut(line, cellAt(from), total))
}
