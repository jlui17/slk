package ui

import (
	"time"

	tea "charm.land/bubbletea/v2"
)

// CacheStaleBeforeMsg marks everything a workspace cached before the
// given instant as needing revalidation on next open. Sent by this
// instance's reconnect catch-up instead of zeroing synced_at in the
// shared cache.db: the DB is shared by every running slk instance, and
// a sibling whose socket stayed live kept the cache genuinely fresh —
// its synced_at writes must keep counting, both for it and for us.
type CacheStaleBeforeMsg struct {
	WorkspaceID string
	Before      time.Time
}

var reduceCacheWatermark reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	m, ok := msg.(CacheStaleBeforeMsg)
	if !ok {
		return nil, false
	}
	if a.cacheStaleBefore == nil {
		a.cacheStaleBefore = make(map[string]time.Time)
	}
	if m.Before.After(a.cacheStaleBefore[m.WorkspaceID]) {
		a.cacheStaleBefore[m.WorkspaceID] = m.Before
	}
	return a.reloadThreadOfFailedSend(m.WorkspaceID), true
}

// syncedAfterWatermark reports whether a synced_at is not before the
// active workspace's reconnect watermark, both taken to the second: the
// cache keeps synced_at in whole seconds, so a read that follows the
// reconnect within its clock second, as the catch-up's own read of the
// conversation on screen often does, is stored with an instant before
// the mark. A missing watermark (nil map or unmarked workspace) reads as
// the zero time, so everything passes until a reconnect sets one.
//
// Limit: a read in the mark's second that came before the socket was
// back counts as fresh too, for the 30 s a fresh cache lasts. The cache
// cannot tell the two apart without a finer synced_at, a schema change
// to a file several builds share.
func (a *App) syncedAfterWatermark(syncedAt int64) bool {
	return syncedAt >= a.cacheStaleBefore[a.activeTeamID].Unix()
}
