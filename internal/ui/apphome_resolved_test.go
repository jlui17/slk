package ui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/sidebar"
)

// On a first run slk opens a link into an app's DM before it has read
// who the DM is with: as a person's. Once the peer resolves as an app,
// the DM on screen is the app's: the messages stay, under the app's
// name and the tab row, and m shows the Home.
func TestAppHome_DMResolvedAsAnAppGetsItsTabs(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	a.SetChannels([]sidebar.ChannelItem{{ID: "D1", Name: "U0COLONY", Type: "dm", DMUserID: "U0COLONY"}})
	a.pendingLinkNav = &pendingLinkNav{Location: Location{ChannelID: "D1", MessageTS: "1700000000.000100"}}
	sendAll(a, ChannelSelectedMsg{ID: "D1", Name: "U0COLONY", Type: "dm"})
	if out := ansi.Strip(a.View().Content); a.view != ViewChannels || strings.Contains(out, "Home   Messages") || !strings.Contains(out, "Your annotation was sent.") {
		t.Fatalf("before the peer resolves, want the plain DM: view %v\n%s", a.view, out)
	}

	sendAll(a, DMNameResolvedMsg{ChannelID: "D1", DisplayName: "Colony", IsBot: true})
	out := ansi.Strip(a.View().Content)
	if a.view != ViewChannels || svc.loads != 1 || svc.opened != 0 {
		t.Errorf("view %v, loads %d, opened %d; want the messages still shown, the Home read once and the app not told", a.view, svc.loads, svc.opened)
	}
	for _, want := range []string{"▣ Colony", "Home   Messages", "m home", "Your annotation was sent."} {
		if !strings.Contains(out, want) {
			t.Errorf("the DM lacks %q:\n%s", want, out)
		}
	}

	homeKey(a, "m")
	if a.view != ViewAppHome || a.pendingMark || svc.opened != 1 {
		t.Errorf("m: view %v, set mark pending %v, opened %d; want the Home", a.view, a.pendingMark, svc.opened)
	}
}
