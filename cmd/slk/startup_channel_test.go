package main

import (
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/sharedmap"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// TestStartupChannelOrder runs a launch through both halves, the
// messages cmd/slk builds (the cache-first paint's WorkspaceCachedMsg
// and main.go's WorkspaceReadyMsg fields) and the UI that reads them,
// with default_channel set every time. The channel opened is a link
// given on the command line, else the channel the herdr pane restores
// while the workspace still lists it, else default_channel, else the
// last visited channel; with and without
// the cache-first paint, which a warm start sends first.
func TestStartupChannelOrder(t *testing.T) {
	db := newCacheForTest(t)
	items := []sidebar.ChannelItem{
		{ID: "C1", Name: "general", Type: "channel"},
		{ID: "C2", Name: "random", Type: "channel"},
		{ID: "C3", Name: "lounge", Type: "channel"},
	}
	var finder []core.ChannelFinderItem
	for _, it := range items {
		if err := db.UpsertChannel(cache.Channel{ID: it.ID, WorkspaceID: "T1", Name: it.Name, Type: it.Type, IsMember: true}); err != nil {
			t.Fatal(err)
		}
		finder = append(finder, core.ChannelFinderItem{ID: it.ID, Name: it.Name, Type: it.Type, Joined: true})
	}
	if err := db.RecordChannelVisit("T1", "C2"); err != nil {
		t.Fatal(err)
	}
	visits, err := db.GetChannelVisits("T1")
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		name           string
		link           string // channel of a command-line link
		pane           *cache.PaneState
		defaultChannel string
		want           string
	}{
		{name: "command-line link", link: "C1", defaultChannel: "lounge", want: "C1"},
		{name: "pane restore", pane: &cache.PaneState{WorkspaceID: "T1", ChannelID: "C1"}, defaultChannel: "lounge", want: "C1"},
		// A saved conversation the workspace no longer lists (left or
		// archived since) opens what a launch with no saved state opens.
		{name: "pane restore of a conversation that is gone", pane: &cache.PaneState{WorkspaceID: "T1", ChannelID: "CGONE"}, defaultChannel: "lounge", want: "C3"},
		{name: "pane restore of a conversation that is gone, no default_channel", pane: &cache.PaneState{WorkspaceID: "T1", ChannelID: "CGONE"}, defaultChannel: "no-such-channel", want: "C2"},
		{name: "default_channel", defaultChannel: "lounge", want: "C3"},
		{name: "last visited", defaultChannel: "no-such-channel", want: "C2"},
	} {
		for _, cacheFirst := range []bool{false, true} {
			name := tc.name
			if cacheFirst {
				name += " after the cache-first paint"
			}
			t.Run(name, func(t *testing.T) {
				cfg := config.Config{Workspaces: map[string]config.Workspace{
					"acme": {TeamID: "T1", DefaultChannel: tc.defaultChannel},
				}}
				app := ui.NewApp()
				app.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
				if tc.link != "" {
					// resolveStartupWorkspace drops the pane restore
					// for a launch with a link.
					app.SetStartupLink(tc.link, "1700000000.000100", "")
				}
				if cacheFirst {
					l := newCacheFirstLoader(db, cfg, "15:04", newWorkspaceRouter())
					cached, ok := l.cachedWorkspaceMsg("T1", "Acme", tc.pane)
					if !ok {
						t.Fatal("no cache-first paint")
					}
					deliverStartup(app, cached)
				}
				wctx := &WorkspaceContext{TeamID: "T1", Channels: items, LastVisitedByChannel: sharedmap.FromMap(visits)}
				deliverStartup(app, ui.WorkspaceReadyMsg{
					TeamID:         "T1",
					TeamName:       "Acme",
					Channels:       items,
					FinderItems:    finder,
					InitialActive:  true,
					LastChannelID:  readyChannelFor(tc.pane, wctx),
					DefaultChannel: paneDefaultChannel(tc.pane, wctx, cfg.ResolveDefaultChannel("T1")),
				})
				if got := app.ActiveChannelID(); got != tc.want {
					t.Errorf("opened %q, want %q", got, tc.want)
				}
			})
		}
	}
}

// deliverStartup feeds msg to app and delivers the ChannelSelectedMsg
// its commands produce, which is how a startup selection takes effect.
// Other commands' messages are dropped, and a command that does not
// answer within 300ms is a timer.
func deliverStartup(app *ui.App, msg tea.Msg) {
	_, cmd := app.Update(msg)
	deliverChannelSelections(app, cmd)
}

func deliverChannelSelections(app *ui.App, cmd tea.Cmd) {
	if cmd == nil {
		return
	}
	done := make(chan tea.Msg, 1)
	go func() { done <- cmd() }()
	select {
	case msg := <-done:
		switch m := msg.(type) {
		case tea.BatchMsg:
			for _, c := range m {
				deliverChannelSelections(app, c)
			}
		case ui.ChannelSelectedMsg:
			app.Update(m)
		}
	case <-time.After(300 * time.Millisecond):
	}
}
