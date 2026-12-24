package ui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// A link into a DM is taken before slk has read who the DM is with:
// the selection it asks for carries the peer's user id as the name and
// a person's DM as the kind, and lands an update or more later. When
// the peer resolves in between, the row in the channel list turns, and
// the selection takes the row's name and kind as it lands: the
// conversation opens as what the list says it is.
func TestSelection_TakesItsRowsNameAndKindWhenItLands(t *testing.T) {
	const link = "https://example.slack.com/archives/D1/p1700000000000100"
	unresolved := func(a *App) {
		a.SetChannels([]sidebar.ChannelItem{{ID: "D1", Name: "U0COLONY", Type: "dm", DMUserID: "U0COLONY"}})
		// What the link reads when it is taken, and what a later read
		// may still answer.
		a.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) { return "U0COLONY", "dm", id == "D1" })
	}

	t.Run("an app", func(t *testing.T) {
		a, svc, _ := appHomeApp(t)
		unresolved(a)
		selection := a.routeLink(link, HerdrNone)
		sendAll(a, DMNameResolvedMsg{ChannelID: "D1", DisplayName: "Colony", IsBot: true})
		for _, m := range drainCmd(selection) {
			sendAll(a, m)
		}

		out := ansi.Strip(a.View().Content)
		if a.view != ViewChannels || svc.loads != 1 {
			t.Errorf("view %v, Home read %d times; want the messages shown and the app's Home read once", a.view, svc.loads)
		}
		for _, want := range []string{"▣ Colony", "Home   Messages", "m home", "Message Colony...", "Your annotation was sent."} {
			if !strings.Contains(out, want) {
				t.Errorf("the conversation lacks %q:\n%s", want, out)
			}
		}
		if strings.Contains(out, "U0COLONY") {
			t.Errorf("the conversation still shows the user id:\n%s", out)
		}
	})

	t.Run("a person", func(t *testing.T) {
		a, svc, _ := appHomeApp(t)
		unresolved(a)
		selection := a.routeLink(link, HerdrNone)
		sendAll(a, DMNameResolvedMsg{ChannelID: "D1", DisplayName: "Dana"})
		for _, m := range drainCmd(selection) {
			sendAll(a, m)
		}

		out := ansi.Strip(a.View().Content)
		if svc.loads != 0 || strings.Contains(out, "Home   Messages") {
			t.Errorf("a person's DM read a Home %d times, or shows the tab row:\n%s", svc.loads, out)
		}
		for _, want := range []string{"● Dana", "Message Dana...", "Your annotation was sent."} {
			if !strings.Contains(out, want) {
				t.Errorf("the conversation lacks %q:\n%s", want, out)
			}
		}
		if strings.Contains(out, "U0COLONY") {
			t.Errorf("the conversation still shows the user id:\n%s", out)
		}
	})
}
