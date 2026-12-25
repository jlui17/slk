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
	// The terminal reads a date in time.Local, so the page's reader is put
	// there. The other way round, time.Local set here, is a race with the
	// connections tests before this one left open: they read the clock.
	r := testRenderer()
	r.t.Now = r.t.Now.In(time.Local)

	for _, in := range []string{
		"due <!date^1700000000^{date_short} at {time}|sometime soon>",
		"due <!date^1700000000^{date_short} at {time}>",
		"due <!date^nope^{date}|a &amp; b>",
	} {
		terminal := ansi.Strip(messages.RenderSlackMarkdown(in, nil, nil))
		if got, want := r.mrkdwn(in), "<p>"+esc(terminal)+"</p>"; got != want {
			t.Errorf("mrkdwn(%q)\n got %s\nwant %s (the terminal reads %q)", in, got, want, terminal)
		}
	}
}
