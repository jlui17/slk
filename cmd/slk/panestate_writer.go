package main

import (
	"log"
	"os"
	"sync"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
)

// paneStateKey identifies this pane's persisted state across restarts.
// The key is the launch env's pane id: constant for the shell's
// lifetime, and herdr re-exports an un-moved pane's public id across
// server restarts, so a restarted pane reads the state its previous
// incarnation wrote. A cross-workspace move re-keys the pane's future
// incarnations (the old row is orphaned and state starts fresh);
// outside herdr every instance shares one slot. slk gui has a key of its
// own (guiPaneStateKey).
func paneStateKey() string {
	if guiMode != nil {
		return guiPaneStateKey
	}
	if id := os.Getenv("HERDR_PANE_ID"); id != "" {
		return id
	}
	return "default"
}

// openPaneState is the two sides of the pane-state restore for this
// launch: the writer that records every later change under
// paneStateKey, and the state the launch before left there, nil when it
// left none. Both are nil when [restore] disabled is set.
func openPaneState(db *cache.DB, restore config.Restore) (*paneStateWriter, *cache.PaneState) {
	if restore.Disabled {
		return nil, nil
	}
	key := paneStateKey()
	w := newPaneStateWriter(db, key)
	st, ok, err := db.GetPaneState(key)
	if err != nil {
		log.Printf("warning: loading pane state: %v", err)
	}
	if err != nil || !ok {
		return w, nil
	}
	return w, &st
}

// paneStateWriter serializes pane-state writes on one goroutine,
// coalescing bursts to the newest snapshot. Ordering matters here in a
// way it doesn't for channel visits: a per-write goroutine could land
// (channel, thread) before the (channel, "") that preceded it and
// persist a closed thread as open.
type paneStateWriter struct {
	db  *cache.DB
	key string

	mu     sync.Mutex
	latest *cache.PaneState

	wake chan struct{}
	done chan struct{}
}

func newPaneStateWriter(db *cache.DB, key string) *paneStateWriter {
	w := &paneStateWriter{
		db:   db,
		key:  key,
		wake: make(chan struct{}, 1),
		done: make(chan struct{}),
	}
	go func() {
		defer close(w.done)
		for range w.wake {
			w.flush()
		}
		w.flush()
	}()
	return w
}

// Record replaces the pending snapshot and nudges the writer. Cheap
// enough to call from the UI update loop.
func (w *paneStateWriter) Record(s cache.PaneState) {
	w.mu.Lock()
	w.latest = &s
	w.mu.Unlock()
	select {
	case w.wake <- struct{}{}:
	default:
	}
}

// Close flushes the last pending snapshot and stops the writer. Call
// after the UI loop has exited; Record must not be called afterwards.
func (w *paneStateWriter) Close() {
	close(w.wake)
	<-w.done
}

func (w *paneStateWriter) flush() {
	w.mu.Lock()
	s := w.latest
	w.latest = nil
	w.mu.Unlock()
	if s == nil {
		return
	}
	if err := w.db.RecordPaneState(w.key, *s); err != nil {
		log.Printf("warning: recording pane state: %v", err)
	}
}

// paneChannelFor returns the pane-state channel when it belongs to
// teamID, else "". The pane state wins over the global channel-visit
// restore only for its own workspace.
func paneChannelFor(pane *cache.PaneState, teamID string) string {
	if pane != nil && pane.WorkspaceID == teamID {
		return pane.ChannelID
	}
	return ""
}

// paneChannelIn is paneChannelFor while wctx, the connected workspace,
// still lists that conversation, else "": one the user left, or that was
// archived, since the state was saved is gone, and the launch opens what
// it opens with no saved state.
func paneChannelIn(pane *cache.PaneState, wctx *WorkspaceContext) string {
	ch := paneChannelFor(pane, wctx.TeamID)
	if !channelIDSet(wctx.Channels)[ch] {
		return ""
	}
	return ch
}

// readyChannelFor is the LastChannelID WorkspaceReadyMsg carries: the
// pane state's channel for the pane's own workspace (paneChannelIn), else
// the most recent visit among the workspace's own conversations
// (mostRecentlyVisitedChannelAmong), as upstream does.
func readyChannelFor(pane *cache.PaneState, wctx *WorkspaceContext) string {
	if ch := paneChannelIn(pane, wctx); ch != "" {
		return ch
	}
	return mostRecentlyVisitedChannelAmong(wctx.LastVisitedByChannel.Current(), channelIDSet(wctx.Channels))
}

// bootChannelFor is the channel bootstrap opens, and the one the
// cache-first paint selects: the pane state's channel for its own
// workspace, else upstream's startupChannelID (the configured
// default_channel, else the most recent visit).
func bootChannelFor(pane *cache.PaneState, db *cache.DB, teamID, defaultName string, visits map[string]int64) string {
	if ch := paneChannelFor(pane, teamID); ch != "" {
		return ch
	}
	return startupChannelID(db, teamID, defaultName, visits)
}

// paneDefaultChannel is the default_channel WorkspaceReadyMsg carries.
// The UI opens a configured default_channel over LastChannelID, so it is
// left empty when the pane state restores a channel in this workspace
// (paneChannelIn): a restored pane opens where it was.
func paneDefaultChannel(pane *cache.PaneState, wctx *WorkspaceContext, defaultName string) string {
	if paneChannelIn(pane, wctx) != "" {
		return ""
	}
	return defaultName
}
