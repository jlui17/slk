package gui

import (
	"strings"
	"testing"
)

// Every string from Slack in the pins part is escaped, and a link is
// kept only for linkscheme's schemes: a bookmark or a pinned file with
// another scheme gets no link the page could open.
func TestRenderPinsEscapesAndKeepsOnlySafeLinks(t *testing.T) {
	got := renderPins(Pins{
		TeamID: "T1", ChannelID: "C1", Name: `#a"b`,
		PinRows: []PinRow{
			{Author: "<b>Eve</b>", Day: "Dec 5", Text: `<img src=x onerror=alert(1)>`, Key: "1.0"},
			{Author: "Eve", Text: "x.pdf", File: true, Link: "javascript:alert(1)"},
		},
		BookmarkRows: []BookmarkRow{
			{Title: "<script>", Site: "s", Link: "javascript:alert(2)"},
			{Title: "Runbook", Site: "wiki.example", Link: "https://wiki.example/r"},
			{Title: "In slk", Site: "acme.slack.com", Link: "https://acme.slack.com/archives/C2", InApp: true},
		},
	})
	for _, bad := range []string{"<b>Eve", "<img", "<script>", `href="javascript`, `data-href="javascript`, `#a"b`} {
		if strings.Contains(got, bad) {
			t.Errorf("the pins part holds %q:\n%s", bad, got)
		}
	}
	for _, want := range []string{
		`data-href="https://wiki.example/r"`,
		`data-key="https://acme.slack.com/archives/C2" data-href="" data-app`,
		"&lt;img src=x onerror=alert(1)&gt;",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("the pins part lacks %q:\n%s", want, got)
		}
	}
	if renderPins(Pins{}) != "" {
		t.Error("no conversation should render nothing")
	}
}
