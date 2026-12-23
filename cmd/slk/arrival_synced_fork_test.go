package main

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
)

// A conversation slk last read before its socket came up is asked for
// again when it is opened just after a message arrives there, and shows
// what was sent while slk was away. The socket does not replay what it
// missed, so the cache holds the messages from the last read and the
// one that arrived, and not the ones between. The arrival stamped the
// channel synced, and for 30 s an opening drew that cache as the whole
// conversation and asked Slack nothing.
func TestArrival_DoesNotMakeAChannelFreshThatWasLastReadBeforeTheSocketCameUp(t *testing.T) {
	const before, missed, arrived = "1700000001.000100", "1700000002.000100", "1700000003.000100"
	db := newCacheForTest(t)
	if err := db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	if err := db.UpsertMessage(cache.Message{TS: before, ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "The kiosk screens arrive on Thursday."}); err != nil {
		t.Fatal(err)
	}
	lastRead := time.Now().Add(-time.Hour).Unix()
	if err := db.SetChannelSyncedAt("C1", lastRead); err != nil {
		t.Fatal(err)
	}
	names := newUserNameStore(map[string]string{"U1": "ben", "U2": "cleo"})
	h := &rtmEventHandler{
		program:       &captureSender{},
		db:            db,
		workspaceID:   "T1",
		userNames:     names,
		isActive:      func() bool { return true },
		currentUserID: "USELF",
		channelTypes:  map[string]string{"C1": "channel"},
	}

	h.OnConnect()
	h.wsCtx = &WorkspaceContext{}
	h.OnMessage("C1", "U2", arrived, "Is the delivery still on?", "", "", false, false, nil, slack.Blocks{}, nil, "", "")

	if got := db.GetChannelSyncedAt("C1"); got != lastRead {
		t.Errorf("synced_at moved from %d to %d when a message arrived in a channel last read before the socket came up, want it left: a fresh stamp says the cache has the whole conversation", lastRead, got)
	}

	fetches := 0
	app := ui.NewApp()
	app.Update(tea.WindowSizeMsg{Width: 120, Height: 30})
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		ReadCache: func(id ids.ChannelID) []messages.MessageItem {
			return loadCachedMessages(db, "USELF", string(id), names, "15:04", nil)
		},
		SyncedAt: func(id ids.ChannelID) int64 { return db.GetChannelSyncedAt(string(id)) },
		Fetch: func(id ids.ChannelID, _ string) core.Msg {
			fetches++
			return ui.MessagesLoadedMsg{ChannelID: string(id), Messages: []messages.MessageItem{
				{TS: before, UserID: "U1", UserName: "ben", Text: "The kiosk screens arrive on Thursday."},
				{TS: missed, UserID: "U1", UserName: "ben", Text: "They moved it to Friday."},
				{TS: arrived, UserID: "U2", UserName: "cleo", Text: "Is the delivery still on?"},
			}}
		},
		MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { return nil },
	}))
	_, cmd := app.Update(ui.ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	deliverLoadedMessages(app, cmd)

	if fetches != 1 {
		t.Errorf("the opening asked Slack %d times, want 1", fetches)
	}
	if screen := ansi.Strip(app.View().Content); !strings.Contains(screen, "They moved it to Friday.") {
		t.Errorf("the conversation is shown without the message sent while slk was away:\n%s", screen)
	}
}

// An arrival keeps a channel fresh that slk read since its socket came
// up: it has had every message since, so the cache is whole and an
// opening has nothing to ask.
func TestArrival_KeepsAChannelFreshThatWasReadSinceTheSocketCameUp(t *testing.T) {
	db := newCacheForTest(t)
	if err := db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	h := &rtmEventHandler{
		program:       &captureSender{},
		db:            db,
		workspaceID:   "T1",
		userNames:     newUserNameStore(nil),
		isActive:      func() bool { return true },
		currentUserID: "USELF",
		channelTypes:  map[string]string{"C1": "channel"},
	}
	h.OnConnect()
	h.wsCtx = &WorkspaceContext{}
	read := time.Now().Unix()
	if err := db.SetChannelSyncedAt("C1", read); err != nil {
		t.Fatal(err)
	}
	time.Sleep(1100 * time.Millisecond) // synced_at is in whole seconds

	h.OnMessage("C1", "U2", "1700000003.000100", "Is the delivery still on?", "", "", false, false, nil, slack.Blocks{}, nil, "", "")

	if got := db.GetChannelSyncedAt("C1"); got <= read {
		t.Errorf("synced_at = %d after an arrival in a channel read at %d, since the socket came up; want it moved to the arrival", got, read)
	}
}

// A wake is taken as the socket coming up is: the machine slept, the
// socket may have missed messages, and no OnConnect says so.
func TestArrival_DoesNotMakeAChannelFreshThatWasLastReadBeforeAWake(t *testing.T) {
	db := newCacheForTest(t)
	if err := db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	lastRead := time.Now().Add(-time.Hour).Unix()
	if err := db.SetChannelSyncedAt("C1", lastRead); err != nil {
		t.Fatal(err)
	}
	h := &rtmEventHandler{
		db:            db,
		workspaceID:   "T1",
		userNames:     newUserNameStore(nil),
		isActive:      func() bool { return true },
		currentUserID: "USELF",
		channelTypes:  map[string]string{"C1": "channel"},
	}
	h.syncOnReconnect("wake")
	h.wsCtx = &WorkspaceContext{}

	h.OnMessage("C1", "U2", "1700000003.000100", "Is the delivery still on?", "", "", false, false, nil, slack.Blocks{}, nil, "", "")

	if got := db.GetChannelSyncedAt("C1"); got != lastRead {
		t.Errorf("synced_at moved from %d to %d when a message arrived in a channel last read before the wake, want it left", lastRead, got)
	}
}

// A message that arrives and that the cache refuses takes the channel's
// stamp away, and leaves its newest message time: the cache is known to
// lack a message, so the next opening asks Slack and shows it. Stamped
// by the arrival all the same, the channel was drawn for 30 s from the
// cache, without the message that arrived, with nothing asked.
func TestArrival_ThatTheCacheDidNotKeepLeavesTheChannelUnstamped(t *testing.T) {
	const first, arrived = "1700000001.000100", "1700000003.000100"
	db, path := cacheFile(t)
	names := newUserNameStore(map[string]string{"U1": "ben", "U2": "cleo"})
	h := &rtmEventHandler{
		program:       &captureSender{},
		db:            db,
		workspaceID:   "T1",
		userNames:     names,
		isActive:      func() bool { return false },
		currentUserID: "USELF",
		channelTypes:  map[string]string{"C1": "channel"},
	}
	h.OnConnect()
	h.wsCtx = &WorkspaceContext{}
	if err := db.UpsertMessage(cache.Message{TS: first, ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "The kiosk screens arrive on Thursday."}); err != nil {
		t.Fatal(err)
	}
	if err := db.SetChannelSyncedAt("C1", time.Now().Unix()); err != nil {
		t.Fatal(err)
	}
	refuseMessageWrites(t, path)

	h.OnMessage("C1", "U2", arrived, "Is the delivery still on?", "", "", false, false, nil, slack.Blocks{}, nil, "", "")

	if got := db.GetChannelSyncedAt("C1"); got != 0 {
		t.Errorf("synced_at = %d after an arrival the cache did not keep, want 0: a stamp says the cache has the whole conversation", got)
	}
	if got := db.GetChannelLatestSyncedTS("C1"); got != "" {
		t.Errorf("latest_synced_ts = %q after an arrival the cache did not keep, want none", got)
	}

	fetches := 0
	app := ui.NewApp()
	app.Update(tea.WindowSizeMsg{Width: 120, Height: 30})
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		ReadCache: func(id ids.ChannelID) []messages.MessageItem {
			return loadCachedMessages(db, "USELF", string(id), names, "15:04", nil)
		},
		SyncedAt: func(id ids.ChannelID) int64 { return db.GetChannelSyncedAt(string(id)) },
		Fetch: func(id ids.ChannelID, _ string) core.Msg {
			fetches++
			return ui.MessagesLoadedMsg{ChannelID: string(id), Messages: []messages.MessageItem{
				{TS: first, UserID: "U1", UserName: "ben", Text: "The kiosk screens arrive on Thursday."},
				{TS: arrived, UserID: "U2", UserName: "cleo", Text: "Is the delivery still on?"},
			}}
		},
		MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { return nil },
	}))
	_, cmd := app.Update(ui.ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	deliverLoadedMessages(app, cmd)

	if fetches != 1 {
		t.Errorf("the opening asked Slack %d times, want 1", fetches)
	}
	if screen := ansi.Strip(app.View().Content); !strings.Contains(screen, "Is the delivery still on?") {
		t.Errorf("the conversation is shown without the message that arrived:\n%s", screen)
	}
}

// deliverLoadedMessages runs cmd, and the commands of a batch it
// answers, and gives the App each history a fetch answers.
func deliverLoadedMessages(app *ui.App, cmd tea.Cmd) {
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
				deliverLoadedMessages(app, c)
			}
		case ui.MessagesLoadedMsg:
			app.Update(m)
		}
	case <-time.After(300 * time.Millisecond):
	}
}
