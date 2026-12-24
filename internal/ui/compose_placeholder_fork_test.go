package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/wintree"
)

// placeholderChannels is a person's direct message and a channel, the
// two a test here moves between, and a direct message of each other
// kind.
var placeholderChannels = []sidebar.ChannelItem{
	{ID: "D2", Name: "Dana Kim", Type: "dm", DMUserID: "U0DANA"},
	{ID: "C2", Name: "eng", Type: "channel"},
	{ID: "G2", Name: "Dana Kim, Robin Vale", Type: "group_dm"},
	{ID: "D3", Name: "Tally", Type: "app"},
}

// The message box names its conversation as the Slack app's does: a
// channel with a "#", a direct message by its people alone.
func TestMessageBoxNamesADirectMessageWithoutAHash(t *testing.T) {
	for _, c := range []struct{ kind, name, want string }{
		{"dm", "Dana Kim", "Message Dana Kim... (i to insert)"},
		{"group_dm", "Dana Kim, Robin Vale", "Message Dana Kim, Robin Vale... (i to insert)"},
		{"channel", "eng", "Message #eng... (i to insert)"},
		{"private", "eng-leads", "Message #eng-leads... (i to insert)"},
	} {
		t.Run(c.kind, func(t *testing.T) {
			a := newTestApp(t, withSize(160, 40), withActiveTeam("T1"))
			a.SetChannels([]sidebar.ChannelItem{{ID: "X1", Name: c.name, Type: c.kind}})
			a.Update(ChannelSelectedMsg{ID: "X1", Name: c.name, Type: c.kind})
			if out := ansi.Strip(a.View().Content); !strings.Contains(out, c.want) {
				t.Errorf("the message box of a %s lacks %q:\n%s", c.kind, c.want, out)
			}
		})
	}
}

// A window that is not focused draws its own conversation's box
// (compose.DraftView), and a window that takes focus draws the box of
// the conversation it shows: each names its own, by its own kind.
func TestEveryWindowsBoxNamesItsOwnConversation(t *testing.T) {
	a := newTestApp(t, withSize(200, 40), withActiveTeam("T1"))
	a.SetChannels(placeholderChannels)
	a.Update(ChannelSelectedMsg{ID: "D2", Name: "Dana Kim", Type: "dm"})
	first := a.focusedWin
	_ = a.splitWindow(wintree.SplitSideBySide)
	a.Update(ChannelSelectedMsg{ID: "C2", Name: "eng", Type: "channel"}) // the new window, on another conversation

	check := func(focused string) {
		t.Helper()
		out := ansi.Strip(a.View().Content)
		for _, want := range []string{"Message Dana Kim...", "Message #eng..."} {
			if !strings.Contains(out, want) {
				t.Errorf("with the %s focused, no box reads %q:\n%s", focused, want, out)
			}
		}
	}
	check("channel")
	_ = a.focusWindow(first)
	check("direct message")
}

// The box of a thread names the thread's conversation the same way.
func TestThreadBoxNamesADirectMessageWithoutAHash(t *testing.T) {
	a := newTestApp(t, withSize(200, 40), withActiveTeam("T1"))
	a.SetChannels(placeholderChannels)
	for _, c := range []struct{ channelID, want string }{
		{"D2", "Message Dana Kim... (i to insert)"},
		{"C2", "Message #eng... (i to insert)"},
	} {
		a.openThreadPanel(messages.MessageItem{TS: "100.0"}, c.channelID, "100.0")
		if box := ansi.Strip(a.threadCompose.View(60, false)); !strings.Contains(box, c.want) {
			t.Errorf("the box of a thread in %s lacks %q:\n%s", c.channelID, c.want, box)
		}
	}
}

// Ctrl+O in the box of a thread says where the reply goes too, in the
// Slack app's words: a channel by its name, and a direct message as
// "direct message", since nobody's name is where it goes.
func TestThreadBoxAlsoSendNamesADirectMessageAsOne(t *testing.T) {
	for _, c := range []struct{ channelID, want string }{
		{"C2", "↪ also send to #eng  (ctrl+o to cancel)"},
		{"D2", "↪ also send as direct message  (ctrl+o to cancel)"},
		{"G2", "↪ also send as direct message  (ctrl+o to cancel)"},
		{"D3", "↪ also send as direct message  (ctrl+o to cancel)"},
	} {
		a := newTestApp(t, withSize(200, 40), withActiveTeam("T1"))
		a.SetChannels(placeholderChannels)
		a.openThreadPanel(messages.MessageItem{TS: "100.0"}, c.channelID, "100.0")
		pressKey(t, a, keyPress('i'))
		pressKey(t, a, keyMod('o', tea.ModCtrl))
		if !a.threadCompose.Broadcast() {
			t.Fatalf("%s: Ctrl+O in the thread's box did not turn \"also send\" on", c.channelID)
		}
		if out := ansi.Strip(a.View().Content); !strings.Contains(out, c.want) {
			t.Errorf("the box of a thread in %s lacks %q:\n%s", c.channelID, c.want, out)
		}
	}
}
