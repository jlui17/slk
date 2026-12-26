### Store and Slack reads (P1.3)

Owns `internal/cache/pinnedthreads_fork.go` (the migration is there),
`internal/ui/pinnedthreads_service_fork.go` (`PinnedThreadService`,
`CachedThread`, the three messages into the loop, `loadPinnedThreads`)
and `cmd/slk/pinnedthreads_wiring.go` (`pinnedThreadService`). Fills
the service's methods and `loadPinnedThreads`, and starts the paced
reads and the version poll, which sends `PinnedVersionMsg` only when the
version moved. A change to the interface goes to P1.2 first.

- **The store.** `PinnedThreads`, `SavePinnedThread`, `UnpinThread`
  and `PinnedThreadsVersion` in the cache. Each write and its version
  move commit in one transaction, so a slk that reads the new version
  reads the write; a write that changes nothing (unpinning a thread
  that is not pinned, `:agent` on a pinned one) leaves the version.
  `:agent` and its unmark go through the same writes (one hook each in
  `agentthreadmarks.go`), so the page and every other slk see a
  terminal toggle. While pinned threads are on, `:agent` is the pin or
  unpin move itself, with its notice and Undo
  (`internal/ui/agentthread_mark.go`). Times round to the second.
- **Reading again from Slack.** `readPinnedThreads` (App) reads the
  active workspace's pins in the order open, needs, list, working,
  snoozed, settled, one `PinnedThreadReadMsg` each. Tracking calls it
  after the seed and after a reconnect. A new round stops the one in
  progress (`appFork.pinnedReads`). The pace lives in the service:
  every `ReadThread`, a round's or a picker's preview, waits its turn,
  one at a time and 1.5 s from the end of one to the start of the
  next. A 429 doubles the gap for the rest of the run, and the next
  read also waits out Slack's `Retry-After`. A round reads a thread
  Slack limited again, three tries in all. The only request is
  `conversations.replies`. Name lookups for authors the cache lacks go
  through the workspace's resolver (`users.info`, `bots.info`), as any
  thread load does. Rejected: the pace in the round, which would let a
  preview and a round, or two rounds, read at once.
- **What a read writes** is what the thread panel's fetch writes
  (`fetchThreadReplies`): the rows, their reactions, the prune of
  replies Slack no longer has, and the channel's newest message time
  (`latest_synced_ts`), which a live reply moves too. The one
  difference is the read cursor. Slack's cursor on the root is written
  only when nothing wrote the thread's cursor while the request was out
  (`UpdateThreadLastReadUnlessChangedSince`). Otherwise a mark slk made
  in that window, or a `thread_marked` event, would be undone by the
  older answer, and the thread would read unread again. The channel's
  last read, unread dot and mention count are untouched.
- **The version poll** is a goroutine started in `run` once the
  program exists (one line in `main.go`). It reads the version every
  2 s, sends only a change, and `run`'s defer stops it and waits for it.
  Rejected: a `tea.Cmd` that re-arms from the reducer. It cannot be
  stopped when slk quits, and it would make tracking re-arm it.
- **Off the update loop.** The load and every read run inside a
  `tea.Cmd`, and the poll on its own goroutine. `Member` reads memory
  only (the workspace's conversation set). `UserInfo` reads one cached
  users row, as the tracked agent thread's lookup does.
- **Limits.** A message edited or deleted while a read is out can be
  written back as Slack answered it until the next event or fetch, as
  with the thread panel's fetch. `Member` says yes for a channel left
  during the run until the next connect, as the sidebar keeps it.
