package gui

import "strings"

// t3slackMark is the page's mark, T3Slack's spool, as the pinned
// sidebar's top draws it inline: the same file the tab shows as its icon
// (assets/t3slack.svg, index.html), so the two cannot differ. The file is
// a 16 x 16 sprite: one path per colour, each pixel a 1 x 1 square, drawn
// crisp at a whole number of device pixels per sprite pixel.
var t3slackMark = func() string {
	b, err := assets.ReadFile("assets/t3slack.svg")
	if err != nil {
		panic(err)
	}
	return strings.Replace(strings.TrimSpace(string(b)), "<svg ", `<svg class="pn-mark" aria-hidden="true" `, 1)
}()
