package gui

import (
	"strings"
	"testing"
)

// A page loaded while slk has a pinned thread open starts in the thread
// view; with none open, and once it is closed again, in plain Slack. The
// markup holds exactly one frame, in one of the two.
func TestServerServesTheFirstView(t *testing.T) {
	store, srv := serveTest(t, nil)
	srv.SetMoves(nil)
	for _, c := range []struct{ open, want string }{
		{"", frameInSlack},
		{"C1/1700000000.000100", frameInThread},
		{"", frameInSlack},
	} {
		store.SetPinned(PinnedSidebar{TeamID: "T1", Open: c.open})
		_, body := get(t, srv.URL())
		if !strings.Contains(body, c.want) || strings.Count(body, `id="frame"`) != 1 {
			t.Errorf("open %q: the page lacks %s, or has more than one frame", c.open, c.want)
		}
	}
}
