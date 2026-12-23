package blockkit

// codeSpanOfSomething is codeSpan(s), or s where it holds nothing, as
// emphasize writes no marker around nothing. Code that is only white
// space, or a blank line inside code, would be written as a pair of
// ticks with nothing between them, which mrkdwn.Convert sends as two
// ticks: upstream's converter dropped such a pair, the fork's keeps it
// as the text it is (docs/fork.md, "Markers and names sent as text").
func codeSpanOfSomething(s string) string {
	if s == "" {
		return s
	}
	return codeSpan(s)
}
