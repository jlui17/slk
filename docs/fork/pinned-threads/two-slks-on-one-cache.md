### Two slks on one cache

His terminal panes and slk gui are separate processes on one
`cache.db`. Each holds the pins in memory, writes the same rows, and
learns of another's write from the version, which it reads every 2 s.
For those two seconds a slk's copy of a thread may be old. Four rules
keep that from costing him a move:

- **A move of his writes the whole pin** (`savePinned`,
  `SavePinnedThread`), as the slk he made it in showed it, and pins a
  thread that is not pinned. His last move on a thread stands: made in
  a slk that has not yet read his move before it, it writes over that
  move. The thread's group and its place in the list are no part of
  that pin: a save writes them only when it inserts the row, and a
  drop writes them itself (`PlacePinnedThread`,
  `PlacePinnedThreadGroup`), with the places of the rows it moved to
  make room, all of it or nothing. So a settle made in a slk that has
  not read his drop keeps the drop, and a drop whose row or room
  another slk unpinned is refused whole and read again.
- **A change slk makes on its own writes only what it changed**
  (`changePinned`, `ChangePinnedThread`): a verdict, a wake, an
  auto-settle, a return, "Woke" cleared by opening the thread. The
  write is an UPDATE of the changed columns that lands only while the
  row has the same `pinned_at` and those columns hold what this slk
  read; a row an older build marked, whose `pinned_at` is 0, is
  pinned at its `marked_at`, as a reader takes it. Written as a whole
  pin, a verdict that landed in one slk within two seconds of his
  settle in another undid the settle, and after an unpin it pinned the
  thread again. When the write itself fails, slk reads the pins again
  (`pinnedChangeFailedMsg`), with no toast since he made no move: the
  store would refuse every later change made on the pin it could not
  write. The timer then waits as a failed load does, 2 s doubling to a
  minute (`pinnedChangeFailed`): the pins still hold the snooze that
  ran out, and a store that refuses every write would have the timer
  write again at once, for good. The callers have no Cmd, so the
  write's goes out with the update's (`pinnedOwed`, one hook line in
  `App.Update`).
- **A version is a slk's own when its write's transaction says so.**
  `writePinnedThreads` reads the version it moved to inside the
  transaction and keeps it on the handle (`PinnedThreadsOwnVersion`);
  the writer asks for it after each write, and a `PinnedVersionMsg`
  whose versions are all its own reads nothing. The version read before
  and after the write could not tell a write that changed nothing,
  beside another slk's, from a write of its own: the slk took the
  other's write for its own and never read it.
- **No reported version and no read is lost.** A version the poll
  reports while the pins are still loading is kept (`missed`) and read
  when the load lands, since the poll reports a version once. A read of
  the pins that one of this slk's own changes overtook is made again:
  the read leaves the changed thread alone, and the change's write may
  move no version to read it by.

`TestPinnedTwoSlks_EveryOrderKeepsTheSentences` holds them: two real
`App`s over a model of the store, run breadth-first through every
order of his moves, his drops (a thread at the list's ends, between
two rows that leave no room, on a group's header and out of a group; a
group's block), the changes slk makes on its own (a verdict, the
timer waking or settling a thread, a mention that brings one back, an
open that clears "Woke"), each job's store calls, each message's
arrival, the poll and a restart (about 104,000 states, 8 s). A return
by another event than a mention goes through the same `pinnedReturns`
and is not an event of its own.
Its header states the five sentences it checks, among them that a read
of the pins never puts back a thread this slk changed after queuing
the read, and what it assumes: he makes a move once his last one is
written, no slk is killed with a move of his queued, and the store
does not fail. `TestPinnedWalk_TheStoreAnswersAsTheModel` holds the
model to the real cache, on two handles of one file. The orders the
check first failed on are tests of their own
(`pinnedthreads_twoslks_found_fork_test.go`), and so is what the walk
found (`pinnedwalk_found_fork_test.go`): a title, and room made of
places the rows already hold, each moved the version with nothing
changed.

Limits, both from a change of slk's own made in the two seconds
before its slk reads a move of his, and both better than the whole-pin
save, which lost his move:

- **A return in that window is dropped.** He snoozes or settles a
  thread in one slk and a mention arrives in another that has not read
  it: there the mention wakes nothing, or its wake is refused, and
  nothing looks at the mention again. Every slk gets the mention, so
  the thread stays parked only when the slk he moved it in does not
  act on it either.
- **His snooze and another slk's auto-settle both land**, since they
  write different columns: the thread is snoozed and, when it wakes,
  goes to Settled where it would read "Woke" in the list.

One more, with a store that fails: a return whose write fails is
undone by the read of the pins that follows, and nothing looks at the
mention again; the timer's retry makes again only what the clock made
due.

Rejected:

- **Telling own writes by the version read around them**, the first
  design: the check fails it in seven steps.
- **A change that lands only on a row unchanged in every column**: a
  verdict would be dropped whenever he had just settled or snoozed the
  thread elsewhere, and asked for again after a restart.
- **A writer's id on each row**: a column an older binary sharing the
  cache does not write, for what one integer on the handle answers.
- **No echo at all** (read the pins after every write of its own): a
  read per write, for every slk, to avoid one integer.
- **A specification in TLA+ beside the code**: it checks the
  specification, and the bugs were in the reducers. The check calls the
  reducers themselves.
