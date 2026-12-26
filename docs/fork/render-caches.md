## Render caches: an update equals a full build

The channel and thread panes keep each message's rendered rows and
re-render only what an event changes. The rule that keeps this correct:
**an incrementally updated cache equals a fresh full build, byte for
byte.** Tests hold every path to it by applying the event and comparing
each entry with a pane rebuilt from scratch:

- `internal/ui/messages/invalidate_oracle_fork_test.go` and
  `internal/ui/thread/invalidate_oracle_fork_test.go`: every targeted
  invalidation, each entry's selected rows included. A new one gets a
  case there.
- `messages/widthcache_fork_test.go`: the restored width, and after each
  kind of list change, a pane that never opened a thread.
- `messages/lazyselected_fork_test.go`: selected rows built on demand
  against the selected variant.
- `thread/viewmemo_fork_test.go` and `messages/focus_fork_test.go`.
- `messages/wrap_rows_oracle_test.go`: the direct row fill against
  lipgloss.
- `internal/gui/sessiontexts_test.go`: the texts of the page's session
  part ("The session panel renders a text once").

The pieces:

- **Row-level invalidation** (`invalidate_fork.go` in each pane). A name
  resolving, a status change, a mark from another client or slk, a
  reaction-nav key, a reload, an older page and a sent message's ts (and
  in the thread a new reply, an edit or a reaction) render only the
  entries they change. Width, theme, the emoji context and user groups
  still drop the whole cache. Since the 2026-11-30 merge the channel pane runs on upstream's own
  per-entry rebuild (`markStale`, `stale.go`, from upstream's aba31989),
  which also marks only the rows a channel name or an arriving emoji
  image changes, with the fork's calls added where upstream still drops
  the cache.
- **Two widths** (`widthcache_fork.go`). The channel pane keeps the
  cache of the width it was drawn at before, so opening and closing a
  thread restores rows instead of rendering them again. **Any change to
  the message list drops the other width**: a restore carries the scroll
  position and cursor over entry for entry, so its entries must be the
  messages on screen, one for one. A version that kept it across a list
  change moved the cursor to the wrong message.
- **Lazy selected rows.** A build renders no selected variant; the
  cursor's entry builds its own when first drawn. Upstream now does this
  itself (`WrappedRows.SelSrc`), and the fork's test of it holds
  upstream's.
- **Thread parent memo** (`viewmemo_fork.go`). The parent's entry and the
  list are kept until the cache, the width, the cursor on the parent,
  the focus, a text selection, the unread boundary or the day changes.
- **Focus recorded per row.** A channel entry drawn selected under the
  other focus renders again. Upstream's `SelectedLines` memo, keyed on
  the focus, now does it, and the fork's test of it holds upstream's. The thread pane rebuilds its replies when the
  focus changes.

Why: before, each of these events re-rendered the whole pane. Median of
6, 200 messages in a 477×130 window, one View per event:

| Event | Before | After |
|---|---|---|
| Name of someone not on screen resolves | 10.4ms | 0.23ms |
| Mark from another client | 10.3ms | 1.26ms |
| Reaction-nav key | 10.3ms | 0.42ms |
| Channel fetch lands unchanged | 10.2ms | 1.35ms |
| Older page of 50 | 12.4ms | 4.1ms |
| Thread open plus close | 22.9ms | 5.5ms |
| Full build (`BenchmarkBuildCache`) | 8.8ms | 6.1ms |
| Idle thread frame, 200 replies | 300µs | 17µs |

A name change by the author of every message still renders them all.
The numbers were measured with the fork's own lazy rows, focus records
and row fill, before upstream's replaced them; they were not measured
again after the merge.
