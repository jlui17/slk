### Tracking in slk (P1.2)

Owns `internal/ui/pinnedthreads_fork.go` (the state, the view, the
order's holds, the loads and the timer), `pinnedthreads_events_fork.go`
(the events and herdr), `pinnedthreads_moves_fork.go` (the moves, Undo
and the store's writes), `pinnedthreads_users_fork.go` (user lookups)
and `agenttrack_fork.go`, and the hooks it adds
to the agent thread's fork files. Fills, keeping their signatures:
`pinnedView`, whose third value moves with every change to the order or
a thread; `pinnedThread`; `pinnedOptions`; `pinnedOffline`;
`pinnedMove`, whose notice's ID names the move for `undoPinnedMove`;
`undoPinnedMove`; and `reducePinnedThreads`' arms.

- **One `agentTrack` per thread.** What slk follows of an agent thread
  (the assistant's turn, the newest message and the five before it, the
  judge's state, the unread set) is an `agentTrack`; `agentSidebar`
  embeds the tracked thread's, and each pinned thread has its own, read
  by the same rules (`derivedState`, `effectiveState`). Who speaks for
  the agent is an `agentSide`: the bot and a user lookup. A pinned
  thread's lookup is the service's `UserInfo`, so pinned threads work
  outside herdr. `UserInfo` reads slk's cache, so it runs in a
  `tea.Cmd`: a load or a read of a thread waits for the users it names
  before slk takes it, and a user first met in a live event reads as an
  unknown person, by id, until the next Cmd pinned threads answer with
  looks them up. With no thread pinned slk sends herdr and the judge
  exactly what it sent before (`TestAgentThreadReportsWithNoPinsAreUnchanged`
  holds 39 calls recorded before the change).
- **Fed by the tracked thread's own hooks.** Each hook that feeds the
  tracked agent thread (a message, a deletion, a read or unread mark, a
  reaction, a user resolving, an assistant's turn, a socket change, a
  verdict, the thread panel) first calls the pinned thread's. Unread is
  each reply after Slack's `last_read` that is not the user's, or that
  is a post of the user's Claude Code (the "*Sent using*" footer); a
  thread with no read state counts as read. A mention of the user in
  an unread reply is its mention.
- **One verdict per message, wherever it is tracked.** A thread that is
  both the tracked thread and pinned asks the judge once
  (`requestVerdictOnce`): a track takes a sibling's answer, or waits on
  its request, and the verdict lands on both. The verdict is written to
  the pin (`verdict_key`, `verdict_state`), so a restart asks nothing it
  already asked. Among the slks sharing the cache one asks
  (`ClaimPinnedThreadVerdict`, `cmd/slk/pinnedjudge_wiring.go`): it
  claims the message in `verdict_asked_key` / `verdict_asked_at`, and
  every other slk reads the store each second until the verdict lands
  there, the claim is let go (a failed request) or it is 40 s old (its
  slk quit). A new message in a pinned thread so costs one call however
  many slks have it pinned, where each slk asked before (13 with a dozen
  panes and slk gui, `TestAskVerdictOnce_OneCallAcrossTheSlksOnACache`).
  A thread that is not pinned, a herdr pane's own, asks as it did. The
  judge runs with or without herdr: slk gui's pinned threads get
  verdicts too. While a post waits for its verdict it reads "1 new"
  and keeps its group; when the verdict lands, an ask brings a parked
  thread back (`pinned.Returns`).
- **What holds a row still.** The open thread keeps its slot
  (`pinned.HoldAt`, set when the thread panel shows it, let go when the
  panel shows another or closes). After a load, and after a socket gap,
  the order the cache gives is held until each pinned thread with an
  agent is read again or 120 s pass; while the socket is down the
  order is frozen. The load and the socket's return each start the
  store package's round of reads (`readPinnedThreads`). A read that
  fails, a 429 after the round's tries included, ends "Checking" all
  the same: the row shows what the cache and the events since say,
  where "Checking" would stay until the next round, hours away. A move the user makes puts its thread in its real
  place at once, held or not.
- **A load that fails is said and read again**
  (`pinnedthreads_loadretry_fork.go`): the terminal toasts it once, as
  a failed write does; the page's sidebar shows it on the status line
  the offline line uses until a load works; Pin refuses with it, not
  with "another workspace"; and the timer loads again after 2 s,
  doubling to a minute. Waiting for the version to move was rejected:
  the poll reports only a move, so with no slk writing nothing would
  ever load.
- **One timer.** A single `tea.Tick`, armed at the soonest snooze wake,
  auto-settle or hold's end and at most an hour away, does what the
  clock makes due; nothing else moves with the clock.
- **herdr.** While a pinned thread needs the user, herdr's one row
  reports the most urgent (`pinned.HerdrEntry`), keeping the tracked
  thread's agent and title when there is one; once none does, the
  tracked thread's report comes back. herdr reads the blocked to idle
  step as a finished turn and may light its done dot once. The tab is
  named as before.
- **Writes in order.** Every read and write of the store runs on one
  queue off the update loop (`pinnedWriter`), in the order slk made
  them: two `tea.Cmd`s may run in either order, so a move and its Undo
  could land swapped. Pins keep whole seconds in memory as the store
  does, so a pin read back equals the pin written and Undo still finds
  the row as its move left it.
- **The page's answer waits for the write.** A write is queued, so as
  a page action's `do` returns nothing is stored yet. The action's
  outcome is Pending until the store answered every write its `do`
  queued through `pinnedWrite` (`doPageAction` counts them), then Done
  with what the `do` said it did (`:agent` answers "Marked agent thread
  (@Pilot)."); the first write the store refuses makes it Failed, with
  the reason, through `settleOutcome`, and takes down the notice of the
  action's move: "Settled" with Undo beside the failure would say two
  opposite things, and that Undo would take back a move that was not
  made. Only that notice: one shown while the `do` ran whose ID no
  move's record has is another thread's (a rename ends another
  thread's Auto rename, which says "Auto rename failed") and stays. The row
  still moves at once, and slk reads the pins again after a refused
  write, so the page draws what is stored. The reason is the
  terminal's toast (`pinnedWriteFailure`). A group that is gone is the
  one refusal he can meet in normal use, another slk having ungrouped
  it a moment ago (`pinned.ErrThreadGroupGone`), and is said plainly,
  in the words of the move: "That group is gone, so the thread was not
  moved.", "… so the move was not undone." for Undo, "… so nothing was
  done." for an action on the group itself. A move into a group slk
  already knows is gone is refused before any write in the same words
  as the store's refusal of it (`refuseMoveInto`). Any other refusal is "slk
  could not save that change to a pinned thread: …" with the store's
  reason, which he sees nowhere else. It
  used to answer Done as slk took the action, and a refused write
  reached the page only as a toast after that answer: Undo of a move
  out of a group another slk had just ungrouped answered done and
  undid nothing. A write's `tea.Cmd` carries the store's answer, so a
  caller hands it on; an outcome whose Cmd was dropped would stay
  Pending. Not counted: a change slk makes on its own while a `do`
  runs (`changePinned`: an opened thread no longer reads "Woke"),
  which is no part of his move, and the session tables' writes
  (`sessionWrite`), whose failure is only logged. While an action is
  Pending the same action again is refused, as for every Pending
  action ("The same change once"). On the page the keys wait while a
  request that may move them is Pending, and of the actions that write
  here two are such: the picker's pin and open (`pin-thread`) and the
  command line (`command`, for `:agent`). The wait is for the store's answer;
  a write waits at most the cache's 5 s `busy_timeout` on another
  slk's write lock. A key pressed meanwhile does nothing and the key line says "Opening…",
  with Esc to stop waiting, as for every such request; Failed gives
  the keys back where they were and the sender says the reason in a
  toast (the `picker` page check's row "pending, then failed").
  `TestPinnedPage_AnActionIsPendingUntilTheStoreAnsweredItsWrite`,
  `TestPinnedPage_AWriteTheStoreRefusesFailsTheAction` and
  `TestPinnedPage_ARefusedWriteTakesTheActionsNoticeDown` post each
  action that writes on a store that takes the write and on one that
  refuses it; `TestPinnedPage_AgentStillSaysWhatItDidOnceItsPinIsStored`
  and `TestPinnedPage_ARefusedRenameLeavesAnotherThreadsNotice` hold
  the reason and the other thread's notice;
  `threadpage_pinnedwrites_cases_fork_test.go` holds two actions
  pending at once, an action of two writes and the writes that are no
  action's; `TestPlaceThread_AGroupAnotherSlkUngroupedFailsInPlainWords`
  holds the words on the real cache. Rejected: writing on the update loop so that `do` knows
  the answer, which would hold every key behind a busy database; and
  answering Done and correcting it later, which the page cannot hear,
  an outcome that settled being read once.
- **Limits.** A mark-unread counts its boundary reply as unread, as the
  tracked thread does. A thread found by a reply's bot mention has no
  earlier messages for the judge until it is read again. The 120 s
  hold after a socket gap ends early only when the store package reads
  each thread again after a reconnect. A user first met in a live event
  waits for the next pinned message (a read, a version, a move, the
  timer) to be looked up: until then a mention by them shows their id
  and a post of theirs reads as a person's; a bot first met that way
  becomes a thread's agent only when the thread is read again.
