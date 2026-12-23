package ui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
)

// A window split from an app's Messages tab shows the app's direct
// message as the window it was split from does: under the tab row, with
// m for the Home.
func TestAppHome_SplitFromMessagesKeepsTheTabRow(t *testing.T) {
	a, _, _ := appHomeApp(t)
	a.width, a.height = 200, 40
	selectColony(a)
	homeKey(a, "m")
	const tabs = "Home   Messages"
	if n := strings.Count(ansi.Strip(a.View().Content), tabs); n != 1 {
		t.Fatalf("%d panes show the tab row before the split, want the one:\n%s", n, ansi.Strip(a.View().Content))
	}
	pressCtrlW(a)
	_ = press(a, 's')
	if a.wins.Len() != 2 {
		t.Fatalf("ctrl+w s left %d windows, want 2", a.wins.Len())
	}
	out := ansi.Strip(a.View().Content)
	if n := strings.Count(out, tabs); n != 2 {
		t.Errorf("%d panes show the tab row right after the split, want both:\n%s", n, out)
	}
	if n := strings.Count(out, "Your annotation was sent."); n != 2 {
		t.Errorf("%d panes show the direct message, want both:\n%s", n, out)
	}
}

// The Home of a direct message opened by a link loads behind its
// messages. A window split before it has loaded gets the tab row with
// the window it was split from, once it has.
func TestAppHome_SplitWhileTheHomeLoadsGetsTheTabRow(t *testing.T) {
	a, _, _ := appHomeApp(t)
	a.width, a.height = 200, 40
	a.pendingLinkNav = &pendingLinkNav{Location: Location{ChannelID: "D1", MessageTS: "1700000000.000100"}}
	_, load := a.Update(ChannelSelectedMsg{ID: "D1", Name: "Colony", Type: "app"})
	const tabs = "Home   Messages"
	if out := ansi.Strip(a.View().Content); a.view != ViewChannels || strings.Contains(out, tabs) {
		t.Fatalf("before the Home loads, want the messages with no tab row: view %v\n%s", a.view, out)
	}
	pressCtrlW(a)
	_ = press(a, 's')
	for _, m := range drainCmd(load) {
		sendAll(a, m)
	}
	out := ansi.Strip(a.View().Content)
	if n := strings.Count(out, tabs); n != 2 {
		t.Errorf("%d panes show the tab row once the Home has loaded, want both:\n%s", n, out)
	}
}
