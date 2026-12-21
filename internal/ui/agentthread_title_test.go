package ui

import (
	"testing"

	"github.com/gammons/slk/internal/ui/sidebar"
)

// herdr's row for an agent thread names its conversation as the sidebar
// draws it: # before a channel, none before a DM, a group DM or an app.
func TestAgentThreadTitleNamesTheConversationAsTheSidebarDoes(t *testing.T) {
	a := newTestApp(t, withChannels(
		sidebar.ChannelItem{ID: "C1", Name: "kiosk-app", Type: "channel"},
		sidebar.ChannelItem{ID: "G1", Name: "design", Type: "private"},
		sidebar.ChannelItem{ID: "D1", Name: "Claude", Type: "app"},
		sidebar.ChannelItem{ID: "D2", Name: "Nadia Brandt", Type: "dm"},
	))
	a.channelNames = map[string]string{"C1": "kiosk-app", "G1": "design", "D1": "Claude", "D2": "Nadia Brandt"}
	for _, c := range []struct{ id, conv, want string }{
		{"C1", "kiosk-app", "#kiosk-app Fix the label wrap"},
		{"G1", "design", "#design Fix the label wrap"},
		{"D1", "Claude", "Claude Fix the label wrap"},
		{"D2", "Nadia Brandt", "Nadia Brandt Fix the label wrap"},
	} {
		title := a.agentThreadTitle(c.id, "Fix the label wrap")
		if title != c.want {
			t.Errorf("agentThreadTitle(%s) = %q, want %q", c.id, title, c.want)
		}
		if got := agentSnippet(title, c.conv); got != "Fix the label wrap" {
			t.Errorf("agentSnippet(%q, %q) = %q, want the snippet alone", title, c.conv, got)
		}
	}
	// A snippet that starts with the channel's name keeps it.
	if got := agentSnippet("#deploy deploy fails", "deploy"); got != "deploy fails" {
		t.Errorf("agentSnippet = %q, want %q", got, "deploy fails")
	}
}
