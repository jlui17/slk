package gui

import (
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages"
)

// A Slack date token reads on the page as it reads in the terminal: the
// date formatted in the reader's zone, never the sender's fallback or
// the raw token.
func TestMrkdwnDateTokenReadsAsTheTerminalReadsIt(t *testing.T) {
	saved := time.Local
	time.Local = time.UTC // the terminal's zone; testRenderer's Now is in UTC
	t.Cleanup(func() { time.Local = saved })

	for _, in := range []string{
		"due <!date^1700000000^{date_short} at {time}|sometime soon>",
		"due <!date^1700000000^{date_short} at {time}>",
		"due <!date^nope^{date}|a &amp; b>",
	} {
		terminal := ansi.Strip(messages.RenderSlackMarkdown(in, nil, nil))
		if got, want := testRenderer().mrkdwn(in), "<p>"+esc(terminal)+"</p>"; got != want {
			t.Errorf("mrkdwn(%q)\n got %s\nwant %s (the terminal reads %q)", in, got, want, terminal)
		}
	}
}
