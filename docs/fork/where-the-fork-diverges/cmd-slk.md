## Where the fork diverges in place: cmd/slk

- `cmd/slk/main.go` and the topical files upstream split out of it —
  `WorkspaceContext`'s shared maps and self presence/DND fields migrated to
  thread-safe stores (`internal/sharedmap`, `internal/usernames`,
  `selfStatusStore`), plus every call site downstream. `workspace.go` holds
  the struct; `connect.go` seeds the stores and hooks `connectWorkspace`'s
  overlapped boot (`runBootChains`, `connect_fork.go`); `users.go`, `history.go`, `user_resolver.go`,
  `conversations.go`, `workspace_search.go`, `presence.go` and
  `rtm_handler.go` are call sites (`presence.go` also the token-guarded
  status bootstrap and presence dedupe, `rtm_handler.go` also the
  `TeamID`-tagged dispatch for background workspaces, ephemerals and
  deletes included, and the `sendAssistantStatus` hook that feeds the
  tracked agent thread); upstream's own `userNameStore` (`usernames.go`
  and its three tests) is deleted, `*usernames.Store` taking its place in
  `export_collect.go`, `demo.go` and every upstream test that built one
  (through the `newUserNameStore` shim in `usernames_fork_test.go`; the
  race test is ported to `user_names_race_test.go`); `attachments.go` one
  line (`OriginalW/H`); `main.go` keeps `run()`'s fork wiring (permalink
  argument, `herdr` subcommand, pane restore, notify leader, the `Preview`
  service func, the `$BROWSER` opener). `channel_resolver.go` keeps
  upstream's channel resolver on `channelNameStore`
  (`channel_names_fork.go`), upstream's `userNameStore` cut down to
  channel names, because upstream stores channel names in the type the
  fork deletes. `connect.go` and `main.go` pick the startup channel
  through the pane-state helpers (`bootChannelFor`, `readyChannelFor`,
  `paneDefaultChannel` in `panestate_writer.go`): a link on the command
  line, then the pane's restored channel, then upstream's
  `default_channel`, then the last visit. The cache-first paint
  (`cachefirst_fork.go`) picks with `bootChannelFor` too, or a warm start
  would open the last visit and the UI would keep it
  (`TestStartupChannelOrder`). A restored channel the connected
  workspace no longer lists (left or archived since) is passed over
  (`paneChannelIn`), where it opened the sidebar's first conversation;
  a restored thread Slack no longer has closes when its fetch says so
  (`threadGone` in `history_fork.go`, for which the fetch in
  `history.go` returns its error as `fetchThreadRepliesErr`, the name
  and signature upstream gives it kept by a wrapper in `history_fork.go`;
  `ThreadRepliesLoadedMsg.Gone`, `closeGoneThread`),
  where its panel stayed open on what the cache held. `history.go`,
  `users.go`,
  `message_mentions.go` and `rtm_handler.go` pass a `*userNameFill`
  (`users_fork.go`) where upstream passes the name store, so a fetch or
  load pass publishes its cached names in one copy instead of one per
  author (`messageAuthor`, `enrichCachedRow`, `resolveMessageMentions`,
  `resolveHuddleUsers`), and `history.go` writes a page through
  `keepFetched` (`history_fork.go`; the batched `UpsertMessages`,
  `messages_fork.go`) and marks the channel only when that write kept
  the messages: synced through `stampSyncedIfKept`, and whole up to its
  newest message through `noteFetchedLatestIfKept` (Many slks, one
  cache). A message that arrives is written through `keepArrived` and
  moves the channel's synced stamp through `keepSyncedOnArrival` and
  its `latest_synced_ts` through `advanceLatestIfKept`
  (`rtm_handler_fork.go`, hooked in `rtm_handler.go`'s `OnMessage`):
  only when its row was kept, and the stamp only for a channel read
  since `mayHaveMissedMessages` (hooked in `connect.go`'s `OnConnect`
  and `syncOnReconnect`; same section). `main.go` also loads the
  Threads view's pages through `threadsViewerFor`
  (`threads_grid_fork.go`, which keeps the Enterprise Grid org-session
  fallback upstream put inside its boot sweep) and hands `OnView` its
  `views.get` fetcher (`viewFetcherFor`, `appshortcuts_wiring.go`).
  The single biggest divergence; irreducible.
- `cmd/slk/markread.go` — `OnThreadMarked` only: persistence is upstream's
  cursor-only writers; the fork derives `Read` (`threadMarkReadState` from
  `ThreadNewestActivity`) and dispatches `ThreadMarkedRemoteMsg`
  `TeamID`-tagged for every workspace, where upstream dispatches active-only.
- `cmd/slk/rtm_handler.go` — a WebSocket message is cached with the
  event's `user`, `bot_id` and `username` in raw_json, as Slack sends
  them, where upstream stores the author ID as `user`. A bot message's
  author ID is upstream's `core.BotAuthorID` (`B…/username`); the fork's
  `authorName` is gone, and the fork's agent-thread code compares bare
  bot IDs (`core.AuthorBotID`), so a bot posting under two usernames is
  one agent (`TestAgentThreadBotUnderTwoUsernamesIsOneAgent`). In
  `internal/slack/client.go`, `parseThreadsView` sets a bot reply's
  `LastReplyBy` to `core.BotAuthorID(bot_id, username)`, where upstream
  left the bare bot_id. The background-workspace thread-reply hook in
  `OnMessage` passes the bot_id and the huddle room as well.
- `cmd/slk/rtm_handler.go` — `OnReactionAdded` and `OnReactionRemoved`
  write the cache through `cacheReaction` (`rtm_handler_fork.go`), which
  keeps one entry per user per emoji, where upstream appends the user and
  adds one to the count for every event. Every slk on the machine shares
  the cache and gets every event, so upstream's write counted a reaction
  once per slk. A removal is counted by the slk that gets to it first:
  `ApplyReactionEvent` (`internal/cache/reactions_fork.go`) records it
  in `counted_reaction_removals` by message, emoji and user, until that
  user reacts again or a minute passes, in the transaction that reads
  the row and writes the count (Many slks, one cache). The stored row
  alone cannot tell a repeat of a removal from a new one, because Slack
  cuts a busy reaction's list of users short and a user it does not name
  may still hold the reaction; without the record, one such removal took
  one off the count per slk. Rejected: the event's own `event_ts` as the
  key, which upstream's `EventHandler` does not pass.
- `cmd/slk/rtm_handler.go` — `OnMessage` badges a mention through
  `CountChannelMention` (`channels_read_state_fork.go`), which counts each
  message once, where upstream's `IncrementChannelMentionCount` adds one
  per call; upstream's is left in place, unused. Upstream's badged a DM
  message once per slk. `OnMessageDeleted` takes a deleted message off
  the mention count and the unread state (`uncountDeleted`, with
  `noteUnreadRun` in `OnMessage`; "A deleted message stops counting"
  below), where upstream marks the cached message deleted and leaves
  the badge until the next mark. The record `noteUnreadRun` keeps is
  fed by one-line hooks in `connect.go` (`OnConnect`,
  `syncOnReconnect`, and boot's counts write in `connectWorkspace`),
  `reconnect_sync.go` (`refreshUnreadState`) and `markread.go`
  (`OnChannelMarked`).
- `cmd/slk/main.go` — `RecordVisit` hands each visit to
  `channelVisitWriter` (`channelvisits_fork.go`), which writes them on
  one goroutine in the order made and is closed at quit, where upstream
  starts a goroutine per visit that stamps the row when it runs. At the
  quit it writes only the newest visit still queued and drops the ones
  before it, as the pane writer keeps only its newest snapshot: a write
  under another process's write waits the busy timeout, and a quit with
  three visits queued took 15.3 s, one timeout each, where it now takes
  5.1 s (one for the newest, and one more only when a write was already
  under way). The
  newest visit is the conversation a launch restores when no pane state
  names one, and with upstream's write two visits inside one second
  tied, two writes could land swapped, and a quit could come before the
  last one. A visit's stamp, in the running slk and in the cache
  (`RecordChannelVisitAt`, `internal/cache/channelvisits_fork.go`), is
  the time or one second more than the newest visit already held,
  whichever is later, so no two visits tie. `channel_visits` keeps its
  columns and its whole seconds, so an older slk on the cache reads it
  as before; upstream's `RecordChannelVisit` is left in place, unused.
  The cost: every visit past one a second puts the newest stamp one
  more second ahead of the clock (60 visits in 6 ms leave it 59 s
  ahead), and the stamp is taken over every slk's visits in the cache,
  so N panes restarted together leave it about N seconds ahead. A visit
  an older slk makes inside that lead sorts under the stamps ahead of
  it. Rejected: a second column with a finer time, which an
  older slk would not read and which every reader of the visits
  (the finder's order too) would have to learn.
- `cmd/slk/app_view.go`, `internal/ui/app_view.go` — functions that
  lived in upstream's deleted App Home files moved in unchanged:
  `pressAppHomeAction` (upstream's modal press calls it) and
  `appBlocksRenderContext`. `convertAppView` draws rich_text through
  `RichTextToDrawnMrkdwn`.
- `cmd/slk/reconnect_sync.go` (+ its test) — the shared-DB
  `MarkChannelsStale` call replaced by the per-instance watermark hook
  (`sendCacheWatermark`); the test pinning the old staling deleted.
- `cmd/slk/suppress.go` — upstream's config writers `appendSuppressRule`
  and `removeSuppressRule` take the fork's cross-process `lockConfig`
  (`config_lock.go`) in place of upstream's in-process `configWriteMu`,
  as every other config writer does.
- `cmd/slk/rtm_handler.go` — `OnMessage` asks `shouldNotify`
  (`followed_threads_fork.go`) in place of `notify.ShouldNotify`, so
  `on_thread_reply` knows followed threads without upstream's boot sweep
  (see "Threads load on demand"); the handler gains `fetchView` and
  `followedThreads` members, and its DND check reads `selfStatus`.
  Upstream's `IsThreadSubscribed` is left uncalled. The notification body
  strips markup with the whole name map (`usernames.Store.Current()`),
  where upstream passes `MentionedNames`.
- `cmd/slk/main.go` — `setStatus`'s failure path calls
  `reportStatusChangeFailure` (`selfstatus.go`), which toasts as upstream
  does and then sends the self status Slack still holds, so a refused
  presence or DND change does not stay on screen; its End snooze / DND
  arm takes its result from `endDNDError`, which fails only when both
  `dnd.endSnooze` and `dnd.endDnd` failed, where upstream reported either
  call's refusal (`TestFailedStatusChangeShowsWhatSlackHolds`).
