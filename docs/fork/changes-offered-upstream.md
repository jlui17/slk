## Changes offered upstream

Upstream-file changes the fork carries ahead of upstream, each also on
its own branch cut from `upstream/main`. When upstream takes one, the
merge brings the same lines; if upstream takes a different form, keep
upstream's and drop the fork's.

- `internal/bubbles/scrollbar/cache.go`, `scrollbar.go`,
  `internal/bubbles/entrylist/entrylist.go`, `window.go` — `scrollbar.Cache`
  cuts each pane row once instead of on every frame (branch
  `perf-scrollbar-fullwidth`). Since then `SetEntries` calls
  `Cache.Trim(total)` where the branch calls `Reset`, so an appended
  message keeps the rows above it cut; the branch doesn't have it yet.
- `internal/ui/panelcache.go`, `view_messages.go`, `view_thread.go` —
  the channel and thread panes' compose region (typing or status row,
  compose box, bottom edge) is cached on its rendered strings instead of
  re-rendered every frame (branch `perf-compose-region`). The fork's
  `view_compose_region_test.go` passes a `usernames.FromMap` store to
  `SetUserNames` where upstream's passes a map.
- `internal/ui/view_sidebar.go`, `panelcache.go` — the bordered sidebar
  is kept when a read-state refresh leaves every row as it was (branch
  `perf-sidebar-border`). Since upstream's sidebar filter (#568) the
  check compares the list at its shorter height plus the filter line,
  or a keystroke that leaves the matches the same would keep the old
  query on screen (`TestSidebarFilterLineFollowsTheQueryWhenMatchesStay`),
  and the layout key `sbLayoutKey` carries the border width, which
  upstream's `:compact` changes without touching a row
  (`TestCompactToggleRedrawsTheSidebarAtItsNewBorderWidth`). The branch
  has neither yet.
- `internal/ui/view_helpers.go` — `joinPanelsHorizontal`,
  `stackContentStatus` and `borderedPaneCore` size their builders up
  front (branch `perf-frame-grow`).

Landed upstream in its own form, so the fork's version was dropped in the
2026-11-30 merge: per-entry rebuilds in the channel pane (branch
`perf-messages-partial-rebuild`; upstream's `markStale` and `stale.go`,
aba31989, with the fork's remaining calls listed under "Where the fork
intentionally diverges in place") and the direct row fill (branch
`perf-messages-wrap-rows`; upstream's `fillLines` and `carryPen`, with the
fork's `lipglossFill` fallback for what they don't reproduce).

- `cmd/slk/thread_subscriptions.go`, `rail_unread.go`, `connect.go`,
  `reconnect_sync.go`, `internal/slack/client.go`, `events.go`,
  `internal/ui/reducer_threads.go`, `threadsview/model.go` and their
  neighbours — the Threads view loads from Slack a page at a time when it
  opens, and the Threads badge and rail come from Slack's own thread
  counts, where upstream sweeps every followed thread with getView at
  boot and on reconnect (branch `threads/on-demand-upstream`; not yet
  offered, so the fork carries it as an in-place divergence until then).
  The neighbours: `cmd/slk/bootstrap_adapters.go`, `workspace.go`,
  `markread.go`, `main.go`, `internal/bootstrap/bootstrap.go`,
  `internal/cache/thread_subscriptions.go`, `internal/core/ports.go`,
  `adapters.go`, `internal/demo/*`, `internal/slack/activity.go`, and in
  `internal/ui` `app.go`, `msgs.go`, `reducer_send.go`,
  `reducer_workspace.go`, `reducer_mouse.go`. Upstream's
  `cmd/slk/rail_threads_cache.go` and `internal/cache/threads.go` (and
  their tests) are deleted. See "Threads load on demand".
