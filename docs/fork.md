# Keeping this fork mergeable

This repo is a fork of [gammons/slk](https://github.com/gammons/slk) that
tracks `upstream/main`. The fork adds herdr integration, thread-unread
handling, link opening/downloading, reconnect UX, and concurrency hardening.
Most of this doc exists to keep `git merge upstream/main` cheap. The
design sections ("Many slks, one cache" through "One slk per pane,
measured and kept") record how the fork works: what each design does,
why, and the alternatives that were measured and rejected.

## Layout rule: fork code lives in fork-only files

Go allows any number of files per package, so fork-added declarations
(functions, methods, types, tests) never live in upstream files:

- **Fork additions to an upstream file's domain** go in a sibling file named
  `<base>_fork.go` / `<base>_fork_test.go` (e.g. fork tests for
  `reducer_links.go` live in `reducer_links_fork_test.go`). The suffix can't
  collide with anything upstream would add.
- **Whole fork features** get descriptively named files as usual
  (`herdr_wiring.go`, `preview_source.go`, `internal/sharedmap/`).
- **Upstream files** carry only what genuinely can't move: hook lines calling
  fork code, added struct/interface members, new switch arms, and in-place
  behavior changes. Prefer a one-line hook into a fork-file helper over an
  inline block (see `migrate()` calling `migrateFork()` in
  `internal/cache/db.go`).
- Never relocate or rename upstream code for fork convenience; call the
  upstream name from the fork file instead.

`tools/fork-footprint.sh` prints the current churn on upstream-owned files.
Run it before finishing a feature; a feature that grows the footprint where a
fork-only file would do isn't done.

## Merging upstream

1. `git fetch upstream`
2. `git merge upstream/main` — a true merge commit, never squashed or rebased
   (fork feature branches are the opposite: squash-merged, per CLAUDE.md).
3. Resolve conflicts. They should only appear in the intentionally-diverged
   files below; a conflict anywhere else means fork code leaked into an
   upstream file — fix the layout, not just the conflict. Git can also
   auto-merge an upstream line right beside a conflict and drop a fork
   hook with no marker and every test green, as happened to `OldestTS`'s
   `oldestNonEphemeralTS` in the 2026-11-30 merge. Check every entry
   below against the merged file, and give a hook that has no test in
   the package that owns it one before the merge lands.
   Then have someone who did not resolve the merge review the merged
   tree against this list and against upstream's new features: in the
   2026-11-30 merge that review found 15 losses every test passed over,
   most where an upstream feature met fork code with no textual
   conflict at all. Each update path it finds that no oracle covers
   gets a case in the matching oracle test ("Render caches"). Check
   upstream's new blocking calls against the fork's rule for the event
   goroutine (a call there needs a context with a timeout, since the
   API client has none) and upstream's new file writers against the
   cross-process config lock (`lockConfig`); both broke silently in that
   merge.
4. `tools/go.sh vet ./...` and `tools/go.sh test ./...` (never bare `go`;
   see docs/developing-on-santa-hosts.md).
5. `tools/go.sh fmt ./...`: CI's lint job fails on gofmt drift (see "Keep
   the tree gofmt-clean" in CLAUDE.md).

When upstream pure-moves a diverged file into new files (the `cmd/slk/main.go`
split), don't merge across the refactor in one step: merge up to the commit
before it, then merge the move commits one at a time, porting the fork's
delta into each new file as it appears.

## Where the fork intentionally diverges in place

These upstream files carry real in-place behavior changes; expect conflicts
there and resolve them knowing what the fork wants:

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
  (`TestStartupChannelOrder`). `history.go`, `users.go`,
  `message_mentions.go` and `rtm_handler.go` pass a `*userNameFill`
  (`users_fork.go`) where upstream passes the name store, so a fetch or
  load pass publishes its cached names in one copy instead of one per
  author (`messageAuthor`, `enrichCachedRow`, `resolveMessageMentions`,
  `resolveHuddleUsers`), and `history.go` writes a page through the
  batched `UpsertMessages` (`messages_fork.go`). `main.go` also loads the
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
  once per slk.
- `cmd/slk/rtm_handler.go` — `OnMessage` badges a mention through
  `CountChannelMention` (`channels_read_state_fork.go`), which counts each
  message once, where upstream's `IncrementChannelMentionCount` adds one
  per call; upstream's is left in place, unused. Upstream's badged a DM
  message once per slk.
- `internal/core/types.go`, `ports.go`, `adapters.go` — `Attachment`'s
  `OriginalW/H`, `MessageService.Preview`, and
  the `Preview` member of `MessageServiceFuncs`; the adapter method and
  `TableBlock` live in `adapters_fork.go` and `blocks/blocks_fork.go`.
- `internal/ui/messages/blockkit/parse.go`, `render.go`,
  `internal/ui/messages/render_message.go`, `internal/ui/keys.go` —
  `plan` and `task_card` blocks (types in `blocks_fork.go`, parser and
  renderer in `plan_fork.go`; before, both drew
  `[unsupported block: ...]`). Hooks: two arms in `parseOne`
  (`case *slack.PlanBlock: return parsePlan(v)`, `case *slack.TaskCardBlock:
  return parseTaskCard(v)`), two arms in `appendBlock` (`appendPlan`, and
  `appendTask` with a blank lead for a lone `task_card`), a
  `PlanBlock, TaskCardBlock` case in `RendersBody` that returns true, which
  keeps the `msg.Text` fallback from drawing beside the rows, and in
  `render_message.go` the block branch sets `AttachmentFoldRows` from the
  blocks' `FoldRows` (the legacy branch appends to it instead of
  overwriting). The look is Slack's: no box, a collapsed header (status
  mark, title, `▸`) that opens onto one row per task on a `│` connector.
  The header's mark follows Slack's rule (`planStatus`): in progress while
  any task is in progress or pending, else error if any task failed, else
  complete when the plan has tasks and every one is complete. A plan the
  rule leaves open (no tasks, or a status slk does not know) draws `○`,
  as such a task's own row does. An
  in-progress mark turns while it is on screen; see "Plan marks turn only
  while on screen". The fold is the attachment cards' own: `z` and a click on any header row
  go through `ToggleAttachmentFold(At)` and `expandedAttachments`, and the
  renderer reads `ctx.Card.Expanded`, so a message with a card and a plan
  folds both together. A task's details, output and sources draw under its
  title when the plan is open, and their links reach the link picker
  (`taskCardLinks` in `messages/links_fork.go`). The `z` help text in
  `keys.go` names plans, so `golden/dialog_help.ansi` is re-blessed (that
  row only) and `wiki/Keybindings.md` says it too. `hide_title` and `icon`
  are not read: slack-go v0.29.0's `TaskCardBlock` has no fields for them,
  so a task always draws its title. A plan nested inside a legacy
  attachment's blocks draws its header and chevron, but folds only
  together with a card long enough to fold (`appendCard` ignores the inner
  `FoldRows`), and its in-progress mark stays a still `◐` (the legacy
  branch of `render_message.go` takes no `SpinRows`); Slack lists the plan
  block for messages only, so both were left unbuilt.
- `internal/ui/boundary_test.go` — the slack-go import check consults
  `tuiForkExempt` (`boundary_fork_test.go`), whose one entry is
  `blockkittest.go` → slack-go. The fork's other outside-world code lives in
  `cmd/slk`: the `$BROWSER` launch wraps the opener `core.NewDesktopService`
  receives (`browserLauncher` in `launch_fork.go`), and the docker host
  clipboard reader (`clipboard_remote.go`) is handed to
  `SetAsyncClipboardReader`.
- `internal/ui/app.go` (live thread-reply read marking) — upstream's
  `recordThreadMark` + `scheduleMarkFlush` is the single issuer; the fork
  adds a `PaneViewed` gate at the top of `flushPendingMarks` and a
  `scheduleMarkFlush` call on herdr refocus (`agentthread.go`).
- `internal/ui/app.go`, `mode_confirm.go` (quit prompt) — `openQuitConfirm`
  notes whether the prompt opens over the `.` overlay, and a closed prompt
  hands the keys back to the overlay (`appshortcuts.go`), where upstream
  always lands in normal mode.
- `internal/ui/*` — `App` embeds `appFork` (`app_fork.go`, the fork's
  App state), `TeamID` on message msgs, new key bindings and reducer
  switch arms; the usernames-store migration's mechanical call-site
  edits.
- App Home (`apphome.go`, `internal/ui/apphome/`) — the fork's App Home
  stays over upstream's (see "App Home: the fork's"). Upstream's
  `internal/ui/apphome/model.go` and its test are replaced by the fork's
  package, and upstream's App Home UI files are deleted (listed below).
  Hooks: `reduceAppHome` in the reducer chain (`app.go`, ahead of
  `reduceAppShortcuts`), `appHomeKey` at the top of `handleNormalMode`,
  the `ViewAppHome` branch of `renderMessagesRegion` (`view_messages.go`),
  the wheel and click arms of `reducer_mouse.go`, `appHomeChannelSelected`
  in the `ChannelSelectedMsg` arm and in `windows.go` (focus moving to a
  split window that shows an app), `closeAppHome` in
  `reduceWorkspaceSwitched` and `windows.go`, and `appHomeOverlay` in
  `applyOverlays`. `ViewAppHome` itself is upstream's value, and
  `contentPanesDrawn` counts it as the channel not drawn. Upstream's App
  Home code inside shared files is removed: the `appHome*` fields and
  their inits in `app.go`, the `ViewAppHome` arms of the navigation
  handlers, the `t`, `b` and Esc arms and the "Press t for the messages
  tab" toast in `mode_normal.go`, the `appHomePanel` slot in
  `panelcache.go`, `renderAppHomePanel`, and the Home fetch in
  `reducer_channels.go`. `AppHomeLoadedMsg` (`msgs.go`) and
  `noopAppHomeService` (`service_defaults.go`) still compile, unused.
  `messages/model.go` draws a `headerRow` under the channel name
  (`apphome_fork.go`, the app DM's tab row); `statusbar/model.go` colors
  the toast through `toastColor` (`model_fork.go`, the warning toast);
  `ChannelGlyph` and the status bar's glyph gain an `app` arm (▣), where
  upstream draws `#`. The fork's App Home loads through
  `GetAppHomeTab` (`internal/slack/apphome_fork.go`) on the app DM's own
  workspace client; upstream's `GetAppHome` (`app_home.go`) and the
  `core.AppHome*` services stay, uncalled.
- `internal/ui/messages/model.go` — `PrependMessages` and `OldestTS` read
  past ephemerals (`ephemeral_fork.go`): paging anchors on the oldest
  message that is not one, the boundary guard compares against it, and the
  older page is merged by ts with the ephemerals ahead of it, the selection
  kept on its message. The hooks are `oldestNonEphemeralTS` in
  `OldestTS` and in `PrependMessages`' boundary guard. In this merge git
  auto-merged upstream's `oldest := m.messages[0].TS` above the conflict
  and dropped the `OldestTS` hook with the messages package's tests
  green;
  `TestOldestTS_ReadsPastEphemerals` (`ephemeral_fork_test.go`) now
  holds it in the package that owns it.
- `internal/ui/messages/render_message.go` — `RenderMessage` carries the
  fork's render inputs and outputs: `RenderContext` gains
  `WorkspaceDomain` and `ExpandedAttachments`, `RenderedMessage`
  `CodeBlockCopyLabels` and `AttachmentFoldRows`, and the body render takes
  the search terms, permalink chips and code-block copy labels, so the
  search highlight is drawn in the body rather than over the finished
  rows. Blocks go through `RenderMessageBlocks` with
  `BlockkitContextFork` (`render_message_fork.go`), and the interact hint
  is `InteractHint` (`links_fork.go`), which names `o` for a button's
  link, where upstream always says to open Slack (an ephemeral with
  pressable buttons still reads `b to respond`). `wrap_rows.go`'s
  `SelectedVariant` reasserts the selection tint after every reset
  (`ReapplyBgAfterResets`), so bare runs from block renderers take it;
  `wrap_rows_oracle_test.go`'s lipgloss oracle for it does the same.
  `WrapRows` builds the selected header through `SelectedContent`
  (`layout_fork.go`; a row with no header, such as a grouped reply, is
  returned unchanged), and upstream's direct row fill (`fillLines`) asks
  `lipglossFill` (`wrap_rows_fork.go`) right after its own width loop,
  passing the overflow that loop found, which fills through
  lipgloss for content the direct fill would not reproduce byte for
  byte: a row wider than the pane, no width, invalid UTF-8, a tab, CR or
  C1 control. The fork's own fill (`fillRows`) is gone; its oracle test
  caught those cases in upstream's.
- `internal/ui/messages/render.go` — a user mention is drawn inside an OSC 8
  link to the user's profile when `RenderSlackMarkdownOpts.WorkspaceDomain`
  is set (`profilelink_fork.go`), as the messages pane and thread panel set
  it, so a click on it opens the profile card (`profilecard.go`); upstream
  draws the mention plain. A `<url|label>` whose label is the URL of a
  Slack message draws as that message's chip (`PermalinkChips` in
  `permalinkchip_fork.go`), checked on the raw label before upstream's
  entity decode.
  Bold, italic (`renderItalics`) and strikethrough (`markStrike`,
  `strike_fork.go`) only mark their spans (`markSpan`), and `drawSpans`
  (`stylespans_fork.go`), the pass's last line, styles them once the
  links, mentions and emoji inside are drawn, keeping their escape
  sequences whole and turning the style back on after each inner reset;
  upstream styles on the spot, so lipgloss's strike cuts a `<@U1>` apart
  and prints it as text, the text after an inner span loses bold or
  italic, and `*_x_*` draws its underscores.
  Bold (`replaceBolds`) and strike share one scanner,
  `replaceDelimitedRuns` (`emphasis_fork.go`), so a `*` pairs only on a
  word boundary and against text, and `renderItalics` takes the same
  against-text check (`runHugsText`); upstream's bold regex pairs any two
  asterisks on a line, so "37 10 * * *" drew a bold space. Inline code is
  held out of the bold, italic and strike passes (`heldInlineCode`), where
  upstream draws it first and lets them style what's inside it. Rich text
  that styles part of a word reaches the scanner with a zero-width space
  between marker and letter (`runsToMrkdwn`, `richtext_runs_fork.go`,
  drawn through `RichTextToDrawnMrkdwn`; see "Drawn text and sent
  text"), so
  "*un*" of "unbelievable" still draws bold; `DropZeroWidthSpaces` removes
  the space once the markers are paired, and `y` (`app.go`) and the export
  (`export/markdown.go`, `export/channel.go`) call it so a paste carries
  none. Edit source reads `RichTextToMrkdwnUser` and never has it. A styled
  run whose own text holds its marker (a bold "5 * 3 = 15", an italic
  "snake_case") gets the same space before each inner marker
  (`guardInnerMarkers`), and the scanners never close on a guarded marker
  (`isGuardedMarker`, also hooked into `renderItalics`); typed mrkdwn has no
  guard, so a typed "*5 * 3 = 15*" stays literal.
  After each reset the text color put back is `RenderSlackMarkdownOpts.TextColor`
  (`textcolor_fork.go`), where upstream always puts back the primary
  color, and blockkit's `appendContext` renders through
  `Context.RenderMutedText`, so a context block's text after a bold span
  stays muted, as Slack draws it.
- `internal/ui/messages/highlight.go` — `HighlightSearchTerms` matches on the
  visible rune stream across escape sequences, so a term spanning a styled
  boundary (a colored token, an inline span) highlights as one run; upstream
  matches within one segment. Upstreaming candidate.
- `internal/slack/events.go` — `OnView` on `EventHandler` in place of
  upstream's `OnViewOpened` and `OnViewUpdated`: `view_opened` and
  `view_updated` go to `dispatchViewEvent` (`appactions_fork.go`), which
  carries the raw view and its `view_id`, and a `view_updated` with
  `"view": null` is fetched with `views.get` by `(*rtmEventHandler).OnView`
  (`rtm_handler_fork.go`) on the event goroutine, so a fetched view
  cannot land after a later inline one. The UI opens a modal only when an
  app shortcut or the App Home asked for it, and says it can't show any
  other (`unshownViewToast` in `appshortcuts.go`), where upstream draws
  every modal read-only. Upstream's handlers, its `View` decoding and
  dialog are kept but unreachable (listed below). A `message_changed` on
  an ephemeral goes to `dispatchChangedEphemeral` (`events_fork.go`),
  where upstream drops it (`TestDispatchEphemeralMessageChanged_IsDropped`
  deleted).
- `internal/slack/view.go` — `GetView`'s body is `GetViewRaw`, which
  returns the view object as Slack sent it, and `GetView` wraps it with
  upstream's `parseView`: the fork's UI parses the view itself
  (`ui.AppViewMsg` carries raw JSON).
- `internal/slack/client.go` — boot-path calls made cancellable in
  place: SlackAPI's `AuthTest`/`GetConversationsForUser` swapped for
  their `Context` variants, `GetUnreadCounts` takes a ctx, and the
  inline 429 retry sleeps route through `rateLimitWait`
  (ratelimit_fork.go); `SlackAPI` gains
  `GetConversationHistoryContext` and `GetConversationRepliesContext`,
  so the fork's single-message reads (`GetMessageAt`, `GetReplyAt`,
  `PinCount`) honor their timeout: the API client has none, and
  `GetReplyAt` runs on the event goroutine for `on_thread_reply`, where a
  hung response stopped the workspace's dispatch and its redial; plus
  WebSocket conn-pointer locking under `wsMu` and the test-injectable
  `wsDialer` field; and
  `StartWebSocket`'s read loop closes its socket
  when it ends, and records the socket's hello, `retry_after` and read
  error in `wsOutcome` (`websocket_fork.go`); the read deadline comes from
  `wsReadTimeout`, the read loop runs `keepAlive`, and the event owner
  drops Slack's pongs before dispatch (`keepalive_fork.go`; "One socket
  per workspace"). The fork's pong and outcome hooks run in the read
  loop ahead of upstream's `wsEventGate` and `botIcons.recordFrame`.
- `internal/slack/client.go`, `link_chips.go`, `drafts.go` (+
  `client_test.go`, `link_chips_test.go` call sites), `cmd/slk/main.go`,
  `drafts.go` (+ `drafts_test.go`), `internal/ui/reducer_send.go`,
  `reducer_threads.go` — a message slk
  sends draws from the rich_text block it sent, which is the block Slack
  stores: `SendMessage`, `SendReply`, `postMessage`, `sendWithChips`
  and upstream's `SendDraft` also return the block posted (the
  chip-applied one when chips went out), `cmd/slk/drafts.go`'s
  `draftSender` and `sendWithDraft` pass it on, the sent copy in
  `main.go`'s `Send` and `SendReply` (both through `sendWithDraft`)
  carries it
  (`blockkit.ParseSent`, `sent_fork.go`), and the placeholders take the
  block from the same conversion (`convertForPlaceholder`,
  `selfsent_blocks_fork.go`, whose text is upstream's
  `RichTextToMrkdwn` of that block, the same text `postMessage` sends).
  Upstream draws its own messages from the
  mrkdwn fallback until a reload, and that text differs from the blocks:
  paragraphs gain blank rows, a nested bullet draws `•` where Slack draws
  `◦`, and a paragraph after a nested list runs onto its last item. Taking
  Slack's copy from the WS echo instead was rejected: the self-send dedup
  drops the echo on purpose, and Slack does not always echo a thread reply
  slk posted.
- `cmd/slk/app_view.go`, `internal/ui/app_view.go` — functions that
  lived in upstream's deleted App Home files moved in unchanged:
  `pressAppHomeAction` (upstream's modal press calls it) and
  `appBlocksRenderContext`. `convertAppView` draws rich_text through
  `RichTextToDrawnMrkdwn`.
- `internal/slack/auth.go` — atomic token save.
- `internal/slack/connection.go` — reconnect/backoff rework in `Run`:
  the backoff resets only after a socket that proved healthy, and waits
  are jittered and floored at Slack's `retry_after` ("One socket per
  workspace").
- `internal/avatar/avatar.go` — `preloadInner` fetches at the fork's
  `decodeTarget` (`avatar_fork.go`), which bounds the kitty decode where
  upstream decodes the source at full size.
- `cmd/slk/reconnect_sync.go` (+ its test) — the shared-DB
  `MarkChannelsStale` call replaced by the per-instance watermark hook
  (`sendCacheWatermark`); the test pinning the old staling deleted.
- `internal/ui/reducer_channels.go` — tier-1 freshness additionally
  requires `syncedAfterWatermark`; every load into the channel pane (fetch,
  channel switch, jump to a message) lays the session's ephemerals in
  (`ephemeral_fork.go`), and the cache tier is chosen before that. The
  reconnect refresh (`KeepLastRead`, set in `main.go`) leaves a pane's
  last-read boundary where it is (`loadedLastRead`,
  `reducer_channels_fork.go`).
- `internal/ui/mode_insert.go` (+ its test in `app_test.go`) — the
  Ctrl+U clear-compose intercept removed so Ctrl+U (kitty's
  cmd+backspace) falls through to the textarea's delete-before-cursor;
  the fork's expectation is pinned in `mode_insert_fork_test.go`. The
  stay-in-insert tests in `action_prompt_queue_test.go` that empty the
  composer with Ctrl+U focus it first, which the textarea needs.
- `internal/ui/keys.go`, `internal/ui/mode_insert.go` (+ the key in
  `editor_test.go` and `seams_test.go`'s `editDraft`) — the $EDITOR
  binding is `ctrl+x`, not upstream's `ctrl+e`, so Ctrl+E (kitty's
  cmd+right) reaches the textarea's LineEnd; pinned in
  `mode_insert_fork_test.go`. It is one binding (`OpenInEditor`), so
  upstream's normal-mode "show the selected message in $EDITOR" is
  `ctrl+x` too, and Ctrl+E does nothing in normal mode. `editor.go`'s
  comment says Ctrl+X; other upstream comments may still say Ctrl+E. Upstream's insert-mode Ctrl+R (draft
  preview) and the fork's normal-mode Ctrl+R (reload) are split by mode
  and both stay. See "Key collisions kept on the fork's side" for `z`,
  `p` and `t`.
- `internal/ui/messages/blockkit/render.go` (+ `render_test.go`) — the
  `rich_text` arm draws in place instead of returning, which also makes
  rich_text nested in legacy attachments visible (it was dropped before);
  the host's body-block
  skip lives in `RenderMessageBlocks` in `render_fork.go`, mirroring
  `messages.MessageTextSource` and pinned by the panes' "appears exactly
  once" tests), a `table` arm (parsed by a `*slack.TableBlock` arm in
  `parse.go`), and the unsupported-block marker restyled as
  a warning badge; the zero-lines test retargeted to `RenderMessageBlocks`.
  Both panes' selected-variant builders reassert the selection tint after
  every reset (`ReapplyBgAfterResets`) so bare runs from block renderers
  take the tint.
- `internal/ui/messages/blockkit/richtext.go` — none: it is upstream's
  byte for byte, because upstream now sends `RichTextToMrkdwn`'s output
  as the message's fallback text. The fork's drawing rules live in
  `RichTextToDrawnMrkdwn` (`richtext_draw_fork.go`, with
  `richtext_lists_fork.go` and `richtext_runs_fork.go`): each list item
  behind the head `listHeads` gives it, as Slack draws nested lists (an
  ordered list numbers on across the deeper lists between its parts,
  markers cycle by indent through •, ◦, ▪ and 1., a., i., a nested list
  starts where its parent item's text starts), one marker pair around
  neighbouring text and link elements that share bold, italic and
  strike (``~keep `x` y~``, where upstream wraps each element and drops a
  link's style), lists in quotes, the fence language, and neighbouring
  sections on their own rows (it does not call upstream's `mrkdwn.Merge`,
  which joins them). The hooks that pick it in upstream files:
  `MessageTextSource`, `legacyAttachmentText` and `BlocksCarryBody` in
  `messages/model.go`,
  the preview in `compose/preview.go`, and `convertAppView` in
  `cmd/slk/app_view.go`; the rich_text arm, table cells and task cards
  call it from fork files. See "Drawn text and sent text".
- `internal/ui/messages/blockkit/attachments.go` (+ `attachments_test.go`,
  `integration_test.go`, `messages/blockkit_integration_test.go`) —
  `RenderLegacy` draws each attachment through `appendCard`
  (`attachments_fork.go`), which wraps upstream's `appendLegacyAttachment`:
  it takes that function's `█ ` stripe prefix back off every row and puts
  the rows in a round box, drops the flat `Text` when the blocks carry the
  body, heads a Slack message unfurl with author, channel and local time
  in place of Slack's footer, and folds a long body. If upstream changes
  the stripe, `appendCard`'s `TrimPrefix` must follow. The stripe
  assertions in those tests now look for the frame, and the PagerDuty
  fixture renders expanded. `LegacyAttachment` gains `AuthorName` and
  `FromURL`, `RenderResult` `FoldRows`, `Context` `Card`; `golden_test.go`'s
  `█ deploy` assertion and the goldens with that card are re-blessed.
- `internal/ui/reducer_send.go` — an ephemeral `NewMessageMsg` goes to
  `reduceEphemeral` (`ephemeral_fork.go`); the tracked agent thread's
  reply, activity and delete hooks run ahead of the background-workspace
  skip; a live reply to the open thread goes through the thread panel's
  `AddIncomingReply` (`thread/select.go`) where upstream calls `AddReply`:
  the cursor follows only from the newest reply. The Threads row of a
  live reply is marked read only when upstream's `threadReplySeen` holds
  (the thread pane is drawn) and the terminal is focused, the rule
  upstream applies to the thread itself.
- `internal/ui/reducer_links.go` — permalink navigation keeps the fork's
  mechanism inside upstream's `applyLocation`: `applyLinkNav` and a
  `pendingLinkNav` that embeds `Location` pin the target with
  `SetPendingSelectTS` and open its thread (`openThreadForPermalink` takes
  the reply to select), where upstream wraps thread loads in a
  `permalinkThreadResultMsg` envelope (dropped, with its four tests in
  `reducer_links_test.go`). `routeLink` takes the herdr target.
- `internal/ui/reducer_mouse.go` — a link, a `[File]` row included,
  opens on the release (`drag.link`, `dragState.openPressedLink` in
  `clicklink_fork.go`), so a drag that starts on a link selects text;
  a `[File]` row opens the file's Slack page in the browser, as Slack
  opens its viewer, and `d` downloads. Upstream opens links and
  downloads files on the press through `openLinkAt` and
  `downloadFileAt`, which are kept unmodified and uncalled
  (`//nolint:unused`) so an upstream change to them merges cleanly.
  `slack://` links and `#channel` mentions open through the fork's hit
  test the way upstream opens them. A plain click on a message row still
  opens its thread (`click_opens_thread`, default on).
- `internal/ui/reducer_workspace.go` — a pane restored to its saved
  channel opens there: `cmd/slk` sends an empty `DefaultChannel` for the
  restored workspace (`paneDefaultChannel`), because upstream's
  `default_channel` wins over `LastChannelID` in `reduceWorkspaceReady`.
  Only `reconcileProvisionalSelection` runs before both.
- `internal/ui/editor.go` — upstream's normal-mode "show the message in
  $EDITOR" fills the buffer from `messages.MessageEditorText`
  (`editortext_fork.go`), the message's mrkdwn as it was sent (`- `
  list items, no zero-width spaces or drawn list heads), where upstream
  reads `MessageCopyText`, which carries the fork's drawing marks. The
  draft's round trip strips the edit box's style edges on the way out
  (`StripStyleEdges`) and puts back the ones whose neighbours came back
  unchanged (`RestoreStyleEdges`); see "An edit keeps a mid-word style".
- `internal/slack/mrkdwn/lexer.go`, `convert.go`, `internal/ui/app.go`
  — the lexer counts `StyleEdge` (U+FEFF, `style_edge_fork.go`) as
  punctuation, `Convert` drops every one from the block it built
  (`dropStyleEdges`), and `beginEditOfSelected` seeds the edit box from
  `messages.EditBoxSource` in place of `EditSource`. See "An edit keeps
  a mid-word style".
- `internal/slack/mrkdwn/parser.go`, `lexer.go` — hooks that make
  `Convert` take time linear in the text: `mdState.memo`, set in
  `parseBlock`; `styledWith` wrapped in `memoStyled`; `tilRightDelim`
  hands a memoized parse to `tilRightDelimLoop`; the `Some` and `Many`
  that scan user names, hosts, URL parts, link text and `<...>` tokens
  are `memoSome` / `memoMany`; `bareLinkURL` stops at
  `bareHostMayLink`; `section` and `block` merge with
  `mergeSectionElementsLinear` and `mergeLinear` (`util_fork.go`) where
  upstream calls `mergeSectionElements` and `Merge`; the lexer is
  wrapped in `memoLexer`; `punct`, `punctS`, `word` and `anyWord` return
  cached parsers (`lexer_fork.go`). A new `Some` or `Many` that upstream
  adds over a run of tokens is a quadratic scan again until it is
  wrapped too, and a change upstream makes to its merges must be made
  to the linear ones (`TestLinearMergesMatchUpstream` fails until it
  is). See "Typed text converts in time linear in its length".
- `internal/cache/messages.go` — `UpsertMessage`'s statement is the
  const `upsertMessageSQL`, which the fork's batched `UpsertMessages`
  (`messages_fork.go`) runs too, so a rule upstream adds to it reaches
  the batch: upstream's keeping of a huddle's stored room on a rewrite
  without one was missing from the batch, which is how history, replies
  and the boot write messages.
- `cmd/slk/suppress.go` — upstream's config writers `appendSuppressRule`
  and `removeSuppressRule` take the fork's cross-process `lockConfig`
  (`config_lock.go`) in place of upstream's in-process `configWriteMu`,
  as every other config writer does.
- `internal/ui/panellayout.go`, `app.go` — upstream's stacked thread
  layout, with `t` (`ZoomThread`) as `Compute`'s `threadFullscreen` flag
  beside upstream's `threadFront` and `compact`: the thread stacks in
  front at any width and the channel is not drawn, so upstream's
  `contentPanesDrawn` keeps an arrival there unread
  (`TestArrivalWhileThreadZoomed`). Upstream's `f` full screen
  (`ComputeFullscreen`) stays beside it; with both, the thread fills the
  terminal. The fork's own cramped auto-zoom is gone. While zoomed,
  `FocusNext` and `FocusPrev` (`app.go`) take the next pane from
  `focusPeerWhileZoomed(forward)` (`threadzoom.go`): the channel is not
  drawn, so focus moves between the sidebar and the thread, and from the
  workspace rail Tab goes to the sidebar and Shift+Tab to the thread, as
  they do unzoomed (`TestZoomedThreadRailFocus`).
- `internal/ui/drafts_list.go` — `openDraftsView` lifts the thread zoom
  (`threadFullscreen = false`), as the Threads view's opening does
  (`reducer_threads.go`); a zoomed thread otherwise covered upstream's
  Drafts list (`TestZoomLiftsOnDraftsViewActivation`).
- `internal/ui/reducer_activity.go` — the `ActivityViewActivatedMsg` arm lifts
  the thread zoom the same way, since a zoomed thread otherwise covered the
  Activity feed (`TestZoomLiftsOnActivityViewActivation`).
- `internal/ui/mode_normal.go` — `viewSwallows` (`hiddenpane_fork.go`) runs
  right after `appHomeKey`: with the Threads, Drafts or Activity view over
  the messages slot, the keys that act on the hidden channel pane's selected
  message (`messageActingKeys`, shared with App Home's `homeSwallows`) do
  nothing, from the messages pane, the sidebar and the rail, except the keys
  the view reads itself (`viewOwnsKey`) and `/` in the sidebar
  (`TestViewsHidingTheMessagePane_MessageKeysDontReachIt`,
  `TestViewsHidingTheMessagePane_TheirOwnKeysStillWork`).
- `internal/bubbles/linkpicker/model.go` (moved from
  `internal/ui/linkpicker`) — `Item` gains `Display`, `Side`,
  `FilterText` and the fork's marking and window state; `Open` and
  `Close` call `resetFork`, `HandleKey` asks `handleForkKey` first
  (`model_fork.go`: ctrl+n/ctrl+p, Tab keeps the filter, Esc drops a kept
  filter before a second Esc closes), and upstream's filter matches
  `FilterText`, which `Open` fills with the label and URL when the opener
  left it empty. Matching is upstream's: accent-insensitive through
  `text.Fold`, and `Selected()` counts among the filtered rows. The App
  draws the fork's frame, `Box()` (`view_fork.go`), through
  `linkPickerOverlay` (`internal/ui/link_picker_fork.go`, one hook line in
  `view_overlays.go`), where upstream composites `View()` in its shared
  chrome frame; upstream's `View()` and its 10-row window are kept and
  tested, not drawn. Provisional.
- `internal/ui/presencemenu/model.go` — an injectable clock (`nowFn`) feeds
  the DND check and the snooze presets.
- `internal/ui/mode_linkpicker.go` — a "copy" picker commits through
  `copyPickedCopyable` ahead of upstream's clear-on-commit.
- `internal/ui/mode_normal.go` — `o`, `O` and `alt+o` call the fork's
  `openLinksOfSelectedIn` (`mode_linkpicker_fork.go`), which reads an
  Activity card through `linksOfSelected` and offers `slack://` labels to
  `o` but not to the herdr pickers; upstream's `openLinksOfSelected`
  (`app.go`) is kept as upstream wrote it, and only
  `mode_linkpicker_test.go` still calls it. The fork's opener is
  `openLinkPickerForLinks(links, inHerdr)`, renamed from
  `openLinkPicker` to leave upstream's name to upstream's signature.
- `internal/ui/thread/model.go` (+ `TestNavigation` in `model_test.go` and
  `TestMoveUpFromFirstReplySelectsParent`) — `GoToTop`, which `gg` calls,
  selects the parent row, the thread's topmost, where upstream selects the
  first reply; pinned in `keyrouting_fork_test.go`.
- `internal/ui/thread/model.go` — the thread's parent entry and its
  list of entries are kept between frames (`parentRow`,
  `renderParentRow`, `setReplyList` in `viewmemo_fork.go`), where upstream
  renders the parent and hands the list new entries on every View.
  Upstream's later parent-row changes (selected tint, mention tint and
  pad, invisible border, button and link hits, hidden cursor, huddle
  view, sixel images) are ported into `renderParentRow`. An image
  landing for the parent invalidates the thread through upstream's
  `threadShowsMessage` (`reducer_io.go`), which replaced the fork's
  `ShowsMessage` check there.
- `internal/ui/messages/model.go`, `stale.go`, `internal/ui/thread/model.go`
  — a name resolving, a status change, a mark from another client, a
  reaction-nav step, a reload that brings back what is shown, older
  messages, a sent message's ts and (in the thread) a new reply, an edit
  or a reaction re-render only the entries they change. In the channel
  pane this now runs on upstream's `markStale` / `partialRebuild` and
  `stale.go`'s `markWhere` / `markAuthors`; the fork adds `markRelayout`
  (inline in `model.go`), and `markNavStale`, `markChangedStale`,
  `markColdEmojiStale` and `markMessageStale` (`invalidate_fork.go`),
  hooked where upstream still drops the cache. Upstream's user match
  `messageShowsUser` is widened by `RefersTo` through the exported
  `ShowsUser` (hooked in `SetUserNames` and `PatchUserName`), so a
  mention in a block upstream's text walk does not read (a task card) is
  redrawn. `stale.go`'s `walkBlocks` hands every block it has no case
  for to `walkForkBlock` (a one-line `default:`): table cells and a
  task's title, details, output and sources, so an emoji image or a
  channel rename inside a table, plan or task card reaches its row.
  `stale.go` reads the name map through `usernames.Store.Current()`.
  `PatchUserName` records only the patched user as seen (`seeName`),
  where taking the whole store would hide names other code wrote from
  the next `SetUserNames`. A
  debounced batch of emoji images (`HandleEmojiImageReady("")`) marks only
  the entries that drew a cold emoji, where upstream drops the cache. The
  thread pane's are the fork's own (`thread/invalidate_fork.go`,
  `renderReplyEntry`; `markUserStale` uses `messages.ShowsUser`), and
  upstream's `hasAuthor` first asks `parentDrawnBy`, which also counts a
  huddle parent's starter, so the parent redraws when the starter's name
  or status lands. Its `reconcileReplies` replaces upstream's
  cache-keeping thread reload (79e8bc7a), after upstream's hide filter.
  Every one is held to a full rebuild by `invalidate_oracle_fork_test.go`;
  the four upstream tests that asserted a nil cache after
  `PatchUserName` assert the re-resolved mention instead.
- `internal/ui/messages/model.go` — the channel pane keeps the render
  cache of the width it was drawn at before (`widthSlot`,
  `widthcache_fork.go`), so a thread opening and closing switches
  between two cached widths, where upstream renders every message again
  at each width. `buildCache` and `partialRebuild` hook into it.
- `internal/ui/messages/render_message.go` — the body is styled by
  `renderBodyText` (`bodytext_fork.go`), which measures each line once and
  writes the bytes `styles.MessageText.Render` writes, where upstream
  calls lipgloss (`TestRenderBodyTextMatchesLipgloss` pins the bytes).
- `internal/ui/messages/render.go` — `substituteBgSGR` writes each
  escape's parameters through `writeSubstitutedSGRParams`
  (`sgr_fork.go`), which walks them in place; upstream's tokenizer
  (`splitSGRParams`, `sgrParam`) is deleted.
- `internal/bubbles/entrylist/plain.go` — `buildPlainLine` maps runs of
  ASCII through `plainASCIIRun` (`plain_fork.go`) and asks uniseg only
  from the byte before a non-ASCII one.
- `internal/cache/db.go` — one-line hooks into fork helpers
  (`migrateFork`, `removeThreadSweepLocks`).
- `internal/ui/reducer_threads.go` — a fetched thread is marked through
  `markFetchedThreadRead`.
- `internal/image/probe.go`, `probe_unix.go`, `probe_windows.go`,
  `probe_other.go`, `kitty.go` — the kitty probe sends an id
  (`kittyProbeID`) and `scanForOK` (`probe_fork.go`) accepts only the
  reply with it; `pollProbe` returns the bytes it read and every probe
  logs its reply verbatim; upstream's `findCellSize` hooks into
  `findCellReport` (`probe_fork.go`), which skips stray keystrokes
  around the CSI 16 t reply, and two `cellsize_test.go` cases ("garbage",
  "three fields") now expect `matched=false` with the same "no size"
  result; the kitty payload memo is keyed by the cell size it was encoded
  at (`payloadKey`), and a memo hit records the geometry it was sent with
  (`uploadGeometry`, `kitty_fork.go`). Cell measuring at startup is
  upstream's (`MeasureCellPixels`, `startupCellPixels`); the fork's
  `ProbeCellPixels` and its startup probe are gone, and `cmd/slk/imgprobe.go`
  keeps only the kitty upgrade probe and the XTVERSION veto.
- `internal/image/registry.go`, `kitty.go` — a kitty image is sent again
  once more than `kittyStoreBudgetBytes` of uploads went out after it
  (`registry_fork.go`), where upstream sends each image once per process.
  herdr keeps 64 MiB of a pane's images and drops the oldest past that,
  so an emoji sent early in a long session drew blank.
- `internal/ui/thread/model.go` — the thread pane sends the kitty uploads
  of the parent and replies on screen each frame (`flushVisible`,
  `kittyflush_fork.go`), where upstream sends every reply's on each
  layout change; the `flushKey` that gated it is gone. See "Kitty
  uploads follow the screen" below.
- `internal/image/fetcher.go`, `preview.go`, `internal/ui/imgrender/imgrender.go`,
  `internal/ui/messages/blockkit/image.go` — a prerendered image keeps no
  decoded raster: the fetcher stores a decoded entry only when it did not
  prerender, both readers try `Prerendered` before `Cached`, and the
  kitty paths that own their key render through `RenderSource`
  (`kitty_fork.go`). See "Images keep no decoded raster" below.
- `internal/image/sixelframe.go`, `sixelpaint.go` — `SixelFrame` carries
  the frame's `Screen` text and `SixelPlan` the placements it erases
  (`gone`), so the erase rewrites the cells it cleared from the frame
  (`appendFrameCells`, `sixelframe_fork.go`); upstream blanks them to
  the theme background, which Bubble Tea's diff then never repaints.
  The erase is a hook after `Plan`, inside upstream's `haveFrame`
  restructure. Upstream's `stampFrameGuards` replaced the fork's
  `attachSixelGuards`.
- `internal/bootstrap/*` — `Run`'s post-userBoot chain routed through the
  `overlapPhases` hook (`bootstrap_fork.go`); the `revalidate` entry point
  deleted, its nil-guards moved into the hook; the two serial-order tests
  in `bootstrap_test.go` relaxed or deleted. See "Overlapped boot" below.
- `internal/notify/*` — leader gate on notifications and the status
  hook (`n.leader.IsLeader()` in `notifier.go` and `status.go`).
- `cmd/slk/rtm_handler.go` — `OnMessage` asks `shouldNotify`
  (`followed_threads_fork.go`) in place of `notify.ShouldNotify`, so
  `on_thread_reply` knows followed threads without upstream's boot sweep
  (see "Threads load on demand"); the handler gains `fetchView` and
  `followedThreads` members, and its DND check reads `selfStatus`.
  Upstream's `IsThreadSubscribed` is left uncalled. The notification body
  strips markup with the whole name map (`usernames.Store.Current()`),
  where upstream passes `MentionedNames`.
- `internal/config/config.go` — three fork struct fields (`Herdr`,
  `Restore`, `MessageWidth`), and `MessageWidth` defaults to 120 in
  `Default`. Upstream's `ThreadAvatars` default (on) is kept but has no
  effect in the fork's thread layout (see "Reading layout");
  `ImageLoading` keeps upstream's `"trusted"` default, which holds back
  images from hosts outside Slack until `I`, where slk used to load every
  image.
- Upstream tests the fork adjusts — `internal/cache/db_test.go`
  (`seedUsersTable` adds `display_name`, which `migrateFork` indexes);
  `cmd/slk/reconnect_sync_test.go`, `internal/slack/client_test.go` (ctx
  argument on `GetUnreadCounts`, `Context` variants on the mock);
  `cmd/slk/user_resolver_test.go`, the `starred_*_test.go` files,
  `export_collect_test.go` and `internal/ui/username_fanout_test.go`
  (`*usernames.Store` for upstream's `userNameStore`);
  `internal/ui/command_help_test.go` passes because `keys.go` gains help
  entries for `:agent` and `:retitle`;
  `cmd/slk/on_message_mention_test.go`, `rail_unread_test.go`,
  `internal/ui/seams_test.go`, `threadsview/model_test.go` (fixtures built
  on the stores); `internal/ui/app_test.go`
  (`TestApp_WorkspaceReadyAppliesPerWorkspaceTheme` restores the default
  theme in a `t.Cleanup`, or a later test ran under dracula);
  `cmd/slk/huddle_room_test.go` and `user_resolver_ttl_test.go` (call
  sites take a `userNameFill`, and the TTL test reads the refetched name
  from the `UserResolvedMsg`, since the fork's resolver does not write
  the store); `cmd/slk/thread_subscriptions_test.go` (two sweep
  tests removed, listed below); `internal/image/cellsize_test.go` (two
  cases); `messages/thread` avatar tests (`TestThreadAvatars_OptIn`,
  `TestDraftRenderOptionsWrapLikeAReply`,
  `TestSetAvatarService_SixelAvatarsReachEveryPane`) ported to "no
  thread avatar even when on"; `linkpicker`'s
  `TestSelectionStaysOnFilteredRows` expects row 2 (the fork's highlight
  stays on its row as the filter changes); the link and file click tests
  (`app_linkclick_test.go`, `app_file_click_test.go`) ported to open on
  release, and `TestClickOnChannelMentionOpensThreadAsBefore` ported as
  `TestClickOnChannelMentionOpensTheChannel`;
  `TestKeyRouting_SidebarJKMovesSelection` expands the Channels section
  in its fixture, since upstream starts it collapsed in config mode;
  `TestJumpToMentionNext` calls the jump directly (its key is gone);
  `hidden_pane_marks_test.go` narrows one assertion (the fork's thread
  dot comes from Slack); `internal/ui/mode_normal_keys_test.go` (`O` is
  OpenLinkTab here, image preview is `v` only); `modekeys_test.go` (the pinned
  mode list includes `ModeAppShortcuts` and `ModeProfileCard`); `mode_insert_keys_test.go`
  (no Ctrl+U intercept); `messages/codeblock_wrap_test.go` (the fork's
  filled code block); `golden_test.go` (extra argument on
  `layout.Compute`); most
  `internal/ui/testdata/golden/*.ansi` re-blessed: the deploy card draws
  in the fork's round box (which also shifts the dialogs' backdrops), the
  help overlay lists the fork's keys, the selection tint is reasserted,
  `window_split.ansi` gains the new-messages line from
  `applyCachedLastRead`, and the mode, workspace and unread pills draw
  their text in white or the theme's Background, whichever contrasts more
  with the pill (`textOn` in `styles/contrast_fork.go`, one hook line per
  pill in `buildStyles`). Re-bless with `tools/go.sh test ./internal/ui
  -run TestGolden -update` and check the diff against upstream's goldens
  is only those.
- The reading layout (see "Reading layout") — one-line hooks in
  `messages/render_message.go`, `model.go`, `wrap_rows.go`,
  `thread/model.go`, `view_thread.go` and `view_messages.go` (the
  reading column: the entry's `ColOffset` and plain rows, the fill
  width, the indicator rows and empty-pane text on the text column,
  the compose box, pickers, paste preview and typing line at
  `columnBox`; `view_messages.go` sizes the channel compose box in
  `renderChannelMessagesPanel`, where upstream sets its width in
  `renderMessagesRegion` before the preview check; the draft preview
  and an unfocused window's draft box and "can't post here" line in the
  column, `view_thread.go` the thread's draft preview too, and each
  records its box's columns), `reducer_mouse.go` (the popup, compose
  region and middle-click checks require the box's columns, and the
  split branch of `composerPopupRow` makes the pointer window-local for
  them), `panellayout.go` (the `composeBoxes` member), the system
  notice's wrap width, its rows' cut, its row width, its reactions'
  column, the sixel avatar's column and the body's drawn rows
  (`bodyRows`, counted after the label rows, where upstream adds
  `lipgloss.Height(text)` before them) and the Block Kit and legacy
  attachment lines' drawn rows (`placeBlockRows`, where upstream adds
  `len(bkLines)`) in `render_message.go`, the selected and mention rows' tint
  (`inColumn`) in `wrap_rows.go`, and `compose/model.go` (the `column`
  and `draftColumn` fields and `draftViewEntry`'s `column`, the text
  inset and wrap width in `SetWidth`, `View` and `DraftView`, the chip
  row, the cut placeholder and the box's width through
  `textColumn.frame`, from `compose/model_fork.go`; upstream's
  `TestDraftViewWrapsALongPlaceholder` in `compose/draft_view_test.go`
  is ported to `TestDraftViewCutsALongPlaceholder`, as `View` cuts
  the placeholder); the theme roles in
  `styles/styles.go` (`FocusedBorder` in `FocusBorderColor`,
  `MessageText` in `TextBody`, `PresenceOnline` and `Username` read
  their roles, `applyRoles` hooked into `Apply`), `messages/render.go`
  (bold, italic, strike and code styles), `statusbar/model.go` and
  `channelfinder/model.go` (online in `Online`), `view_sidebar.go`
  (the focused sidebar draws `FocusedBorder` on its own background);
  `ThemeRoles` embedded
  in `core.Theme` and `styles.ThemeColors`; `MessageWidth` in
  `config.Appearance`. Upstream tests adjusted to the layout: column
  and row positions past the gutter and the blank rows
  (`messages/model_test.go`, `phase3_char_test.go`, `selection_test.go`,
  `sixel_block_integration_test.go`, `partial_rebuild_test.go`,
  `unread_landmark_test.go` and their thread twins,
  `thread/content_pane_api_test.go`, `parent_selection_test.go`), the
  thread header and margin times (`thread/breadcrumb_test.go`,
  `selected_timestamp_test.go`, `internal/ui/thread_breadcrumb_test.go`),
  the theme count (`styles/themes_test.go`), and `golden_test.go`
  (base height 44, the drag at row 9 column 17); every golden
  re-blessed. Two upstream functions the layout no longer calls are
  kept on purpose, so an upstream merge into them stays clean:
  `placeAvatarBeside` (`messages/model.go`; `placeGutter` draws the
  gutter now) and `renderBreadcrumb` (`thread/breadcrumb.go`;
  `renderThreadHeader` draws the header). Their upstream tests still
  run against them. Upstream's thread avatars are not drawn: the thread
  gutter holds the time, so `SetShowAvatars` and `SetSixelAvatarFunc` on
  the thread pane store their value and nothing reads it, and
  `thread_avatars` (default on) does nothing. Upstream's `compact`
  works inside the layout: no avatar (the gutter stays, blank), the
  header joined to the body, no blank rows between messages; the time
  stays in the thread gutter. Upstream's plain-text `- ` / `* ` bullets
  are left out: the fork draws rich-text lists from its own heads. The
  theme's `name` role falls back to upstream's `username` key, then to
  primary (`applyRoles`, `roles_fork.go`), so a theme written for either
  key colors names; `name` wins when both are set.
- `internal/bubbles/entrylist/window.go` — a scroll that leaves only an
  entry's trailing spacer rows on screen moves the cursor past it
  (`followCursor` subtracts `Trail`). The fork's two-row spacers made
  the old behaviour easy to hit.
- `internal/ui/sidebar/model.go` — `pageBy` (ctrl+u, ctrl+d, PgUp, PgDn
  in the channel list) moves the cursor n rows on every press, as tmux's
  half-page keys do. Upstream moves the cursor only as far as the
  viewport scrolls and jumps it to the first or last row when the
  viewport cannot scroll, so a list that fits the window went end to end
  on one press. Upstream's `TestPageDownAtBottomJumpsToLastRow`,
  `TestPageUpAtTopJumpsToFirstRow` and
  `TestPageUpPartialScrollMovesCursorByTheSameAmount` state upstream's
  rule and still pass, only because the n each one pages by reaches the
  end of the list; `page_fork_test.go` holds the fork's rule.
- `internal/ui/mode_normal.go` — ctrl+u and ctrl+d take their distance
  from `halfPageKeyStep` (`halfpage_fork.go`): in the channel list they
  move at most 6 rows, where upstream moves half the sidebar's height.
  The messages pane, a thread and the App Home still move half a page.
- `internal/ui/app.go`, `keys.go`, `mode_normal.go` — the thread page
  (`threadpage_fork.go`, "The thread page" below): `Update` calls
  `followThreadPage` after every message, the reducer chain gains
  `reduceThreadPage`,
  `KeyMap` gains `ThreadPage` (`w`), and normal mode's `w` arm calls
  `openThreadPage`.
- `internal/ui/thread/model.go` — one line in `dropCache` bumps
  `replyMarks.content` (`contentversion_fork.go`): the thread page's
  signal that what the thread shows may have changed.
- `internal/slack/client.go` — `GetReplies` returns its pages through
  `inThreadOrder` (`client_fork.go`): each message once, oldest first.
  Slack sends a thread longer than one page (1000 replies) newest page
  first, each page led by the parent, and upstream joins the pages as
  they arrive, so such a thread opened with its newest replies above a
  second parent and its bottom row on the oldest page's last reply.
  Upstreaming candidate.
- `cmd/slk/main.go` — `setStatus`'s failure path calls
  `reportStatusChangeFailure` (`selfstatus.go`), which toasts as upstream
  does and then sends the self status Slack still holds, so a refused
  presence or DND change does not stay on screen; its End snooze / DND
  arm takes its result from `endDNDError`, which fails only when both
  `dnd.endSnooze` and `dnd.endDnd` failed, where upstream reported either
  call's refusal (`TestFailedStatusChangeShowsWhatSlackHolds`).
- Small in-place changes older than this list, each self-explanatory
  in its diff: `cmd/slk/save_theme.go`, `save_width.go`,
  `save_version_ts.go`, `add_workspace_config.go`, `onboarding.go`
  (a cross-process lock and atomic write around config.toml, and the
  new workspace's slug chosen inside the lock); `internal/image/cache.go`
  (atomic temp-file writes, stale temps swept, a file another slk
  evicted dropped from the index); `internal/emoji/url.go` (the
  `google-large` emoji set); `internal/slackurl/slackurl.go` (`&amp;` in
  a permalink's query); `internal/ui/messages/datetoken.go` (the `{ago}`
  token, unknown tokens fall back); `internal/ui/messages/blockkit/types.go`
  (`FoldRows`, `RenderTextForWidth`, `RenderMutedText`, `Card`);
  `internal/ui/messages/links.go` (`textAndBlockLinks`, a link's
  `Context`); `cmd/slk/channelitem.go` (`IsMember: true`);
  `cmd/slk/grid_dedupe.go` (`update_global_thread_state` applied by each
  session for its own workspace); `internal/slack/upload.go`
  (`checkAllShared`, `upload_fork.go`: a share Slack answers with fewer
  files than sent fails); `Makefile` (go through `tools/go.sh`).
- `go.mod` / `go.sum` — `github.com/slack-go/slack` bumped past upstream's
  pin to v0.29.0 for typed table cells (`TableRawTextCell` etc.; v0.23.0
  decoded every cell as rich_text and dropped raw_text content). On an
  upstream bump, keep whichever is newer.
- `flake.nix` — `vendorHash` covers the fork's go.mod, not upstream's.
  Whenever go.mod changes (an upstream merge, a bump), the nix CI job
  prints the new hash in its `got:` line; paste it in. It is stale
  after the 2026-11-30 upstream merge until that job runs.
- Docs (`README.md`, `wiki/*`, `docs/STATUS.md`, `docs/superpowers/*`) —
  fork features documented in place; markdown conflicts, resolve by hand.

### Upstream files the fork deletes or leaves uncalled

Each of these conflicts (modify/delete, or a hunk in dead code) whenever
upstream touches it. Resolve by keeping the fork's side unless the
reason below no longer holds.

- **Upstream's App Home UI.** Deleted:
  `internal/ui/app_home.go`, `app_home_test.go`, `reducer_app_home.go`,
  `cmd/slk/app_home.go` and `app_home_test.go`; `internal/ui/apphome/model.go`
  and `model_test.go` hold the fork's package instead. Both App Homes
  define `apphome.Model`, so they cannot share the package. Uncalled:
  `slackclient.GetAppHome` / `AppHome` / `parseAppHome`, `core.AppHome`,
  `AppHomeAction`, `AppHomeConfirm`, `AppHomeService`,
  `NewAppHomeService`, `AppHomeLoadedMsg`, `noopAppHomeService`. See
  "App Home: the fork's".
- **Upstream's modal event path.** `OnViewOpened` and `OnViewUpdated`
  are out of `EventHandler` and their `rtm_handler.go` handlers deleted,
  with `cmd/slk/rtm_view_opened_test.go` and the dispatcher tests
  `TestDispatchViewOpened_*` and `TestDispatchViewUpdated_*` (except
  `TestDispatchViewUpdated_NoInlineView`, ported). Compiled and never
  reached: `slackclient.View`, `decodeView`, `parseViewOpened`,
  `viewUpdatedEvent`, `GetView`, `convertAppView`, `core.AppView` /
  `AppViewService` (still wired in `main.go`), and the `appview` dialog
  with `ModeAppView`, `mode_app_view.go`, `reducer_app_view.go`,
  `appViewOverlay` and its click target: nothing sends
  `AppViewOpenedMsg`, so upstream's read-only display of a modal the
  user did not ask for, and its text select and copy, never run. The
  fork's single `OnView` path feeds the app-shortcut form and the App
  Home instead.
- **Upstream's `userNameStore`.** `cmd/slk/usernames.go`,
  `usernames_test.go`, `usernames_handoff_test.go`,
  `usernames_race_test.go`; `*usernames.Store` replaces it (first entry
  above), and `channelNameStore` carries the channel-name half.
  `MentionedNames` and `TestUserResolver_RecordsNamesInStore` go with it
  (the `bots.info` case is ported as
  `TestUserResolver_BotsInfoPerWebhookSender`).
- **The thread-subscription sweep.** `cmd/slk/rail_threads_cache.go`,
  `internal/cache/threads.go` and their tests,
  `cache.ListActiveThreadSubscriptions` and
  `ReconcileThreadSubscriptions`, and two tests removed from
  `cmd/slk/thread_subscriptions_test.go`
  (`TestOrgFallbackThreadLister_NoOrgSessionYet`,
  `TestEnsureThreadSubscriptions_RecoveredSyncKeepsTheBurn`), which test
  only the sweep's sync gate. Its Grid routing lives on in
  `threads_grid_fork.go`. `(*cache.DB).IsThreadSubscribed` stays,
  uncalled. See "Threads load on demand".
- **Kept unmodified and uncalled**, so upstream's edits merge cleanly
  (lint's `unused` check is silenced with a `//nolint:unused` line on
  `viewUpdatedEvent` in `internal/slack/view.go`, `noopAppHomeService`
  in `internal/ui/service_defaults.go`, and `openLinkAt` /
  `downloadFileAt`):
  `openLinkAt` and `downloadFileAt` (`reducer_mouse.go`, superseded by
  the release-time open); `mentionBumpedOnce` (`notify_once.go`) and
  `IncrementChannelMentionCount`, covered by `CountChannelMention`;
  `placeAvatarBeside` and `renderBreadcrumb` (the reading layout);
  `linkpicker.View()`; `jumpToThreadParent` and the next-mention arm,
  whose bindings have no key (see "Key collisions kept on the fork's
  side").

## Many slks, one cache

Several slks often run at once on one machine, sharing one `cache.db`,
and every one of them gets every Slack event. So a cache write driven by
a Slack event must leave the same result however many slks apply it: set
what the event carries, or count once per thing the event identifies,
never add to what is there.

- `cacheReaction` keeps one entry per user per emoji.
- `CountChannelMention` adds a message to its channel's mention badge
  only when its `(channel_id, ts)` row in `counted_mentions` is new, in
  one transaction. The row outlives a read of the channel, so a slk that
  applies the message after the read doesn't badge it again. Rows a day
  older than the newest counted message in the channel are pruned as
  it is counted.

Their test applies the event through several handlers on one cache file
(`TestOnMessage_MentionCountsEachMessageOnce`; with upstream's
increment, 17 handlers badged one DM as 17).

## Overlapped boot, unchanged call pattern

The boot sequence exists to mimic the official web client's call
pattern, because deviating from it is what got slk's Enterprise Grid
users signed out for "data scraping" (see `internal/bootstrap`'s
package comment). The fork overlaps that chain's independent legs
without changing what is called: inside `bootstrap.Run`,
client.counts, the channel open, and the channels/info revalidation
run concurrently, with users/info still trailing the open; in
`connectWorkspace`, `bootstrap.Run`, the section-store bootstrap, and
users.conversations run concurrently. Every request, parameter, and
call count is identical to the serial chain — only timing changes,
and boot drops from ~9 sequential round trips to ~4.

The deliberate risk: request *concurrency* is a timing signature no
capture has been audited for, so Grid heuristics could in principle
score it. If a workspace gets flagged, the revert is one commit: the
overlap squash-merged to main as a single feature commit (`git log -S
overlapPhases` finds it), and reverting it restores the fully serial
chain — nothing else depends on the timing.

## One backend per role, one bridge per pane

Santa kills locally built binaries, so on a Santa host slk runs in
docker; the commands and checks are in
`docs/developing-on-santa-hosts.md`. Each role (user, agent) has one
long-lived container, `slk-<role>-backend` (`tools/backend.sh`), and
every slk of that role runs in it as an exec. A pane holds two host
processes: its launcher shell (`tools/run-docker.sh`) and
`tools/host-bridge.py`. The bridge runs the exec over the Docker Engine
API on docker's unix socket and relays the pane's terminal to it in raw
mode. It also serves what the container can't reach: the herdr socket,
the macOS clipboard for Ctrl+V, the host's ant login for the model calls
(next section), and the link spool that `o` writes to.
When the pane or its launcher goes away, the bridge stops the pane's
slk.

Why:

- **An exec reaches slk's `main()` in 0.04s, where a `docker run` took
  0.18s.** `tools/go.sh` runs in the same backend: 0.15s per command
  instead of 0.35s.
- **A pane costs 21.4 MiB of host memory, down from 64.9 MiB** with a
  docker CLI process per pane, about 0.9 GiB less across 20 panes. One
  backend held 20 slks in 787 MiB, where 17 per-pane containers took
  about 900 MiB.
- **Docker is in one place.** Every launch, stop, refresh and check of a
  role goes to one container known by name, and the bridge is the only
  process in a pane that talks to docker.

Rejected:

- **A container per pane** (the path before this one): the slower
  `docker run` above, and a container plus a docker CLI process per pane.
- **A host daemon owning every pane** (prototyped): a crash of the one
  process ends every pane, it needs a reaper of its own, and
  `refresh-sessions.sh` and the slk-herdr skill would have to be
  rewritten. A bridge per pane fails one pane at a time.
- **The docker CLI per pane in front of the shared backend** (shipped
  first, replaced the same day): 46 MiB of host memory per pane for a
  process that only relays bytes.

Invariants:

- **Never stop, restart or remove a backend while it runs anything.** It
  holds every pane of its role, and `slk-agent-backend` holds every
  agent's sessions. `backend.sh` recreates a stale backend only while
  nothing runs in it; otherwise it warns and uses it as it is.
- **A run gets one SIGINT.** Bubble Tea stops listening after the first,
  so a second kills slk mid-shutdown. `tools/stop-exec.sh` claims a run
  with a marker directory before it signals, so racing stoppers (the
  launcher and the bridge) send one between them, and whatever is left
  5s later gets SIGKILL. A run is found by the `SLK_EXEC_ID` in its
  processes' environment, never by name or pattern.
- **A pane's slk is stopped within two minutes of its pane closing**, as
  long as docker answers by then. Closing a herdr tab sends HUP, TERM,
  then KILL within half a second, faster than slk shuts down, and an
  exec'd process outlives its client. So the bridge leaves the pane's
  session and ignores those signals, then stops slk: each try gets 20s,
  a failed try repeats every 3s through a paused or hung docker, and at
  120s the bridge gives up and leaves the launch directory to a later
  launch's sweep.
- **No key slk uses is docker's.** Docker holds back each key that could
  begin an attached exec's detach sequence until the next one arrives,
  and the default sequence begins with ctrl+p, slk's channel switcher.
  Detaching can't be turned off, so the bridge moves it to four control
  keys slk binds to nothing (`DETACH_KEYS`).
- **A rebuild never writes the file a session runs.** `ensure_binary`
  builds `bin/<bin>.new` and renames it over the binary, so the panes of
  a role keep running while a launch rebuilds, and no launch runs a
  half-written binary (`go build -o` writes its output in place). Builds
  queue on a flock on `bin/<bin>.lock`, so panes launched together build
  once. Staleness is a fingerprint of the sources' contents
  (`bin/<bin>.src`), not mtimes, which miss a deleted or renamed file.

## Model calls: a key, else the host's ant login

The herdr tab-label and agent status calls (`internal/tablabel`) pick
their credential in one place, `tablabel.ResolveCredential`: a configured
key (`herdr.anthropic_api_key`, then `ANTHROPIC_API_KEY`) wins; without
one, the host's `ant` login; with neither, no model calls and one debug
line. In docker, each pane's bridge serves the login over HTTP: `GET
/token` at `SLK_ANTHROPIC_TOKEN_ADDR` runs `ant auth print-credentials`
on the host and answers with the access token and its expiry alone, or a
503 saying why there is none (ant missing, not logged in). The bridge
fetches as it starts, so slk's startup check finds a token ready. Both
sides reuse a token for a minute at most, so a new `ant auth login` (another
org) or a logout reaches slk within two minutes, and never past 90s
before its expiry; ant refreshes in a token's last two minutes, so the
fetch after that gets a new one. slk
sends it as `Authorization: Bearer` with the `oauth-2025-04-20` beta,
and drops it after a 401 so the next call fetches again.

Why:

- **No long-lived secret in the container.** The refresh token never
  leaves the host; the container sees 8-hour access tokens only.
- **Long sessions keep working.** The token is fetched again near expiry,
  where a token copied in at launch would die 8 hours in.

Rejected:

- **Mounting `~/.config/anthropic` and letting the SDK read the profile**
  (anthropic-sdk-go's `option.WithProfile`): the refresh token in every
  container, and every slk plus the host's ant refreshing and rewriting
  one credentials file.
- **Copying the access token into the state volume at launch**, the way
  the key is: it expires mid-session.
- **Falling back to the ant login when a configured key is rejected**:
  it hides a dead key. A rejected key fails every call with "the
  configured key (...) was rejected; remove it to use the ant login".

Invariants:

- **The host config owns the key.** Every launch makes the state
  volume's `anthropic_api_key` match the host's, deleting it when the
  host has none (`tools/sync-host-config.sh`, which syncs
  `agent_status_judge_model` and `_effort` the same way); otherwise a deleted
  key would keep winning from the volume.
- **The endpoint serves only the ant login.** ant runs without an
  exported `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`, which would
  override its profile. Like the clipboard endpoint, it listens on the
  host's loopback without auth, so a local process can read the token,
  as it can read ant's own credentials file.

## Threads load on demand

The Threads view loads the way it does in the Slack app, and boot makes
no `subscriptions.thread.getView` call.

- **The Threads badge and the rail's thread dot come from Slack.** Boot
  and reconnect ask `client.counts` with `thread_counts_by_channel`, as
  the web client does, and the `update_global_thread_state` event keeps
  them current (`threadsBadge`, `cmd/slk/thread_subscriptions.go`). The
  badge counts unread followed threads: the sum of
  `unread_count_by_channel` (`ThreadsAggregate`).
- **Opening Threads fetches one getView page** (`limit=8`,
  `_x_reason=fetch-threads-view-via-refresh`), and moving near the end of
  the loaded rows fetches the next (`fetch-threads-view-via-load-more`).
  While the view is open, a change Slack reports refetches the first
  page, at most once a second.
- **`thread_subscriptions` is only a cache of per-thread read cursors**,
  for the thread panel's `── new ──` line. `thread_marked` events,
  getView pages and the root of each replies fetch feed it.

Upstream sweeps every followed thread with getView at boot and on
reconnect, to count the badge and the rail from that table. **The sweep
was about 70% of a boot's requests**: 88–116 of 126–160 on a large
workspace, and 18–21s of paging. Without it, boot on that workspace
makes 40 requests warm and 41–43 cold, where it made 51–56 and 86–133
with the fork's cross-pane sweep claim.

Upstream loaded on demand once and went back to the sweep (`2693c094`):
the view and badge read the table, the socket replays nothing after an
offline gap, and the one getView ran once per session, so after a gap
the table stayed stale for the rest of the session. **Here nothing reads
the table for the list or the badge**: the list comes from Slack on
every open, and the badge from Slack at boot, on every reconnect and on
every event. A stale cursor in the table can only misplace a `── new ──`
line.

**A page load never opens a thread.** Slack lists unread threads first.
When a page load opened the selected thread, slk marked it read, the
next first-page refresh no longer held it, the selection fell to the
next unread thread, and the page load opened that one too: a cascade
that marked real threads read in testing. Now only the user opens a
thread, a refresh keeps every loaded row the new page doesn't hold, and
the end-of-list guard accepts the cursor's forward jump where a page
crosses from unread to read threads. `TestThreadsPageLoad_OpensNoThread`,
`TestThreadsRefresh_ReadThreadLeavingFirstPageOpensNothing` and
`TestGetThreadsView_CursorJumpingForwardContinues` pin it.

Rejected: keeping the sweep behind its cross-pane claim (every pane
restart outside its 30-minute window still paid about 100 calls), and
fetching several pages on open (Slack loads on scroll). Not yet done:
dropping `thread_subscriptions` and taking every cursor from the root's
`last_read`, which would also change `OnThreadMarked` and
`markThreadRead`.

**`on_thread_reply` without the sweep.** Upstream decides whether a
reply is in a followed thread from that table, which its sweep fills.
Here the table holds only the threads Slack told this session about,
and a reply event carries no subscription field. So
`inFollowedThread` (`cmd/slk/followed_threads_fork.go`) asks, in order:
the table's row (`ThreadSubscriptionState`, which tells no row from an
unfollowed one), the session's earlier answer for the thread, then one
`conversations.replies` call for the root (limit 2), whose `subscribed`
flag answers and is kept for the session; a followed thread's cursor
goes into the table, as every replies root's does. `shouldNotify` asks
only when the option is on and the answer alone decides, after the
other triggers, the user's own message, DND, mute and the channel on
screen, so a session pays at most one lookup per thread it might
notify about. The lookup runs on the event goroutine with a 10s
timeout; a failed one is logged and not remembered. Rejected:
upstream's sweep (above), and leaving the option blind to threads the
table lacks, which never notified for a followed thread slk had not
heard about since it started.

The same change, cut from `upstream/main`, is on
`threads/on-demand-upstream` and not yet offered (see "Changes offered
upstream").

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
  itself (`WrappedRows.SelSrc`), and the fork's `lazyselected_fork.go`
  is gone; its test holds upstream's.
- **Thread parent memo** (`viewmemo_fork.go`). The parent's entry and the
  list are kept until the cache, the width, the cursor on the parent,
  the focus, a text selection, the unread boundary or the day changes.
- **Focus recorded per row.** A channel entry drawn selected under the
  other focus renders again. Upstream's `SelectedLines` memo, keyed on
  the focus, now does it, and the fork's `focus_fork.go` is gone; its
  test holds upstream's. The thread pane rebuilds its replies when the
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

## Images keep no decoded raster

Upstream keeps every drawn inline image's decoded RGBA at full
cell-pixel size for the rest of the session: in the fetcher's decoded
memo and, for kitty, again as the kitty renderer's source. A 69×20-cell
image at a 17×37 cell is 3.5 MB, against the 400 MiB `GOMEMLIMIT`
`run-docker.sh` sets. The fork keeps neither once the image is
prerendered: the fetch worker stores a decoded entry only when it did
not prerender, both readers (`imgrender.RenderBlock`, blockkit's
`fetchOrPlaceholder`) try `Prerendered` first, and the kitty paths that
own their key render through `KittyRenderer.RenderSource`, which lets
the source go once the render is built.

Heap kept per image, 20 photos of 1280×800 at 69×20 cells: kitty 5.54 →
2.07 MB, halfblock 3.54 → 0.07 MB. The same steps through a thread of
105 images left a pane at 254 MiB, against 408 MiB before.
`TestFetcher_PrerenderedFetchKeepsNoDecodedRaster` and
`TestRenderBlock_PrerenderedImageRendersWithoutDecodedCopy` pin it.

**What stays is the kitty PNG payload**, about 2 MB per image (`payloads`
in `kitty.go`). The registry sends an image again once 48 MiB of uploads
went out after it (`registry_fork.go`), and that re-send uploads the
kept payload. Avatars still set their source with `SetSource`, since
another goroutine may set the same key.

No cap on the payloads: an evicted payload means a fetch and an encode
again when the image is next drawn, a placeholder for about 100ms, and
since this change a pane sits well under its memory limit. Revisit if
an image-heavy pane nears `GOMEMLIMIT`.

## Kitty uploads follow the screen

A kitty image is drawn as placeholder cells naming an image id, and the
terminal must hold that id's pixels. herdr keeps 64 MiB of a pane's
images and drops the oldest upload past that, even one on screen, so
the registry sends an image again once 48 MiB of uploads went out after
it (`registry_fork.go`). **That rule holds only while what slk uploads
at a time fits the terminal's store.** So both panes send only the
uploads of the entries a frame shows, every frame: the channel pane
always did (`messages.Model.View`), and the thread pane does through
`flushVisible` (`thread/kittyflush_fork.go`), the parent included. A
flush sends nothing when the registry thinks the terminal still holds
its image, so an unchanged frame writes nothing, and an image that
scrolls back into view after the terminal dropped it goes out once.

Why: upstream's thread pane sent every reply's images on each cursor
move or resize. On the 105-image #eng thread (200 MiB decoded) the
first pass overflowed herdr's store, the registry then counted every
image as dropped, and every key press sent the whole thread again:
45,707 uploads, 9.4 GiB in one run, ~400 ms per redraw, and the images
sent first drawn blank. `TestKitty_ThreadUploadsOnlyTheImagesOnScreen`
drives 65 images of 1.6 MiB through `kittytest.Terminal`, a stand-in
with herdr's store, down with `j` and back up with the wheel: 4,291
uploads (6.7 GiB) and 261 frames with a blank image before, 104 uploads
and none blank after. `TestKitty_ChannelUploadsOnlyTheImagesOnScreen`
holds the channel pane to the same bounds. Live under herdr on that
thread (2026-11-02), j to the bottom and k back, 370 presses each way:
63,636 uploads and 12.7 GiB written, redraws at p90 512 ms, before;
170 uploads and 35 MiB, p90 5.4 ms, after.

Rejected:

- **Dropping the re-send rule** (upstream's send-once). The thread
  stops looping but an image the store dropped stays blank, which is
  what the rule fixed.
- **Sending the whole thread less often**, or a larger budget. A thread
  bigger than the terminal's store cannot be held at once however often
  it is sent; whatever went first is dropped.
- **Gating on the image's own rows** rather than its entry's. The
  payload carries one flush list per entry, not per row, and the
  entry-level scope costs at most the images of the two entries the
  window's edges cut through, the same as the channel pane.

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
   or the preview replaces, and a closed thread are never in it.
4. **A tick swaps it in the App's kept output.** `turnPlanSpin`
   (`planspin_fork.go`) gives each recorded pane that showed a mark the
   next frame, and `spliceRows` swaps the glyph in that pane's cached
   bordered output. No pane version moves, so no pane is drawn again and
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
reused slice and, while no chain runs, checks the parked state and reads
one bool per recorded pane (no allocations; `BenchmarkAppViewIdle`
moved within noise). The chain does not pause on terminal blur or after a time limit, as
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

## One socket per workspace

Each slk keeps one Slack websocket per workspace, and Slack counts every
socket it still holds open against the user. When `StartWebSocket`'s read
loop ends on an error (Slack's close, a read deadline, a bad frame),
the loop closes its socket. Upstream's loop just returned, and the next
connect dropped the old `*websocket.Conn` for the garbage collector: Slack
still held the socket open, sometimes for minutes, and kept writing to it.
Measured on 21 slks (2026-11-02): up to 15 such sockets per slk.

`ConnectionManager.Run` dials again only after `WsDone`, which closes
after the read loop has ended, so closing in the loop is enough: when the
socket pointer is replaced, the old socket is already closed.
`TestReadLoopExitClosesSocket` holds the server end open and counts it.

When the user holds too many sockets, Slack accepts a new one, sends
`{"type":"error","error":{"msg":"Ratelimited","code":17}}` before any
`hello`, and closes it about 5 s later. Upstream's `Run` reset its backoff
to 1 s on every successful upgrade, so a rejected socket was redialed
every few seconds forever: 375 sockets in 212 s across 21 slks, and their
second workspace never stayed connected. Now:

- The backoff resets only after a socket that got `hello` and then
  stayed up for `healthySocketAge` (60 s, one read-deadline window).
  Anything shorter doubles the wait toward the 30 s cap, like a failed
  dial. A healthy socket that drops still redials within a second.
- Each wait is a random point in the upper half of the backoff, so slks
  that lost their sockets together don't redial together.
- A `retry_after` (seconds) on an error frame, top level or inside
  `error`, sets the shortest wait. The Ratelimited frames seen so far
  carry none.

Reconnect catch-up (`syncOnReconnect`) runs from `OnConnect`, which only
`hello` triggers, so a rejected socket never started one and nothing there
changed.

A quiet socket stays up because slk pings it. Slack's gateway sends
nothing on a quiet workspace, not even a websocket ping, and the read loop
gives a socket up after `wsReadTimeout` (60 s) without a frame. Measured
2026-11-02: a Scorecard socket got `hello` and three frames, then nothing
for 60 s, and ended on the deadline. Every slk gets the same last frame,
so all their sockets for a workspace reached the deadline in the same
instant and redialed together, and Slack answered that wave with
Ratelimited (`retry_after` 10). Now each socket runs `keepAlive`
(`keepalive_fork.go`): Slack's RTM ping, `{"type":"ping","id":N}`, every
15-25 s, a fresh random wait each time so slks whose sockets opened
together drift apart. Slack answers `{"type":"pong","reply_to":N}` within
about 30 ms; the pong extends the deadline like any frame, and the event
owner drops it before dispatch. The deadline is still the dead-socket
check: two pings fit in one window, so a socket ends only after 60 s with
no pong and no frame. With `SLK_DEBUG`, each ping logs the pongs so far,
and each socket's end logs its uptime, read error, and ping and pong
counts.

Rejected:

- **Close the previous socket when `StartWebSocket` replaces it.** `Run`
  only redials after `WsDone`, so the old socket is always closed by then;
  the close would guard a path no caller takes.
- **Reset the backoff on `hello` alone.** Slack can say hello and close
  seconds later; the uptime requirement keeps that from looping at 1 s.
- **Wait the full cap after any Ratelimited frame.** Exponential backoff
  reaches the cap within five rejections, and a slk whose rejection was a
  one-off reconnects sooner.
- **RFC 6455 control pings.** Slack's gateway answers them too (measured),
  but the official client runs in a browser or Electron, whose WebSocket
  API cannot send a control frame, and Slack's RTM docs give the JSON ping
  for keeping a socket alive. slk sends what the official client can send.
- **Ping only after a quiet spell.** A fixed schedule costs a busy socket
  about three small frames a minute, and keeps one code path.
- **A longer read deadline.** Quiet stretches on a small workspace run for
  minutes, and a longer deadline also leaves a dead socket unnoticed
  longer.

Backoff makes a rejected slk cheap; it doesn't get it connected. Each
slk still asks for one socket per workspace, and if Slack's limit sits
below the pane count, option B in "One slk per pane, measured and kept"
(one relay per role) is the fix.

## Reading layout

Both content panes lay messages out for reading, in every theme:

- **A line cap.** Message text wraps at `min(message_width, what the
  pane leaves)` (`messages.TextWidth`; `message_width` defaults to 120,
  0 turns it off). The new-messages line, the thread's replies line
  and both compose boxes share that width. A code block is at least
  that wide and grows, up to all the pane leaves, to fit its longest
  line (`CodeWidth`): code wraps only where the pane is too narrow,
  since a split identifier or path is worse than a long block. Where
  it must wrap, a line breaks at the last space that fits and the next
  row starts at the next word; a run with no space that fits breaks at
  the block's edge, and a line's own indentation stays
  (`wrapCodeLine`). The copy label copies the source line. To leave
  blocks whole, prose is wrapped while the blocks are still held out
  (`wrapProse`).
- **A centred column.** In a pane wider than the text at the cap
  needs, the messages sit in a column of `ColumnWidth` cells (the
  selection bar, the gutter, the capped text and the three cells right
  of it) centred in the pane: `ColumnMargin(width)` cells of pane
  background on either side, the column taking an odd cell. A margin
  under `minColumnMargin` (4) is 0: a column a few cells off the edge
  reads as misplaced, not centred. Everything a message draws moves
  with it: the bar, the gutter, the body, reactions, cards, images and
  the sixel avatar, Block Kit buttons, the new-messages and replies
  lines, the thread's parent. A system notice (a join, a huddle) is
  centred in the column, as the day divider is; in a pane with a
  margin its text wraps two cells narrower than upstream's and its
  rows stop three cells short of the column's edge
  (`noticeWrapWidth`, `noticeInColumn`), so a selected notice is
  tinted across the column and no further, where `tintCells` would
  read the notice's padding as a code block and widen the tint.
  "-- more below --", "Loading older messages...", "No messages yet",
  "Loading messages..." and "No replies yet" start on the text column
  (`TextInset`), in a pane with a margin and in one without.
  - **The tint covers the column, not the pane.** A code block still
    grows to the right past the column, to four cells short of the
    pane's edge (`CodeWidth`); a selected message holding one stays
    one rectangle, every row tinted to three cells past the block's
    right edge, the three the column keeps right of its text, which
    leaves the pane's last column to the scrollbar (`tintCells`). The
    highlight of a message that mentions the user covers the same
    cells (`inColumn` draws both, from `SelectedVariant` and
    `WrapRows`), and the thread's parent is tinted the same way
    (`SelectedVariant`, `MentionVariant`). A drag highlight stops at
    the column's right edge too, or at the end of a wider code row
    (`columnPlain`).
  - **The pane's header rows and its scrollbar stay at the pane's
    edges.** The day divider, centred on the pane, is centred on the
    column too.
  - **Both compose boxes cover the column's cells**, the bar under the
    messages' selection bar and the text in their text column,
    wrapping at their text width (`columnCompose`, a text inset hooked
    into `compose.Model`); the placeholder is cut with "…" to one row,
    as the Slack app cuts it, and the attachment chips and the "can't
    post here" line start on the text column too. A pane too narrow
    for the inset draws the box as upstream does. In a pane with no
    margin the column is the pane, so the box spans it. The pickers,
    the paste preview, the typing line and the thread's status line
    span the column (`columnBox`). Upstream's draft preview is drawn
    for the pane's width, so it wraps where the sent message will, a
    code line included, and moved into the column: its title rule
    spans the column, its body moves the margin right as the sent
    message does (`columnDraftPreview`). A click, a middle click or a
    wheel notch in the margin beside the box, its popup or the rows
    around it does nothing (`composeBoxes` in `panellayout_fork.go`);
    with no margin the box spans the pane and nothing changes. The
    disabled box an unfocused split window draws its draft in
    (`compose.DraftView`, its "can't post here" line too) sits in that
    window's column the same way (`columnDraftView`,
    `columnBlockedPane`), so the box does not move when the window
    takes focus.
  - **Every pane centres on its own.** The margin is computed from the
    width each pane is drawn at: a window split, the thread beside the
    channel, the thread zoomed (`t`), a pane in upstream's full screen
    (`f`), in compact mode too. With no margin a pane does not
    centre, but the rules that do not need a margin hold at every
    width: the compose box, the code wrap, the parent's tint.
  - **Every pane builds its entries for its whole width with the margin
    in them** (`ShiftToColumn` in `WrapRows`; `RenderMessage` puts its
    hits, copy labels and image columns past it; the entry's
    `ColOffset` counts it), so each click and drag test still takes
    pane columns, and the caches, which key on the pane width, need
    nothing new.
  - **Only message panes centre.** The Drafts and Activity views and
    an app's Home tab draw lists and Block Kit of their own, at the
    pane's width.
- **A gutter** of 6 columns left of the text (`GutterCols`): the avatar
  in the channel pane (blank with `show_avatars = false`), the time
  right-aligned in the thread pane, which has no avatars. Row offsets
  (fold rows, spin rows, hits, sixel rows) count the rows `fillLines`
  really draws, at the fill width (the pane less its border and the
  reading column's margin): upstream's `RenderMessage` already wraps
  the header to fit beside the gutter (`headerBudget`), so `headerRows`
  counts its rows, and a body row too wide beside the gutter (the text
  width's 20-cell floor in a pane under 27 cells) counts as the rows it
  wraps to (`bodyRows` / `drawnRows`, counted once the label rows above
  it are known), as does a Block Kit or legacy attachment line, which
  the same floor lays out 20 cells wide (`placeBlockRows`: a fold row
  covers every row its line wraps to, and a spin row, block image or
  button starts on its line's first); the fast path relies on every
  gutter being 6 columns.
- **Grouping as Slack groups.** A message from the same author (user ID
  and display name, so a bot posting under two task names is two
  speakers) on the same day, under 5 minutes after the one above, with
  no divider between, continues it: no name row, no avatar, its time in
  the gutter on its first row (`core.Continues`, which the thread page
  shares). Slack documents no gap; 5 minutes is an assumption.
- **Spacing instead of rules**: one blank row between one person's
  messages, two when the speaker changes, one above and below each day
  divider and the new-messages line.

Why: slk was tiring to read. Text ran to 113 characters a line, every
reply carried a rule and a full name row, and one colour sat on names,
links and borders alike. With the cap, a wide pane (a thread in full
view on a large terminal) put all the text in its left two thirds and
left the right third empty; the column puts the text in the middle of
the pane, where the eye lands.

The cache rule ("Render caches") still holds with entries that depend
on their neighbours: a channel entry records whether it was drawn as a
continuation (`EntryPayload.Continuation`) and its spacer rows
(`Entry.Trail`), and a rebuild keeps an entry only while its neighbours
give the same answers (`groupingChanged`). The thread pane's replies
carry the same mark, and `setReplyList` redraws any reply whose mark no
longer matches (`regroupReplies`); its blank rows and dividers are
decorations built fresh. `layout_fork_test.go` and
`thread/grouping_fork_test.go` hold each grouping change to a full
rebuild.

**Focus is a shape and a colour.** A focused pane keeps the thick
border (`┏━┓`), in the `focus_border` role; unfocused panes stay rounded
in `border`. The colour alone would not do: coffee's focus border is
1.33:1 against its unfocused one, and meaning never rides on colour
alone (CLAUDE.md, "Status colors"). The sidebar draws the same
focused style as the other panes.

**Theme roles.** Colours come only from theme roles. Eight optional
roles (`core.ThemeRoles`: name, text_body, code, code_background,
focus_border, new_messages, online, time) each fall back to the colour
slk used for that job before (`styles.applyRoles`), so a theme that
sets none renders the same colours; `TestRolesFallBackToTodaysColors`
checks every built-in theme. A config override beats the theme's role,
which beats the fallback. The built-in `coffee` theme sets them all.

Rejected:

- **A cap as a share of the pane.** Reading comfort depends on
  characters per line, not on how much of the window the text fills; a
  percentage gives 50 characters in a narrow pane and 150 in a wide one.
- **Threading a column offset through the row renderer** instead of
  building each entry for the pane's width with the margin in it. Every
  place that turns a mouse column into a link, a pill, a copy label or
  a selection anchor, and the sixel painter, would have had to subtract
  the offset; building it into the entry leaves them all as they were.
- **Tinting the whole pane width** on the selected row, as before:
  with the column centred, a tint out to both pane edges reads as a
  band across the screen rather than the selected message.
- **Layout per theme.** Other people use this fork; the layout applies
  to every theme, and only colours vary.
- **New roles that replace existing keys.** Every role is optional with
  today's colour as its fallback, so no existing theme or override
  changes.

## herdr brings slk back after a restart

A herdr server restart kills every pane's process and restores the
layout as bare shells. herdr runs a resume command in a pane its
reporter left one for, so slk leaves one: the host command that launched
it plus a permalink to the open thread. After a restart each slk pane
comes back on its thread, with no `slk herdr reboot`.

- **The command.** `env SLK_ROLE=<role> <checkout>/tools/run-docker.sh
  '<thread permalink>'`, sent as `resume_argv` on `pane.report_agent`
  (`internal/herdr/resume.go`). herdr rejects a first word that is a path
  (`invalid_resume_argv`), hence `env`. `run-docker.sh` passes its own
  path and role into the container (`SLK_HOST_LAUNCHER`, `SLK_ROLE`), so
  a worktree's agent-role pane comes back as that worktree's agent role:
  a fresh herdr shell has no `CLAUDECODE`, and without the role it would
  come back on the user's volume and binary. slk run outside docker
  comes back through `herdr.open_command`, as `O` launches it.
- **With no thread open** the command carries no link, and the
  relaunched slk restores the pane's saved channel (keyed by
  `HERDR_PANE_ID`, which herdr keeps across restarts). slk's command line
  takes only message links, not channel links. A pane moved with `herdr
  pane move` and left on a channel comes back on the default channel.
- **Holding the pane.** herdr keeps a resume command only from a reporter
  that holds the pane through `pane.report_agent`, and only while the
  same `source` and `agent` hold it: a report naming another agent drops
  it. So every agent report carries the command, a change of thread
  while an agent thread holds the pane goes out as
  `pane.report_agent_session` (the row stays as it is), and with no
  agent thread slk holds the pane as an idle `slk` row titled with the
  open channel. That row is new: before this, a pane with no agent thread
  had no sidebar row. `holdPaneAtStartup` turns it off.
- **Quit.** A clean quit releases the pane, which clears the command, so
  a pane the user quit is not resumed. A pane killed by the restart
  never releases, so its last command survives in `session.json`.
- **Docker may be stopped.** After a Mac restart herdr types the command
  seconds after login, before anything has started docker, so
  `run-docker.sh` first makes sure docker answers (`ensure_docker`,
  `tools/backend.sh`): when it does not, it runs `orbctl start` and waits
  up to 60 seconds. Without this every pane failed with "failed to
  connect to the docker API" and stayed a bare shell. The check is one
  `docker version` per launch, about 30 ms. Not tried against a stopped
  OrbStack with many panes starting it at once: `tools/backend-test.sh`
  covers the logic with a fake `docker` and `orbctl`.

Rejected:

- **`slk herdr reboot` by hand after each restart.** It works and stays as
  the fallback, but someone has to remember to run it, and it relaunches
  through `open_command`, which loses an agent-role pane's role.
- **A resume command without the permalink**, relying on the pane-state
  restore alone. That restore is keyed by the pane id slk launched with,
  which a moved pane no longer has, so a moved pane would come back on
  the default channel instead of its thread.
- **Attaching the command only while an agent thread holds the pane.** No
  sidebar change, but panes that never opened an agent thread would come
  back as shells.
- **`slk` as the first word.** On this machine `slk` is a shell function
  in `~/.zshrc.local`, not a program on `PATH`, and it always runs the
  main checkout's user role.
- **OrbStack's start at login, with no wait in the launcher.** herdr's
  launch agent starts with the login too, and it typed the commands 7
  seconds after its server started, sooner than docker is ready.

## Agent thread status: layer rules, then a model judge

slk reports each agent thread to herdr as working, idle (shown as done) or
blocked (needs attention). Blocked means the user must decide or do
something. The layer in `internal/ui` (`agentworking.go`,
`agentworking_llm.go`) decides from the thread's newest message, in this
order:

1. **The agent's live turn** (`ai_assistant_status`) reads working.
2. **👀 from the agent** on the newest message reads working, with no
   judge, whatever else the agent reacted with (Justin, 2026-09-30).
3. **A message the user typed, with no reaction from the agent**, reads
   working with no judge: the agent owes a reply.
4. **Everything else goes to the judge**, and its verdict decides: the
   agent's replies, posts from the user's Claude Code, and a user's
   message the agent reacted to. Until the verdict lands, a new message
   reads working, so the idle verdict is the one done herdr shows, and an
   edit or a reload holds what the thread read before. A todo post (a
   pending mark that starts an item, or the `_todos as of_` stamp) that
   arrives reads working while its verdict is in flight, and after the
   call failed; on open or reload it holds what the thread read before
   while the verdict is in flight, like any other message. Any verdict
   that lands decides it (Justin, 2026-11-10). A failed call (a
   timeout, an API error the SDK's own retries did not clear, or a reply
   the parser cannot read) is asked once more for the same message, which
   holds what the request held while the second call is in flight; only
   a second failure counts as the call failing.
5. **No judge, or a call that failed twice**, reads idle, which herdr
   shows as done. With no judge installed, a post from the user's Claude
   Code reads as a message the user typed (rule 3): working until the
   agent reacts to it.

Who counts as the agent's side: the thread's bot, any user the cache
marks as a bot (in a thread rooted by the agent's `bot_message`, any bot
user's reactions count, since slk keeps no map from a `bot_id` to its
bot user), and the user's Claude Code. A post from the user's Claude Code
is a message from a human account whose raw text ends with the footer
Slack's Claude connector adds, `*Sent using* <@U…>` (optionally `, with
interactive elements`). It is an agent session relaying into the thread,
so it is judged on arrival like the agent's reply, reacted to or not, and
the judge reads it under its own label. The footer, not the "From
Justin's local Claude Code" prefix, is the mark: 31 of the 505 posts
under Justin's account that ended with it from 11/01 to 11/10 lacked the
prefix. It holds for any
human account, so another person's Claude Code, and a post sent using
ChatGPT, count too.

The judge (`tablabel.Client.Judge`) makes up to three calls:

- **First call: the newest message alone**, plus one line about the
  user's Claude Code: that it wrote the newest message, or that it has
  posted in this thread, with its most recent post (600 bytes), or that
  it has not, so a step handed to it waits for the user to start it
  (Justin, 2026-10-09). Once it has posted, a step handed to it is one a
  running session holds, unless that post says it stopped following the
  thread. A result it posts reads working until the thread's agent
  answers it (8012876c), unless it says it cannot go on until the user
  does something (a sign-in, their machine, a decision): that reads
  blocked, by a sentence in the line, which only its own posts get. A user's message gets its own y/n question
  instead (does it give the agent work?), which never answers blocked.
- **Open-ask call**, only after a done: the 5 earlier messages, each
  marked `agent:`, `user:` or `user's Claude Code:`, and whether an ask
  an agent put to the user is still open (blocked). Its reply quotes the
  ask, and the quote must be in an earlier message from an agent or the
  user's Claude Code.
- **Earlier-step call**, after no open ask: whether an earlier message
  leaves a piece of work with an agent that the newest message does not
  cover (working, else idle).

Two evals, both worth running after any change here:

- **The judge eval** calls the real model on
  `internal/tablabel/testdata/agent_status_eval.json` and prints a table
  with the call that decided each row: `tools/agent-status-eval.sh`
  (this checkout) or `tools/agent-status-eval.sh <ref>` (the judge at
  `<ref>`, with this checkout's runner and dataset), with
  `SLK_AGENT_STATUS_EVAL_RUNS`, `_EFFORT` and `_MODEL`. It costs API
  calls; use 5 runs or more at low and at medium.
- **The replay eval** feeds the thread sequences of
  `internal/ui/testdata/agent_status_replay.json` through the layer with
  a judge that answers the dataset's verdict, so every miss is the
  layer's: `tools/go.sh test ./internal/ui/ -run TestAgentStatusReplay
  -v`. No API, and it runs with the unit tests.

Rejected:

- **One prompt that reads the newest and the earlier messages together.**
  Every wording that turned a finished message after an unfinished one
  to working also moved rows the newest message decides alone, in both
  directions. Narrow y/n questions after a done hold.
- **Reading a new message idle until its verdict lands** (37d8e837):
  herdr showed each such edge as done 1 to 2 seconds before the verdict.
- **Todo posts that read working without the judge** (b8ff8cdc), then
  **todo posts only a blocked verdict could move**: finished reports with
  a ✓ checklist read working until the next post. Done marks alone no
  longer make a todo post (4bb540cf).
- **Telling a running Claude Code session by the newest message's
  wording** (fe3eb381, "the last step is your local Claude Code's
  check"): the message alone cannot say whether that session is in the
  thread, so a made-up "your local Claude Code's run of the steps file
  below" read working with no session there. The line about the user's
  Claude Code replaced it.
- **Only whether the user's Claude Code has posted, without its post**:
  a steps file handed to it after its "I've stopped following this
  thread" read working 5 of 5 at both efforts. The bare line "has not
  posted in this thread" read a steps file handed to it as working 5 of
  5 at medium, so the line says what follows from it.
- **Saying in the system prompt that a stuck post of the user's Claude
  Code is blocked**: nine wordings (beside the result rule, inside it,
  in the blocked definition, beside the steps-file rule) each cost
  another row: an agent's steps file handed to that session read working
  (up to 10 of 10 at medium), the steps file after its result read
  blocked, or a result it posted read idle. The sentence went into the
  line that only its own posts get.
- **Describing the `user's Claude Code:` label in the open-ask prompt**:
  the call then missed an agent's open merge ask 2 to 3 of 5, and the
  label alone already makes it count that session's ask.
- **Merging the prompt's clauses that say a word needed later is
  working** (6b35c0b1): it cost rows at low. **Counting an earlier "merge
  word is yours" as an open ask**: every wording that did also counted
  #2744's question that states its own default (open 9 of 10 at low).

## An edit keeps a mid-word style

The Slack app can style part of a word ("un**believ**able"), but
upstream's converter, like Slack's own mrkdwn, opens a style only at
the start of the text or after a character that is not part of a word,
and closes one only before such a character. So editing a message that
holds one (`E`) and saving it unchanged sent the markers back as text:
`un*believ*able`.

The edit box's seed (`messages.EditBoxSource`, through
`blockkit.MarkStyleEdges`) writes an invisible character, `StyleEdge`,
between a style marker and a word character it touches:
"un<edge>*believ*<edge>able". The lexer reads `StyleEdge` as
punctuation, so the marker beside it opens or closes, and `Convert`
drops every `StyleEdge` from the block it built, so none reaches Slack.
Only the edit box gets them; drawing, copying and new messages do not.
The draft's `$EDITOR` round trip strips them on the way out and puts
back each one whose neighbours came back side by side
(`RestoreStyleEdges`).

The character is U+FEFF (zero width no-break space). Before the merge
the fork kept bold, strike and code mid-word across an edit, through its
CommonMark seed (`un**believ**able`), and lost italic (goldmark's `_`
needs a word boundary), measured on the pre-merge tree; so this restores
three styles and adds the fourth.

Rejected:

- **U+200B (zero width space).** People type it on purpose, inside a
  name or a link, to keep it from pinging or unfurling, so the
  converter must leave it alone, as upstream does. Dropping it only next
  to a marker was tried: a U+200B left behind after the user deleted a
  marker then reached Slack, and a typed `x <U+200B>*b*` turned bold.
- **U+2063 (invisible separator) and U+2060 (word joiner).**
  go-runewidth v0.0.24 counts each as one cell, and the bubbles v2.1.0
  textarea uses it for the cursor line and for wrapping, so the up arrow
  lands one cell left for each edge on the line: measured at column 12
  instead of 14 (`internal/ui/compose/style_edge_cursor_fork_test.go`).
  U+FEFF and U+200B are zero width on every path.
- **Accepting the loss**, as upstream does: an edit would silently
  rewrite what the author wrote.

Limits: typing between an edge and its marker, or deleting one marker of
a pair, sends the markers as typed; a style typed mid-word by hand
follows Slack's rule; a terminal selection of the edit box copies the
edges. Not yet checked live: that no terminal draws U+FEFF in the edit
box as a visible glyph.

## Typed text converts in time linear in its length

`mrkdwn.Convert` turns what the user typed into the rich_text block
Slack receives. It runs inside `App.Update` on every send (the
placeholder, `convertForPlaceholder`) and in the compose preview, so
its time is time the terminal neither draws nor reads a key. Upstream's
parser backtracks: a style marker that never closes is given up and its
text parsed again, and each style opened inside it is parsed again for
every way the markers before it could open. "~_*" sixteen times (48
characters) took over three minutes and froze slk for as long. Its
scans for user names, hosts, link text and `<...>` tokens started at
every word and ran to the end of the run, and its merges copied a
line's text, or every line before, once per element: quadratic in a
long run or in many lines.

The fix keeps upstream's grammar and adds a memo for one parse
(`parseMemo`, `parser_fork.go`): each token is lexed once; a styled run
is parsed once per position, marker and preceding token kind, and
hands back its elements for any style around it (styles only add);
a run inside a run is kept as a reference and expanded once by the
outermost run, since nesting is as deep as the text is long; each
memoized repetition is walked once, and one that reaches a position
already walked takes its end; a host with no dot or no TLD fails before
the path is parsed. `Convert` merges elements with linear rewrites of
upstream's merges (`util_fork.go`); blockkit's drawing paths still call
upstream's `Merge`. Nothing a parse returns changes:

- `TestMemoChangesNoConversion` converts every string literal in the
  tests of the packages that convert text, every text of up to five
  characters over the style markers, every text of up to four over the
  characters of URLs and mentions, and 3,000 random texts, with the
  memo and without: 77,179 texts, all equal.
- `TestLinearMergesMatchUpstream` compares the linear merges with
  upstream's on 100,000 random element runs.
- Measured once against a copy of `main`'s package, not kept:
  891,547 texts (the test literals; every text of up to six characters
  over the style markers, `>`, a space, a newline and a letter; every
  text of up to five over 14 URL and mention characters; 7,000 random
  texts of up to 40 pieces), all equal.

Measured (`TestConvertTakesTimeLinearInTheText`, `tools/go.sh` on a
Mac): "~_*" x16 from over three minutes to 0.3 ms; the 46-character
mixed openers from 1.1 s to under 2 ms; 40 KB of "~_*", "~a_",
"a *b _c ~d " or "a." from not finishing in 10 s to 170-430 ms; 40 KB
of "*a* b\n" from 4.3 s to under 300 ms; 40 KB of prose from 550 ms
to under 90 ms. Slack truncates a message's text at 40,000 characters.

Rejected:

- **A hand-written parser in place of upstream's.** It could convert
  40 KB in milliseconds, as the thread page's renderer does
  (`internal/gui/mrkdwn.go`), where with the memo upstream's parser
  combinators still build parsers on each call: about 2 µs a character
  for prose and 11 for the worst text measured. But it would have to
  reproduce every rule of upstream's grammar, quirks included, and
  upstream's fixes to that grammar would stop reaching slk.
- **Running the conversion off the update loop, or under a deadline.**
  The send would still wait minutes, or go out converted differently
  from what the user typed.

Limits: a parse without a memo (`TypesAsBareUrl`) takes upstream's own
steps, which is fine for one URL. The memo holds about 100 bytes a
character, and its maps, for the length of one conversion.

## Drawn text and sent text

A rich_text block becomes mrkdwn on two paths, and they use two
functions:

- **Drawing** goes through `blockkit.RichTextToDrawnMrkdwn`
  (`richtext_draw_fork.go`). It writes what the fork's renderer needs:
  a zero-width space where a style starts or ends inside a word, so the
  emphasis scanner can pair "*un*" in "unbelievable"; a guard before a
  marker inside a styled run; Slack's nested list heads (•, ◦, ▪ and
  1., a., i.); lists inside quotes; neighbouring sections on their own
  rows.
- **Sending** goes through upstream's `blockkit.RichTextToMrkdwn`,
  unchanged. Upstream now sends its output as the message's fallback
  `text` (`postMessage`, `sendWithChips`), which Slack shows in
  notifications, search and clients that ignore blocks. The sent
  placeholder (`selfsent_blocks_fork.go`) uses it too, so it matches
  what went out.

Why: before the merge the fork changed `RichTextToMrkdwn` itself for
drawing, and slk sent the text `mrkdwn.Convert` returned. Once upstream sent
that function's output, the zero-width spaces and the ◦ / ▪ heads would
have reached other people's notifications and search.
`TestRichTextToMrkdwn_SentTextHasNoDrawingMarks` pins the send side.

Rejected:

- **Keeping the drawing in `RichTextToMrkdwn` and stripping the marks
  before sending.** Every send path (`client.go`, `link_chips.go`,
  drafts) would need the strip, in upstream files, and one missed path
  leaks the marks.
- **A separate send function.** It would replace upstream's call in each
  send path, the same hooks for no gain; the draw callers were fewer and
  mostly in fork files already.

## Key collisions kept on the fork's side

Upstream bound keys the fork already used. Each collision keeps the
fork's key, upstream's code stays in place, and no new key was made up
for it:

- **`z`** folds the selected message's cards and plan (fork). Upstream's
  `z`, "next channel with mentions", has no key: `NextMention` is an
  empty binding and its arm in `handleNormalMode` sits below the fold's.
  Upstream's `Z` (previous channel with mentions) works. The fold takes
  `z` only with a message pane focused, so the sidebar could give it to
  the jump; not built.
- **`p`** opens the conversation's pins (fork; `B` bookmarks). Upstream's
  `p`, "go to the open thread's message in its channel", has no key
  (`JumpToParent` is empty, `jumpToThreadParent` stays); its `''`
  back-jump works.
- **`t`** zooms the thread (fork). Upstream's `t` switched an app DM
  between Home and Messages and went with upstream's App Home; the
  fork's App Home uses `m`. Upstream's `f` full screen stays beside `t`.
- **`ctrl+x`** opens $EDITOR (fork), in insert mode for the draft and
  now in normal mode for upstream's "show the selected message";
  upstream's Ctrl+E does nothing in normal mode.

Why: these keys are in daily use in the fork, and its docs and help
overlay already name them. Rejected for now: retiring `t` for upstream's
`f` (they differ: `t` keeps the sidebar and works at any width), and
moving the fork's keys to free upstream's, which changes keys people
already press.

## App Home: the fork's

Upstream and the fork each built an app DM's Home tab, and both define
`apphome.Model` in `internal/ui/apphome`, so one had to go. The merge
kept the fork's and deleted upstream's UI side (listed under "Upstream
files the fork deletes or leaves uncalled").

The fork's: `m` switches Home and Messages, `j` / `k` move between the
parts that can be pressed, `Enter` presses (after the button's confirm
box), static selects open their options, `o` / `O` press and open the
link the app's redraw adds, a form the app opens is filled and
submitted through the app-shortcut form (`views.submit`), a modal that
arrives after its run was given up on is closed with `views.close`, and
one nothing asked for gets a toast saying slk can't show it. Upstream's has what the
fork's lacks: `b` lists the Home's buttons and a click presses any of
them, a press shows progress dots and refetches the Home 1.5s later
(the fork waits for `view_updated` and says the app did not answer
after 10s), and an Enterprise Grid member workspace fetches its Home
through the org session, where the fork's uses the workspace's own
client.

Why the fork's: it fills and submits forms, as Slack does, and keeping
it changes nothing for the fork's users. Alternatives not taken:
upstream's App Home as the base with the fork's extras ported onto it;
or upstream's files kept verbatim and the fork's package moved to a
fork-only name, both reachable. Either would also bring upstream's
read-only display of a modal no one asked for, its button clicks and
its Grid routing, which the fork's lacks today.

## The thread page: a thread as slk's own web page

`w` in normal mode shows the thread open in slk's thread panel as a web
page of slk's own, in a terminal-browser pane split beside slk, so the
thread reads in proportional type. The page is read-only and follows
slk: a reply, an edit, a delete or a reaction updates it, and opening
another thread in slk switches it. slk keeps running in its own pane.

How it looks (`internal/gui/assets/page.css`):

- One text column, 560px at most, with each message's clock time in a
  column of its own at its left and the author's name over the body: no
  avatars and no rules between messages. The header says "Thread in
  #channel" and the reply count. A divider names each day, the thread's
  first message's too, so a time is only ever a clock time. The clock
  follows `timestamp_format` as the terminal's margin does: a 24-hour
  format shows "14:07" with no AM or PM.
- A run of messages by one author shows the name and AM or PM once. The
  page groups by `core.Continues`, the rule the terminal's panes group
  by (the same author, the same day, under five minutes apart); as in
  the thread pane, the parent and the first reply never form a run.
- Avenir Next sets every word and Menlo the code, through the
  `--body-face`, `--label-face` and `--code-face` properties. The theme
  is dark and does not follow the system's. Bold is brighter and
  heavier than body text; a name is smaller and on a line of its own,
  so the two never read alike.
- Colours: blue against amber, never red against green, and every
  colour that means something sits beside a shape or a label. A mention
  is a filled blue chip, a link is underlined blue, and the reader's own
  reaction is amber with the word "you".
- Not drawn: a diff's added and removed lines and a code block's file
  path (Slack's code blocks carry neither, and the page guesses
  neither), a mention of the reader, and an attached file's kind (slk's
  attachments carry its size, not its type).

How it runs:

- **`internal/gui` holds the page and knows nothing of the terminal
  interface** (it imports no `internal/ui`, bubbletea or lipgloss).
  `Thread` is one thread's messages and the name and emoji lookups they
  need; `Store` renders a `Thread` to HTML and wakes its listeners when
  the HTML changed; `Server` serves it. A program with no terminal
  interface could feed the same `Store`.
- **One hook feeds it, and only for a reader.** `App.Update` calls
  `followThreadPage` after every message. Until the first `w`, and
  whenever no page holds the event stream open (`Store.Reading`), it
  returns at once and renders nothing. With a page reading, it compares
  the thread panel's channel, thread and `ContentVersion()` (and the
  day, for "Today") with what it last fed, and calls `Store.Set` on a
  difference. `ContentVersion` (`thread/contentversion_fork.go`) moves
  on every path that has the terminal pane draw a message again
  (`dropCache`, `invalidateLayout`, `markStale`) and not on a cursor
  move or a scroll, which move only `Version()`. A focus change,
  turning reaction navigation on or off, a theme change and an arriving
  image move it too, so each renders the thread for a reader (3.9 ms at
  1,000 replies); `Set` wakes the page only when the HTML differs. A page that starts
  reading has the store signal the App's channel
  (`Store.NotifyReaders`); the first `w` starts a command that waits on
  it (`listenThreadPageReader`), so nothing runs before, and
  `reduceThreadPage` waits again. The Update the signal brings feeds
  the reader the thread as it is, even when it is the thread last fed,
  since a reload finds the store emptied. Until then the page is empty: the store
  starts empty, drops its page when the last reader leaves and keeps
  none that `Set` was rendering as it left, so a page that connects
  never shows a thread from before. `Set` renders
  before it returns and keeps only the HTML, so the panel's live maps
  are read on the UI goroutine and nothing is copied. Measured on a
  1000-reply thread: a cursor move with the page open cost 4.2 ms when
  every move rendered the thread, and costs about 1.3 µs now (3000
  replies: 11.7 ms, now 1.8 µs); `BenchmarkThreadPageCursorMove`
  keeps it.
- **The server starts on the first `w`**, on a free port of `127.0.0.1`,
  or of every interface when `SLK_THREAD_PAGE_HOST` names a container
  host (see the URL host below), with every path
  under a random 128-bit token, and stops when slk exits. The page
  fetches `thread` (the rendered fragment) on each event from `events`
  (server-sent events carrying the store's version). It swaps in only
  the messages that differ, so loaded images stay, keeps the reader's
  place, and stays at the newest message only when the reader was
  already there.
- **Images come through slk.** `img/<id>` serves an image the current
  page shows, by its image cache key, from the image fetcher, which
  holds the Slack token and `d` cookie: `Fetch`, then `Bytes`. `Fetch`
  comes first even for an image on disk, because it is where
  `image_loading` refuses a gated image (a disk hit makes no request),
  so the page follows the policy as the panes do. The fetch runs on a
  context the page's request cannot cancel: the fetcher shares one fetch
  of a key among its callers, and a page dropping its `<img>` must not
  fail a pane's fetch of the same thumbnail. The page never holds a
  Slack file URL or a credential. An id that is not on the page gets a
  404, so the path fetches nothing else.
- **Message text stays text.** Every message string is HTML-escaped,
  links are made only for `linkscheme`'s schemes, a
  Content-Security-Policy allows only the page's own script, style,
  images and requests, and `no-referrer` keeps the token out of linked
  sites' logs. Rendering costs time in proportion to the text: the quote,
  emphasis and `<...>` passes never scan a line again for each marker,
  so a bot's message cannot stall slk, which renders on its UI
  goroutine (`TestMrkdwnWorstCasesRenderFast`).
- **A panic in rendering stays on the page.** `Store.Set` is the one
  call from the terminal interface into the page's rendering, and it
  runs on the UI goroutine, so it recovers: the page says it could not
  draw the thread and slk goes on. It is the only `recover` in the
  package; the server's handlers run under `net/http`'s own.
- **The pane** opens through alt+o's split (`OpenPane`), running
  `[herdr] browser_command` (default `terminal-browser open`, in
  terminal-browser's default presenter) on the page URL. slk remembers
  the pane: a second `w` finds it (`pane.get`, or `pane.focus`) instead
  of opening another. `w` and a clean quit let go of the pane by one
  rule (`slkOwns`), from what `pane.process_info` says it runs in front
  of its shell: slk closes it only when it still runs the browser on
  the page or is a bare shell (the browser was quit); any other pane is
  the user's, and slk leaves it and forgets it. The quit waits on herdr
  for a second at most (`threadPageCloseWait`) and past it leaves the
  pane open, so a herdr that does not answer cannot hold the quit for
  the 5 s of each call's timeout. `w` reveals a pane still
  on the page, and otherwise opens the page in a new one. **The pane takes focus only when slk's tab is viewed**
  (`PaneViewed`): a focused `pane.split` in a hidden tab made that tab
  herdr's focused one when measured, so a `w` an agent sends to a
  hidden slk would pull the user's view away.
- **The URL host.** In docker the browser runs on the Mac and no port is
  published. `tools/run-docker.sh` passes
  `SLK_THREAD_PAGE_HOST=<backend>.orb.local`, OrbStack's name for the
  container; without it the URL uses `127.0.0.1`. Measured: a listener
  in the agent backend answered curl from the Mac at
  `slk-agent-backend.orb.local:<port>` and at the container's bridge IP,
  and held an event stream open for 65 seconds.

Why:

- **Every herdr integration stays where it is.** The tab title, the
  agent row and the resume command start from the thread panel
  (`setThreadPanel`), and slk still owns the thread panel.
- **slk knows which thread the page shows**, because the page shows the
  thread panel.

Rejected:

- **A native app**: Santa SIGKILLs locally built binaries.
- **Herdr.app**: Santa blocks it, and it has no web pane.
- **Slack's web client in terminal-browser**: it works, but slk cannot
  see which thread it shows, so the tab title and agent row would drift
  from it.
- **A separate GUI program**: a second websocket per workspace, and the
  integrations would have to move out of the thread panel they start
  from.
- **terminal-browser's patched presenter mode**: it lags and glitches
  under herdr 0.9.5.
- **A full-window browser pane**: it passes herdr's 30 MiB image cap and
  the middle of the pane goes dark. The split keeps the pane at about
  half the window.

Limits:

- **Read-only.** No replies, button presses or reactions from the page;
  buttons draw as labels.
- **A shell with a suspended or background job looks bare.**
  `pane.process_info` lists only the foreground process group, and
  measured in herdr a shell holding a `^Z`-suspended `sleep` and a
  `sleep &` reported only the shell, the same as an idle one. If the
  user does that in the page's pane after quitting the browser, `w` or
  a quit closes the pane and its jobs.
- **After a herdr restart** the browser pane comes back as a bare shell;
  slk does not reopen it, or follow it when it moves. A crash leaves it
  open.
- **The page lives as long as its slk.** A new slk has a new port and
  token, so its `w` opens a new pane.
- **OrbStack or a native slk only.** Other docker hosts give the Mac no
  name for the container.
- Legacy attachment bars are one neutral colour.
- **Quotes differ from the terminal's.** The page draws them as Slack
  does: one level, with the rest of the line as text (`>> nested`
  quotes `> nested`, and `> > nested` quotes `> nested` too), `>quoted`
  with no space as a quote, and `>>>` quoting the rest of the message.
  The terminal quotes only `> ` with a space, nests `> > nested`, and
  draws `>quoted`, `>> nested` and `>>>` as text.
- **Day dividers are worded as Slack words them**: "Today",
  "Yesterday", then "Thursday, November 19th", with the year only for
  another year. The terminal writes its own form: a weekday alone
  within the week, then "Thursday, November 19, 2026".
- **A `context_actions` block draws nothing on the page**, where the
  terminal draws `[unsupported block: context_actions]`: it holds only
  feedback controls, which the read-only page has no use for. Every
  other block the page cannot draw keeps its "open in Slack" line.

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
