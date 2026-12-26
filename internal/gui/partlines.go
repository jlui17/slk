package gui

import "strings"

// The Claude Code session's part is long and changes at one line of its
// transcript while a reply comes. It says where its lines begin and end,
// and a commit of it is then sent as what changed (docs/fork.md, "A
// commit sends the lines that changed").

// PartLine stands between two lines of a part, before the first and
// after the last. What it stands between is whole HTML by itself. No
// text can hold it: slk escapes every < it did not write.
const PartLine = "<!--line-->"

// sentLines is a part as a commit sends it: the lines that are not those
// of the part as commit From set it, with how many before and after them
// are (Same), and the rest of the part's HTML with one PartLine where its
// lines go. A page that has not taken From cannot take these (pull,
// page.js). A snapshot has no commit before it: its From is 0 and its
// lines are all of the part's.
type sentLines struct {
	From  uint64   `json:"from"`
	Same  [2]int   `json:"same"`
	Lines []string `json:"lines"`
	HTML  string   `json:"html"`
}

// changedLines is the part html as what changed since was, every line of
// it when was has none, and false when html has none. The caller says
// From.
func changedLines(was, html string) (sentLines, bool) {
	_, before, _ := cutLines(was)
	rest, now, ok := cutLines(html)
	if !ok {
		return sentLines{}, false
	}
	n, from, to := min(len(before), len(now)), 0, 0
	for from < n && before[from] == now[from] {
		from++
	}
	for to < n-from && before[len(before)-1-to] == now[len(now)-1-to] {
		to++
	}
	return sentLines{Same: [2]int{from, to}, Lines: append([]string{}, now[from:len(now)-to]...), HTML: rest}, true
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
