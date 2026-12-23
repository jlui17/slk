package ui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/wintree"
)

// danaDM is a 160x40 App showing a direct message with a person slk has
// not read yet: its row, header, status bar and message box all carry
// the user id.
func danaDM(t *testing.T) *App {
	t.Helper()
	a := newTestApp(t, withSize(160, 40), withActiveTeam("T1"))
	a.SetChannels([]sidebar.ChannelItem{
		{ID: "D2", Name: "U0DANA", Type: "dm", DMUserID: "U0DANA"},
		{ID: "C2", Name: "eng", Type: "channel"},
	})
	a.Update(ChannelSelectedMsg{ID: "D2", Name: "U0DANA", Type: "dm"})
	if n := strings.Count(ansi.Strip(a.View().Content), "U0DANA"); n < 4 {
		t.Fatalf("before the name resolves the id shows %d times, want the row, the header, the status bar and the message box:\n%s", n, ansi.Strip(a.View().Content))
	}
	return a
}

// A direct message opened before slk had read who it is with takes the
// person's name when it resolves, everywhere the id stood: the header,
// the status bar and the message box, as its row in the channel list
// does.
func TestShownDM_TakesThePersonsNameWhenItResolves(t *testing.T) {
	a := danaDM(t)
	a.Update(DMNameResolvedMsg{ChannelID: "D2", DisplayName: "Dana Kim"})
	out := ansi.Strip(a.View().Content)
	if strings.Contains(out, "U0DANA") {
		t.Errorf("the id still shows after the name resolved:\n%s", out)
	}
	if n := strings.Count(out, "Dana Kim"); n < 4 {
		t.Errorf("the name shows %d times, want the row, the header, the status bar and the message box:\n%s", n, out)
	}
	if a.messagepane.ChannelType() != "dm" || a.appHome.channelID != "" {
		t.Errorf("a person's direct message became kind %q with an app open on %q", a.messagepane.ChannelType(), a.appHome.channelID)
	}
}

// Every window that shows the direct message takes the name, and a
// window focused later brings it to the status bar and the message box:
// the name is the window's, not only the pane's of the moment.
func TestShownDM_EveryWindowTakesTheName(t *testing.T) {
	a := danaDM(t)
	first := a.focusedWin
	_ = a.splitWindow(wintree.SplitSideBySide)
	a.Update(ChannelSelectedMsg{ID: "C2", Name: "eng", Type: "channel"}) // the new window, on another conversation

	a.Update(DMNameResolvedMsg{ChannelID: "D2", DisplayName: "Dana Kim"})
	out := ansi.Strip(a.View().Content)
	if strings.Contains(out, "U0DANA") {
		t.Errorf("the id still shows in the window that is not focused:\n%s", out)
	}
	if !strings.Contains(out, "Message #eng") {
		t.Errorf("the message box left the focused conversation:\n%s", out)
	}

	_ = a.focusWindow(first)
	out = ansi.Strip(a.View().Content)
	if strings.Contains(out, "U0DANA") || strings.Count(out, "Dana Kim") < 4 {
		t.Errorf("focusing the direct message's window brought the id back:\n%s", out)
	}
}

// The page draws the conversation's name from slk's pane: its header
// and its message box take the name too.
func TestShownDM_ThePageTakesTheName(t *testing.T) {
	a := danaDM(t)
	calls := installThreadPagePane(t, a)
	pressKey(t, a, keyPress('W'))
	pageURL := calls.opens[0].url
	readThreadPage(t, a, pageURL)
	if page := pageParts(t, pageURL, "channel-head", "channel-box"); !strings.Contains(page, "U0DANA") {
		t.Fatalf("before the name resolves the page lacks the id:\n%s", page)
	}
	a.Update(DMNameResolvedMsg{ChannelID: "D2", DisplayName: "Dana Kim"})
	page := pageParts(t, pageURL, "channel-head", "channel-box")
	if strings.Contains(page, "U0DANA") || !strings.Contains(page, "Dana Kim") {
		t.Errorf("the page's header and message box after the name resolved:\n%s", page)
	}
}
