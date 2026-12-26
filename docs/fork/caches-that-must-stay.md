## Caches that must stay

A study (2026-11-02, headless boots warm against cold, one slk at a
time) asked whether slk could drop its caches and be fast without them.
Its conclusions, so no cache goes without these numbers:

- **The render memos are the performance.** `App.View` from its memo
  takes about 30µs, and `messages.buildCache` for 50 real messages
  13–23ms. Without the entry caches every frame pays that: 4–12% of a
  core per idle pane and about 20ms on every key. The same holds for
  `panelcache.go`, the scrollbar cache, and the avatar and image memos.
- **`cache.db` buys paint, not rate limits.** A cold boot made 155–160
  requests against 126–128 warm, with no 429 either way. What it buys is
  the sidebar at 0.41s instead of 1.08–1.20s (the fork's cache-first
  boot, `cachefirst_fork.go`), and every channel switch or thread open
  painted from SQLite in 7–19ms instead of waiting 120–190ms on the
  network.
- **Smaller caches each save something measured.** `channel_members`
  saves a `conversations.members` call per channel open, the on-disk
  image cache a CDN download (about 365ms) per image per restart, and
  the edge version stores keep payloads small in the official client's
  call shape.
- **Some tables are state, not caches**: `marks`, `frecent`,
  `panestate`, `herdrpane`, `channelvisits`, `agentthreadmarks`. A cold
  boot without them opened the wrong channel.

The one cache that cost more than it saved was `thread_subscriptions`
as the source of the Threads list; see "Threads load on demand". Dead
weight upstream owns (the `files` table, the `channels.latest_synced_ts`
write on every message, `bootstrap.Result.EmojiCacheTS`) is left in
place, since removing it would grow the footprint; it's an upstream PR.
