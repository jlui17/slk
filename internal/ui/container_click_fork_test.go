package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

const dockWalkURL = "https://kiosk.example/walks/7"

// dockWalk is an app's message with one container that folds and starts
// shut, whose subtitle links the dock walk.
func dockWalk(ts string) messages.MessageItem {
	return messages.MessageItem{TS: ts, UserID: "UBOT", UserName: "Harbor CI", BotID: "B01", Timestamp: "1:00 PM", Text: "Night shift notes",
		Blocks: blockkittest.FromJSON(`[{"type":"container","title":{"type":"plain_text","text":"Night shift notes"},
			"subtitle":{"type":"mrkdwn","text":"From <` + dockWalkURL + `|thedockwalk> on Tuesday"},"is_collapsible":true,"default_collapsed":true,
			"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Pier 4 lamp is out."}}]}]`)}
}

func dockWalkApp(t *testing.T) (*App, *[]string) {
	t.Helper()
	opened := new([]string)
	a := newHarnessApp(t, withHarnessSize(200, 40), withHarnessMessages(dockWalk("1.0")), withApp(func(a *App) {
		a.activeChannelID = "C1"
		a.browserOpener = func(url string) tea.Cmd {
			*opened = append(*opened, url)
			return nil
		}
	}))
	return a, opened
}

// A plain click on a link opens it, as in Slack, in a folding
// container's header too: the click on the link does not turn the fold,
// and a click on the header beside the link still does.
func TestClickOnLinkInAContainersHeaderOpensIt(t *testing.T) {
	a, opened := dockWalkApp(t)
	x, y := screenPos(t, a, "thedockwalk")
	clickAt(a, x+2, y)
	if len(*opened) != 1 || (*opened)[0] != dockWalkURL {
		t.Errorf("a click on the header's link opened %v, want [%s]", *opened, dockWalkURL)
	}
	if s := screen(a); strings.Contains(s, "Pier 4 lamp is out.") {
		t.Errorf("a click on the header's link must not open the fold:\n%s", s)
	}
	*opened = nil
	x, y = screenPos(t, a, "Night shift notes")
	clickAt(a, x+2, y)
	if s := screen(a); len(*opened) != 0 || !strings.Contains(s, "Pier 4 lamp is out.") {
		t.Errorf("a click on the title must open the fold and no link (opened %v):\n%s", *opened, s)
	}
}

func TestClickOnLinkInAContainersHeaderInTheThreadOpensIt(t *testing.T) {
	a, opened := dockWalkApp(t)
	a.threadVisible = true
	a.threadPanel.SetThread(messages.MessageItem{TS: "5.0", UserID: "U1", UserName: "alice", Timestamp: "1:05 PM", Text: "parent"},
		[]messages.MessageItem{dockWalk("5.1")}, "C1", "5.0")
	a.messagepane.SetMessages([]messages.MessageItem{{TS: "5.0", UserID: "U1", UserName: "alice", Timestamp: "1:05 PM", Text: "parent"}})
	x, y := screenPos(t, a, "thedockwalk")
	clickAt(a, x+2, y)
	if len(*opened) != 1 || (*opened)[0] != dockWalkURL {
		t.Errorf("a click on the header's link opened %v, want [%s]", *opened, dockWalkURL)
	}
	if s := screen(a); strings.Contains(s, "Pier 4 lamp is out.") {
		t.Errorf("a click on the header's link must not open the fold:\n%s", s)
	}
}
