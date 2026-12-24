package main

import (
	"context"
	"sync"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/debuglog"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
)

// reconnectClient is the entire client surface the reconnect path is
// allowed to touch, and the narrowness is the point.
//
// What used to live here was an interface with GetHistorySince,
// GetReplies and ListThreadSubscriptions on it, driving a sweep over
// every channel slk had ever cached plus the workspace's whole
// thread-subscription list. Measured over one ~3-minute session on a
// 105-channel workspace:
//
//	per-channel conversations.history calls:  288
//	  returned 0 messages:                    250  (86%)
//	channel phase:        total_msgs=0   dur_ms=2711
//	subscription phase:   subs=1000      dur_ms=132248
//	ListThreadSubscriptions: hit hard cap 1000, stopping   (x4)
//
// and it ran from OnConnect, which fires on first connect and on every
// reconnect — so every laptop sleep, wifi change and VPN flap replayed
// all of it. One method is what "O(1) reconnect" means in code;
// TestReconnect_ClientSurfaceCannotEnumerate fails if it grows.
type reconnectClient interface {
	// GetUnreadCounts is client.counts: one request that returns
	// unread state for every conversation in the workspace, plus the
	// total unread activity that drives the Activity badge.
	GetUnreadCounts(ctx context.Context) ([]slackclient.UnreadInfo, slackclient.ThreadsAggregate, int, error)
}

// teaSender is the subset of *tea.Program the reconnect path and the
// RTM event handler use to dispatch into the UI loop. *tea.Program
// satisfies it implicitly; tests pass a captureSender.
type teaSender interface {
	Send(msg tea.Msg)
}

// reconnectSync is slk's catch-up after the WebSocket comes back.
//
// It exists because the socket does not replay what was missed.
// Measured 2026-08-01 on a real two-workspace setup: after a
// 90-second outage with a message posted and marked unread from
// another client, the reconnected socket delivered ~160
// presence_change events and nothing else — no message, no
// channel_marked. slk's OnConnect never called client.counts (it is
// boot-only), which is exactly why that unread never appeared. So this
// is a user-visible fix as well as a fingerprint change.
//
// Three steps, and the cost of all three is independent of workspace
// size:
//
//  1. client.counts — one request, unread state for everything.
//  2. Watermark this instance's cache freshness, so every channel
//     revalidates when opened (ui.CacheStaleBeforeMsg).
//  3. Refresh the channel actually on screen, through the same path a
//     channel switch uses.
//
// Threads are not swept either: step 1's client.counts carries the
// Threads badge, and the Threads view loads from Slack when it is open.
type reconnectSync struct {
	client      reconnectClient
	db          *cache.DB
	workspaceID string
	program     teaSender

	// activeChannel returns the channel currently on screen, or "" if
	// this workspace has none (it is not the active workspace, or the
	// user has not opened anything yet).
	activeChannel func() string

	// refreshChannel reloads one channel from the server through the
	// normal open path and pushes the result into the UI. Required;
	// tests substitute a recorder.
	refreshChannel func(ctx context.Context, channelID string)

	// badgeEvents is the workspace's badge_counts_updated clock, used
	// to drop a counts snapshot an event superseded mid-request. Nil
	// (tests) means no clock: the badge send always runs.
	badgeEvents *badgeEventClock

	// threadsBadge is the workspace's followed-threads state, which
	// the counts snapshot refreshes unless an
	// update_global_thread_state superseded it mid-request. Nil
	// (tests) skips the Threads badge.
	threadsBadge *threadsBadge

	// fork: afterCountsWritten, when set, is called once this pass has
	// written Slack's counts to the cache (reconnect_sync_fork.go).
	afterCountsWritten func()
}

// run performs one catch-up pass.
//
// Every step is best-effort: a workspace that comes back with stale
// badges is better than one that returns an error nobody surfaces.
// The error return is vestigial (every step is now infallible or
// swallowed) and kept so the upstream call sites don't churn.
func (r *reconnectSync) run(ctx context.Context) error {
	start := time.Now()
	active := ""
	if r.activeChannel != nil {
		active = r.activeChannel()
	}

	r.refreshUnreadState(ctx)

	// Everything not refreshed below is marked stale rather than
	// fetched. The work moves to the moment a channel is looked at,
	// where it is one request the user is waiting for.
	r.sendCacheWatermark()

	if active != "" && r.refreshChannel != nil {
		r.refreshChannel(ctx, active)
	}

	debuglog.Backfill("team=%s reconnect-sync active=%q dur_ms=%d",
		r.workspaceID, active, time.Since(start).Milliseconds())
	return nil
}

// refreshUnreadState pulls client.counts and writes it through to the
// cache, then tells the UI to re-render read state.
//
// Failure is logged and swallowed: unread badges are cosmetic next to
// the messages themselves, and the next boot refreshes them anyway.
func (r *reconnectSync) refreshUnreadState(ctx context.Context) {
	// Snapshot the badge event clock before the request: a
	// badge_counts_updated that arrives while the HTTP call is in
	// flight is newer than the response, and the event already
	// delivered its total to the UI. Sending the snapshot's (older)
	// total on top would roll the badge back until the next event.
	badgeBefore := int64(0)
	if r.badgeEvents != nil {
		badgeBefore = r.badgeEvents.current()
	}
	threadsBefore := int64(0)
	if r.threadsBadge != nil {
		threadsBefore = r.threadsBadge.events.current()
	}
	unreads, threads, activityTotal, err := r.client.GetUnreadCounts(ctx)
	if err != nil {
		debuglog.Backfill("team=%s reconnect-sync counts err=%v (unread badges stay stale)", r.workspaceID, err)
		return
	}
	if r.badgeEvents != nil && r.badgeEvents.current() != badgeBefore {
		debuglog.Backfill("team=%s reconnect-sync counts snapshot superseded by a badge event mid-request; badge keeps the event's total", r.workspaceID)
	} else {
		// The Activity badge always refreshes: it is a single absolute
		// number, so there is no "empty result" ambiguity to guard on
		// (a zero total legitimately clears the badge).
		r.program.Send(ui.ActivityBadgeUpdatedMsg{TeamID: r.workspaceID, Total: activityTotal})
	}
	if r.threadsBadge != nil && r.threadsBadge.events.current() == threadsBefore {
		r.threadsBadge.apply(r.workspaceID, threads, r.program.Send)
		// Replies missed while offline may have reordered the Threads
		// view; it reloads its first page if it is open.
		r.program.Send(ui.ThreadsListDirtyMsg{TeamID: r.workspaceID})
	}
	if len(unreads) == 0 {
		return
	}
	updates := make([]cache.ChannelReadStateUpdate, 0, len(unreads))
	for _, u := range unreads {
		updates = append(updates, cache.ChannelReadStateUpdate{
			ChannelID:  u.ChannelID,
			LastReadTS: u.LastRead,
			HasUnread:  u.HasUnread,
			// Reconnect is additive, not a snapshot: only channels
			// client.counts names are corrected. A channel read
			// elsewhere during the outage and omitted here keeps its
			// stale badge until the next boot, matching how
			// has_unread already behaves on this path.
			MentionCount: u.MentionCount,
		})
	}
	if err := r.db.BatchUpdateChannelReadState(updates); err != nil {
		debuglog.Backfill("team=%s reconnect-sync BatchUpdateChannelReadState err=%v", r.workspaceID, err)
		return
	}
	r.countsWritten() // fork: reconnect_sync_fork.go
	if r.program != nil {
		r.program.Send(ui.ReadStateChangedMsg{WorkspaceID: r.workspaceID})
	}
}

// dedupeGate enforces a minimum interval between reconnect passes.
// Used by OnConnect so a rapid disconnect/reconnect flap doesn't
// trigger overlapping catch-ups. Safe for concurrent calls.
type dedupeGate struct {
	mu     sync.Mutex
	last   time.Time
	window time.Duration
}

// tryStart reports whether a new pass may begin at `now`. If the
// previous pass started less than `window` ago, returns false and
// leaves `last` unchanged. Otherwise records `last = now` and returns
// true.
func (g *dedupeGate) tryStart(now time.Time) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.last.IsZero() && now.Sub(g.last) < g.window {
		return false
	}
	g.last = now
	return true
}
