package gui

import (
	"slices"
	"strings"
)

// The Claude Code session's part is long and changes at one line of its
// transcript while a reply comes. It says where its lines begin and end,
// and a commit of it is then sent as what changed (docs/fork.md, "A
// commit sends the lines that changed").

// PartLine stands between two lines of a part, before the first and
// after the last. What it stands between is whole HTML by itself. No
// text can hold it: slk escapes every < it did not write.
const PartLine = "<!--line-->"

// sentLines is a part as a commit sends it: its lines, each its HTML or,
// where the part as commit From set it had it, its place there, and the
// rest of the part's HTML with one PartLine where its lines go. A page
// that has not taken From cannot take these (pull, page.js). A snapshot
// has no commit before it: its From is 0 and its lines are all HTML.
type sentLines struct {
	From  uint64 `json:"from"`
	Lines []any  `json:"lines"`
	HTML  string `json:"html"`
}

// changedLines is the part html as what changed since was, every line of
// it as HTML when was has none, and false when html has none. The lines
// that stay are in the order they had, so none is named twice. The caller
// says From.
func changedLines(was, html string) (sentLines, bool) {
	_, before, _ := cutLines(was)
	rest, now, ok := cutLines(html)
	if !ok {
		return sentLines{}, false
	}
	places := map[string][]int{}
	for i, line := range before {
		places[line] = append(places[line], i)
	}
	lines, last := make([]any, len(now)), -1
	for i, line := range now {
		lines[i] = line
		if line == "" { // as short as its place, and like many others
			continue
		}
		if k := slices.IndexFunc(places[line], func(at int) bool { return at > last }); k >= 0 {
			last = places[line][k]
			lines[i] = last
		}
	}
	return sentLines{Lines: lines, HTML: rest}, true
}

// cutLines is html's lines, and the rest of it with one PartLine where
// they stood.
func cutLines(html string) (rest string, lines []string, ok bool) {
	cut := strings.Split(html, PartLine)
	if len(cut) < 2 {
		return html, nil, false
	}
	last := len(cut) - 1
	return cut[0] + PartLine + cut[last], cut[1:last], true
}
