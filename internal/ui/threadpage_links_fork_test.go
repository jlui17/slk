package ui

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// linkPageApp is an App in team T1, whose Slack subdomain is "acme" with
// the alias "acme-old", that knows channel C2; the thread C1/1.0 is open
// and the thread page reads it. Links slk hands the browser are
// recorded.
func linkPageApp(t *testing.T) (app *App, browsed *[]string, pageURL string) {
	t.Helper()
	app = newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	app.workspaceDomains["T1"] = "acme"
	app.permalinkDomains["T1"] = []string{"acme-old"}
	app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
		return "plans", "channel", id == "C2"
	})
	browsed = &[]string{}
	app.browserOpener = func(url string) tea.Cmd {
		*browsed = append(*browsed, url)
		return nil
	}
	calls := installThreadPagePane(t, app)
	openTestThread(app, "see the plan")
	pressKey(t, app, keyPress('W'))
	pageURL = calls.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, browsed, pageURL
}

func openLink(id, url string) gui.Action {
	return gui.Action{Type: gui.ActionOpenLink, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}, Args: &gui.OpenLink{URL: url}}
}

// A link to a conversation, a message or a reply in a thread opens from
// the page as a click on it opens in slk's terminal: the same
// OpenLinkMsg into the same reducer, which moves slk to the
// conversation, and the page follows slk. A link to a conversation slk
// does not know goes to the browser, as from the terminal.
func TestPageOpenLink_GoesWhereAClickInTheTerminalGoes(t *testing.T) {
	for _, url := range []string{
		"https://acme.slack.com/archives/C2",
		"https://acme.slack.com/archives/C2/p1700000000000100",
		"https://acme-old.slack.com/archives/C2/p1700000000000200?thread_ts=1700000000.000100&cid=C2",
		"https://acme.slack.com/archives/C9/p1700000000000100",
	} {
		where := func(app *App, browsed *[]string) string {
			return fmt.Sprintf("active %q, thread %q open %v, browsed %v", app.activeChannelID, app.threadPanel.ThreadTS(), app.threadVisible, *browsed)
		}
		term, termBrowsed, _ := linkPageApp(t)
		click := (&dragState{panel: PanelThread, link: url}).openPressedLink(term)
		if m := click(); m != (OpenLinkMsg{URL: url}) {
			t.Fatalf("%s: the terminal's click sends %+v", url, m)
		}
		followLink(term, []tea.Msg{click()})

		app, browsed, pageURL := linkPageApp(t)
		followLink(app, pageAct(t, app, openLink("p1", url)))
		if got, want := where(app, browsed), where(term, termBrowsed); got != want {
			t.Errorf("%s: the page's open left %s, the terminal's click %s", url, got, want)
		}
		known := strings.Contains(url, "/C2")
		if (app.activeChannelID == "C2") != known || (len(*browsed) == 1) == known {
			t.Errorf("%s: %s", url, where(app, browsed))
		}
		if known && strings.Contains(url, "/p1700000000000100") {
			// A link to a message settles where its navigation ends: when
			// the conversation's messages land, here holding it, in the
			// terminal's slk and the page's in that step. A link to a
			// reply ends at once, as its thread opens.
			if o := pageOutcomeOf(t, pageURL, "p1"); o != "pending " {
				t.Errorf("%s: outcome %q before the messages land", url, o)
			}
			if term.pendingLinkNav == nil || app.pendingLinkNav == nil {
				t.Errorf("%s: a navigation ended before the messages landed: the click's on %v, the page's on %v", url, term.pendingLinkNav != nil, app.pendingLinkNav != nil)
			}
			loaded := MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{{TS: "1700000000.000100", UserName: "Nadia", Text: "the plan"}}}
			term.Update(loaded)
			app.Update(loaded)
			if term.pendingLinkNav != nil || app.pendingLinkNav != nil {
				t.Errorf("%s: the messages landed and a navigation goes on: the click's %v, the page's %v", url, term.pendingLinkNav != nil, app.pendingLinkNav != nil)
			}
		}
		if o := pageOutcomeOf(t, pageURL, "p1"); o != "done " {
			t.Errorf("%s: outcome %q", url, o)
		}
	}
}

// slk opens from the page only a link to a Slack conversation or
// message, and only for a message in the thread it shows; anything else
// is refused, and nothing opens.
func TestPageOpenLink_RefusesAnythingElse(t *testing.T) {
	for _, c := range []struct {
		name string
		act  gui.Action
		why  string
	}{
		{"a site", openLink("p1", "https://example.com/x"), "slk opens only links to Slack conversations"},
		{"a Slack profile", openLink("p1", "https://acme.slack.com/team/U1"), "slk opens only links to Slack conversations"},
		{"a message not in the thread", func() gui.Action {
			a := openLink("p1", "https://acme.slack.com/archives/C2")
			a.MessageTS = "9.0"
			return a
		}(), "That message is no longer in the thread"},
		{"another workspace", func() gui.Action {
			a := openLink("p1", "https://acme.slack.com/archives/C2")
			a.TeamID = "T2"
			return a
		}(), "slk has switched to another workspace"},
	} {
		app, browsed, pageURL := linkPageApp(t)
		msgs := pageAct(t, app, c.act)
		if len(msgs) != 0 || len(*browsed) != 0 {
			t.Errorf("%s: slk did %+v, browsed %v", c.name, msgs, *browsed)
		}
		if o := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(o, "refused "+c.why) {
			t.Errorf("%s: outcome %q, want refused with %q", c.name, o, c.why)
		}
	}
}

// The page learns the active workspace's subdomains, its alias among
// them, to tell which links to send slk; a workspace switch tells it
// the new ones.
func TestThreadPage_LinksNameTheWorkspacesSubdomains(t *testing.T) {
	app, _, pageURL := linkPageApp(t)
	links := func() string {
		resp, err := http.Get(pageURL + "part/links")
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return string(body)
	}
	if got := links(); got != `<div data-domains="acme acme-old"></div>` {
		t.Errorf("links part %q", got)
	}
	// Another alias in place of the old one: as many as before.
	app.permalinkDomains["T1"] = []string{"acme-2024"}
	app.Update(threadPageNoopMsg{})
	if got := links(); got != `<div data-domains="acme acme-2024"></div>` {
		t.Errorf("after an alias changed: links part %q", got)
	}
	app.workspaceDomains["T2"] = "bolt"
	app.activeTeamID = "T2"
	app.Update(threadPageNoopMsg{})
	if got := links(); got != `<div data-domains="bolt"></div>` {
		t.Errorf("after a switch: links part %q", got)
	}
}

// followLink runs the page's open of a link to its end: msgs, and the
// messages their commands answer, but not a channel's history fetch,
// which the test app's fake cannot answer.
func followLink(app *App, msgs []tea.Msg) {
	for len(msgs) > 0 {
		m := msgs[0]
		msgs = msgs[1:]
		_, cmd := app.Update(m)
		switch m.(type) {
		case ChannelSelectedMsg, pageSwitchMsg:
			continue
		}
		msgs = append(msgs, drainCmds(cmd)...)
	}
}

// A link from the page is refused while slk is busy in the terminal, as
// opening a conversation is, with the same words, and the terminal is
// left as it was: text being written in the thread box (the switch would
// carry it to another conversation's box), an edit (the switch would
// cancel it), and a prompt (it belongs to the conversation it opened in).
func TestPageOpenLink_RefusedWhileTheTerminalIsBusy(t *testing.T) {
	for _, c := range []struct {
		name string
		set  func(app *App)
		why  string
	}{
		{"writing in the thread box", func(app *App) {
			app.threadCompose.SetDraftContext("T1", "C1", "1.0")
			app.SetMode(ModeInsert)
			app.focusedPanel = PanelThread
			app.threadCompose.SetValue("half a reply")
		}, "slk is writing a message in the terminal"},
		{"editing a message", func(app *App) {
			app.threadCompose.SetDraftContext("T1", "C1", "1.0")
			app.editing.Begin("C1", "2.0", PanelThread, "")
			app.SetMode(ModeInsert)
			app.focusedPanel = PanelThread
			app.threadCompose.SetValue("my careful edit")
		}, "slk is editing a message"},
		{"a prompt open", func(app *App) {
			app.focusedPanel = PanelThread
			app.openConfirmPrompt("Delete message?", "x", func() tea.Msg { return nil })
		}, "slk has a prompt or picker open"},
	} {
		for _, url := range []string{
			"https://acme.slack.com/archives/C2",
			"https://acme.slack.com/archives/C1/p1700000000000100", // the conversation slk shows
		} {
			app, browsed, pageURL := linkPageApp(t)
			app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
				return "plans", "channel", id == "C1" || id == "C2"
			})
			app.activeChannelID = "C1"
			c.set(app)
			before := terminalOf(app)
			followLink(app, pageAct(t, app, openLink("p1", url)))
			if o := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(o, "refused "+c.why) {
				t.Errorf("%s, %s: outcome %q, want refused with %q", c.name, url, o, c.why)
			}
			if app.activeChannelID != "C1" || !app.threadVisible || len(*browsed) != 0 {
				t.Errorf("%s, %s: slk moved to %q, thread open %v, browsed %v", c.name, url, app.activeChannelID, app.threadVisible, *browsed)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("%s, %s: the terminal changed:\nbefore %+v\nafter  %+v", c.name, url, before, after)
			}
		}
	}
}

// A link from the page keeps slk's focus where it was, as the page's
// open-conversation does: to a conversation, to a message in the
// conversation slk shows, which closes the thread to show it, and to a
// reply, which opens its thread. Focus leaves the thread only when the
// thread it was in closed.
func TestPageOpenLink_KeepsSlksFocus(t *testing.T) {
	for _, c := range []struct {
		name, url string
		focus     Panel
		want      Panel
	}{
		{"a conversation", "https://acme.slack.com/archives/C2", PanelSidebar, PanelSidebar},
		{"a message in another conversation", "https://acme.slack.com/archives/C2/p1700000000000100", PanelSidebar, PanelSidebar},
		{"a message in this conversation", "https://acme.slack.com/archives/C1/p1700000000000100", PanelSidebar, PanelSidebar},
		{"a reply in this conversation", "https://acme.slack.com/archives/C1/p1700000000000200?thread_ts=1700000000.000100&cid=C1", PanelSidebar, PanelSidebar},
		{"a message in this conversation, from the thread", "https://acme.slack.com/archives/C1/p1700000000000100", PanelThread, PanelMessages},
	} {
		app, _, pageURL := linkPageApp(t)
		app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
			return "plans", "channel", id == "C1" || id == "C2"
		})
		app.activeChannelID = "C1"
		app.messagepane.SetMessages([]messages.MessageItem{{TS: "1700000000.000100", UserName: "Nadia", Text: "the plan"}})
		app.focusedPanel = c.focus
		followLink(app, pageAct(t, app, openLink("p1", c.url)))
		// A link to a message in another conversation settles where its
		// navigation ends, once that conversation's messages land.
		if c.url == "https://acme.slack.com/archives/C2/p1700000000000100" {
			if o := pageOutcomeOf(t, pageURL, "p1"); o != "pending " {
				t.Errorf("%s: outcome %q before the messages land, want pending", c.name, o)
			}
		}
		// The conversation's messages land holding the linked message, as
		// Slack's do (C2's, after the switch, too).
		app.Update(MessagesLoadedMsg{ChannelID: app.activeChannelID, Messages: []messages.MessageItem{{TS: "1700000000.000100", UserName: "Nadia", Text: "the plan"}}})
		if o := pageOutcomeOf(t, pageURL, "p1"); o != "done " {
			t.Errorf("%s: outcome %q", c.name, o)
		}
		if app.focusedPanel != c.want {
			t.Errorf("%s: focus %v, want %v", c.name, app.focusedPanel, c.want)
		}
	}
}
