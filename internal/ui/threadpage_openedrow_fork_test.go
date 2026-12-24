package ui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/ui/sidebar"
)

// A direct message Slack opens for the page while the reader is busy in
// the terminal shows in the list, the page's and the terminal's, though
// slk did not switch to it: slk hides a direct message with no read
// state unless it is the conversation on screen (sidebar.IsStale), and a
// new one has none. It stays until he goes to it; from there the list's
// own rule holds, as after an open on a free terminal.
func TestPageOpenDirectMessage_BusyLandingShowsItsRow(t *testing.T) {
	app, _, pageURL := peoplePage(t)
	app.SetSidebarStaleThreshold(30 * 24 * time.Hour) // slk's default (hide_inactive_after_days)
	listed := func() (page, terminal bool) {
		app.Update(threadPageNoopMsg{})
		html, _ := pageListHTML(t, app)
		for _, line := range strings.Split(screenText(app), "\n") {
			// The list is the screen's first column, 30 cells wide.
			if cells := []rune(line); strings.Contains(string(cells[:min(len(cells), 30)]), "Nadia") {
				terminal = true
			}
		}
		return strings.Contains(html, `data-id="DU1"`), terminal
	}
	if page, terminal := listed(); page || terminal {
		t.Fatalf("the direct message is listed before it was opened: the page %v, the terminal %v", page, terminal)
	}

	msgs := pageAct(t, app, openDMAct("o1", []string{"U1"}, []string{"Nadia"}))
	app.SetMode(ModeInsert)
	runOn(app, msgs)
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "done Opened the conversation with Nadia. slk did not switch to it because you are busy in the terminal." {
		t.Fatalf("outcome %q", got)
	}
	if page, terminal := listed(); !page || !terminal {
		t.Errorf("after the open the direct message is listed: the page %v, the terminal %v; want both", page, terminal)
	}

	// Slack's im_created comes after: the same conversation, added again.
	app.Update(ConversationOpenedMsg{TeamID: app.activeTeamID, Item: sidebar.ChannelItem{ID: "DU1", Name: "Nadia", Type: "dm", DMUserID: "U1"}})
	if page, terminal := listed(); !page || !terminal {
		t.Errorf("after Slack's im_created the direct message is listed: the page %v, the terminal %v; want both", page, terminal)
	}

	// He goes to it and away again: the list's own rule from here on,
	// which hides a direct message with no read state, as it does after
	// an open on a free terminal.
	app.SetMode(ModeNormal)
	app.Update(ChannelSelectedMsg{ID: "DU1", Name: "Nadia", Type: "dm"})
	if page, terminal := listed(); !page || !terminal {
		t.Errorf("on the direct message it is listed: the page %v, the terminal %v; want both", page, terminal)
	}
	app.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	if page, terminal := listed(); page || terminal {
		t.Errorf("once visited and left, the direct message is listed: the page %v, the terminal %v; want upstream's rule, neither", page, terminal)
	}
}
