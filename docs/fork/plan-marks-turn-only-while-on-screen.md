## Plan marks turn only while on screen

Slack draws a running plan's in-progress mark as a spinner. slk turns
the same mark in place: `◐ ◓ ◑ ◒`, one step every 250ms, in the same
blue. The header turns while any task is in progress or pending, and so
does each in-progress task's own mark; pending `○`, complete `●` and
error `✗` stay still. A render always draws frame 0 (`◐`), so the cached
entries, a copied row and a complete plan read exactly as before.

How a turn reaches the screen, with no message rendered:

1. **The renderer records the rows.** `appendMarkedRows` adds each
   in-progress mark's row to `RenderResult.SpinRows`, which reaches
   `EntryPayload.PlanSpinRows` the way `FoldRows` does
   (`RenderMessage`, `renderMessageEntry`, `renderReplyEntry`, the
   thread parent's payload).
2. **Each pane draw swaps the glyph.** `messages.PlanSpin` runs between
   `Layout` and `Compose` in both panes (both of the thread pane's draw
   paths), puts the current frame into the frame's rows, which are built
   fresh each draw, and remembers which output rows hold a mark.
3. **Each `View` records the panes it drew.** `View` clears the record
   first (`planSpin.beginFrame`), and the three places that produce a
   pane's bordered output (`renderMessagesTop`, `renderThreadTop`,
   `renderUnfocusedWindow`) add their pane and its cache, on a cache hit
   as on a miss. A window drawn as a blank block, a pane the threads view
   or the preview replaces, and a closed thread are never in it. The same
   call gives the pane the turn's frame (`turnTo`), in its kept output
   too: a tick reaches only the panes that show a mark, so a thread just
   opened, a plan scrolled into the window and a pane no `View` drew for
   a while would else show the frame they were last given (`◐` for a new
   pane) until the next tick, a step apart from the marks beside them.
4. **A tick swaps it in the App's kept output.** `turnPlanSpin`
   (`planspin_fork.go`) gives each recorded pane that showed a mark the
   next frame (`turnTo`), and `spliceRows` swaps the glyph in that pane's
   cached bordered output. No pane version moves, so no pane is drawn again and
   no entry is rendered.

**The rule that keeps the tick honest: the chain lives only while a mark
is on screen.** The first draw that shows a mark with no chain running
sends on a one-slot channel (`signalPlanSpin`, called from `App.View`); a
Cmd that `Init` starts turns that into `planSpinStartMsg`, which schedules
the first `planSpinTickMsg`. A tick that finds no pane of the last `View`
showing a mark schedules nothing, so a plan that completes, scrolls away,
or whose pane closes or shrinks to a blank block costs nothing per
second. "On screen" means the last `View` drew it, by construction. What
this adds to every frame: an `Update` gets one more arm in the reducer
chain's type switches; a `View` appends one record per drawn pane to a
reused slice, sets each one's frame and, while no chain runs, checks
the parked state and reads one bool per recorded pane (no allocations
with no mark on screen, one per pane that shows a mark;
`BenchmarkAppViewIdle` moved within noise). The chain does not pause on terminal blur or after a time limit, as
Slack's does not in a visible window. A pane parked in a background herdr
tab is not on screen (`PaneViewed`), so a tick there ends the chain and
the first draw after the tab is shown again starts it.

Measured with `BenchmarkPlanSpinTick` (`planspin_bench_fork_test.go`):
200 messages, 100 channels, 200×50 (260×50 with the thread), one
`Update(planSpinTickMsg)` and one `View` per op, median of 6:

| Case | Per op | Allocs/op |
|---|---|---|
| Idle `View`, nothing changed (floor) | 130µs | 2,211 |
| Idle `View` with the thread open (floor) | 182µs | 2,398 |
| Tick, mark on screen | 163µs | 2,224 |
| Tick, marks in the message and thread panes | 217µs | 2,414 |
| Tick, plan loaded but scrolled away (chain ends) | 127µs | 2,211 |
| Tick, no plan (chain ends) | 128µs | 2,211 |
| Rejected: entry marked stale and rendered each tick | 296µs | 2,745 |

So a tick costs about 35µs over an idle frame, with or without the
thread pane; the shared benchmark machine moves these by ±20% between
runs, and an earlier run of the same code gave 70µs and 85µs.
`BenchmarkAppViewIdle` and `BenchmarkAppViewCompose` did not move with
the `View` hooks (median 122µs/2.66ms on main, 88–104µs/2.63ms here).

Rejected:

- **Rendering the entry again each tick** (`markEntryStale`, the last
  row above): it renders the message and recomposes the pane, 2–5× the
  tick's cost over the floor across runs.
- **Marking the pane dirty each tick and swapping at draw time only.**
  The first build of this feature: 229µs a tick for the message pane, but
  1.58ms with the thread open, because the thread pane's top region is
  bordered by a lipgloss render and `exactSize`, which measure every
  cell. Splicing the kept output skips that.
- **Sharing `SpinnerTickMsg`.** That chain runs at 100ms and lives only
  while something loads.
- **Sending a probe message after every `Update`** whose visible state
  changed, for a handler that runs after the draw. It costs an extra
  `Update` and `View` after every key press even with no plan loaded.

Hooks in upstream files: in `app.go`, `listenPlanSpin()` appended to
`Init`'s commands, `reducePlanSpin` in the reducer chain, and
`a.planSpin.beginFrame()` and `a.signalPlanSpin()` in `View`; one
`a.planSpin.drew(...)` line each in `renderMessagesTop`
(`view_messages.go`), `renderThreadTop` (`view_thread.go`) and
`renderUnfocusedWindow` (`view_window_region.go`); in `messages/model.go`,
`EntryPayload.PlanSpinRows`, `Model.planSpin`, its line in
`renderMessageEntry`, and `planSpin.BeginDraw()` and
`turnPlanMarks(frame)` in `viewInternal`; in `thread/model.go`,
`Model.planSpin`, `BeginDraw()` and `turnPlanMarks(frame)` in both draw
paths. Both panes turn the marks after upstream's `PlaceSixel` has
grafted its fallback rows, and a tick never sets `forceSixelRepaint`, so
a turn publishes a sixel frame with the same placements and no forced
repaint. In `render_message.go`, `RenderedMessage.PlanSpinRows` and its
offset line (`OffsetAttachmentFoldRows` is now `OffsetBlockRows`, since it
offsets both kinds of row); in `blockkit/types.go`,
`RenderResult.SpinRows`. Upstream's `TestInitDeclaresGraphemeWidths`
drains `Init`'s commands in the test goroutine, where the listener would
wait for a draw for ever: one line gives it the signal first.
