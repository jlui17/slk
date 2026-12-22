package main

import (
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/sharedmap"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// slk gui keeps its place under a key of its own, whatever pane it was
// started from: the terminal slk of that pane reads and moves another.
func TestPaneStateKey_SlkGUIHasItsOwn(t *testing.T) {
	t.Setenv("HERDR_PANE_ID", "w1-p2")
	if got := paneStateKey(); got != "w1-p2" {
		t.Fatalf("a terminal slk's key %q, want its herdr pane's", got)
	}
	guiMode = &guiSettings{}
	defer func() { guiMode = nil }()
	if got := paneStateKey(); got != "gui" {
		t.Errorf("slk gui's key %q, want its own, gui", got)
	}
}

// slk gui comes back where it was: the place it had when it stopped
// (workspace, conversation, open thread) is saved under its own key as
// the place changes, and the next slk gui starts there, where it started
// in the last visited conversation with no thread. The conversation it
// opens by itself is not one its fetch may mark read. With no saved
// place it starts as it did.
func TestGUI_ComesBackWhereItWas(t *testing.T) {
	t.Setenv("HERDR_PANE_ID", "w1-p2") // the pane slk gui was started from
	guiMode = &guiSettings{}
	defer func() { guiMode = nil }()
	const thread = "1700000000.000100"
	db := newCacheForTest(t)
	items := []sidebar.ChannelItem{
		{ID: "C1", Name: "general", Type: "channel"},
		{ID: "C2", Name: "random", Type: "channel"},
		{ID: "C3", Name: "lounge", Type: "channel"},
	}
	var finder []core.ChannelFinderItem
	for _, it := range items {
		finder = append(finder, core.ChannelFinderItem{ID: it.ID, Name: it.Name, Type: it.Type, Joined: true})
	}
	visits := map[string]int64{"C2": 10}

	// start is one slk gui on db, through what run() does with the saved
	// place: read it and open its writer (openPaneState), let it pick the
	// workspace and queue its thread (resolveStartupWorkspace), and hand
	// the connected workspace's WorkspaceReadyMsg its conversation. stop
	// is slk gui ending: the writer's last write lands.
	start := func() (app *ui.App, writer *paneStateWriter, stop func()) {
		var cfg config.Config
		applyGUIConfig(&cfg)
		writer, saved := openPaneState(db, cfg.Restore)
		if writer == nil {
			t.Fatal("slk gui runs with its saved place off: nothing is read or written")
		}
		app = ui.NewApp()
		app.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
		app.Update(tea.WindowSizeMsg{Width: 160, Height: 48})
		app.SetPaneStateRecorder(func(teamID, channelID, threadTS string) {
			writer.Record(cache.PaneState{WorkspaceID: teamID, ChannelID: channelID, ThreadTS: threadTS})
		})
		teamID, _, saved, err := resolveStartupWorkspace([]slackclient.Token{{TeamID: "T1", Domain: "acme"}}, nil, saved, "", app.SetStartupLink)
		if err != nil {
			t.Fatal(err)
		}
		if saved != nil && teamID != "T1" {
			t.Errorf("the saved place's workspace %q does not start active", teamID)
		}
		wctx := &WorkspaceContext{TeamID: "T1", Channels: items, LastVisitedByChannel: sharedmap.FromMap(visits)}
		deliverStartup(app, ui.WorkspaceReadyMsg{
			TeamID:         "T1",
			TeamName:       "Acme",
			Channels:       items,
			FinderItems:    finder,
			InitialActive:  true,
			LastChannelID:  readyChannelFor(saved, wctx),
			DefaultChannel: paneDefaultChannel(saved, wctx, ""),
		})
		return app, writer, writer.Close
	}
	savedPlace := func() cache.PaneState {
		t.Helper()
		st, ok, err := db.GetPaneState("gui")
		if err != nil || !ok {
			t.Fatalf("no place saved under slk gui's key: ok=%v err=%v", ok, err)
		}
		return st
	}

	// The first slk gui has no saved place and starts as before, in the
	// last visited conversation; that place is saved.
	app, writer, stop := start()
	if got := app.ActiveChannelID(); got != "C2" {
		t.Fatalf("with no saved place slk gui opened %q, want the last visited C2", got)
	}
	// The reader's page opens #lounge, then a thread in it: the App
	// reports each (ui's TestPaneStateReporting), here the conversation
	// through the App and the thread as the recorder writes it.
	app.Update(ui.ChannelSelectedMsg{ID: "C3", Name: "lounge", Type: "channel"})
	writer.Record(cache.PaneState{WorkspaceID: "T1", ChannelID: "C3", ThreadTS: thread})
	stop()
	if got, want := savedPlace(), (cache.PaneState{WorkspaceID: "T1", ChannelID: "C3", ThreadTS: thread}); got != want {
		t.Fatalf("saved place %+v, want %+v", got, want)
	}
	if _, ok, _ := db.GetPaneState("w1-p2"); ok {
		t.Error("slk gui wrote its place under the key of the pane it was started from")
	}

	// The next slk gui starts there: the conversation is open, and the
	// thread is, since the place it reports once started still names it
	// (a start that opened no thread reports the conversation alone).
	app, _, stop = start()
	if got := app.ActiveChannelID(); got != "C3" {
		t.Errorf("slk gui came back in %q, want C3", got)
	}
	if app.EntryMarkAllowed("C3") {
		t.Error("the fetch of the conversation slk gui opened by itself may mark it read")
	}
	stop()
	if got, want := savedPlace(), (cache.PaneState{WorkspaceID: "T1", ChannelID: "C3", ThreadTS: thread}); got != want {
		t.Errorf("after the restart the saved place is %+v, want %+v: the thread open again", got, want)
	}
}
