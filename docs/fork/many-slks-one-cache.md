## Many slks, one cache

Several slks often run at once on one machine, sharing one `cache.db`,
and every one of them gets every Slack event. So a cache write driven by
a Slack event must leave the same result however many slks apply it: set
what the event carries, or count once per thing the event identifies,
never add to what is there.

- `cacheReaction` keeps one entry per user per emoji, and takes one off
  for a removal only when its `(channel_id, message_ts, emoji, user_id)`
  row in `counted_reaction_removals` is new. `ApplyReactionEvent` does
  it in one transaction that writes before it reads, so it holds the
  write lock when it reads the reaction: it records the removal, reads
  the row and writes the count, or does none of the three. With the
  record and the count in two transactions, three slks applying 200
  removals at once left up to 999 of 1000 where 800 was right (each
  wrote the count it had read over another's), and a slk that stopped
  between the two left a removal nobody counted. The row goes when the
  user reacts again or a minute after it was made. Two limits: a slk
  that takes a removal more than a minute after the first counts it
  again; and an older build on the same cache still takes one off per
  event, so the count is right only once every running slk has this.
  The reaction rule exists twice, the panes' `messages.ApplyReaction`
  (upstream's) and the cache's inside `ApplyReactionEvent`, and
  `TestApplyReactionEvent_TheCachesRuleEqualsThePanes` holds them equal
  on every row a build can store, so an upstream change to the panes'
  rule fails it.
- `CountChannelMention` adds a message to its channel's mention badge
  only when its `(channel_id, ts)` row in `counted_mentions` is new, in
  one transaction. The row outlives a read of the channel, so a slk that
  applies the message after the read doesn't badge it again. Rows a day
  older than the newest counted message in the channel are pruned as
  it is counted.
- `UncountChannelMention` takes that one off again for a message Slack
  deleted and the reader has not read, and removes the row in the same
  transaction, so the slk that finds no row takes nothing off
  (`TestDeletedMessageGuards`, a second slk on the same cache). Every
  slk gets a message before its deletion, so a slk that counts the
  message late also takes it off late.

Their test applies the event through several handlers on one cache file
(`TestOnMessage_MentionCountsEachMessageOnce`; with upstream's
increment, 17 handlers badged one DM as 17;
`TestOnReaction_TruncatedListCountsEachEventOnceHoweverManySlks`,
`TestOnReaction_SlksAtOnceTakeOneOffPerRemoval` and
`TestOnReaction_ARemovalWhoseCountWriteFailedIsCountedByTheNextSlk`).

A reconnect does not touch the shared file either: the slk that
reconnected keeps the instant in memory (`CacheStaleBeforeMsg`), and a
conversation counts as fresh at its next opening only when its
`synced_at` is not before that mark (`syncedAfterWatermark`). The two are
compared to the second, the grain `synced_at` is stored in
(`TestChannelOpen_AReadInTheSecondOfTheReconnectIsFresh`). Compared
finer, a read that followed the reconnect within its clock second was
before the mark, and the conversation was asked for once more at its
next opening: the catch-up's own read of the conversation on screen came
0.5 to 0.8 s after the catch-up began in the behaviour test, and in 1 of
3 reconnects that was the same second. The limit: a read in the mark's
second from before the socket was back counts as fresh too, for the 30 s
a fresh cache lasts. Rejected: a finer `synced_at`. In the same column,
a build that reads seconds takes milliseconds for a time far ahead and
calls every conversation fresh; in a column of its own, it is a schema
change to a file several builds share, for a window of under a second.

A slk keeps descriptors 0, 1 and 2 open for as long as it runs, because
its lock on the cache file depends on it. A close of any descriptor of a
file drops every lock the process holds on that file, and SQLite makes
such a close itself when an open hands it a descriptor under 3: it
closes it, puts `/dev/null` at that number and opens again. `slk gui`
let go of its standard input (`os.Stdin` became `/dev/null`, and Go
closes a file nothing refers to when it next collects memory). When the
next open in the process was SQLite's of `cache.db` for a second
connection (7 of 45 starts in the behaviour test's container), slk's
lock on `cache.db` was gone for the rest of its run. The next process
to close its connection (an slk that quits, an `slk herdr` call,
`sqlite3`) then checkpointed and deleted `cache.db-wal` under it, and
every later write of that slk went into the deleted file with no error:
a thread pinned from the page answered done and was in no other slk and
gone at the next start. `stdinFromNull` keeps the file it replaces
(`startStdin`; `TestStdinFromNull_KeepsTheStandardInputOpen`). Not
tried: the driver's OFD locks (`sqlite.OFDLocking`), which no stray
close drops. They are Linux-only and change how every slk locks the
cache, and this cause was one dropped file.

A transaction on the cache takes the write lock as it begins
(`_txlock=immediate` in `dsnPragmas`), where `busy_timeout` waits for
another writer. SQLite's default takes the lock at the transaction's
first write and waits there only when the transaction has not read: one
that has read is refused at once. A connection's first statement on
`messages` reads unasked, because preparing it opens the search index
its triggers feed (`messages_fts`), and the index reads its own tables.
So a history batch (`UpsertMessages`) on a connection new to `messages`,
begun while another connection wrote, was refused every row at once,
committed nothing and answered no error. The fetch drew the history from
memory and stamped the conversation read from Slack, and its next
opening inside the 30 s a fresh cache lasts drew what the cache held:
the messages that came later, under the "new" line, and none of the
history (1 of 14 starts in the behaviour test's container). Measured
with another connection holding the write lock for 0.3 s
(`TestUpsertMessages_WaitsForAnotherWriter` is the first row):

| the batch's connection had first run | before | now |
| --- | --- | --- |
| nothing | 0 of 3 rows, in 0.07 ms | 3 rows, after the wait |
| a read of `channels` | 0 of 3, in 0.08 ms | 3, after the wait |
| a read of `messages_fts` | 3, after the wait | 3, after the wait |
| an upsert of one message | 3, after the wait | 3, after the wait |
| nothing, on a cache without the index | 3, after the wait | 3, after the wait |

Every transaction the cache begins writes, and none writes through
another connection while it is open, so none holds the lock longer than
it did. The two that could have nothing to write return before they
begin: `DeleteCustomEmoji` with no names, and `ApplyMembership` when the
answer names every queried channel as failed (`writesNone`,
`edge_sync_fork.go`). Begun, each took the lock for no row, and under
another writer waited the busy timeout and failed as locked, where
before it returned nil at once
(`TestDeleteCustomEmoji_NoNamesTakesNoWriteLock`,
`TestApplyMembership_EveryIDFailedTakesNoWriteLock`).
Rejected: a first statement that writes another table, the way
`writePinnedThreads` and `ApplyReactionEvent` take the lock (each
transaction on `messages` would have to carry it); and a read of the
index on each new connection (the pool opens connections on its own).

A fetch marks a channel only when the cache kept the messages that were
fetched (`cmd/slk/history_fork.go`): stamped synced
(`channels.synced_at`, `stampSyncedIfKept`) at a conversation's fetch
and at the boot's history, and whole up to its newest message
(`channels.latest_synced_ts`, `noteFetchedLatestIfKept`) at every fetch
of history or of a thread. Every slk on the cache reads the stamp, and
for 30 s an opening draws the channel from the cache and asks Slack
nothing, so a channel stamped with nothing kept drew "No messages yet"
in each of them until an opening after the stamp aged out. A batch that
cannot begin within
the busy timeout answered an error no caller read, and a row the cache
refused was logged and dropped while the batch answered nil.

- `UpsertMessages` answers the error of a row it could not write
  (`TestUpsertMessages_ReportsARowItCouldNotWrite`); the rows beside it
  are still written, and the error is then under `ErrMessagesRefused`.
  Each fetch, the pinned threads' read (`readPinnedThread`) and the boot
  write through `keepFetched`, which logs an error once and hands it to
  the marks: the channel is left unstamped, so its next opening fetches,
  and its `latest_synced_ts`, which today only orders the DMs, stays
  where it was (`TestFetches_MarkTheChannelOnlyWhenTheMessagesWereKept`,
  `TestPersistBootstrapHistoryStampsOnlyWhenTheMessagesWereKept`). The
  messages that were fetched are drawn either way. The pinned threads'
  read answers the cache's thread, so with a batch written in part it
  answers the thread from the rows the cache took
  (`TestPinnedRead_AnswersTheThreadWhenTheCacheRefusedOneMessage`), and
  with a batch that wrote nothing its error, as before.
- An opening of a channel stamped fresh with no rows in the cache asks
  Slack (`reduceChannelSelected` takes it as tier 3;
  `TestChannelOpen_SyncedWithNoCachedMessagesAsksSlack`). The first
  rule does not make this one idle: the stamp cannot tell a conversation
  Slack said is empty from one that a build before this on the same
  cache stamped without keeping, one whose read failed (a failed read
  answers no rows), or one whose stamp a thread reply's arrival kept
  (a reply is no row of the channel's pane).
- An empty conversation this slk itself asked Slack for is the
  exception. `fetchedEmpty` (`internal/ui/fetchedempty_fork.go`) holds,
  in memory, when this process's own fetch of a conversation answered
  no messages, and for the 30 s a fresh cache lasts an opening takes the
  stamp as fresh on that word: it draws "No messages yet" at once and
  asks nothing, as it did before the rule above. Without it five
  openings of an empty conversation within a second sent five
  `conversations.history`, each behind "Loading messages...", where one
  went out (`TestChannelOpen_EmptyConversationThisSlkFetchedIsAskedForOnce`).
  A message that arrives in the conversation or is sent to it ends the
  note, and so does a reconnect
  (`TestChannelOpen_EmptyConversationIsAskedForAgain`). It is not
  written to the cache: no other slk's stamp can speak for it.
- A message that arrives keeps a channel's stamp and does not make one.
  `keepSyncedOnArrival` (`cmd/slk/rtm_handler_fork.go`, through
  `KeepChannelSynced`) moves the stamp to now only when the stamp it
  replaces is from since the socket last came up or the machine last
  woke (`mayHaveMissedMessages`, called in `OnConnect` and
  `syncOnReconnect`): the cache was whole at that stamp and slk has had
  every message since. Upstream stamps every channel a message arrives
  in, and its reconnect only marks channels stale, it does not fetch
  them. So an arrival made a channel fresh that was last read before
  the socket came up, or never read, and for 30 s an opening drew its
  cache, the messages of the last read and the one that arrived without
  those sent between, and asked Slack nothing
  (`TestArrival_DoesNotMakeAChannelFreshThatWasLastReadBeforeTheSocketCameUp`,
  with slk's handler and App). The cost: such a channel's first opening
  after an arrival asks `conversations.history`, with the cache drawn
  meanwhile, where it asked nothing; its fetch stamps it, and arrivals
  keep that stamp. The boot's history is read before the socket is up,
  so arrivals do not keep the stamp of the conversation slk starts on
  either, until it is next read. Rejected: the same rule in the opening
  (it cannot tell an arrival's stamp from a fetch's), and a second
  column for the arrival's stamp (a schema change to a file several
  builds share). Limits: a build before this on the same cache stamps on
  every arrival; and the stamp is in whole seconds, so a read in the
  second the socket came up counts as since (as in
  `syncedAfterWatermark`).
- An arrival whose row the cache refused takes the channel's stamp
  away and does not advance `latest_synced_ts`: `keepArrived`
  (`rtm_handler_fork.go`) logs the refusal once, as `keepFetched` does,
  and the arrival's marks read its answer. Upstream drops the write's
  error and stamps, so for 30 s an opening drew the cache without the
  message that arrived and asked nothing
  (`TestArrival_ThatTheCacheDidNotKeepLeavesTheChannelUnstamped`). The
  stamp is zeroed, not left: one from the last 30 s would still stand
  for a cache now known to lack a message. Every slk on the cache then
  asks at its next opening of the channel, once.
- Limit: `persistBootstrapHistory` skips a message of the boot's
  history that it cannot decode, or that has no ts, and stamps the
  channel all the same, as it did before these rules.
- Limit: `keepFetched`'s warning goes to slk's log, which is written
  only with `SLK_DEBUG` set (`slk-debug.log`); without it a write the
  cache refused leaves no trace but the fetch at the next opening.
