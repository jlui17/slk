package ui

import (
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// newWatermarkTestApp wires an App whose channel service reports a
// tunable synced_at and counts background fetches.
func newWatermarkTestApp(t *testing.T, syncedAt *int64, fetches *int) *App {
	t.Helper()
	return newHarnessApp(t, withApp(func(a *App) {
		a.activeTeamID = "T1"
		a.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
			ReadCache: func(ids.ChannelID) []messages.MessageItem {
				return []messages.MessageItem{{TS: "1.0", UserName: "alice", UserID: "U1", Text: "hi", Timestamp: "1:00 PM"}}
			},
			SyncedAt: func(ids.ChannelID) int64 { return *syncedAt },
			Fetch:    func(ids.ChannelID, string) core.Msg { *fetches++; return nil },
			MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { return nil },
		}))
	}))
}

func selectWatermarkChannel(a *App, id string) {
	_, cmd := a.Update(ChannelSelectedMsg{ID: id, Name: "general", Type: "channel"})
	_ = drainCmds(cmd)
}

func TestChannelOpen_WatermarkDemotesProvablyFreshCache(t *testing.T) {
	syncedAt := time.Now().Unix()
	fetches := 0
	a := newWatermarkTestApp(t, &syncedAt, &fetches)

	selectWatermarkChannel(a, "C1")
	if fetches != 0 {
		t.Fatalf("fresh cache with no watermark fetched %d times; want tier-1 (no fetch)", fetches)
	}

	_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T1", Before: time.Unix(syncedAt, 0).Add(2 * time.Second)})
	selectWatermarkChannel(a, "C1")
	if fetches != 1 {
		t.Fatalf("cache synced before the reconnect watermark fetched %d times; want tier-2 (one background fetch)", fetches)
	}

	syncedAt = time.Now().Unix() + 5
	selectWatermarkChannel(a, "C1")
	if fetches != 1 {
		t.Fatalf("cache synced after the watermark fetched %d more times; want tier-1 again (total 1, got %d)", fetches-1, fetches)
	}
}

func TestChannelOpen_WatermarkOfOtherWorkspaceIsIgnored(t *testing.T) {
	syncedAt := time.Now().Unix()
	fetches := 0
	a := newWatermarkTestApp(t, &syncedAt, &fetches)

	_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T2", Before: time.Unix(syncedAt, 0).Add(2 * time.Second)})
	selectWatermarkChannel(a, "C1")
	if fetches != 0 {
		t.Fatalf("another workspace's watermark demoted this workspace's fresh cache (%d fetches); want 0", fetches)
	}
}

func TestCacheWatermark_NeverMovesBackward(t *testing.T) {
	syncedAt := time.Now().Unix()
	fetches := 0
	a := newWatermarkTestApp(t, &syncedAt, &fetches)

	later := time.Unix(syncedAt, 0).Add(2 * time.Second)
	_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T1", Before: later})
	_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T1", Before: later.Add(-time.Minute)})
	selectWatermarkChannel(a, "C1")
	if fetches != 1 {
		t.Fatalf("an older watermark rewound the newer one (%d fetches); want the newest watermark to hold (1 fetch)", fetches)
	}
}

// The cache keeps synced_at in whole seconds and the reconnect's mark is
// finer. A conversation read from Slack after the reconnect, in the same
// clock second, is stored with that second's start, which is before the
// mark: it was asked for once more at its next opening.
func TestChannelOpen_AReadInTheSecondOfTheReconnectIsFresh(t *testing.T) {
	second := time.Now().Unix()
	syncedAt := second
	fetches := 0
	a := newWatermarkTestApp(t, &syncedAt, &fetches)

	// The reconnect at 167 ms into the second, the read at 724 ms.
	_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T1", Before: time.Unix(second, 167e6)})
	selectWatermarkChannel(a, "C1")
	if fetches != 0 {
		t.Fatalf("a conversation read in the second of the reconnect was asked for %d more time(s) at its next opening; want none", fetches)
	}

	// A read in the second before the mark's is still before the mark.
	_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T1", Before: time.Unix(second+1, 0)})
	selectWatermarkChannel(a, "C1")
	if fetches != 1 {
		t.Fatalf("a conversation read in the second before the reconnect's was asked for %d time(s); want 1", fetches)
	}
}
