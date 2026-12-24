package ui

import (
	"errors"
	"slices"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// A link slk cannot open itself goes to the browser, and the page's
// outcome follows the browser: failed, with a sentence, when the browser
// did not open, and done when it did. Either way slk stays where it was
// and asks Slack nothing, and the terminal's status bar says what it
// says for the key.
func TestPageLinkTheBrowserDidNotOpenIsNotDone(t *testing.T) {
	const lacks = "https://tidewater.slack.com/archives/C0NOWHERE/p1600000000000100"
	for _, c := range []struct {
		name string
		act  gui.Action
		url  string
	}{
		{"a pasted link to a conversation slk does not have", slackLink("b1", lacks), lacks},
		{"a pasted link to a workspace slk is not signed in to", slackLink("b1", "https://elsewhere.slack.com/archives/C2/p1700000000000100"), "https://elsewhere.slack.com/archives/C2/p1700000000000100"},
		{"a clicked link to a conversation slk does not have", gui.Action{Type: gui.ActionOpenLink, ID: "b1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}, Args: &gui.OpenLink{URL: lacks}}, lacks},
	} {
		for _, opens := range []bool{false, true} {
			name, want, said := c.name+", and the browser does not open", "failed slk could not open the link, in slk or in the browser.", "Failed to open link"
			if opens {
				name, want, said = c.name+", and the browser opens", "done ", ""
			}
			t.Run(name, func(t *testing.T) {
				keepToasts(t)
				app, pageURL, calls := moveApp(t)
				var browser []string
				app.setDesktopForTest(func(d *core.DesktopServiceFuncs) {
					d.Open = func(url string) error {
						browser = append(browser, url)
						if opens {
							return nil
						}
						return errors.New("no browser")
					}
				})
				app.browserOpener = app.openURLCmd // slk's own, where moveApp only records
				before := moveState(app)
				_, cmd := app.Update(pageActionMsg(app, c.act))
				runToEnd(app, cmd)
				if got := pageOutcomeOf(t, pageURL, "b1"); got != want {
					t.Errorf("outcome %q, want %q", got, want)
				}
				if moveState(app) != before || len(*calls) != 0 {
					t.Errorf("slk moved: %s (was %s), calls %v", moveState(app), before, *calls)
				}
				if !slices.Equal(browser, []string{c.url}) {
					t.Errorf("the browser was given %q, want %q once", browser, c.url)
				}
				if got := app.statusbar.Toast(); got != said {
					t.Errorf("the terminal says %q, want %q", got, said)
				}
				if toasts := pageToastsOf(t, pageURL); len(toasts) != 0 {
					t.Errorf("the page was told %q as well as the outcome", toasts)
				}
			})
		}
	}
}
