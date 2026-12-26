## One slk per pane, measured and kept

The shared backend shares a container, not a process: each pane still
runs its own slk, with its own Slack websockets and its own writes to
the shared `cache.db`. Measured with 17 panes (2026-11-02):

- 34 websockets, one per workspace per slk, and about 50,000 duplicate
  WebSocket frames an hour.
- About 60,000 SQLite writes an hour, 16 of every 17 rewriting a row
  another slk just wrote.
- About 900 MiB and 3–13% of one core across the fleet (since then, 787
  MiB for 20 slks in one backend).
- About 470 lines of fork code that exist only because many slks share
  one state volume: `internal/filelock`, the notification leader
  (`internal/notify/leader.go`), `config_lock.go`, the cache watermark,
  `cacheReaction`, `CountChannelMention`, and atomic image-cache and
  token writes.

Options:

- **A. One slk per role, each pane attaching to it**, as the Slack
  desktop app runs. It saves 32 of 34 sockets, the duplicate events and
  writes, an estimated 500–650 MiB, and the whole cross-process bug
  class.
  - The active workspace is process-global (`router.Active()` at 51
    sites, 40 in `main.go`), and every `p.Send` (57 sites) would fan out
    to N programs, in the upstream files that change most (74 upstream
    commits in 30 days). Weeks of work and permanent merge pain.
  - One crash would take every pane down.
- **B. One websocket relay per role.** About 200–300 fork-only lines and
  one dial hook buy 2 Slack sockets instead of 34. Events, writes and
  memory stay per pane.
- **C. A writer lease per workspace.** It saves only the duplicate
  writes, and loses events while the leader's socket reconnects and the
  followers' are live. Idempotent writes ("Many slks, one cache") do
  better.

None is built: on these numbers the fleet is affordable. Revisit:

- **B**, if Slack's `Ratelimited` socket drops grow with the number of
  sockets. One instance saw 2 in 10 minutes. Measuring one slk's
  reconnect rate with the user panes closed, against the rate with the
  fleet up, decides it.
- **A**, if cross-process bugs keep coming despite the idempotency rule,
  or the pane count grows until memory matters.
