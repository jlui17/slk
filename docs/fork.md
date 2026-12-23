# Keeping this fork mergeable

This repo is a fork of [gammons/slk](https://github.com/gammons/slk) that
tracks `upstream/main`. The fork adds herdr integration, thread-unread
handling, link opening/downloading, reconnect UX, and concurrency hardening.
Most of this doc exists to keep `git merge upstream/main` cheap. The
design sections ("Many slks, one cache" through "One slk per pane,
measured and kept") record how the fork works: what each design does,
why, and the alternatives that were measured and rejected.

## Layout rule: fork code lives in fork-only files

Go allows any number of files per package, and a file only the fork has
cannot conflict with an upstream merge, so fork code lives in files of its
own:

- **Fork additions to an upstream file's domain** go in a sibling file named
  `<base>_fork.go` / `<base>_fork_test.go` (e.g. fork tests for
  `reducer_links.go` live in `reducer_links_fork_test.go`). The suffix can't
  collide with anything upstream would add.
- **Whole fork features** get descriptively named files as usual
  (`herdr_wiring.go`, `preview_source.go`, `internal/sharedmap/`).
- **Upstream files** carry only what genuinely can't move. Prefer a one-line
  hook into a fork-file helper over an inline block (see `migrate()` calling
  `migrateFork()` in `internal/cache/db.go`).
- Never relocate or rename upstream code for fork convenience; call the
  upstream name from the fork file instead.

### The boundary file

`tools/fork-boundary.tsv` lists every file of upstream's that the fork
changes and what the fork does there. `tools/fork-boundary.py` writes it
from the tree and fails when the two differ; its header defines the rows,
and each failure says what to do. It runs in `tools/go-check.sh`, so in
the landing gate. CI does not run it: `ci.yml` is upstream's file, and
its jobs clone one commit, without upstream's history.

Why: the hand-kept list below missed files the fork changes, nothing
failed when a fork declaration went into an upstream file, and a merge
could drop a hook with every test green. The file records the upstream
commit it was written against, so a clone that has not fetched
`upstream/main` still checks, and says that it used the recorded commit.

Limits:

- The `decl` rows are the fork declarations that sat in upstream files
  when the file was first written, and the rows of that first write have
  no `why`. Nothing adds a `decl` row but `--write --accept-new-decls`,
  which is for a declaration an upstream merge left in a file upstream
  moved or renamed.
- Go is read by its tokens, not type-checked, so a hook is known by the
  fork symbol it names. A `.name` upstream also declares is not counted:
  that hook is listed as `inplace`, and when upstream adds a method with
  a fork method's name, its hook rows turn into `inplace` rows at the
  next merge.

Rejected:

- **A Go test in the suite, or `go/types` to resolve names.** On Santa
  hosts go runs in a container that mounts the checkout without a
  worktree's git directory, so nothing there can read upstream's tree.
- **Growing `tools/fork-footprint.sh`.** It is nine lines around `git diff
  --stat` and stays as the view of each file's diff size.
- **Diff sizes or line numbers in the rows.** Every edit to a listed file
  would change the file. A row is keyed by the declaration it is in, so
  an edit inside a function the fork already changes moves nothing.
- **JSON.** One row a line sorts, diffs and merges, and a person reads
  this file's diff after every upstream merge.

## Merging upstream

1. `git fetch upstream`
2. `git merge upstream/main` — a true merge commit, never squashed or rebased
   (fork feature branches are the opposite: squash-merged, per CLAUDE.md).
3. Resolve conflicts. They should only appear in the files
   `tools/fork-boundary.tsv` lists; a conflict anywhere else means fork
   code leaked into an upstream file — fix the layout, not just the
   conflict. Git can also
   auto-merge an upstream line right beside a conflict and drop a fork
   hook with no marker and every test green, as happened to `OldestTS`'s
   `oldestNonEphemeralTS` in the 2026-11-30 merge. Run
   `tools/fork-boundary.py` on the merged tree: it names every listed
   hook, member and arm that is gone. Put back what the merge dropped,
   give a hook that has no test in
   the package that owns it one before the merge lands, then run
   `tools/fork-boundary.py --write` and commit the file with the merge.
   Then have someone who did not resolve the merge review the merged
   tree against that file's diff and against upstream's new features: in the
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

## Proving a change: `tools/prove.py`

Run `tools/prove.py` from a branch's worktree before asking for its
landing; its header has the flags and what counts as the change's tests.
Each test the change adds or edits must fail on main's files and pass on
the branch's, and only the checks the change calls for run. The table it
prints goes in the landing report. Why: a test written after the code can
pass without it, and nothing showed which tests did. The landing gate does
not run it. A one-file Go change took 9 s, and a one-file page change 20 s
plus two runs of the check of the file's name (`edit.js`: `edit`), on
main's page files and on the branch's. No file says which checks a page
file calls for, so a file no check is named for, `page.js` among them, is
refused until `--check` names the checks that cover it or `--area` an area
to run. For a page check, main's files are main's page files: the branch's
check runs on them through `PAGE_TEST_ASSETS`, one check after another,
each once. Rejected: a page file's whole area by default, which takes from
4 minutes to 2 hours on one machine, so the tool would not be run; and the
lanes for the run on main's page files, where a failing check runs a
second time alone once a slot is quiet, a wait that passed two minutes for
one check on a busy machine.

## Landing a branch: `tools/land.sh`

A feature branch lands on main with one command. It moves main, and with
`--push` the remote, under the owner's name, and it cannot know whether
the owner gave the merge word: whoever runs it must. Nothing runs it by
itself, no hook and no other tool.

```sh
tools/land.sh -F msg.txt my-branch
tools/land.sh -F a.txt branch-a -F b.txt branch-b   # several, in this order
tools/land.sh --dry-run my-branch                   # changes nothing
```

Each branch takes the message file given before it and becomes one commit
on main with that message, the trailer as the file has it. The gate takes
17 to 20 minutes on a quiet machine and took 32 on a loaded one, so run a
landing where no shorter time limit stops it.

The steps, in order, are the header of `tools/land.sh` and the comment at
each of them. `tools/land-test.sh` holds each refusal and exit status, and
`tools/land-fault-test.sh` stops a landing at each of its git calls and
runs it again. The landed mark, `git config branch.<name>.landed
<commit>`, is there for reaping to read.

In a landing's gate, and nowhere else, a page check that failed under
`tools/page-test.sh NAME…` and a suite that failed under
`tools/tools-test.sh` run a second time, once the others have finished,
and pass if that run does; one that fails both runs fails the gate, with
both runs' FAIL lines in its log. A page check's second run asks for a
quiet slot (Timing rows, below), as a landing's: it is first in the line
of waiters, and no waiter takes a slot until it has its own. Each check
or suite that passed only on its second run is named in the landing's
last lines and is one line of `slk-land/second-runs.tsv` in the git dir
(the date, the branches landed, the check, the rows that failed first),
written whether the gate then passed or not: the list of timing rows to
fix. The lanes (`--per-commit`) have their own second run, in every run,
and their own list (Timing rows, below).

Why: landings were made by hand in the checkout on main, in three shapes,
and nothing ran the checks on the merged tree. A half-applied merge there
was what the app built from at its next start, and main held trees nobody
had checked.

Limits:

- `--gate CMD` runs CMD in place of the gate, so `--gate true` lands with
  no checks. It is there for the test. The landing starts with a WARNING
  line that names the command, and a pass under it never counts for the
  repo's gate. Whoever gives the merge word should know the flag exists.
- A landing killed outright (`kill -9`) leaves its lock, its worktree, its
  temp folder (`slk-land.*` in the temp folder) and, if the gate was
  running, the gate itself and its log. The next landing takes the lock
  over and removes the worktree; the rest stays. Killed between the move
  of main and the mark, it leaves the branch on main and not marked
  landed, and no later run marks it.
- The logs of failed gates pile up in `slk-land/` in the git dir. Nothing
  removes them.
- A landing lands the branch's tip and says nothing about work in the
  branch's worktree that is not committed. That work stays where it is.
- A second landing cut from a branch that already landed (the same branch
  gone further, or a branch on top of it) conflicts in a file the first
  added and the second edits: main holds the first as one squashed commit,
  so git sees the file added on both sides. The rebase on main that the
  conflict message asks for settles it when the first landed one commit.
  When it landed several, say where the first was cut: `git rebase --onto
  main <the branch's tip at its first landing> <branch>`. The landing
  records the commit it made on main and not that tip, so it cannot name
  it.
- Nothing ever drops a record in `slk-checks/`: not a new Go image, Chrome
  or node, and not time.
- The lock tells a holder that is gone by its pid, on this machine. A pid
  that now belongs to another process is waited on, and the wait names it.

Rejected:

- Moving the ref and leaving a changed checkout on main alone: its HEAD
  moves under its files, `git status` there shows the landing as staged
  changes that undo it, and one plain `git commit` takes the landing back
  out.
- Refusing every branch that holds a merge commit, to catch an upstream
  merge: 45 of 115 local branches held one. Only commits of
  `upstream/main` that main lacks are refused.
- A merge queue service or a local CI server: a lock and a script do it,
  with nothing more running beside the app.
- Resolving conflicts in the landing: the author knows the change.
- `flock` for the lock: macOS has none. The folder is enough because main
  is guarded by the compare-and-swap that moves it, not by the lock; the lock
  only keeps a second landing from checking against a main about to move.
- `git merge --ff-only` in the checkout on main to move the ref and the
  files together: the ref has to move the same way when no checkout is on
  main, and a refusal has to tell a main that moved from a file in the
  way.
- Removing the landed branch and its worktree: they may hold work that is
  not committed, so reaping stays a step of its own.

The gate's first command is `tools/tools-test.sh --changed
refs/heads/main`: the tests of the scripts under `tools/`, only the suites
of a tool the landing changes. No gate ran them before, so what a script
refuses held only while someone remembered to run its test. Measured on
this Mac at a load average of 20 to 60, where each process start is slow:
all eleven suites take about 6 min 45 s (claude-host 103 s, land-faults
83 s, land 69 s, the runner's own 47 s, backend-role 25 s, fork-boundary
23 s, gui-refresh 19 s, host-bridge 14 s, gui-status 12 s, backend 5 s,
backend-ensure 4 s), and a landing that changes no file a suite tests
pays under a second. A suite's files may lie outside `tools/`
(gui-status reads the constants of
`internal/cache/acrossbinaries_fork_test.go`), so the changed paths are
the whole tree's: taken under `tools/` alone, a change to that test
ran no suite. In a Linux container the eight of them measured
there take 2 min, land-faults 4 s of it. Rejected: every suite at every
landing, which adds those minutes to a gate of 17 to 20 for scripts most
landings do not touch.

## Where the fork intentionally diverges in place

These upstream files carry real in-place behavior changes; expect conflicts
there and resolve them knowing what the fork wants. The list of every
upstream file the fork changes is `tools/fork-boundary.tsv`, not this
section:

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
  message once per slk.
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
  requires `syncedAfterWatermark`, and cached rows: a channel stamped
  fresh with none asks Slack unless this slk's own fetch said it is
  empty (`fetchedEmptyLately`; Many slks, one cache); every load into the
  channel pane (fetch,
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
  starts where its parent item's text starts; where each ordered list
  starts is `blocks.ListOffsets`, `internal/core/blocks`, which the
  page's lists start from too, so the two cannot count differently), one
  marker pair around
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
- `internal/ui/compose/model.go`, `internal/slack/mrkdwn/parser.go`,
  `internal/ui/messages/blockkit/richtext_mrkdwn_user.go` —
  a name inside a word, in code, in a link or right after a link is
  sent as text, and a fence opened after text is a block:
  `TranslateMentionsForSend` hides the `@` and `#` of those places
  before upstream's loop and puts them back in what it returns
  (`hideTextMentions`), and the loop's test of a name it found asks
  `endsName` where the name ends and also `nameIsText`;
  `MentionsForEdit` leaves a token in any of those places in wire form
  (`textMentions.ifMention`); `sectionElement`'s choice is wrapped in
  `untilFence` and `notingLinks`, `fenced` notes where a block's
  text is (`notingCode`), a list item's text is parsed by
  `itemSection`, and `block` parses each element through
  `restOfFenceLine` (with three members of `mdState`, `lateFence`,
  `afterLateBlock` and `lateQuote`); `textToMarkdown` writes code through
  `codeSpanOfSomething`, since the parser no longer drops an empty pair
  of ticks. A rule upstream adds for where a mention
  starts belongs beside `nameIsText`, and an element of a section that
  upstream parses outside `sectionElement` is not stopped at a fence.
  See "Markers and names sent as text".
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
- `internal/bubbles/linkpicker/model.go` — `Item` gains `Display`, `Side`,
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
- `internal/ui/messages/model.go`, `internal/ui/thread/model.go` — a row
  whose author is still shown by id takes the name the pane's store
  holds as it enters the pane (`WithKnownNames`,
  `messages/knownnames_fork.go`; hooked in `SetMessages`,
  `AppendMessage`, `SetThread` and `AddReply`, and in the fork's
  `prependOlder`). A fetch gives a row the id as its name while the
  author is unknown and asks the resolver for the name; the answer and
  the rows reach the App on their own, and `PatchUserName` names only
  the rows a pane holds, so rows that came after the answer kept the id
  until the conversation was loaded again. The answer comes first
  whenever the fetch is still writing the cache as it lands: in 20 of 20
  fetches with another connection writing for 150 ms, and in none of 20
  on a quiet cache. Rejected: resolving at draw only (marks, prompts,
  the suppress rules, the page and the thread's breadcrumb read the
  row's name too), and naming the rows in the fetch as it returns them
  (the answer can still land between that and the rows' arrival). Held
  by `TestNameArrivedBeforeItsRows`, and with slk's own fetch and
  resolver by `TestUserResolved_BeforeTheRowsThatAskedForIt`.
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
- `internal/cache/custom_emoji.go`, `edge_sync.go` — `DeleteCustomEmoji`
  with no names and `ApplyMembership` with an answer that changes no row
  (`writesNone`, `edge_sync_fork.go`) return before they begin a
  transaction (Many slks, one cache).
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
- `internal/config/config.go` — four fork struct fields (`Herdr`,
  `ClaudeCode`, `Restore`, `MessageWidth`), and `MessageWidth` defaults to 120 in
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
  release (`TestClickOnChannelMentionOpensTheChannel` is the fork's test
  of a click on a channel mention);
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
  pill in `buildStyles`), and the presence dot and the new-messages line
  draw in the colour rule's fallbacks (primary, warning; "Theme roles").
  Re-bless with `tools/go.sh test ./internal/ui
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
  `channelfinder/model.go` (online in `Online`; the status bar's
  Disconnected in `Warning`), `presencemenu/model.go` (the current row in
  `Primary`), `bootstrap.go` (a ready workspace's ✓ in `Online`, a failed
  one's ✗ in `Warning`), each one line for the colour rule, `view_sidebar.go`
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
  (`threadpage_fork.go`, "The thread page" below): `Update` stamps
  slk's clock before the reducers run (`threadPage.updateAt`, a terminal
  key's time), calls `followThreadPage` after every message and, while a
  page reads, holds
  the answers of a terminal key as the key's and runs a thread close an
  upload put off as its own update (`pageAnswers`,
  `threadpage_closelater_fork.go`), the reducer chain gains
  `reduceThreadPage`,
  `KeyMap` gains `ThreadPage` (`W`) and `ThreadPageInBrowser` (`w`),
  and normal mode's `W` arm calls `openThreadPage` and its `w` arm
  `openThreadPageInBrowser` (`threadpage_browser_fork.go`). `handleKey` hands every key to `paneSwitchKeyHook`
  ahead of the modes (alt+w, `threadpage_paneswitch_fork.go`).
  `notifyReadStateChanged` moves `threadPage.readStateGen`, the channel
  list's signal that read state changed (`threadpage_list_fork.go`).
- `internal/ui/reducer_io.go` — the two `CloseThread` calls the upload's
  answer makes for `threadCloseAfterUpload` go through
  `closeThreadAfterUpload` (`threadpage_closelater_fork.go`), which
  closes at once with no page and in an update of no one's while a page
  reads.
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
- `internal/ui/app.go`, `bootstrap.go`, `reducer_channels.go`,
  `compose/model.go`, `reactionpicker/model.go` (test seams and one
  cache) — the load spinner's 100 ms ticks and the first sixel clear's
  700 ms tick go through `paintTick` (`painttick_fork.go`, `tea.Tick` in
  production), the compose cursor's blink takes
  `compose.CursorBlinkSpeed` (`blink_fork.go`, 0 keeps bubbles' own),
  and the built-in emoji list is sorted once and cloned per caller
  (`emojientries_fork.go`, `reactionpicker/builtins_fork.go`) instead of
  three times per App. The package's `TestMain` (`main_fork_test.go`)
  makes the toast clear, the blink and the paint ticks fire at once:
  the test helpers run commands one at a time, so every tick was waited
  out, and the package's tests took 200 s; they take 20 s. The 15 s
  loading timeout and upstream's 200 ms open-thread debounce stay real.
  Parallel tests were tried and rejected: `messages.NewWrapStyles`
  writes package-level styles on every render.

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

## Several builds of slk on one cache

The app (`slk gui`) and the panes are separate slks on one `cache.db`,
built from different commits: the app keeps its binary until it is
restarted, a pane takes each new build. The cache has no schema
version. Every start runs every migration, upstream's (`migrate`) and
the fork's (`migrateFork`), so a migration, and a value written in a
new form, reach a file an older slk is still reading and writing.

`TestAcrossBinaries` (`internal/cache/acrossbinaries_fork_test.go`)
runs the older slk's own cache code beside this tree's. For each older
commit it takes that commit's Go sources from git, builds
`internal/cache/cachedriver` against them into a process of its own,
and drives it beside this tree's build on temp files. The driver finds
every exported method of that commit's `*cache.DB` by reflection and
calls it with seeded arguments picked by each parameter's type and
name, so the one driver builds against any commit, and a method a
later commit adds is called with no edit, a variadic one with its tail
as a list. A method the driver cannot make the arguments of fails the
test, so none is left out in silence. The test reads every row of the
file itself after each call.

What must hold is nine sentences in that file's header: Starts, Kept,
Whole, Runs, Leaves, Form, Version, No panic, Undo. In short: either build
starts on the other's file, and two at once; this tree's start takes
nothing away from an older build's file and leaves it with all a new
file has, and its next start on a file both have written changes
nothing; the older build's calls then answer as they do on a file of
its own; its writes leave the newer columns as they were; a call both
builds have leaves the same rows; a change that moves the pinned
threads' version for one moves it for the other; neither panics on the
other's rows; an Undo of this tree's puts back what its move changed
though the older build wrote between (fixed calls: a thread back in a
group whose row the older build deleted, after a place and after an
unpin). A failure
names the sentence, the commit, the call and
the row, says what to do, and prints the command that runs that one
commit again.

- **The older commits are derived, from main.** The newest 20 commits
  that changed the cache package's code (`acrossNewest`) on the
  first-parent line of the newest commit HEAD shares with main
  (`acrossFrom`), none from before the last merge of upstream that
  brought a migration older builds do not survive (`acrossSince`), and
  the upstream commit the fork last merged (the base row of
  `tools/fork-boundary.tsv`). The owner's slks are built from main, so
  main's commits are the older builds, and a commit that changes the
  cache is in the set once it lands. A branch's own commits are not:
  the set was HEAD's own line, which on a branch of 62 commits was the
  branch's own 20, and a migration that rewrote rows main's builds
  store passed the branch's run and failed five builds in the landing
  gate, whose tree is a squash on main. Main is `refs/heads/main`, or
  `refs/remotes/origin/main` where there is no local one. On main the
  line is HEAD's. A worktree reads the repository's refs, so there it
  is where the branch left main or last merged it. In the gate's
  worktree, squashed commits on main, it is main's tip. With no main
  at all (a clone of one branch) the test takes HEAD's line as before
  and its log starts `NO MAIN FOUND`; a passing `go test` prints no
  log without `-v`, so that run looks like any other. Builds main
  gained after the branch left it are checked once the branch merges
  main, as the gate does. `-acrossbinaries.commits` takes a branch's
  own commits by hash. A slk more than 20 changes of the cache old
  is not checked, and `tools/gui-status.sh` says when the app is one:
  it reads the set's three constants from the test's file.
- **Two seeds.** Each older build is walked at seeds 1 and 2
  (`acrossSeeds`). A walk reaches only the rows its calls leave: at
  seed 1 alone, builds whose walk left no session row without an end
  sentence passed a start that rewrote such rows, and failed at seed 2.
  A third seed took the test to 25 s (46 s on a busy machine).
- **What is known not to hold** is a list in the test (`acrossKnown`),
  each entry with the commit it holds before and why it is as meant.
  An entry no build of the set shows any more fails the test.
- **Where it runs.** In `go test ./internal/cache`, so in
  `tools/go-check.sh` and the landing gate: about 14 s for 21 builds
  side by side at two seeds, 7 s a seed (a commit's driver builds in
  0.2 to 0.8 s from Go's build cache, once). It needs git and the
  history, so it skips in a shallow clone, which CI's is.
- **Slks starting at once** race each other's migrations.
  `internal/cache/db_starts_fork_test.go` starts eight at once, forty
  times over, on a new file, on a file that lacks a column upstream
  adds, and on one with no search index. It found four faults, fixed
  in upstream's `db.go` by calls into the fork's file: upstream's
  `addColumnIfMissing` looked for a column and then added it, and
  failed when another slk added it between (`addColumn` takes
  "duplicate column name" as done); a second slk opening a new file
  while the first switched it to WAL was answered busy at once, with
  no wait (`openWhenFree`, whose error `New` returns, so a file that
  stays locked fails the start after one busy timeout); a slk that
  found the search index made
  meanwhile searched by LIKE until its next start
  (`migrateSearchOnce`); and the fork's migration ran before
  upstream's column adds while naming one of those columns, so a file
  from before `channels.has_unread` did not start.
- **Limits.** What an older slk does with a value it reads is not run:
  the cache hands the value over as stored. A method only this tree
  has, writing an old column in a new form, is compared with nothing.
  A time the cache took from the clock is compared as `<now>`, and so
  is any time up to an hour after the test's start (a visit's stamp
  runs ahead of the clock), so two builds that store different times
  inside that hour compare as equal. The hour is fixed when the test
  starts: with an end five seconds after each reading's own moment, a
  stamp further ahead read as its digits first and as `<now>` once the
  clock caught up, and a call that touched no visit was reported as
  changing `channel_visits.last_visited`, in some runs and not others.
  The calls are in turn, never at the same instant, and nothing
  measures how long a start takes or what it locks: a start that ran
  `VACUUM`, rewriting the whole file under a lock while a running slk's
  writes wait and fail, passes. A commit that changes only a package
  the cache imports is not in the set. The row of a thread group no
  pinned thread is in is not compared (`acrossUnlistedGroup`): no build
  lists it and each deletes it at a group write of its own choosing.
  Two statements read such a row: the id check of a thread's place,
  which the Undo sentence holds, and `makeRoom`, which takes a place
  whose room names such a group while the row is there and refuses it
  after; that difference still shows, as the placed thread's row. The
  driver makes a start again
  while the file is busy, for 30 s, so that a stalled machine fails
  nothing: the waits slk ships with are held by
  `internal/cache/db_starts_fork_test.go`, not by this check. The wait
  on a new file (`openWhenFree`) is for SQLite's plain busy answer; its extended busy
  codes (261, a recovery; 517, a snapshot) fail the start at once, as
  they did before.

Rejected:

- **Copies of an older commit's functions kept in the tree**, as
  `internal/cache/testdata/olderslk.py` makes for the four tables of
  pinned threads at `b1fd950b`: 1,044 lines for four tables of one
  commit, where the package is 5,067 lines a commit, and a hand
  chooses the commit.
- **Recorded schemas and statements, replayed.** The schema a start
  makes was recorded for all 61 commits of the history that changed
  the cache in 28 s (34 distinct). It needs no git at test time, but a
  list of statements is not the older code: it shows that a statement
  still runs, not what the older build then answers, and the record is
  one more file to regenerate with each change.
- **A set by age** (every commit of the last N days): the set would
  change with the calendar, and a run could fail with no change made.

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
  agent's sessions. A launch keeps to it (`backend_action`, pinned by
  `tools/backend-role-test.sh` and `tools/backend-ensure-test.sh`).
- **A run gets one SIGINT** (`TestStopExecSendsOneSIGINT`). Bubble Tea
  stops listening after the first, so a second kills slk mid-shutdown.
- **A pane's slk is stopped within two minutes of its pane closing**, as
  long as docker answers by then. Closing a herdr tab sends HUP, TERM,
  then KILL within half a second, faster than slk shuts down, and an
  exec'd process outlives its client. So the bridge leaves the pane's
  session and ignores those signals, then stops slk: each try gets 20s,
  a failed try repeats every 3s through a paused or hung docker, and at
  120s the bridge gives up and leaves the launch directory to a later
  launch's sweep.
- **No key slk uses is docker's** (`TestSlkBindsNoneOfDockersDetachKeys`;
  why is at `DETACH_KEYS` in `tools/host-bridge.py`).
- **A rebuild never writes the file a session runs.** `ensure_binary`
  builds `bin/<bin>.new` and renames it over the binary, so the panes of
  a role keep running while a launch rebuilds, and no launch runs a
  half-written binary (`go build -o` writes its output in place). Builds
  queue on a flock on `bin/<bin>.lock`, so panes launched together build
  once. Staleness is a fingerprint of the sources' contents
  (`bin/<bin>.src`), not mtimes, which miss a deleted or renamed file.

## slk gui: the page with no terminal

`slk gui` (`tools/run-docker.sh gui` in docker) runs slk with no
terminal, only to serve the thread page, T3Slack, at
`http://t3slack.localhost:<port>/` once the reader came in through
`http://t3slack.localhost:<port>/<token>/` (the way in, what `w` opens),
with the same port and token after every restart. Before it, the page was a second view of the slk where `w`
was pressed: one thread panel, one workspace, one mode, so the
terminal's `q` closed the page's thread, a picker in the terminal
refused the page's opens, and quitting that slk ended the page, its
address and its Claude Code sessions.

- **The same App, no terminal.** `run()` builds the App as for a pane;
  the program has no renderer and no input (`tea.WithoutRenderer`,
  `tea.WithInput(nil)`, a fixed 160x48 size), and `GUIStartMsg` starts
  the page as the program starts. Every page action keeps running slk's
  own path. `os.Stdin` is `/dev/null`, so the terminal probes find
  none; descriptor 0 stays the one slk started with (Many slks, one
  cache).
- **The address.** `[gui] port` (default 7740). In docker the launcher
  reads it from the host's config.toml for the user role and takes a
  free port for the agent role; the bridge binds `127.0.0.1` and `::1`
  at that port only, or stops the launch before slk starts when it is
  still taken after 10 s (at a restart the launch before lets go of the
  port only as it ends, and a launch that stopped at once came back 30 s
  later, when launchd next started it); slk listens on every interface of the container at the same
  port, as a pane's page does. Outside docker slk listens on
  `127.0.0.1:<port>` and `[::1]:<port>` and does not start when either
  is taken (a machine with no IPv6 loopback takes `127.0.0.1` alone:
  there is no `::1` for another process to take either). The token is `gui-token` in slk's data dir: 128
  random bits, mode 0600, made once; a file that is wider than 0600,
  not a plain file, or not one token is replaced. The Host and Origin
  checks, the CSP and `no-referrer` are the page's own, unchanged.
- **A port that only closed connections hold counts as free.** slk closes
  the browser's connections as it stops, so the bridge's side of each
  closes first, and the kernel keeps such a connection for 30 s after the
  bridge is gone (TIME_WAIT, twice `net.inet.tcp.msl`). A plain bind of
  the port is refused all that time, with nothing listening there. So a
  restart with the app open in a browser gave up after its 10 s and came
  back when launchd next started it: the port was down 31.31 s on a test
  job with one connection held open, where the same restart with nothing
  connected took 0.53 s. The bridge binds past those connections with
  `SO_REUSEADDR` (`bind_page`, `tools/host-bridge.py`): 0.44 to 0.59 s
  over three restarts with connections held. It sets that only for a
  bind that was refused, and only once a connection to the address is
  refused too, since `SO_REUSEADDR` also binds `127.0.0.1` and `::1`
  beside a listener on `0.0.0.0` or `::`, which a plain bind refuses.
  Rejected: `SO_REUSEADDR` on every bind (slk would take this Mac's
  connections from another program that listens at the port on every
  address, where today the launch stops with "is taken"), and a longer
  wait for the port (the app stays down for the 30 s).
- **One at a time.** `gui.lock` in the data dir is held while slk gui
  runs; a second one starts nothing, rewrites nothing, and says where the
  first runs. `gui-address` (host:port, no token) is written while it
  runs. slk gui tries its lock again for a moment before it gives up,
  since a pane's `w` holds it for an instant to look.
- **What runs.** In docker the launcher writes what each slk gui launch
  runs into the launch's directory (`gui-build`): the fingerprint of the
  build's sources, the commit it was built at, whether its inputs were
  that commit's, and the commit of the launcher and bridge. slk gets the
  first three as `SLK_BUILD_SRC`, `SLK_BUILD_COMMIT` and
  `SLK_BUILD_DIRTY`. `tools/gui-status.sh` reads the record and says how
  far main is ahead of the running app and what kind of change each
  commit is (docs/developing-on-santa-hosts.md). The record is per
  launch because any other launch of the role can rebuild `bin/<bin>`
  under a running app. Rejected: stamping the commit into the binary,
  which links it again at every commit that changes no source.
- **A new build reaches it through `tools/gui-refresh.sh`.** A restart of
  the launchd job built with the port down, and a failed build left the
  app down. The refresh builds while the app runs, runs the new binary
  once, and restarts the job only then, from a clean main checkout: a
  failed build leaves the app running, and the port is down for the
  restart alone (0.38 to 0.68 s over five runs on a test job, where the
  build took about 3 s more). In an agent's session it runs only with
  `--owner-said-restart`, the owner's word. Rejected: a watcher that
  builds or restarts when main changes, which would take a half-applied
  merge live with nobody's word.
- **The app keeps its build.** In docker the user role's slk gui runs
  `bin/slk-linux-gui`, which its launch builds only when it is missing.
  The refresh builds into `bin/slk-linux-gui.next` and renames that over
  the binary just before its restart; nothing else does. Before, every
  start built main's working tree as it was that second, so a crash, a
  reboot or a docker restart took a change live, and any pane launch
  rebuilt the binary the app started from next. Two limits: the launcher
  and the bridge still run from the checkout, so they move with main at
  any start, and an app nobody refreshes stays old
  (`tools/gui-status.sh` says how far). Because the launcher can now be
  newer than the binary it starts, a value it gives slk goes in the
  environment, which an older binary ignores, never in a new argument,
  which would stop that binary at its next start. Rejected: letting the
  build-ahead overwrite the app's binary (a crash would then take the
  new build), and running the job from a worktree pinned to a ref, which
  pins the launcher and bridge too but changes the job's plist.
- **`--new-token`** writes a new token and is refused while slk gui runs
  (the running app keeps the address it started with): stop it, rotate,
  start it.
- **`w` in a pane** takes slk gui to run while `gui.lock` is held (a
  try of the flock on the data dir they share), and then opens the
  address in `gui-address`; it sends nothing to the port, so no program
  there sees the token, and one that answers anything is never taken for
  the app. A free lock is no slk gui: `w` removes a `gui-address` left
  behind (slk gui killed) and opens the pane's own page, as it also does
  when the app's opener cannot open the page. Rejected: asking the port
  for the page under the token, which handed the token to whatever held
  the port and took any 200 for the app.
- **The token is in no command line, log line, error or message.** slk
  gui and `w` open the app's URL through the launch's spool, a 0600 file,
  not through `$BROWSER`'s argv; the bridge opens any `http://localhost:`
  URL, and any at an app host name (`APP_HOSTS`, below), with
  `osascript` reading `open location` on stdin, where `open
  <url>` put it in an argv any process on the Mac can read (this covers a
  pane's own page too). Outside docker on a Mac slk does the same; on
  another system with no spool slk does not open the app at all (the
  only openers there take the URL in argv).
- **The page says when its slk stopped** (`stream.js`): while its event
  stream is down, a notice at the top says so and moves no control
  (fixed, out of the layout). As the hold's banner does, it takes a press
  on it itself and does nothing with it, so no press reaches a control it
  hides, and when it goes the press rule counts what it hid as come into
  sight (`measure`, beside `#held` and `.complete`): a press there waits
  the still time; `slk.post` sends nothing then and answers "slk is not
  running, so nothing was sent.", so no press waits to fire when slk is
  back. The browser redials every quarter second (`events` starts with
  `retry: 250`; the browser's own time is about 3 s); when slk answers
  at the same address the notice goes and the page applies slk's
  snapshot. A 404 at the address
  (another token) ends the stream, and the notice says to open the page
  again from slk. The notice is as wide as its words and one line
  wherever the window leaves it 24 px at each side, which its words are
  short enough for from 520 px up ("slk stopped. Until it is back,
  nothing you press is sent."). Before, it was sized to the room right
  of the window's middle, so it was half the window wide at most: 260 px
  on three lines at 520 px, down over the first row under the header.
  Its sentence was also a few pixels longer than its 560 px cap in the
  t3 look's face, so there it took two lines in a wide window too.
- **It comes back where it was.** slk gui keeps the saved place every
  pane keeps (workspace, conversation, open thread; `[restore]`) under a
  key of its own, `gui` (`guiPaneStateKey`, through `paneStateKey`),
  whatever pane started it, and starts there: a restart to take a new
  build no longer lands the reader in the default conversation with no
  thread. One slk gui runs per data dir, so one writer has the key. The
  place is written as it changes and read once at the start
  (`openPaneState`); a conversation or a thread that is gone falls back
  as a pane's does (`paneChannelIn`, `closeGoneThread`). Coming back
  sends Slack no read mark: the conversation's entry is slk gui's own,
  so it marks nothing (the table's first row), and the thread it fetches
  is staged like every thread slk gui fetches, and goes out only once a
  page someone is looking at shows it at its newest reply
  (`TestGUI_ASavedPlaceOpensAndMarksNothingRead`,
  `TestGUI_ASavedPlacesThreadWaitsForAPageLook`). The page asks for
  nothing as it redials: it shows slk's one place, and still holds the
  keys once ("slk restarted."). Rejected: the page putting its own place
  back after a redial, which is one place per tab for a slk that has
  one, nothing when no tab is open, and an entry a page asked for, which
  marks the conversation read; and the slot panes outside herdr share
  (`default`), which any of them moves. The row is no pane: `slk herdr
  pane states`, `reboot` and `pin open threads` leave it out
  (`savedPanes`).

What a terminal slk does and slk gui does not:

| Terminal slk | slk gui |
|---|---|
| Marks a conversation read on entry, and an app's direct message when its Messages tab takes the Home's place; marks arrivals and fetched threads read while the terminal has focus | Never has focus. An entry marks only when a page asked for it (the update is a page request or its chain, `notePageStep`; one mark per entry, the App's fresh-cache mark and the fetch's in cmd/slk through `EntryMarkAllowed`), and an app's Messages tab only when a page asked for the tab (`stepMayMark`). Arrivals and fetched threads stay staged until a page someone looks at shows them, the page's rule |
| Onboards when no workspace is set up | Exits and says to run `slk --add-workspace` |
| Reads and writes the pane's saved state, under its herdr pane's id | Its own, under the key `gui` ("It comes back where it was", above) |
| herdr: agent status, tab label, resume command, focus watcher, `W` | None (`[herdr]` off in memory). The pinned threads' titles and the agent status judge's verdicts still run: they need `herdr.tab_name_model`, not herdr |
| Desktop notifications, their leader lock, the status command | None (off in memory; the leader lock is taken on a first notification, which never comes) |
| `slk --open`'s control socket | Not taken |
| Terminal probes, kitty and sixel output, image drawing | None (stdin is `/dev/null`, `image_protocol` and `emoji_images` off in memory) |
| Theme and sidebar width saved to config.toml on a key | No keys. `version_ts` is still refreshed in config.toml, as by every slk |

Why: one more slk process costs one more Slack socket per workspace and
about 39 MiB ("One slk per pane, measured and kept"), and buys a page
whose state no terminal can move and that outlives every pane, with every
page feature kept as it is.

Rejected:

- **The page with state of its own inside every slk** (a second thread
  panel, compose and mode, and the page moving to another slk when its
  own quits): every page feeder and action reads the App's one thread
  panel, focus, mode and workspace (66 `threadpage_*_fork.go` files), so
  this is a second set of each, through upstream files.
- **One front address relaying to any live slk**: the page would still
  show the serving pane's terminal, so `q` there would still close it,
  and a failover would move the page to whatever another pane shows.
- **Rotating the token in a running app**: a window where the file and
  the server disagree, for a step the reader takes rarely; a restart
  says plainly what holds.

Code: `cmd/slk/gui_fork.go`, `internal/ui/gui_fork.go`,
`internal/config/config_gui_fork.go`, `gui.ServeAt`, `stream.js` and
`stream.css`. Hooks: in `main.go` the `gui` arm, `applyGUIConfig`, the
onboarding refusal, `wireGUI`, `programOptions` and `startGUIPage`,
`startControlSocketUnlessGUI` and the fetch's `entryMayMark`
(`TestTheFetchsEntryMarkAsksEntryMayMark` reads `main.go` for it, a
closure no test runs); the
`GUI` member of `config.Config`; in `app.go` `notePageStep` and
`reduceGUI`'s row; in `reducer_channels.go` `noteEntry` and the fresh
cache's `entryMark`; `serveThreadPage` in `startThreadPage`; in `page.js`
`slk.watchStream` and `slk.post`'s `slk.streamDown` refusal. Checks:
`gui_fork_test.go` (cmd/slk and internal/ui), `serveat_test.go`,
`config_gui_fork_test.go`, `host-bridge-test.py`'s given-port,
osascript and not-UTF-8 rows, `tools/pagetest/stream.mjs`.

**T3Slack's own host name** (`internal/gui/apphost.go`). Each role has
one fixed name: `t3slack.localhost` for the user role,
`t3slack-agent.localhost` for the agent role (`AppHostFor(SLK_ROLE)`;
the bridge's `APP_HOSTS` names both), and a server takes only its own.
Chrome answers every `*.localhost` name with loopback itself and counts
it as a secure context. The Mac's own resolver also answers it with
`::1` and `127.0.0.1` (`dscacheutil -q host -a name t3slack.localhost`),
so Safari reaches the server, but whether Safari keeps a `Secure` cookie
on `http://*.localhost` is not verified: if it does not, the way in lands
on not found there. curl answers `*.localhost` with loopback itself. A pane's own page
keeps `localhost:<free port>/<token>/`: cookies ignore the port, so a
short address per pane would need a name per pane.

- **The way in.** `GET /<token>/` on the app's host (the token compared
  in constant time) answers 303 to `/` and sets `__Host-t3slack`:
  host-only, `Path=/`, `HttpOnly`, `Secure`, `SameSite=Strict`, 400 days
  (Chrome's cap), renewed by every `GET /`. Its value is an HMAC-SHA256
  of a fixed label keyed by the token, not the token, so a leaked cookie
  is no way in, and `--new-token` ends every old cookie. Measured in
  headless Chrome: it keeps a `Secure`, `__Host-` cookie on
  `http://*.localhost`, and after the redirect the tab's history holds
  `/` alone. The browser's own history does keep the way in, token and
  all, not hidden, one more visit for each `w` (measured in headless
  Chrome's History database). That is no worse than before, when the
  token address was the page's address. The short address takes the
  token out of the address bar, the tab's history and the page, but not
  out of the browser's history or its sync.
- **The cookie form.** With no valid cookie the app's host answers
  not found, as a wrong token does, with no word of a cookie. With it,
  only the page's own requests are served: `Sec-Fetch-Site` must be
  `same-origin`, or `none` for `GET /` as a document. Chrome sends `none`
  for any address the browser opened itself: the address bar, a bookmark,
  a link opened from another app (Slack's desktop app, Mail, a terminal),
  and any redirect that opening followed, even one from another site.
  So `none` opens `/` alone, and any other route opened that way is
  refused. An absent header or anything else is refused, and every write
  must carry `Origin` exactly `http://t3slack.localhost:<port>` (none is
  refused, unlike the token form, where a same-origin write may omit it).
  Why not SameSite: measured in headless Chrome, `localhost`,
  `127.0.0.1`, `other.localhost` and `t3slack-agent.localhost` are
  cross-site to `t3slack.localhost` and get no cookie, but
  `t3slack.localhost` at another port is the same site, and the browser
  sends that page's requests the cookie. Any program on the machine
  can serve a page there.
- **Every response**, both forms, also sends
  `Cross-Origin-Resource-Policy: same-origin` and `X-Frame-Options:
  DENY`, so no other page loads or frames what the app serves. Host
  `localhost:<port>` is the token form alone (a cookie opens nothing
  there); a foreign host is refused as before.
- **Refused though the reader meant it** (fail-closed, by design). The
  way in as a link on a web page: `GET /<token>/` arrives cross-site,
  answers 303 and sets the cookie, but the `GET /` that follows is still
  cross-site and carries no cookie, so it answers not found. The short
  address as a link on any web page: cross-site, no cookie, not found,
  though the browser holds a valid cookie. In both cases, pressing Enter
  in the address bar opens the page. Only the address bar, a bookmark
  and an opening from another app reach the app.
- **Known limit: the cookie is not bound to a port.** A cookie names a
  host, never a port, so if the browser went to a server on another port
  of `t3slack.localhost` (a typed address, a link, a redirect), that
  server would be sent `__Host-t3slack`. It would get the cookie, not
  the token. With the cookie it could ask the app directly, outside the
  browser, with whatever headers it likes, and the app would serve it,
  because `Sec-Fetch-Site` and `Origin` only bind a browser.
  `SameSite=Strict` is no guard here. A page of another site can send
  the tab to `t3slack.localhost:<other port>`; that navigation carries
  no cookie, but the browser's next request there (the favicon) does
  (measured in headless Chrome). So any web page can hand the cookie to
  whatever listens on another port, with nothing typed. Who can listen
  there: a program running as the reader, which can already read
  `gui-token` and slk's Slack tokens in the data dir, so the cookie
  hands it nothing it lacked; but also a container or VM whose port is
  published or relayed to the Mac's loopback, and an `ssh -L` forward,
  none of which can read `gui-token`. A container can also reach the
  app to use the cookie. On this machine the agent-role containers are
  such listeners. They can already write the checkout the reader's slk
  runs from, so the cookie hands them little, but they are not shut out
  by the file's permissions. What still holds: a web page itself gains
  nothing, because only a program outside the browser can use the
  cookie (it has to forge `Sec-Fetch-Site` and `Origin`). Accepted for
  a Mac with one user, where every such listener is one the reader
  started. What would change this decision: a shared machine, where
  another user can listen on a loopback port and the reader's browser
  could be sent there. There the short address would go, and the token
  would be in every address again.
- Rejected: a cookie on plain `localhost`, which every program serving
  any port of localhost would receive; and a name chosen in config.toml
  (one that resolves off the machine would send the token away).

Code: `internal/gui/apphost.go`, its hooks in `server.go`'s `handler` and
`actions.go`'s `refuseWriteOf`, `guiAddress` in `cmd/slk/gui_fork.go`,
`APP_HOSTS` in `tools/host-bridge.py`. Checks: `apphost_test.go`,
`TestGUIAddress` and `TestGUIUsage_NamesTheShortAddress`,
`host-bridge-test.py`'s app-host rows. `tools/pagetest/shortaddress.mjs`
runs against the stub's JavaScript copy of the rules: it proves what
Chrome sends, stores and refuses, and the Go tests prove the server's
rules.

When this landed: a slk pane started before it must be restarted
before `w` is pressed there. Its bridge is the old one, which sends only
`http://localhost:` URLs to osascript, and it would pass the way in,
token and all, to `open` on a command line once.

**The address is a secret, and stays one until `--new-token`.** It
opens the page, which acts on Slack as the reader. It sits in the
browser's history and bookmarks. While the app is down, an open page
keeps redialing the same address, so a program that takes the port in
that time receives what the page sends: at the short address, the
cookie (see the port limit above); at the token address, the token in
its first request. Rotate with `slk gui --new-token` after anything
else held the port: it ends both. This is accepted: one
reader per machine, and a program running as the reader can read slk's
Slack tokens in its data dir anyway; another user's program reaches only
loopback, and gets nothing without the token. The cookie lives in the
browser the same way, until it lapses or `--new-token` ends it; the app
has no control that drops it. Rejected: a token per
process (a new address at every start), which the page could not follow,
so it would lose its own reconnect after a restart.

Limits: slk gui does not keep itself up: where a service starts it again
(the reader's launchd job, which is not in this repo), the open page
comes back by itself, at the place slk gui had. Its Claude Code sessions
do not end when it stops: the claude host outlives it ("The Claude Code
session panel (P3)"). A conversation switch that lands after the page's chain
ended (one that waits on a timer) marks nothing in slk gui, where a
terminal slk would mark it. `slk gui`'s first open adds a browser tab on
every start; `--no-open` skips it. In the bridge, a spooled link that is
not slk's own page still goes to `open` in its argv (it is the message's
link, no secret), and a spool file is read whole, at any size; a file
that is not UTF-8 is dropped and the links after it still open.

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
checks every built-in theme. Two fall back elsewhere, by the colour rule
(a colour that carries meaning is blue against yellow or orange, never
red against green): `online` to primary and `new_messages` to warning,
where upstream draws them in accent (green in most themes) and error
(red). The status bar's Disconnected, the start screen's failed
workspace and a warning toast are warning too, Connected, Active, a
toast and the status menu's current row primary
(`TestColorRule_*`). The page already followed it (shapes in ink, DND
amber, agent states blue and amber). A theme file that sets its own
roles, or a stock theme whose primary is not blue (Dracula, Rosé Pine,
Cobalt2), keeps its colours: those are the reader's. A config override
beats the theme's role, which beats the fallback. The built-in `coffee`
theme sets them all.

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

## Reports reach herdr in the order of their seqs

herdr checks a report's seq per `source`: the seq must rise with each
report from a source, and herdr ignores a report whose seq is not above
the last one it accepted from that source, answering ok. slk reports as
one source, `slk`, in `pane.report_agent`, `pane.report_agent_session`,
`pane.report_metadata` and `pane.release_agent`. So every such request a
slk sends carries a seq higher than the one before it, in the order herdr
receives them (`internal/herdr/client.go`, `send`).

- **One outbox.** A request that carries a seq is queued under the lock
  its seq was drawn under, and one goroutine sends the queue a request at
  a time, each after the reply to the one before. The UI never waits on
  the socket. The token `NameTab` writes takes its turn there too, and
  `NameTab` waits for its answer. Before, each report went out from a
  goroutine of its own: opening an agent's thread sent the row (seq a),
  the session with the place (a later seq), then the row's metadata
  (a+1), and herdr dropped the metadata, the row's name and title. A
  token write that overtook a report cost that report the same way.
- **The place before the row.** Every `pane.report_agent` carries the
  resume command of the place herdr was last told, so opening a thread
  tells herdr the place first (`setThreadPanel`): the row that holds the
  pane carries the thread's link (the slk row, or the tracked agent's
  session), and then, when the thread is an agent's, so does its first
  row. The other way round, that row carried the command of the place
  before the thread opened.
- **A pane herdr did not know.** A slk relaunched in a moved pane starts
  with its launch id, which herdr no longer knows, and its first row
  leaves under it. When the focus watcher finds the pane by a fallback
  (the saved id, or the terminal id), the row, its command and its title
  go again under the id found (`locate`). A move herdr announces sends
  nothing again: herdr answers to the old id until it restarts.
- **Quit.** The release waits behind no more than the one request on the
  wire: what has not left yet is dropped, since the release carries the
  highest seq and takes the row the others were about. Close waits for
  the release's answer, up to a second. Once the quit has begun, a pane
  found by a fallback sends no row again. Before the drop, four reports
  queued behind a herdr that took 300 ms to answer each kept the release
  past that second, and herdr kept the row and its command.
- **Limit.** A herdr that accepts a connection and does not answer holds
  each queued request for 500 ms, so the reports behind it arrive late,
  oldest first, once it answers; before, each timed out on its own. A
  herdr that refuses connections fails each at once.

Rejected:

- **A seq drawn as the request goes on the wire, with each report still
  sent from its own goroutine.** The seqs rise, but a session can reach
  herdr before the row of the agent it names.
- **Holding the first reports until the watcher has found the pane.** No
  report would name the launch id, but every request would have to be
  built as it is sent, and a watcher that cannot reach herdr at the start
  would hold them.
- **Sending the row again on every connect of the watcher.** The first
  row usually leaves before the watcher subscribes, so every start would
  send it twice.
- **Handing the client the command without a report before an agent
  thread's row, and the session after it as before.** herdr would
  receive the same requests as before with the link in the first row,
  for a second hook from the UI that only this call needs.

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
  blocked, by a sentence in the line. When such a post is its most
  recent one and an agent's report on other work comes after it, a
  sentence after the post says the thread still waits on the user
  unless the newest message says the user did it (see "A side item the
  agent offered is done"). A user's message gets its own y/n question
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

**A side item the agent offered is done** (2026-12-21). A finished
report that says the agent needs nothing from the user, and repeats a
side item the agent raised itself and leaves alone until the user speaks
("The duplicate page still waits for your word"), read blocked: the
first call's rule that "saying again that it still waits for a word" is
u caught it, and the agents' own instructions make every finished post
list what the thread still waits on. The first prompt now says such a
side item is an optional offer, d, "only a word or a run that the work
the user asked for waits on (a merge, a publish or a send of that work,
or a step handed to the user's Claude Code) is u"; the open-ask prompt
lists the same side item among the non-asks. A PR ready for the merge
word still reads blocked when the report says the agent needs nothing
else. Fixing it alone (P1 below) cost one row at low, an agent's report
on other work after the user's Claude Code posted that it waits on the
user's sign-in, which read working 10 of 10 (7 of 10 before); the
sentence after that session's post in the line fixed it. The eval rows
`made up (thread-status study, 2026-12-21)` are four reports of the
side-item shape and three controls whose word gates the requested work
(merge, publish, send). Measured with Sonnet 5.5 on the 110 rows that
were in the eval, and the seven new rows, through the judge's own
client:

| Prompt, effort | 110 rows right | blocked read idle | idle read blocked | blocked read working | working read blocked | 7 new rows right |
|---|---|---|---|---|---|---|
| Before, medium (5 runs) | 542 of 550 (98.5%) | 2 | 0 | 6 | 0 | 26 of 35 |
| P1 (prompts only), medium (5 runs) | 544 of 550 (98.9%) | 2 | 0 | 3 | 1 | 35 of 35 |
| Now, medium (5 runs) | 545 of 550 (99.1%) | 3 | 0 | 0 | 1 | 35 of 35 |
| Before, low (10 runs) | 1088 of 1100 (98.9%) | 4 | 1 | 7 | 0 | 25 of 35 |
| P1 (prompts only), low (10 runs) | 1083 of 1100 (98.5%) | 6 | 1 | 10 | 0 | 35 of 35 |
| Now, low (10 runs) | 1094 of 1100 (99.5%) | 4 | 1 | 0 | 1 | 35 of 35 |

What it costs, row by row. "Answer to a question back that does not
restate the ask" (the open-ask call decides it) read idle 2 of 5 at
medium and 4 of 10 at low, as before: it flips under every wording.
"An earlier ask the user's Claude Code puts to the user" is right 4 of
5 at medium (0 before) and 10 of 10 at low (3 before), but its one
miss at medium is idle, where every miss before was working: that is
the medium row's third blocked-read-idle. "Word already typed, merges
as soon as CI is green" read blocked 1 of 5 at medium (0 before), and
the steps file handed to the user's Claude Code after its result read
blocked 1 of 10 at low (0 before). The low runs of the 97 rows the
line's sentence cannot reach (no post from the user's Claude Code, or
it wrote the newest message) are five fresh runs and P1's five, whose
requests are the same bytes; the other 13 rows ran 10 times. One medium
reply the parser could not read (asked again in slk) counts as a miss
of "the merge ask answered with a no".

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
- **A pattern for "I need nothing from you" over the judge's blocked**
  (a regex on the newest message that turned blocked to idle): it moved
  no verdict on the 110 rows, and the controls whose merge, publish or
  send word gates the requested work, which say "I need nothing else
  from you", read idle 9 of 9 at medium. Of the 11 rows that say a
  version of the sentence, 8 want working, 2 idle and 1 blocked.
- **One call that reads the whole thread and returns quoted facts**
  (the ask and step of the newest message and of an earlier one, and
  whether each is optional), with today's order applied in code: 90.3%
  (B) and 91.2% (B2, tuned on these rows) on the 110 rows at medium,
  3 runs, against 98.5%, and working read idle 12 and 13 times in 330
  where the judge has none. It got all 21 threads made up for the study
  right, an ask 8 messages back included, at one call and 0.8 s
  median. Its misses are rules the first prompt already holds (the
  user's Claude Code, when a merge question counts), so it would need
  the same rounds; it is the design to rebuild to if patches keep
  trading rows.
- **A list of open items, updated by one call per message**: 85.5% on
  the 110 rows (1 run), and a wrong update stays: two rows kept an ask
  open that a later message had closed. It needs stored state per
  thread.
- **A larger model** (Opus 5.5, the prompt before this change): on the
  made-up threads it read idle-wanted reports blocked 4 of 24 and a
  working thread blocked too: it follows "still waits for a word" more
  literally.
- **Other side-item wordings**: dropping "only ... is u" (the side item
  "is such an offer too ... A word that the work the user asked for
  waits on ... is no side item") read the duplicate-page report blocked
  5 of 5 at low; a closing clause that named only a merge, publish or
  send read the steps file handed to the user's Claude Code, alone,
  working 8 of 8 at medium; narrowing the "still waits for a word" rule
  to the requested work and placing the side item after it read the
  report blocked 2 of 2; keeping the open-ask prompt as it was read the
  report whose earlier message asks "may I delete it? I leave it alone
  until you say" blocked 5 of 5 at low.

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

## Markers and names sent as text

What the Slack app sends as the characters typed, or as a code block,
and upstream's converter (`TranslateMentionsForSend`, then
`mrkdwn.Convert`) sent as something else:

- **Markers with nothing between them.** Upstream's parser reads two
  of a style marker side by side as an empty run and drops both: two
  ticks alone converted to nothing and could not be sent, and three
  ticks that no fence closes were sent as one tick. `memoStyled` wraps every
  styled run in `runHoldingSomething` (`parser_fork.go`), which fails
  an empty run, so its markers are text. It sits above the memo, so a
  parse without one has the rule too. The text an edit or a Slack draft
  puts in the box is written to match: code that holds nothing (only
  white space, or a blank line inside code, which the Slack app can
  store) gets no ticks (`codeSpanOfSomething`,
  `richtext_mrkdwn_user_fork.go`), where upstream wrote an empty pair
  and relied on the parser dropping it.
- **A fence opened after text on its line.** Upstream's parser tries a
  fenced block only where a line starts, so `log: ```` with the code on
  the lines below was no block: its ticks were text and a name in its
  code was a mention. In the Slack app a fence opens a block wherever
  it is. Every element of a section is parsed through `untilFence`,
  which fails where a fence starts that another fence closes with text
  between them, so the section (or the styled run around it, whose
  marker is then text) ends there and the next element parsed is the
  block. Text is something other than white space: six ticks in a row
  after text, and two fences with only spaces or blank lines between
  them, are text (`holdingText`). This changes
  "see ```x``` this": it was one paragraph with x as inline code (by
  way of the two empty runs around the x) and is now a paragraph, a
  code block and a paragraph, as in the Slack app. What follows the
  closing fence of such a block on its line is the rest of that line,
  not a line's start: `block` parses it through `restOfFenceLine` as
  text or one more block, so "use ```foo()``` - it works" ends in the
  text " - it works" and not in a bullet. A block that starts its line
  keeps upstream's reading of what follows it.
- **A fence on a quote's line.** A quote's line is in the quote to its
  end. "> a ```x``` b" sent the quote "a ", the code with no border
  and " b" as a paragraph, so part of what he quoted went out as his
  own words beside the quote; "> ```x``` b", whose fence starts the
  line and was a quoted block already, sent " b" the same way. Now the
  block has the quote's border and the text after its closing fence is
  a quote, at the quote's depth (`lateQuote`, `inQuoteOfItsLine`,
  `TestAQuotesLineStaysInTheQuoteToItsEnd`); a list item after a block
  that starts the line gets the border too. The code is what is
  between the fences as typed: a "> " at the start of a line inside
  the block is part of the code, as in a block that starts a quote's
  line. A choice: the block is the quote's whole, its closing line
  too, so in "> ```", "code", "``` my own reply" on three lines the
  " my own reply" after the closing fence is sent in the quote, though
  that line has no ">". The line ends at its line break: "\n", "\r",
  or the two of "\r\n" after the text (`midLine`,
  `TestALineAfterABlockAndACarriageReturnIsTheNextLine`,
  `TestAQuotesLineEndsAtBothCharactersOfItsLineBreak`). A line break
  on its own is never a quote
  (`TestALineBreakAfterAQuotesBlockIsNoQuote`). Limits: a block reads
  one character of "\r\n", as upstream's does, so the "\n" is sent as a
  line break of the sender's own after it; and the line break after the
  second block on a line starts the paragraph below, with or without a
  quote.
- **A fence that starts a list item.** "- ```x```" (and `*`, `1.`) is
  a bullet holding the code x, as upstream sends it: `itemSection`
  reads a fence that starts an item and closes on its line as code in
  the item, where `untilFence` would end the item before it and leave
  an item that holds nothing beside a block. A fence that starts an
  item and closes on a line below is a block with no item: the marker
  is sent as the text it is.
- **A name right before a fence.** "hi @owen```x```" sent the name as
  text beside the block: upstream's loop takes a name only before
  white space, a mark or the text's end (`endsMention`). The loop's
  test is `endsName`, which a fence that opens a block passes too
  (`mrkdwn.OpensBlock`, the parser's own test), so the name is a
  mention as it would be at a line's end. Ticks that open no block end
  no name.
- **A name inside a word.** `me@here.com` was sent as an `@here`
  broadcast: upstream's loop tests the character after a name, not the
  one before. Its test also asks `nameIsText`: a name is text when the
  nearest letter before it, back over the marks on that letter and the
  digits after it, is a letter of a script that puts spaces between
  its words (`café@here.com` with its accent as a mark of its own,
  `v2@owen`), and when digits and no letter come before it (`+1@owen`).
  One `_`, `+` or `-` right before the name is part of the word when a
  letter, a digit or a mark comes before it (`bob+@here.com`). A letter
  written with no space between words does not make a word (Han,
  Hiragana, Katakana, Hangul, Thai, Lao, Khmer and Myanmar by Go's
  `unicode` tables, any rune with Unicode's Ideographic property, and
  the Japanese long vowel mark ー, which is in none of them): a name
  after it is a mention, as before, with digits between or not
  (`資料2@owen`). The rule's price: `cc@owen`, `thanks@here` and
  `@owen@here`, typed with no space, pinged before and are text now.
- **A name in code or in a link.** `@channel` in a fenced block or
  between ticks was sent as the text `<!channel>`, and
  `https://social.example/@here` as a link to the site and an `@here`
  broadcast: the loop wrote the wire form before the parser read the
  text. `mrkdwn.CodeAndLinkSpans` gives where the typed text holds code
  and links, from the parser itself. The memo notes each fenced block's
  text (`notingCode`), each link (`notingLinks`, around every element of
  a section: a bare address, a mail address, `[text](address)` and
  `<address|text>`), and, when a run outside every other run is kept,
  which is never given up, the code runs and the links in it
  (`noteRun`). `hideTextMentions` swaps each `@` and `#` in
  those spans for a rune the text does not hold before upstream's loop
  runs, and puts them back in what the loop returns. A name the parser
  would take for the start of an address had it not been one
  (`@owen.so`) is a mention.
- **A name right after a link.** `medium.com/@owen` pinged owen and
  linked `medium.com/`: as typed the text holds no link (upstream's
  parser reads `medium.com/` as a user name before the `@`), and the
  token the loop wrote ended an address. A name that follows a link
  with nothing between them is text. `textTriggers` asks the parser:
  every token starts with `<`, so it reads the text once more with a
  `<` in place of each `@` and `#` that follows something other than
  white space, and one where a link then ends is hidden with those in
  code and links. This holds for every kind of link, a labelled one
  too (`[notes](https://social.example/a)@here`). With a space
  between, or a mark the link leaves out, the name is a mention
  (`https://social.example @here`, `social.com,@owen`). The text is
  sent as typed: `medium.com/@owen` is text and no link.

`MentionsForEdit` leaves a token in wire form inside a word, in code,
in a link and right after a link (`textMentions.ifMention`), since its
name would be sent as text. A link that stops at a token can go on
through a name: `https://social.example#` and a mention, written as
`https://social.example#@owen`, is one link. So `ifMention` reads what
the token touches, the text around it up to white space, with the name
written in the token's place, and asks `textTriggers` whether the name
is text there; a link that holds white space is in the spans of the
text as it stands. A group's token in wire form holds its
`@handle` as a label, which the loop took for a mention and wrapped in
a second token; `nameIsText` leaves it alone too.

Tests: `TestMarkersWithNothingBetweenStayText`,
`TestFenceOpenedAfterTextIsABlock`, `TestMentionInsideAWordIsText`,
`TestTicksInARowBeforeCodeStayText`,
`TestEditSource_CodeHoldingNothingAddsNoTicks`,
`TestMentionInCodeIsText`, `TestMentionInAFenceOpenedAfterTextIsText`,
`TestMentionInALinkIsText`, `TestMentionsForEditKeepsWhatWouldBeText`,
`TestMentionsForEditKeepsAMentionAfterALink`,
`TestGroupTokenInWireFormIsSentAsItIs`,
`TestListItemThatStartsWithAFence`,
`TestFenceAfterTextHoldsTextAndItsLineGoesOn`,
`TestMentionBeforeAFenceThatOpensABlock`,
`TestNameRightAfterALinkIsText` and
`TestUntouchedEditKeepsAMentionAfterALink`. Three tests run over
generated texts: `TestCodeAndLinkSpansAreWhatConvertMakes` compares,
text by text, the spans with the code and the links of the converted
block (ticks in a row of every length up to ten among the texts, of
which it counts that none is dropped);
`TestNoMentionIsWrittenIntoCodeOrALink` checks that each name the loop
writes as a mention has its `@` or `#` outside the spans of the text
typed, that its token lies outside the code of the text sent, and that
no link of the text sent ends where the token starts; and
`TestUntouchedEditKeepsEachMention` stores messages strung from
mentions, addresses, marks, ticks and fences, and checks that an edit
saved with nothing changed holds the same mentions.

Rejected:

- **Finding code and links in the box's package, by scanning the
  text.** It would repeat the parser's rules for which tick opens and
  which closes and for what is an address, and drift from them.
- **Cutting the text at its code and translating each piece.**
  Upstream's loop would run once per piece, from a fork wrapper every
  caller would have to call, and a name beside a tick would end at the
  cut where the loop reads the next character.
- **Testing each name against the code in the text as it stands.**
  What the loop writes moves the text after it, so the text would be
  parsed again after every name written.
- **Reading a token's whole line with its name written, in
  `ifMention`.** The line is parsed once for each token on it: 100
  mentions on one line took 0.65 s to put in the box, and 400 took
  9 s. Reading what the token touches took 13 ms and 57 ms.
- **A list of the marks a link leaves out, in `ifMention`.** It walked
  back over `,.?!:;*~_` to find a link before the token, and missed
  every other way a link takes a name in (`#`, `$`, `%`, `&`, `'`,
  `=`, `^`, a tick, `{`, `|`, `}`): an edit saved with nothing changed
  dropped the mention.

The price of the link rules, beside that of the word rule above:
`https://social.example/a,@owen`, typed with no space, is one link and
pings no one (the address goes on through the comma and the name), and
`_it_@owen` is text while `*b*@owen` pings (the `_` before a name is
part of a word).

Limits: a block opened after text in a list item ends the item, and is
drawn outside it. A name the loop writes
can still be taken into something else by the parser and mention no
one: between two colons with no space (`:@here:`) it is sent as an
emoji of that name, and after an `<address` typed with no `>` the `>`
of its wire form closes the address, so it is sent as part of that
link. A token between two colons is read the same way, which an edit
can meet: the box writes each link with its scheme, whose colon can
close an emoji a colon before the mention opened
(`TestUntouchedEditKeepsEachMention` counts these and leaves them
out).

An edit saved with nothing changed can still change the text, since
the box holds each block on lines of its own: it adds a line break
before a block that followed text on its line (upstream does the
same); text after such a block that starts with a list marker
(" - it works") becomes a list; a list marker that stood
before a fence closed on a line below becomes an item that holds
nothing; and nine ticks in a row before code come back as other text
and code.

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

## Sends and drafts, checked by a walk

What he types must never be lost, sent twice, or sent to the wrong
place. Three checks in the Go suite hold that on the real code, and
none of them reaches Slack: every call goes to a fake inside the test.

- **The walk** (`internal/ui/sendwalk_fork_test.go`,
  `TestSendWalk_HisWordsAreWhereTheModelSays`). A seeded run makes
  random moves of his on the real `App` (typing, Enter, Alt+Enter, Esc,
  Ctrl+U, a switch of conversation, thread or workspace, a thread of a
  conversation that is not the one on screen, an edit of his own
  message, the page's box, its sends and its edits, a send posted
  twice under one id, quitting and starting again) between random moves
  of Slack's (each call taken, refused, or taken and answered with an
  error; answers and echoes in any order; the draft tick; a list of the
  drafts; the socket going down, when the echoes it would have brought
  are lost, and coming back). A conversation or a thread that opens is
  loaded from the fake Slack, so a message Slack holds shows where slk
  would show it. Every word he types is a new one, so the model is a few
  maps that say where each word must be, and the walk compares the
  `App` with them after every move. A failing run prints its seed, the
  command that runs it again, and the shortest run that still fails.
  150 seeds of 120 moves run in about 2.5 s, and the test fails when
  those seeds stop reaching a case the walk is for
  (`sendWalkMustReach`).
- **Two slks in every order** (`internal/ui/sendwalk_twoslks_fork_test.go`,
  `TestSendWalk_TwoSlksInEveryOrder`). A draft is not in the cache
  (`TestCacheHoldsNoUnsentText`): each slk holds its boxes in memory
  and two slks meet only at Slack, which a slk lists when it connects
  or switches workspace. Two real `App`s on one fake Slack run every
  order of two short runs, and each slk hears the other's messages on
  its socket, in one run at once and in another late (252 orders over
  twelve cases, about 9 s).
- **The engine's walk** (`cmd/slk/draftwalk_fork_test.go`,
  `TestDraftWalk_TheEngineDoesWhatTheModelSays`). The two checks above
  run the `App` against `internal/draftmodel`, which says what a save,
  a discard, a send and a list leave at Slack and which drafts the
  engine that made the call then knows of. This walk holds the real
  `draftEngine` and `sendWithDraft` to that model: two engines, seeded
  random calls, a fake of Slack's drafts API with the same three
  answers (300 seeds of 60 calls, under 0.1 s).

The sentences the walk holds are its `check*` functions: slk shows the
place he opened and each box is that place's box (`checkPlace`); each
box holds exactly the words he typed there and neither sent nor
deleted (`checkBoxes`); an edit stays the edit of the message he began
it on (`checkEdit`); every send and every saved edit of his makes one
call, to the workspace, conversation and thread he was in, with the
text his box held, and slk makes no other (`checkCalls`); a message
Slack took shows once (`checkShown`); and at rest Slack's draft of
every conversation is what its box holds, nothing still shows as
sending, and the page was told where each of its sends stands
(`checkQuiet`).

The breaches it found that are fixed, with the runs that showed them
kept by `TestSendWalk_FixedBreachesStayFixed`, each run once as the
walk runs and once with a browser reading the page, when slk wraps the
terminal's sends and their answers on the way to the reducers:

- **A list of the drafts that landed while a send was on its way put
  the sent text back in the box.** Slack's draft still holds the text
  until the post marks it sent. slk now keeps the conversations a
  message is on its way from (`internal/ui/drafts_sending_fork.go`),
  and a list restores into none of them, nor does a list asked for
  before Slack said the message was taken. A send is ended by its own
  answer, found by the placeholder's id: the answer names no workspace,
  and two workspaces can share a conversation id.
- **A send answered more than fifteen seconds late showed twice**: the
  echo was no longer dropped, and the answer swapped the placeholder
  for the same message (`internal/ui/selfsend_once_fork.go`).
- **A send from the terminal that Slack refused emptied the box, and
  the text was gone.** The text now goes back in the box it was sent
  from (`putBackUnsent` in `internal/ui/drafts_sending_fork.go`), above
  anything he typed there since, and the conversation is marked as one
  whose draft at Slack slk does not know, so the tick saves the box
  over the draft Slack kept and no list puts an older draft in its
  place. An answer is matched to its send by the placeholder's id,
  since two sends from one conversation are answered in either order.
  The page's send is left as it was: the page keeps its own text.
  Slack's draft of the conversation is marked as not known
  (`draftAtSlackUnknown`), which, unlike upstream's `unknown` mark,
  also makes the tick reach a box he emptied and left.
- **A send Slack took and answered with an error was reported as
  failed**: the message did not show, and with the text put back he
  would send it again. The socket's echo of the message is the proof
  that Slack has it (`internal/ui/sends_landed_fork.go`). slk drops
  his own messages that come while a send is on its way from their
  conversation, as that send's echo; the fork keeps them. An error for
  a send whose echo is kept is heard as Slack's answer that it took
  the message. An echo that comes after the error is heard as that
  answer, late, and the text that was put back leaves the box again:
  it is taken out where it begins a line, and what he typed after it
  stays (`takeOutPutBack`). Once he has deleted or changed the text
  that came back, slk forgets it (`putBackStep`, before each update):
  a line he types afterwards that begins as it did is his and stays
  whole, where the echo took its first letters. When he pressed Enter
  on the box with the text still
  in it, the text is taken out of what that send puts back, should
  Slack refuse that one. An echo
  is matched to a send by conversation, thread and text as a person
  would type it, white space and the labels of links aside, and to a
  send still on its way before one that failed: the text of a refused
  send, sent again, is the second send's when its echo comes. A kept
  message that no answer accounted for (another device's, or an echo
  Slack rewrote past that) reaches slk again once no send is on its
  way, so it shows
  (`TestOwnMessageDuringASend_ShowsOnceTheSendIsAnswered`). The walk
  holds this with a sentence that asks its model nothing
  (`checkSentOnce`): with slk at rest, no box holds a word of a message
  Slack took. Three ways the text of such a send stayed in a box, with
  nothing to show slk that Slack had it, were rows of `sendWalkKnown`
  and are fixed below: the echo never came, he quit before it came, and
  the page still showed the text and its copy was merged back into the
  box.
- **A draft sent or deleted somewhere else stayed in the box of a slk
  that showed the conversation**, even once that slk listed the drafts
  again, and Enter there sent the text a second time. This departs
  from upstream, which empties a box whose draft is gone from Slack
  only when the box is not on screen and never changes text on screen.
  The fork empties the box on screen too
  (`internal/ui/drafts_gone_fork.go`), when it holds exactly the text
  slk last knew Slack to hold and he is not typing in it (insert mode
  with the cursor in that box): nothing typed since the last save is
  taken, and no box empties under a key on its way. A box he typed on
  before this slk listed the drafts again holds the sent text and his
  new words together; what slk does then is below, under a draft sent
  from another device and typed on here.
- **A slk whose draft another slk sent stopped saving that
  conversation.** The other slk sent the draft and began a new one;
  this slk's next save found its own draft gone and Slack holding
  another, answered "Slack already has a draft here that slk won't
  overwrite", and saved there no more until the next list, so what he
  typed was gone if he quit first. The engine now does what it does
  for a first save that meets another device's draft: it lists the
  drafts and writes over that one. For a draft that was deleted it
  does so in the save that found it gone (`createUnlessSent` in
  `cmd/slk/drafts_sent_fork.go`, reached from `draftEngine.update`,
  passes `adopt` to `create`). For one that was sent that save ends
  (below), and the save after it is a first save. It does so once in
  a save: `create`'s own update of the draft it listed is marked
  (`cmd/slk/drafts_adopt_fork.go`), and a create reached under that
  mark gives up, as upstream's did. Without the mark the two called
  each other until the caller's fifteen seconds ran out, when Slack
  listed a draft, refused its update as gone and refused a new one as
  existing. The text of the slk
  he typed in last wins at Slack, that slk says "Replaced a newer
  draft from another device", and the other slk keeps its own text in
  its box (`TestSendWalk_ASaveAfterAnotherSlkSentTheDraftWritesOverItsNewOne`).
  `internal/draftmodel` says the same, and the engine's walk holds the
  engine to it.
- **A draft whose first save reached Slack and was answered with an
  error came back after he deleted or sent the text.** The id of a new
  draft comes with the answer, so the engine did not know the draft: a
  discard deleted nothing, a send marked nothing sent, and the next
  list put the text back in the box. The engine now remembers a create
  whose answer was lost and lists the drafts before the conversation's
  next discard or send (`cmd/slk/drafts_unheard_fork.go`); a list that
  fails stops a discard, which slk tries again, and never a send. In
  the `App`, a save that failed where slk knew of no draft marks
  Slack's draft as not known (`draftSaveFailed`), so the tick discards
  when he empties the box and no list restores into it meanwhile.
  The discard and the send act on the listed draft only when it is one
  slk wrote. The save may never have reached Slack, and the draft the
  list shows may be one he typed on another device, which slk never
  showed him. The answer that would carry the draft's id is the one
  that was lost, so the draft is known by its text: it is slk's when it
  reads as the text of a save of slk's that went unanswered since. That
  goes for a create and for the write over a draft the engine listed
  only to write over it; a draft the engine knew before the save is
  the same draft whatever the answer. Any other draft stays, and the
  next list puts it in the box. `internal/draftmodel` says the same,
  so the engine's walk, with its two devices, fails on an engine that
  deletes another device's draft. Not used: the client message id of
  the create. `internal/slack` makes it inside the call and reads none
  back from a list, and whether Slack's list carries it was not
  checked against Slack.
- **An answer to an edit's save closed the edit whatever it said.**
  Enter in the edit box sends the save and leaves the edit open until
  Slack answers; the answer then closed it and put the draft that was
  put aside back in the box. A save Slack refused took the text he
  typed with it, and so did an answer that came after he typed on. The
  edit now closes only when Slack took a save, no other save of that
  message is on its way (an answer names the message, not the save),
  none was answered with an error since his last Enter in the edit
  (with two saves on their way the refusal can be heard first, and the
  other's answer does not say which one Slack took), and the box holds
  the text this edit last saved (`internal/ui/edit_open_fork.go`).
  Otherwise it stays open as it is, with the failure's toast when there
  was one: Enter saves again, Esc gives the text up. The page's edit is
  its own and was not affected. The walk holds this with a sentence
  that asks its model nothing (`swWorld.deliver`): an edit that an
  answer closes held text Slack took.
- **Enter in an edit left as it opened saved it.** The edit box opens
  with the message's text as slk reads it back from the stored
  message, and Enter sent that text to Slack whether he had changed it
  or not: Slack marked the message as edited, and where reading a
  message and writing it again does not give the same message (a name
  typed as text beside a stored mention, a line break before a code
  block), the save changed it. Enter in an edit left as it opened now
  sends nothing and closes the edit as a taken save does, with the
  draft that was put aside back in the box and slk in normal mode
  (`closesEditLeftAsOpened`), as the Slack app does and as the page's
  edit box already did (`edit.js` closes it and posts nothing). An edit
  is left as it opened while three things hold. Its box holds the text
  it opened with, compared as it is: a box changed and changed back
  holds it. The edit has sent no save: after one, Slack may hold
  another text whatever its answer says, and the opening text put back
  is a change to save. And no name was picked from the mention picker
  or the channel picker in it (`compose.Model.Picks`): where the
  message holds "@Nadia" as text, picking her leaves the same text in
  the box and means a mention, so Enter saves; the same text typed and
  not picked is the box as it opened. On the page, a save of the text
  an edit of the message opens with now is done with nothing sent
  (`pageEdit`), so the page's action still does what the key does. slk
  keeps no opening text for the page: one kept text answered for the
  change of another page. The page does not know a picked name from a
  typed one: its script closes an edit whose text is what it opened
  with, so a name picked over the same name as text sends nothing
  there. `TestEditLeftAsOpened_EnterSendsNothingAndCloses`,
  `TestEditSavedThenPutBack_EnterSavesTheOpeningText`,
  `TestEditNamePickedSinceItOpened_EnterSaves`,
  `TestPageEdit_AnotherPagesOpeningTextIsAChange`, and the walk's
  "Enter in an edit left as it opened".
- **A click that moved the focus while he typed dropped his keys.** In
  insert mode his keys go to the box of the pane that has the focus,
  and a box takes keys only while it has the cursor. A click that
  opened or closed a thread, or one on the other pane, moved the focus
  and left the cursor where it was, or in no box; slk stayed in insert
  mode and what he typed went nowhere until he pressed Esc. After
  every update the cursor is now in the box his keys go to
  (`keepCursorInInsertBox` in `internal/ui/insert_cursor_fork.go`), as
  Slack puts it in the thread's box when a thread opens. When that box
  is the conversation's and he may not post there, slk leaves insert
  mode and says why, as it does when a box turns read-only under him.
  The rule is one step after `Update` and not a line at each click, so
  a new way to move the focus cannot miss it.
- **A send, a reply, an edit or a delete made while a switch of
  workspace was on its way went through the workspace being switched
  to.** `cmd/slk`'s switch names the new workspace in its router before
  the `App` hears of it, and the service closures asked the router for
  the active workspace when the call ran. The four calls now name
  their workspace, as Forward does. The key reads the workspace slk
  shows, beside the conversation, and its message carries it (`TeamID`
  on `SendMessageMsg`, `SendThreadReplyMsg`, `EditMessageMsg` and
  `DeleteMessageMsg`): the message is taken one update after the key,
  and a switch that reached slk in between sent through the new
  workspace when the workspace was read there. The reducer binds its
  service to the message's workspace, on the update loop
  (`messageServiceOf`, `threadServiceOf`), and `cmd/slk` sets
  `SendIn`, `EditIn`, `DeleteIn` and `SendReplyIn`, which take the
  workspace as their first argument and ask `router.ByID`
  (`internal/core/workspace_calls_fork.go`,
  `cmd/slk/workspace_calls_fork.go`). Those four were written from
  upstream's `Send`, `Edit`, `Delete` and `SendReply` closures, which
  stay in `main.go` as upstream wrote them and are no longer reached:
  one hook line each, where a parameter added to upstream's closures in
  place would conflict whenever upstream touched them.
  `TestUpstreamsClosuresAreAsWorkspaceCallsForkCopiedThem` fails when
  upstream changes one, so the change is carried over. An edit or a
  delete for a workspace removed since the key answers with an error,
  where upstream's answers nothing. A send with files is uploaded the
  same way: the key asks the file service for the upload on the update
  loop, `SetUploadIn` wraps that service so the workspace slk shows is
  read then, and `uploadIn` asks `router.ByID` where upstream's
  `upload` asks the router when the upload runs.
  `TestMessagesOfTheFourCallsNameTheirWorkspace` fails on a message
  made with no workspace, `TestCallsThatNameTheirWorkspaceAreBound` on
  a call made on the unbound service, and `TestCallsNameTheirWorkspace`
  on a `main.go` that sets no such field. The mark an app's Messages
  tab makes goes to the workspace its Home was opened in
  (`channelsOf`), which the first ready of another workspace can have
  taken slk from while the Home stayed open.
- **What he typed after Enter could be marked sent with the message.**
  A save and a send are each their own command, and `cmd/slk`'s draft
  engine takes a conversation's calls in the order they reach its lock,
  whichever was made first. A save made after Enter that got there
  first became the conversation's draft, the send marked that draft
  sent, and the text was in no draft while slk believed Slack held it:
  gone at the next restart, and from the box at the next list. The
  tick now saves nothing of a conversation while a send from it is on
  its way (`sendOnItsWayFrom`), so no such save exists to get there
  first, and the walk fails on one. The save on quit is not held back.
  The order needs the save's goroutine to pass one started at least a
  key press earlier, so it was never seen outside the walk; the engine's
  lock alone does not rule it out.
- **A send Slack took, with its answer lost and its echo never
  brought, stayed "Send failed" with its text in the box, beside the
  message.** Only a message the socket brought counted as an echo. The
  socket brings nothing it missed while it was down, and slk hears
  nothing it brings for a workspace he is not in; the message then
  showed when its conversation was loaded, and Enter sent the text a
  second time. A message of his that slk shows now counts as the echo
  of a failed send (`internal/ui/sends_shown_fork.go`), however it came
  to show: it is in the send's conversation and thread, reads as the
  send does, is not another send's message, and Slack stamped it after
  he pressed Enter (`draftSend.since`), so an older message of his
  with the same words is not taken for it. slk looks after every
  update, at the failed sends whose text still stands in a box. When
  the socket is back `cmd/slk` loads the conversation on screen again;
  the fork also loads the open thread again when a failed reply from
  it still has its text in the box
  (`TestShownEcho_ReconnectLoadsTheThreadOfAFailedReplyOnly`). Only the
  workspace he is in has panes, so the text of a failed send of another
  workspace stays until he is back and its conversation shows, which
  is before he can press Enter in that box.
- **A message of his from before the Enter emptied the box of a send
  Slack refused.** The bound a shown message had to be newer than was
  first the newest message the pane showed of the conversation at
  Enter. A pane shows less than Slack holds when he has jumped to an
  older window, or when the socket was down and the conversation is
  not loaded again yet, and an earlier message of his with the send's
  words, loaded afterwards, passed for newer than the send: the box
  was emptied, with its text in no message
  (`TestShownEcho_AnEarlierMessageOfHisThePaneDidNotShowAtEnterIsNotTheEcho`).
  The bound is now Slack's time at Enter, as slk reads it
  (`internal/ui/slack_clock_fork.go`). Slack does not say what time it
  is, but each message slk hears as it is made (a new message on the
  socket and Slack's answer to a send) carries Slack's stamp of a
  moment just passed. slk keeps how far that put
  Slack's clock ahead of this machine's, and reads Slack's time later
  as this machine's clock plus that
  (`TestSlackClock_ReadsSlacksTimeFromStampsHeardAsTheyWereMade`). Of
  the readings, the one that puts Slack's clock furthest ahead counts:
  the stamp that arrived fastest. What slk reads is then behind
  Slack's time by that arrival, and never ahead of it while this
  machine's clock runs evenly. Readings are kept in two spans of ten
  minutes and the older span is dropped when a third begins, so a
  reading from before this machine's clock was set forward goes; until
  then a send's echo passes for older than its Enter and the text
  stays in the box. The bound is also no earlier than the newest
  message slk shows at Enter. Until slk has heard a stamp it has no
  reading:
  the send then has no bound, no message is its echo, shown or read at
  quit, and its text stays
  (`TestShownEcho_WithNoStampOfSlacksHeardTheTextStays`). The limits: a
  message of his with the send's words from another device, made in
  the moment before Enter that the fastest stamp took to arrive,
  counts as the echo. Where this machine's clock fell behind since the
  last stamp slk heard (set back, or stood still while the machine
  slept and not set right yet), that moment is longer by as much, down
  to the newest message slk shows, until the next stamp is heard: a
  send he makes before any stamp comes, and Slack refuses, loses its
  text to a message of his with the same words from that stretch. The
  other side of the same window keeps sent text: a stamp heard while
  the clock was behind puts Slack's clock too far ahead once the clock
  is set right, and until two more spans have begun the echo of a send
  passes for older than its Enter, shown or read at quit. That needs
  stamps ten minutes apart, so in a quiet workspace it can be hours.
  Two stamps heard long after they were made (an hour late, say), more
  than ten minutes apart with no fresh stamp between, push the good
  reading out, since each begins a span however far behind it puts
  Slack's clock; the bound is then too early by their lateness. The
  socket does not replay, so that takes frames read long after they
  came, twice. And one clock is read for every workspace, on the
  assumption that Slack's servers agree on the time.
- **The message of an earlier send emptied the box of a later one with
  the same words.** Two sends of the same words on their way at once,
  and Slack takes one: the other's text goes back in the box. Only
  `selfSend` kept the one message from counting as the refused send's
  echo, and it forgets a message that is five minutes old once 64 more
  were sent. Each send now keeps the messages that read as it does and
  turned out to be another send's (`draftSend.notIts`), noted wherever
  slk learns whose a message is
  (`TestShownEcho_TheMessageOfAnotherSendIsNotTheEchoAlsoOnceSelfSendForgotIt`).
  And a message that reads as a send still on its way is the echo of
  no failed send until that one is answered: the refusal of the second
  send, heard before the answer to the first, took the first's
  message, held or shown, for the second's, and nothing put the text
  back when the first's answer named the message
  (`TestSendAnsweredWithAnError_AMessageThatMayBeAnUnansweredSendsIsNotItsEcho`).
  The held echo's half of this was on main.
- **The echo of a failed send took the first letters of a line he had
  typed.** The text that was put back is taken out where it begins a
  line, and a line he typed since that began as the sent text did came
  first in the box: the echo cut its start and left the sent text
  standing. The sent text is now taken out where it is lines of its
  own, before a line that only begins as it does (`withoutSent` in
  `internal/ui/sends_landed_fork.go`), and a send remembers the failed
  text its own box carried at Enter (`draftSend.carries`). This was on
  main before this change; the walk found it at seed 252 of 1500.
- **The text of a failed send Slack had was saved as a draft at quit,
  and the next slk offered it again.** A slk started later does not
  know the send failed, so nothing took the text out of the box, also
  with the message in the conversation. At quit, once the drafts are
  saved, slk reads his messages in the conversation of each failed
  send whose text stands in a box, newer than the send, and takes the
  text out where one reads as the send does, by the rule of a message
  slk shows (`DraftsLessSentText` in `internal/ui/sends_quit_fork.go`,
  `takeSentTextOutOfDrafts` in `cmd/slk/shutdown_sent_fork.go`). The
  drafts that changed are saved again without it. The drafts are saved
  first, with the text in them, and the reads have 2 s for all of them
  together (`quitReadBudget`): a read that fails or is late changes
  nothing and the text stays in the draft
  (`TestQuit_AReadThatFailsKeepsTheText`,
  `TestQuit_AReadThatIsLateKeepsTheText`). Losing his words is worse
  than offering them once more. With no failed send in a box Slack is
  not asked. One read asks for the conversation's 200 newest messages
  (`quitReadLimit`); a conversation that got more since the send keeps
  the text. slk hears no answer to the save at quit, so it marks each
  conversation it asks about as one whose draft at Slack it does not
  know: a box the read empties is then discarded at Slack, where the
  draft the save just made would otherwise stay
  (`TestDraftSentElsewhere_QuitAfterARefusedSaveLeavesNoDraftOfTheSentText`).
- **Text the page typed where the box had got text since the page
  looked made the box hold the shared text twice.** The merge of a
  page's write kept both whole texts, one under the other, for any two
  changes at one place. When the text both held was a failed send's,
  put back, the echo took one copy out and the other stayed for Enter
  to send. `compose.MergeText` now applies both of two texts typed at
  one place of the text the page started from: the box's goes in
  first, then the page's, and that text stands once. The order is the
  same whichever of the two is on the terminal, and the walk's model
  says the box's exact text after such a write (`swPageType`).
- **A draft sent from another device and typed on here was saved as a
  new draft with the sent text in it.** The box of a draft slk listed
  holds the draft's text and what he typed after it. When another slk
  or the Slack app sent that draft, Slack refused this slk's next
  write to it (`draft_already_sent`), the engine made a new draft of
  all the box held, and every device that listed the drafts got the
  sent text in a box. The engine now ends that save with
  `core.ErrDraftSent` and makes no draft
  (`cmd/slk/drafts_sent_fork.go`); a draft that was deleted is made
  again as before. Slack says the draft was sent and not what it went
  out as: the other device may have written its own text over the
  draft first, and then the text in this box was never sent. So the
  text slk knew the draft to hold is kept as the text of a send whose
  answer was lost (`internal/ui/drafts_sentelsewhere_fork.go`): it
  stays in the box, and leaves it when a message of his that reads as
  it does, newer than Slack's last change of the draft, comes on the
  socket, shows in the conversation, or is read at quit. What he typed
  after it stays, and the next save makes the new draft of what is
  left. A list of the drafts that no longer shows the draft, told by
  the draft's id, starts the same watch, also for a conversation whose
  save is on its way: the list takes the draft's row away, and the
  save's answer could no longer tell the sent text by it
  (`TestDraftSentElsewhere_AListThatLandsWhileASaveIsOnItsWayStartsTheWatch`).
  When the message shows and the box is then empty, slk forgets what it
  believed of Slack's draft, which is another device's if there is
  one; it keeps the mark that it does not know, set by a save of the
  box whose answer was lost, and discards that draft
  (`TestDraftSentElsewhere_ASaveWithItsAnswerLostIsDiscardedWhenTheMessageShows`).
  Text that went out in no
  message stays and is saved as a new draft
  (`TestDraftSentElsewhere_TextThatWentOutInNoMessageStays`). The save
  at quit has no tick after it: refused that way it is made again at
  once, with all the box holds, and quit asks Slack for the message
  with its other reads and saves the draft again without the sent text
  (`TestShutdown_ADraftSentElsewhereIsSavedAgainAtQuitAndToldToTheApp`).
  `internal/draftmodel` tells a sent draft from a deleted one
  (`SaveSent`), and the engine's walk holds the engine to it.
- **A draft he typed on in one slk and saved, then sent from another
  slk that still showed its older text, took what he typed on with
  it.** The post names the draft and the stamp slk holds of it
  (`current_draft_last_updated_ts`). The engine took any refusal of
  those fields the same way: it posted the message without them and
  deleted the draft, the words typed on the other slk with it, and
  that slk's box, which held exactly what Slack last held, was emptied
  by its next list. The order of two slks that showed it ended "t501,
  which he neither sent nor deleted, is in no box and in no draft: it
  is lost". He pressed Enter on text he could see, so the message
  still goes out, and a draft that changed under it now stays
  (`deleteUnlessChanged` in `cmd/slk/drafts_changed_fork.go`); a draft
  that is gone or sent is deleted as before. The draft, and each box
  that shows it, keeps the words that went out beside the ones that
  did not, and he cuts them: the walk's sentence that no box holds a
  word of a message Slack took allows these words there and nowhere
  else (`SentBesideDraft` in `internal/draftmodel`). The engine
  forgets the draft, so a later save from the slk that sent meets it
  as another device's and says "Replaced a newer draft from another
  device" when it writes over it. It forgets the draft as soon as the
  fields are refused, whatever the post without them answers
  (`forgetChanged`): where that post's answer was lost, the text went
  back in the box, the message's echo emptied it, and the tick's
  discard deleted a draft the engine still knew, by its id
  (`TestSendWithDraft_ADraftChangedElsewhereIsForgottenAlsoWhenThePostFails`).
  One change is slk's own: a save of
  the draft whose answer never came. Slack's draft then holds text of
  the box the message came from, and left there it would come back
  into the box, so the engine remembers the text of each update that
  went unanswered and, when the post is refused after one, lists the
  drafts and deletes the draft when it reads as one of them
  (`TestSendWithDraft_ADraftChangedByAnUnansweredSaveOfSlksOwnIsDeleted`).
  A list that fails leaves the draft. Assumed and never captured:
  Slack answers a post whose stamp is older than the draft's with
  `draft_has_conflict` and posts nothing. The code is from Slack's
  public `chat.postMessage` docs, as
  `docs/superpowers/specs/2026-11-25-slack-drafts-sync-design.md`
  says; the engine's tests and both walks' fakes answer that way. If
  Slack marks the draft sent whatever the stamp says, this change does
  nothing and the loss is as it was. If Slack answers
  `draft_has_conflict` where nothing he typed changed the draft (a
  stamp Slack moves itself, or one the Slack app moves without
  typing), the sent text now stays as a draft and the next list puts
  it back in the box, to be sent a second time: upstream's delete hid
  that. The engine logs each refusal with its code
  ("chat.postMessage: draft refused (draft_has_conflict), sending
  without it"), so the debug log of a slk in use says whether it
  happens.
- **A reaction, a status text, a press of a button on an attachment,
  a join, or a mark as read or unread made while a switch of workspace
  was on its way went through the workspace being switched to**, as
  the four calls above did. The `App` is given these calls with the
  workspace as their first argument (`core.CallsIn`, `SetCallsIn`) and
  reads the workspace slk shows on the update loop: at the key for a
  reaction, a press, a join and a mark as unread (`MarkUnreadMsg`
  carries it, as a send's message does), and when the call is asked
  for, which is on the update loop, for a status text and a mark as
  read. `cmd/slk`'s functions ask `router.ByID` and were written from
  upstream's closures, which stay in `main.go` and are no longer
  reached; `TestUpstreamsClosuresAreAsWorkspaceCallsForkCopiedThem`
  holds these eight as well. For a workspace removed since the key a
  reaction and a press answer an error, where upstream's reaction
  answered that all went well, and a join and a mark as unread answer
  that they failed. `TestCallsThatChangeSlackNameTheWorkspaceOfTheKey`
  makes each call in one workspace and runs it once slk shows another.
  A mark as read that was staged and is flushed after a switch of
  workspace goes to the workspace slk shows at the flush: the staged
  mark names no workspace. Still asking the router when they run: the
  presence and do-not-disturb menu's calls, the typing indicator, and
  the reads (`callsThatReadTheActiveWorkspace` and the channel
  service's fetches, one of which marks the conversation read as it
  loads it).

The breaches it found that are not fixed yet are the rows of
`sendWalkKnown`. With a row listed the model
expects what slk does today; `TestSendWalk_KnownBreachesAreStillThere`
runs each row's shortest run and fails once slk no longer does it, so a
fixed breach cannot stay listed. One row is listed, found by the
orders of two slks once a save to a sent draft made no draft:

- **The text of a draft sent elsewhere is saved again here until its
  message shows.** With the socket late, or the conversation not on
  screen, slk has not seen the message the draft went out as, and a
  list that no longer shows a draft does not say whether it was sent
  or deleted, so slk keeps saving what the box holds. Another slk that
  lists the drafts meanwhile gets the sent text in its box, and Enter
  there sends it a second time.

Four tests keep the walk whole
(`internal/ui/sendwalk_complete_fork_test.go`): each fails, and says
where to add the row, when `internal/ui` gains a place that sends
(`TestSendWalk_KnowsEverySendSite`), a service a send or a draft goes
through gains a call (`TestSendWalk_KnowsEveryServiceCall`), the page
gains an action (`TestSendWalk_KnowsEveryPageAction`), or the state a
draft lives in gains a field (`TestSendWalk_KnowsEveryFieldOfADraft`).
`TestCallsNameTheirWorkspace` (`cmd/slk/activeworkspace_fork_test.go`)
holds the calls that read `router.Active()` when they start to a list
that only shrinks.

A known limit: the send call has no deadline (`cmd/slk/main.go` calls
`sendWithDraft` with `context.Background()`), so a send whose answer
never comes stays "sending", keeps lists out of that one box, and
holds the draft engine's lock on the conversation, until slk restarts.
A deadline belongs on the call itself, where the answer then always
comes, as a failure; it is not part of this change.

Left out of the walk, each with its row in those tables: a send with
files, a slash command, the Drafts view's delete, and what goes to a
Claude Code session. The walk's workspace router is a stand-in for
`cmd/slk`'s (one string, set before the `App` hears of a switch).

Rejected:

- **Not sending when the draft changed under the send**, and putting
  the newer text in the box with a line that says so: he pressed Enter
  on text he could see, and a send that does not happen is the larger
  harm. The newer text is not lost either way once the draft stays.
- **Deleting the draft when all it holds is in the message**, with no
  memory of slk's own saves: a save of slk's whose answer never came,
  followed by a delete in the box and Enter, leaves a draft with text
  he deleted, and the next list would put it back.
- **Taking the text out of the box as soon as Slack says the draft
  was sent.** The other device may have written its own text over the
  draft before sending it; the text in this box was then never sent,
  and taking it out loses it. Built first, and the orders of two slks
  failed on it.
- **This machine's clock as the bound for a shown message.** A clock
  ahead of Slack's hides the echo and one behind makes an old message
  of his with the same words the echo.
- **The newest message the pane shows at Enter as that bound.** Built
  first. It is Slack's own time, but of whatever the pane holds: a
  pane that lacks a stretch of the conversation puts the bound before
  messages of his that are older than the Enter, and one of them with
  the send's words emptied the box of a send Slack refused.
- **The newest stamp slk has heard from any source as that bound.** It
  is Slack's time and older than the Enter, by as long as the
  workspace was quiet: after an hour without a message, any message of
  his from that hour that slk had not heard of still passes. Carried
  forward by this machine's clock it is the reading slk uses.
- **The stamp of Slack's refusal.** A refusal carries none, and a send
  whose answer was lost carries nothing at all.
- **Telling the echo by an id slk gives the send** (`client_msg_id`,
  which Slack returns with the message). It would be exact, and the
  time bound could go. Not done here: the id has to pass through the
  send call, the answer with an error, every load and the cache, most
  of it upstream's.
- **Writing the failed sends down for the next slk**, so it could
  watch for their echoes: the cache holds no unsent text
  (`TestCacheHoldsNoUnsentText`), and the read at quit needs no state
  that outlives slk.
- **A time limit for each read at quit.** Quit would wait that long
  for every box with a failed send; one limit for all of them bounds
  the wait, and the drafts are saved before it starts.
- **Dropping the text at quit when the read fails or is late.** The
  message may not be at Slack, and the draft is then the only copy.
- **One walk under the real `App`, engine and client, with a fake of
  Slack's HTTP API.** The services that join them are closures in
  `cmd/slk/main.go`, upstream's, inside `main`; reaching them from a
  test means moving that wiring. Two walks that share one model cost
  no upstream line.
- **A time limit on a send that is on its way**, after which a list may
  restore again: tried at two minutes, it puts the sent text back when
  the send is answered later than the limit. The gate's 150 seeds do
  not reach that (the first seed that does is 391), so a written run
  holds it: a list that lands minutes after Enter.
- **Marking a conversation as not in step when its send fails, without
  putting the text back**, so the tick settles it: with the terminal's
  box emptied at Enter, the tick would discard Slack's draft, the only
  copy of the text left. It is marked now that the text goes back.
- **A workspace argument on upstream's `Send`, `Edit`, `Delete` and
  `SendReply`**: every fake in upstream's tests writes those signatures
  out, and each upstream merge would meet the change. The fork's
  fields sit beside them, and a bundle that sets only upstream's field
  is called as before (the demo, the tests).
- **`tools/behavior-test.sh` for this**: a container per run, seconds
  each, where the walk makes 150 runs in the time of one.

## One contract for every message box

The page has four boxes he writes a message in: the reply box, the
channel's, the edit box and the Claude Code panel's. Each was built in
its own file, and each fault found in one (the caret lost on a press of
a tick box, a box that stays tall after a send) was fixed in that one
and held by a row in that one's check. The other boxes were never asked
the same question.

- **The table** (`tools/pagetest/boxes/table.mjs`, `messageBoxes`). A
  row for each box: the line of the page's code that makes it, its
  field, its frame, its send control, every other control that belongs
  to it and what a press on each does, how many lines it rests at, and
  what it does by design where a rule cannot apply (the edit box ends
  when slk shows another thread). `static.mjs` reads the page's scripts,
  markup and Go for every way a text box is made (a `textarea`,
  `makeBox`, `contenteditable`) and fails on one no row names, saying
  to add it. A text box that is no message box (a form's field) is a
  row of `otherTextBoxes`, with why.
- **The check** (`tools/pagetest/box-contract.mjs`). Each rule is
  written once, as a function of a row of the table, and run over every
  box: the box rests at its lines, grows as text wraps, shrinks when it
  is deleted, and is back at rest after a send; a placeholder alone
  never makes it tall, and its words fit the line or are cut at a
  word's end with an ellipsis (`fitPlaceholder`, box.js: Chrome draws
  no ellipsis of its own in a field that has the cursor, and counts a
  placeholder that wraps in the height the box is fitted to); it fits
  its text again when its width changes;
  text, caret and cursor are kept as its height changes; a draft comes
  back as high as it was typed; it keeps what he typed when its part is
  hidden and shown, drawn again, switched away from and back, and
  across a reload; after a send its controls are at once as before he
  typed; the send control keeps its corner at every height; text
  scrolled out of view above it fades at the box's top; a press on
  each control leaves the caret where it was; and at 960 by 520 and 760
  wide the box, its controls and its hints are whole or gone. It also
  fails on a control in a box that the table does not name. A new box,
  or a new control in one, is a row or a line of the table and gets
  every rule.
- **Known breaches** (`known`, in the check). A row that fails on main
  for a fault another branch is fixing is listed with that branch. It
  passes while the breach is there and fails once the row holds, saying
  to take the line out, as `sendWalkKnown` does for the walk of sends.

One Chrome runs all of it: three stubs (a thread, a channel, a pinned
thread with a session), the four boxes one after another.

Rejected: a registry in the page's code that every box signs into
(the table's facts would then be read from the page). Three branches
were changing the boxes' files when this landed, and the static rule
already proves the table complete without touching them; when the
boxes share one routine for their height (`slk.fitToText`), the
registry can ride on it. Rejected: the same rows added to each box's
own check, which is how the boxes drifted apart. Rejected: a Chrome
for each box, four slots for what one does.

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
- **`n`, `f`, `w`, `[`, `]` and `u` on the page's pinned threads** (t3
  look, "Pinned threads" below) mean New thread, pin or unpin, snooze or
  wake, the previous and next pinned thread, and Undo while a move's
  toast shows, where slk's terminal binds them to the next search match,
  full screen of the focused pane, opening the page, narrowing and
  widening the sidebar, and the Activity view's unread-only filter (the
  page's Activity view keeps its `u` while no toast shows). This breaks
  the page's rule that a key means what the terminal's means, and is
  provisional: each is one line of `slk.pinned.keys`
  (`look-t3-pinned.js`), and the terminal's keys are unchanged. `n`
  keeps "Older match" while the search in the conversation is open.

Why: these keys are in daily use in the fork, and its docs and help
overlay already name them. Rejected for now: retiring `t` for upstream's
`f` (they differ: `t` keeps the sidebar and works at any width), and
moving the fork's keys to free upstream's, which changes keys people
already press.

## Whole or gone at every screenshot

One rule of the page is that what is on screen is whole or gone: a hint
of the key line with its key and its label inside the line, a button or
a field inside the window and every box that clips it, a toast likewise
and never over the selected message's bar of actions, an open layer
inside the window.
Faults of this kind were found one at a time, by eye, each in the one
size and state someone happened to look at.

`lib.mjs` now reads the page for that rule each time a check takes a
screenshot (`b.shot`, `WHOLE`): the checks already stop at the states
worth a picture, so the rule rides on them and needs no Chrome of its
own. It costs a few milliseconds a screenshot (the tally is the INFO
line "whole or gone" at the end of each check). A box that scrolls cuts
nothing, since what it hides is a scroll away; a box with overflow
hidden or clip does. A breach is worded by what is cut and what cuts
it, by id or first class and never by a message's id or its text, so
one fault reads the same in every check.

A breach fails the check that took the screenshot, unless a row of
`tools/pagetest/whole/known.mjs` names it at that screenshot of that
check, with what the reader sees and the branch that fixes it. The
same breach at any other screenshot fails, so a known fault hides no
new one of its kind. Once the screenshot no longer has the breach the
check fails and says to take the row out, as `sendWalkKnown` does; a
row whose breach does not show every run says why (`sometimes`), and
its absence fails nothing.
`PAGE_TEST_WHOLE=record` judges nothing and writes every screenshot's
breaches to `whole.jsonl` beside the screenshots, which is how the list
is made. Only the default look is judged: the list is made in it.

When the pass was written it read 781 screenshots of 65 checks and
found two faults, each at one screenshot: a hint of the key line cut at
the line's end after the pinned sidebar's edge was dragged wider
(`resize`), and "? All keys" pushed past the window's edge at 760 px by
the toast of a refused copy (`copy`). The second went with a landing
that changed the key line while this one waited. The first showed in
some runs only (a drag of the edge did not fit the hints again, and a
toast that came after it did), which is what a row's `sometimes` is
for; it is fixed (the key line listens on `slk.onWidths`), so the list
starts empty.

A toast is the pinned move's, the key line's word or a card in the
corner. It may lie over the selected message's lines under the bar,
where `place` in `toasts.js` puts it ("Confirmations are toasts" below,
"What it covers"). The rule first said "never over the selected
message" and read the first two only: that failed the pinned move's
toast in the very place the cards have by design (`notice-toast`), and
keeping it would have made a toast's place depend on the height of the
selected message. `toasts` checks the rule itself: a stand-in for each
of the three fails over the bar and passes 4 px under it.

Not covered: the control the reader pressed with the pointer, which a
toast also keeps clear of (`toasts.js` keeps it to itself;
`confirmations` checks it); a state no check takes a picture of; text
cut inside its own box (an ellipsis is meant, a clipped line is not,
and the geometry does not tell them apart); the clipped pictures three
checks capture themselves (`groups`, `row-actions`, `theme-css`)
instead of through `b.shot`. Rejected: a check of its own that walks
the states again, which is a second Chrome for pictures the first
already stops at; and a pass after every key and press, as the layer
rule runs, because a menu half way through opening is cut for a frame
and that is no fault.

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

## The thread page: slk as a web page of its own

The page's T3 Code look, the pinned sidebar beside the open thread, is
called T3Slack. Its mark, a pixel spool of thread with a face, is one
file, `internal/gui/assets/t3slack.svg`, and that file is its source: a
16 x 16 sprite, one path per colour, each pixel a 1 x 1 square. The page
names it as the tab's icon in both looks (index.html), so Chrome asks
for it under the token path and no longer asks for `/favicon.ico` at the
address's root. The sidebar's top draws the same file inline (mark.go),
then the name and the workspace; inline rather than an `<img>`, so no
request lands late and moves the rows under it. It shows at 16 px, a
whole number of device pixels per sprite pixel at 1x and 2x, so it
stays crisp.

`W` in normal mode shows slk as a web page of its own, in a
terminal-browser pane split beside slk (`w` opens the same page in the
reader's own browser, the road the reader uses; see below), so messages read in proportional
type: slk's channel list, the conversation in its messages pane, and the
thread open in its thread panel. The page follows slk: a new message, an
edit, a delete or a reaction updates it, and moving slk to another
conversation or thread switches it. From the page one can open a
conversation or a thread, reply and send, and act on any message it
shows: react, edit, delete, press a button, open a link, mark unread.
Each action runs slk's own path for it, and slk keeps running in its own
pane. Reading on the page counts as reading in slk.

How it looks (`internal/gui/assets/page.css`):

- One text column, 560px at most, with each message's clock time in a
  column of its own at its left and the author's name over the body: no
  avatars and no rules between messages. The header says "#channel",
  "Thread from <author>" and the reply count. A divider names each day, the thread's
  first message's too, so a time is only ever a clock time. The clock
  follows `timestamp_format` as the terminal's margin does: a 24-hour
  format shows "14:07" with no AM or PM.
- A run of messages by one author shows the name and AM or PM once. The
  page groups by `core.Continues`, the rule the terminal's panes group
  by (the same author, the same day, under five minutes apart); as in
  the thread pane, the parent and the first reply never form a run.
- Two looks, named by the root's `data-look` (`look-t3.js`). **t3**,
  the default (`look-t3.css`, `look-t3-inbox.css`), is drawn after T3
  Code's design: the system's face (San Francisco on a Mac) for words
  and its monospace for code, T3's palette, radii and row sizes, a name
  and its time on one line over the body, and light and dark: it
  follows the system's setting until Ctrl+Y picks another theme: light,
  dark, or a theme file ("Theme files for the thread page"). **slk** is
  the page's first look, `page.css` and the feature files alone: Avenir
  Next for every word and Menlo for code, through the `--body-face`,
  `--label-face` and `--code-face` properties, dark unless a theme file
  colours it. Ctrl+E switches looks; both
  choices are kept in a cookie when the browser allows one, and the
  page works the same without it. A cookie because the browser keeps
  localStorage per port and slk's page server takes a free port each
  time slk starts, so a stored choice was lost at every start; a cookie
  is per host, works over plain http, holds only the two words, and the
  server never reads it. Every t3 rule sits under
  `[data-look="t3"]` and changes no markup, so the slk look is what it
  was. `look-t3.css` draws the page's frame, messages and box; the
  parts added after it have t3 files of their own, by where they sit:
  `look-t3-panels.css` what opens over the page (shades, menus, panels,
  the image viewer, every question), `look-t3-list.css` the channel
  list's own controls (New message, the Direct messages' order, the
  filter, status and presence), `look-t3-column.css` what sits in a
  column (pins and bookmarks, search in the conversation, full screen,
  an App Home, the fold, the draft preview, files in a box),
  `look-t3-keyline.css` the command line and toasts, and
  `look-t3-inbox.css` the Inbox and the agents strip. One shape per
  kind: a menu is a 12px card of 32px rows with the keyboard's row
  filled, a panel is Jump's 16px card, a question is a notice with the
  amber edge and its one main answer blue. The `look-t3-*` files load
  before `look-t3.css` (the page loads its files in name order), so a
  rule in them that must win over `look-t3.css` names its element more
  closely. In both looks bold is brighter and heavier than body text,
  and every text is 4.5:1 or more against what is under it in t3's
  light and dark (`look-t3.mjs`, `look-t3-inbox.mjs` measure each in
  the browser, and `PAGE_TEST_CONTRAST=1` measures every text in every
  t3 screenshot a check takes). `tools/page-test.sh` runs every check
  in the default look; `PAGE_TEST_LOOK=slk` and `PAGE_TEST_THEME=dark`
  run them in the other look or theme, and a check whose sizes are a
  look's own expects each look's. Known in the slk look and left as it
  is: a toast in the key line clips the tails of g, p and y (its box is
  as tall as its type); the t3 look gives it room.
- Colours: blue against amber. A mention is a filled blue chip, a link
  is underlined blue, and the reader's own reaction is amber with the
  word "you".
- Not drawn: a diff's added and removed lines and a code block's file
  path (Slack's code blocks carry neither, and the page guesses
  neither), a mention of the reader, and an attached file's kind (slk's
  attachments carry its size, not its type).

How it runs:

- **`internal/gui` holds the page and no terminal code**
  (`TestPageHoldsNoTerminalCode` names the one function it shares).
  `Thread` is one thread's messages and the name and emoji lookups they
  need, `Box` what the reply box needs, `Outcome` where an action the
  page sent stands; `Store` renders each to the HTML of a named part
  and wakes its listeners when a part's HTML changed; `Server` serves
  them. A program with no terminal interface could feed the same
  `Store`.
- **The store holds named parts, each with its own version**: `head`
  (the column header), `thread` (the messages), `box` (the thread a
  reply goes to, slk's draft, why the box is off) and `outcomes` (where
  the page's actions stand); the list, the channel view and the actions
  on messages add `list`, `channel-head`, `channel`, `channel-box`,
  `links`, `emoji`, `edit`, `gone`, `more` and `forward`, each
  described below. A part's
  version moves only when its HTML differs from the one held, so a
  refused send moves `outcomes` and re-renders nothing else. Each part
  has one `Set` call in `internal/gui` and one feeder in `internal/ui`
  (`pagePart`, listed in `threadPageParts`) that compares a small key of
  what it last fed, so a cursor move feeds nothing.
- **One hook feeds it, and only for a reader.** `App.Update` calls
  `followThreadPage` after every message. Until the first `w` or `W`, and
  whenever no page holds the event stream open (`Store.Reading`), it
  returns at once and renders nothing. With a page reading, each part's
  feeder compares its key with what it last fed; the thread's is the
  thread panel's channel, thread and `ContentVersion()` (and the day,
  for "Today"), and it calls `Store.SetThread` on a difference. `ContentVersion` (`thread/contentversion_fork.go`) moves
  on every path that has the terminal pane draw a message again
  (`dropCache`, `invalidateLayout`, `markStale`) and not on a cursor
  move or a scroll, which move only `Version()`. A focus change,
  turning reaction navigation on or off, a theme change and an arriving
  image move it too, so each renders the thread for a reader (3.9 ms at
  1,000 replies); the store wakes the page only when a part's HTML differs. A page that starts
  reading has the store signal the App's channel
  (`Store.NotifyReaders`); the first `w` or `W` starts a command that waits on
  it (`listenThreadPage`), so nothing runs before, and
  `reduceThreadPage` waits again. The Update the signal brings feeds
  the reader every part as it is, even when it is what was last fed,
  since a reload finds the store emptied, and then says so
  (`Store.Fed`). The store starts empty, empties every part (and moves
  its version) when the last reader leaves and keeps none that a `Set`
  was rendering as it left, so a page that connects never shows a
  thread from before. A page that connects after that (a reload, a
  reconnect) is told the versions only once fed, or after a second
  (`feedWait`) if slk is too busy to feed: told them at once, it read
  every part empty, dropped its selection and its place, and opened
  again at the newest message when the feed came. A `Set` renders
  before it returns and keeps only the HTML, so the panel's live maps
  are read on the UI goroutine and nothing is copied. Measured on a
  1000-reply thread: a cursor move with the page open cost 4.2 ms when
  every move rendered the thread (3000 replies: 11.7 ms), and costs
  0.64 µs now, 0.50 µs with the page closed;
  `BenchmarkThreadPageCursorMove` keeps it.
- **The server starts on the first `w` or `W`**, on a free port of `127.0.0.1`,
  or on every interface at the port of `SLK_THREAD_PAGE_ADDR` when a
  relay names one (see the URL host below), with every path
  under a random 128-bit token, and stops when slk exits. slk sends
  what changed as commits: each is one update of slk's, with every
  part it changed, slk's place counter, and who made it (`by`: the id
  of a request of the page's, `terminal`, or nothing). The event
  stream (`events`, server-sent events) names the last commit
  (`event: commit`, `{"version":12}`); the page fetches every commit
  after the last it applied in one request (`commits?since=N`) and
  applies each in its own `slk.watchTyping`, in order, so one update's
  parts are never split across applies and no part rendered before a
  change lands after it. A page further behind than slk's log (16
  commits), or one that comes back after the last page stopped
  reading, gets a snapshot: every part, by no one. Before this, the
  page fetched each part on its own (`part/<name>`) as the stream named
  its version, so one switch of slk's woke the stream ten times and
  the page could apply its request's outcome in one batch and the new
  conversation in the next, which held the keys after his own switch
  (`chosen.mjs`, Enter in the list) or blessed a stranger's change. It swaps
  in only the messages that differ, so loaded images stay, keeps the
  reader's place, and stays at the newest message only when the reader
  was already there.
- **One update is one commit, and each commit names its author**
  (`internal/gui/commits.go`, `threadpage_commit_fork.go`). The page
  decides whether a key acts by asking whether the reader made the last
  change of what his keys act on, so it must see each change of slk's
  whole, and who made it. The store is batched from the first `w` or `W`:
  a `Set` holds its part until `followThreadPage` commits at the end of
  the Update, which moves the store's version once, keeps the commit
  (its version, its author, slk's place counter before and after it, the
  HTML of each part it changed) and wakes the stream once. The counter
  is a pair, `{"process","n"}`: a random id slk draws at start and a
  number that starts at 0, so a counter from before a restart of slk
  never matches one after it, even at the same number. The author is the id of the
  page's request the Update handled, or whose commands answered with
  its message (`pageCausedMsg`), `terminal` for a key or mouse message
  of slk's terminal, and nobody for anything else. slk's place
  (`pagePlace`: workspace, conversation, open thread, view and the
  app of a Home, the page's form and its step, the page's edit, and
  every move slk keeps to make later: a thread close an upload put off,
  a permalink's pending navigation, a startup link's and the finder's,
  and a conversation slk asked Slack to open, which it switches to when
  Slack answers)
  moves a counter in the commit that changed it. A deferred move is in
  the place because the page must hold from the moment slk takes it on,
  not only when it lands; `TestDeferredMovesArePartOfThePlace` walks
  `App` and the ui structs it holds, and fails on a field whose name or
  type says it holds something for later (pending, later, after,
  deferred, queued, scheduled, inflight) that is neither in `pagePlace`
  nor on its list of fields that are not moves, each with its reason. It
  skips the place itself (`threadPage.place`, the copy as of the last
  commit). A field named otherwise escapes it. The stream's event `commit`
  says the last version; `commits?since=N` answers every commit after N,
  in order, from a log of the last 16 that exists only while a page
  reads, or one snapshot of every part with no author when the log does
  not reach back (a reconnect after the last reader left moves the
  version past the log). Measured in the parity world: a conversation
  switch from the page was 10 wakes and 11 part fetches over six
  updates, and is now 2 commits; the largest part, a channel of 1,000
  messages, is 114 KB at the page's window of 200 and 568 KB scrolled
  through all of them, so the log holds at most about 9 MB more than
  the store. Rejected: per-part versions with `X-Versions` (the page
  applied halves of one update apart, and mixed two in one apply), and
  one merged set of parts with one author over the span the page
  missed (two authors in the span made it say nobody, and it could not
  tell the page which change was whose). No hook opens the batch: every
  `Set` runs inside an Update on slk's loop, so committing at its end
  is enough. Each row of `pageActions` that may move the place, in its
  own update or a later one, is marked `moves`, served to the page as
  `<meta name="moves">` beside `posted-alone`;
  `TestPageActionsNotMarkedMovesLeaveThePlace` does every parity row on
  the page and posts every action bare, and fails when an unmarked
  action moves the place. An action whose switch lands a step later (a
  link, back and forward, a row of Activity or Drafts, a pin, a pasted
  link, a Jump that joins first) stays pending until it lands
  (`landsLater`, `threadpage_lands_fork.go`): its commands' answers go
  through `landing`, which turns the switch into `pageSwitchMsg` carrying
  the outcome it settles, and settles with the last answer when no
  switch comes, a timer not waited for. So the outcome and the move are
  one commit, by the request. A form a run or a press of the page's
  opens comes from Slack's socket, not from the request's commands; slk
  ties it by its client token or its ask, and that commit names the
  request (`threadPage.tiedTo`); a press on an app's Home keeps its
  request's id on the click (`homeClick.pageID`) for the same tie.
  Measured before: each of these settled `done` one commit before its
  move. The redraw of a form the page submitted, with slk's own
  errors or the app's, names the submit, in its own update or a later
  one; a view update the app sends on its own names nobody. A view the
  app pushes or updates to after a submit it took comes over the socket
  like any other, so slk cannot tell it is the submit's answer, and
  names nobody. A terminal key's switch most often lands a step later
  too (Enter in the sidebar, ctrl+p, a workspace's number): while a page
  reads, `terminalCaused` (`threadpage_terminalcause_fork.go`, one hook
  in `App.Update`) holds the answers of an update that handled a key or
  click as `terminalCausedMsg`, down the chain for 10 s as the page's
  own chain, so their commits name `terminal`, with `age`, the
  milliseconds on slk's clock from the key to the moment the server
  writes the commit to the page (reckoned in the handler, not kept in
  the log, and the answer is `no-store`, so a commit read late or from
  a cache never looks fresh). The key's time is slk's clock when
  `App.Update` takes the key, before any reducer runs (one hook line,
  `threadPage.updateAt`), the same for the key's own commit and its
  chain, so the time slk spends on the key never makes it look newer.
  Known limit: slk stamps a key when its Update takes it, not when it
  is pressed, so a key that waits behind
  a stalled loop for more than the page's second, with a page action
  sent in between, looks newer than it is. A lower bound slk could
  prove instead, not built: read the terminal through a reader
  (`tea.WithInput`) that stamps each `Read`'s return; a key's bytes
  arrived after the previous `Read` returned, when that one did not
  fill its buffer. bubbletea does not say which `Read` a key came from,
  so the bound is exact only while one `Read` is outstanding. A timer,
  Slack's socket and a page request never start one, and the chain ends
  at bubbletea's own messages and at a timer, as a text cursor's blink
  would carry it on. Measured before: of the terminal's moves only
  opening and closing a thread and leaving Activity named the terminal;
  every switch came with no author. Rejected: naming the terminal for
  any update within a time of its key (a Slack message landing then
  would have been the terminal's). The page's own chain ends at a timer
  too: nothing the reader waits on comes through one (the presence wait
  and the mark flush settle by what their message names, and a toast's
  clear is no one's). **A move of slk's place is a request's only when
  the request was sent as one that may move it.** `commitThreadPage`
  sends a commit that moves the place under a page request's id only
  when the request is marked `moves`, or is a send or a reply whose text
  is a slash command (`pageActionMoves`, by `pageSlashCommand`, the
  test `pageCompose` runs the text with), or slk tied the commit to it;
  any other move in a request's update is no one's, and the page holds.
  The page enforces the same rule at its end, so one side's mistake
  falls on the other's hold. It came from gate 4: Slack's delete of a
  thread's parent while the reader's file uploads put the close off to
  the upload's answer, the reply's own update, which named the reader as
  the author of Slack's move (from the terminal, `terminal`). That close
  now runs as its own update outside every chain
  (`threadpage_closelater_fork.go`), and the flag that puts it off stays
  set until that update, so the place does not move in the upload's
  answer. The other places slk keeps a move
  to make later: `pendingLinkNav` (a permalink's message or thread, made
  when the conversation's messages land) is made in an answer of
  whoever opened the link: a mover's request (a press of a link button
  on an app's Home from the page is one), a terminal key, or no one
  for `slk open` and a startup link; `pendingFinderPermalink`
  is made in an answer of the finder's Enter, the terminal's; the debounced
  thread open of a cursor move comes after a timer, so no one's (the page
  holds).
  **A mover settles in the commit of its last move.** A link that names
  a message or a thread switches the conversation, then opens the thread
  when the messages land: the outcome waits for the navigation
  (`pageNavLanding`) and settles `done` in the update that ends it when
  slk shows what the link names (the message selected or the thread
  open); it fails with "slk went to another conversation before the link
  opened." when something else replaced it, and with "slk could not open
  the linked message." when slk dropped it unfound, where the terminal
  toasts. A press on an app's Home settles when its answers do, the same
  as a link, and a link it opens into another workspace goes to the
  browser, as Enter's does, and moves nothing. A form slk ties to a
  request settles in the commit that opens it.
  **Every page action names the place it was sent from** (`place`, the
  same pair as a commit's; an upload names it in its query), and slk
  refuses one that names another, with "slk moved; nothing was sent.",
  at the one entry of page actions, after it drops an unknown type and a
  resend of an id it took, and before any other check (`refuseOldCounter`).
  Without it a reply typed into one thread could land in another that
  slk switched to while it was in flight. The rows exempt carry
  `anyCounter` and its reason: the draft, its preview and the
  completion list write to the box of the conversation they name,
  wherever slk is, and showing slk's pane is herdr's, not slk's place.
  `TestEveryPageActionNamesSlksCounter` posts every row with six wrong
  counters and fails on a row that is neither refused nor marked.
  **A form with no client token** (a shortcut's or a slash command's
  form, which Slack opens with none) is tied to the page's ask only
  while that request is still pending; once it has settled, a form
  that comes is no one's. **Leave, hide and delete of the open thread's
  parent never move under their id.** `/leave`, `/close` and `/part`
  are slash commands slk refuses, so they move nothing. Hiding an
  author leaves the thread open. Deleting the parent from the page asks
  Slack, and the thread closes when Slack's echo of the delete comes,
  the same path as someone else's delete, so that close is no one's and
  the page holds once. Rejected: tying the echo to the delete by its ts,
  which needs a mover rule that depends on the message, shared with the
  page, to save one hold. `TestPageWireFixture` keeps
  `tools/pagetest/fixture/wire/scene.json`, the bytes the server sends
  for one scene of each kind, the same as the server, and the cases of
  the slash command rule (`wireSlashCases`), which the page checks its
  own rule against.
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
  images and requests and lets no page frame it (`frame-ancestors
  'none'`: the page only ever opens top-level), and `no-referrer` keeps the token out of linked
  sites' logs. Rendering costs time in proportion to the text: the quote,
  emphasis and `<...>` passes never scan a line again for each marker,
  so a bot's message cannot stall slk, which renders on its UI
  goroutine (`TestMrkdwnWorstCasesRenderFast`).
- **A panic in rendering stays on the page.** Every part renders
  through `Store.render`, on the UI goroutine, and it recovers: the
  part says slk could not draw it and slk goes on. The only other
  `recover` in the package is `MentionedChannel`'s, which renders one
  message to check an action; the server's handlers run under
  `net/http`'s own.
- **The pane** opens through alt+o's split (`OpenPane`), running
  `[herdr] browser_command` (default `terminal-browser open`, in
  terminal-browser's default presenter) on the page URL. slk remembers
  the pane: a second `W` finds it (`pane.get`, or `pane.focus`) instead
  of opening another. `W` and a clean quit let go of the pane by one
  rule (`slkOwns`), from what `pane.process_info` says it runs in front
  of its shell: slk closes it only when it still runs the browser on
  the page or is a bare shell (the browser was quit); any other pane is
  the user's, and slk leaves it and forgets it. The quit waits on herdr
  for a second at most (`threadPageCloseWait`) and past it leaves the
  pane open, so a herdr that does not answer cannot hold the quit for
  the 5 s of each call's timeout. `W` reveals a pane still
  on the page, and otherwise opens the page in a new one. **The pane takes focus only when slk's tab is viewed**
  (`PaneViewed`): a focused `pane.split` in a hidden tab made that tab
  herdr's focused one when measured, so a `W` an agent sends to a
  hidden slk would pull the user's view away.
- **`w` opens the page in the reader's own browser** (on the Mac,
  Chrome, its default for http): `openThreadPageInBrowser` starts the
  server `W` starts (`startThreadPage`) and hands its URL, token and
  all, to the opener links use (`openURLCmd`: `$BROWSER`, in docker
  `tools/spool-open`, which the bridge opens on the Mac with `open`).
  It needs no herdr, and each `w` opens one more tab on the same
  address. Alt+W (show slk's terminal full size) and closing the page
  on quit belong to the pane road (`W`) only: in a browser window
  Alt+W zooms slk's herdr pane, not the window, and a quit leaves the
  tab open on a page that no longer answers.
- **The URL host is `localhost`.** It is the one name where Chrome on
  the Mac turns everything on: a secure context (the clipboard API), and
  WebAssembly, which a managed policy allows at `http://localhost` only.
  `127.0.0.1` is a secure context but has WebAssembly off, and
  `<backend>.orb.local` is neither. A native slk listens on a free port
  of `127.0.0.1` and names it `localhost`. In docker no port is
  published: each launch's bridge (`tools/host-bridge.py`, `page=`)
  listens on the Mac at a port free on both `127.0.0.1` and `::1` (so
  the browser's IPv6 try meets the relay and nothing else), passes
  `SLK_THREAD_PAGE_ADDR=localhost:<port>` into the exec, and relays
  each connection, bytes unchanged, to that port at
  `<backend>.orb.local`, where slk listens on every interface. The
  relay ends with the bridge, so with the launch. The URL, and the Host
  and Origin every write must carry, are the public address; a write
  that names `127.0.0.1`, another port or the container's name is
  refused (`TestWriteChecksFollowTheAddress`). Measured with slk's page
  server in a throwaway container behind a bridge: a page GET took 5 ms
  through the relay, an event stream held 30 s with its keep-alive
  arriving on time, and headless Chrome at `localhost` saw
  `isSecureContext` true, `navigator.clipboard` and WebAssembly, and its
  write was taken, while the same page at `127.0.0.1` had no
  WebAssembly and its write got "Wrong host.".
  Limits: a non-slk listener in the backend that holds the bridge's
  port makes `w` or `W` fail ("Failed to start the thread page"; a
  second press
  tries again on the same port); terminal-browser at `localhost` is
  untested.
  Rejected:
  - **`<backend>.orb.local` as the URL** (the page's first address):
    not a secure context, so no clipboard API or WebAssembly.
  - **Publishing ports on the backend.** The shared backend would have
    to be recreated, with every session in it stopped, and the range
    caps the number of pages.
  - **A standalone proxy on the Mac.** One more process to start and
    stop, where the per-launch bridge already runs.
  - **The page at `localhost` writing cross-origin to slk.** A second
    allowed Origin and CORS answers: a weaker check.

The frame (`index.html`, `page.css`, `page.js`):

- **Slots, empty until a part fills them.** A channel list (`#list`), a
  column (`#col-main`: the header, the messages, the box), a second
  column (`#col-side`) and the key line at the bottom. An empty slot
  takes no space (`:empty`), so the list and the second column cost
  nothing until a part draws them.
- **Width rules.** Inside a column the type and the time column follow
  the column's own width (container queries at 660px and 420px). The
  three layout choices are one line each: `slk.layout.besideFrom`
  (1280: a thread sits beside its channel from there, and takes its
  place under it) and `slk.layout.listNarrowUnder` (1000: the list
  narrows under it) set the frame's `wide` and `narrow` classes; the box
  is fixed at the column's bottom (`.dock`, a flex row that never
  scrolls); Ctrl+B hides the list when there is one.
- **The key line** names the keys that work now, read from the
  registries: the active mode's hints (writing in a box: Send, New
  line, Stop writing; in the list: the list's keys), else Move first
  and then the actions that apply, in their `order`: the selected
  message's, Close thread, and `h` and `l` named for where each goes.
  An action whose place on the line is not its place on the bar says
  so with `line`: More's is right after Reply. The order is the same in
  every column. A hint with an action is a button too.
- **A hint's place is its rank.** A narrow line drops hints from its
  end until the rest fit, so the order puts first what has no other way
  in: a mode's Esc before the box's Mention and Emoji, which the box has
  buttons for, and More before the actions its menu lists (Mark unread,
  the files' keys, Copy link). At 760 px wide, with the list shown, the
  line holds four or five hints (`scenes.mjs` checks it with a
  message selected and in a box).
- **Layers take the keys.** A question under a message (a Block Kit
  button's confirmation too), a menu, a
  picker, Jump, All keys and the image viewer each register with
  `slk.layer({name, rank, open(), mode})`. While one is open, the keys
  go to the open layer of the highest rank (`slk.top()`: viewer, then
  All keys, then Jump and the forward picker, then the menus and the
  emoji picker, then the questions) and to nothing under it: each
  layer's keydown listener starts with `slk.top() !== layer`, and the
  page's own keys, the list's, a view's and search's do nothing while
  any layer is open. A menu closes on a key it does not use and the
  key does nothing else; a picker or panel whose field lost the cursor
  takes it back on any key, and Esc closes it (`slk.keepField`). The
  top layer's `mode` is the key line. A key with Cmd (Meta) is the
  browser's in every layer, so Cmd+C copies. While a field has the
  cursor no page key acts. A menu or the emoji picker follows its message or
  button when the window's size changes, and closes when the new width
  hides it (a column the frame drops under 1280 px); before, the More
  menu stayed open, unseen, and Enter copied from a message nobody could
  see. `tools/pagetest/layers-keys.mjs` opens every layer and
  presses every page key over it, with `layers-keys-views.mjs` and
  `layers-keys-pinned.mjs` for the layers of a view and of the pinned
  sidebar, and `layers-keys-fields.mjs` does the same in every field
  (the `layers-*.mjs` checks share `layers/setup.mjs`: the stub, every
  layer and how it opens, every field; the keys checks are four
  because most keys close the layer under them and each reopen costs
  a third of a second or more, `layers/keys.mjs`).
  Before this, a click on an image opened the viewer over a delete
  question and Enter on the viewer's Close deleted the message, and
  the workspace menu switched workspace on a digit typed in the box.
- **One key, one meaning where the keyboard is, and it is the
  terminal's.** A key may mean different things in different places,
  as slk's do, but never two things in one, and the key line names the
  one it has there. `/` filters the list in the list, searches the
  conversation in the conversation's column ("/ Search here"), does
  nothing in the thread's column (slk's `/` searches only its messages
  pane), filters the pins view in it, and lists slash commands at the
  start of an empty box. Ctrl+R previews the draft in a box and reloads
  elsewhere, as Insert and Normal mode split it in slk. `m` marks,
  except over an app's messages or Home, where it switches the app's
  tabs, as in slk. Where a page key met a terminal key of another
  meaning, the terminal's wins.
- **A question never outlives what it asks about, by construction.**
  The page runs signed in to a real Slack, so "Delete this message?"
  left open after its message left the screen deletes a message nobody
  can see. Three rounds fixed this one hiding event at a time (a
  resize; then a click elsewhere and Enter off the buttons; then a
  thread slk opens, a scroll, a second question), and each round's
  checker found another event of the same class. So every question
  (delete, remove a preview, load held images and Trust, hide an author,
  join a mentioned channel, the Block Kit confirmation, the Drafts
  view's delete, an App Home button that asks first, the forward
  picker's question) goes through one
  primitive, `slk.ask` (`ask.js`), and keeps no state, key handling or
  key line of its own. A script declares its kind once
  (`slk.ask.kind(name)`, which registers its layer) and asks with the
  question's element, the message it asks about (or, for a view's row,
  a `selected()` test), where the question goes (`put`), and its
  answers as one table: key, label, button, the action it sends, what
  it does. `slk.ask` then holds these rules for every question:
  - **One at a time**: asking ends the open question.
  - **The check at answer time.** Every way to answer (a click, Enter
    or Space on its focused button, its letter) first checks, at that
    moment, that the question is in the page inside what it belongs
    to, at least half of it on screen inside every box that clips it,
    the window and, under a pinch zoom, the part of the page the window
    shows (`visualViewport`), its message still the page's selected
    message and drawn, and the question the top layer. If not, the question ends
    and nothing is sent. This is what holds the rule for a hiding event
    nobody thought of.
  - **Ending early**, so the screen never shows a question that cannot
    be answered: a MutationObserver on the whole page while a question
    is open (a part's refresh, the frame's column classes, the
    selection, a layer or a cover opening) and an IntersectionObserver
    on the question (a scroll, a resize) run the same check, and the
    question ends when it fails. A refresh takes the question off and
    puts it back; the stream keeps its place with it off, so one at the
    bottom of its stream would come back below the fold and end: one
    that was on screen is scrolled back into view instead.
  - **Late answers.** A question that opens on slk's answer (`x` asks
    slk about the message's previews first, a join asks first) opens
    only if the reader did nothing since asking (no key, no press, no
    layer or other question open, no cursor in a field; the ask's token,
    below)
    and its message is still selected and some of it on screen when the
    answer comes; then it scrolls into view. So it never takes a key
    meant for something else, ends another question, closes a menu or
    leaves a field. When it cannot open, nothing is asked and a quiet
    note under the message says to press the key again.
  - **One answer at a time per target.** While an answer slk took is
    still pending (no outcome yet, or `pending`), the same question on
    the same target does not open again, and a quiet note says why:
    asked again after a refresh, hide, load images, remove a preview,
    forward and the Drafts delete each sent twice. The target is the
    kind and its message, or what the question names (`target`: a
    Drafts row, a forward's destination, a Block Kit button, a mentioned
    channel). The answer's run posts at once, so `slk.ask` records the
    action id `slk.post` sends while it runs. slk refuses the same forward
    to the same conversation while Slack answers the first, too.
  - **Keys and the key line from the one table**: a letter answers
    from anywhere on the page while the question is the top layer and
    no field has the cursor; Enter and Space answer only for the
    focused button, and with Ctrl, Alt or Shift they do nothing; a
    letter answers only in the case the terminal binds (`Y` is not
    `y`); Tab and the arrows move between its buttons and stay in it;
    Esc and any other key dismiss it. The key line shows ↵ exactly for
    the focused button's answer, each other answer's letter, and Tab
    named for the button it goes to when an answer has no letter (Join,
    a Block Kit OK); each button's own key cap says the same, and a
    click on a hint does what its key does (a hint keeps the focus where
    it is on a press, since the line redraws on every focus change; under
    the forward picker's shade the line is dimmed and the shade takes the
    click). A focused answer button
    shows its focus ring however the focus got there, a click included.
  A question opens only on the selected message, so a click that asks
  (a message's bar, a Block Kit button, a mention, a Load button)
  selects its message first, as a click on the message does. The
  forward picker's question ranks just above the picker it sits in
  (`slk.ask.kind(name, { over })`), and the picker selects its message
  again when it comes back to the page after leaving it. `questions-answers.mjs`,
  `questions-lost.mjs` and `questions-late.mjs` walk `slk.ask.kinds`, so
  a question added later is walked as soon as it has an opener in
  `tools/pagetest/questions/stub.mjs` (until then they fail and name
  it, as they do for an opener whose question does not ask through
  `slk.ask`): each answer each way with the target in view, the key line for
  the focus on each button and off them, every way to lose the target
  (a resize to 760 and back, a thread slk opens at 1100 and at 760, slk
  switching the conversation, a part update removing it, a click on
  another message, `k` (which moves the selection while slk's answer
  is on its way, and dismisses an open question), a wheel or a script scrolling it away,
  another question on another message or the same one, the workspace
  menu opened by a click, a cover, the image viewer, the column's bottom
  edge cutting off three quarters of it or all of it with its message on
  screen, a pinch zoom, and for Load images the held image changing), the target lost and the answer in the same task, letters typed
  into the channel box, Enter and Space with Ctrl, Alt or Shift, a held
  key whose repeats come after the question opens, a second answer
  while the first is pending, and
  each loss while slk's answer is on its way. An answer way that asks
  afresh (Enter on a Block Kit button that has the keyboard again
  presses it) opens a new question on screen; the walk closes it before
  the next way, which would answer it and not the lost one. Every
  action POST of the walk is kept in `<shots>/questions-*-posts.jsonl`. Not covered: once a
  question has ended, its letter is a page key again (`y` copies the
  selected message's text, `1` switches workspace), as any key is with
  no layer open; and a question does not open on a selected message
  scrolled out of view: the key does nothing until it is back on
  screen.
- **One rule per class, not per case.** Round 4's two reviews found
  cases the earlier rounds had fixed one at a time; each was one case
  of a class, and fixing the listed cases left the next one open. So
  each class has one piece of code every case goes through, and one
  check that walks every case from the page's own registry, so a case
  added later is walked, or fails and names itself, without an edit:
  - **The target of a message action** (`target.js`).
    `slk.target.message()` is the message every key, menu row, button
    and panel acting on "the selected message" gets: the keyboard
    column's selected message while it is on screen by `slk.ask`'s rule,
    else nothing. A view or a cover hides the column's messages, so
    under the Home, Drafts, Activity, Threads, search or pins a message
    key finds none and does what the terminal does there. A layer
    opened for a message declares it (`target()`), and the layer system
    ends it as soon as that message is not the target (after any change,
    scroll or resize; a key or a press that comes first ends it and
    does nothing else). The shortcuts and forward panels, which cover
    the message, name it (author and an excerpt). Why: on the Home `U`
    marked a hidden message unread in Slack and `.` then Enter ran a
    shortcut on it. `targets.mjs` presses every key the page has and
    every key the terminal's `messageActingKeys` names under every view
    and cover, and walks every layer that declares a target through
    every loss `questions-lost.mjs` walks; the terminal's list and the
    keys each view keeps come from
    `tools/pagetest/fixture/keys/hidden-pane.json`, which
    `TestPageHiddenPaneKeysFixture` writes from the terminal's code and
    fails on when stale, and the parity table has a row for each
    message key under each view. Not covered: the page has no Activity
    `y`/`o`/`O`/`Alt+O`, Home `o`/`O` or Drafts `i` of its own (the
    terminal's views keep them; under the page's views they do
    nothing); `t` zooms the page's own thread under a view, where the
    terminal swallows it; the image viewer declares no target (it
    sends slk nothing). slk does not refuse a page action for a resize
    or a scroll: what slk shows has not changed (see the look report
    above).
  - **A field with results** (`slk.results`, `page.js`). Every field
    that shows what slk found for its text (the emoji pickers, New
    message, the list filter, Jump, the forward picker, the box's
    completion, search) numbers its queries, shows only the newest
    answer, and acts on Enter or a click on a row only while the rows
    shown are for the text in the field; while a query is on its way
    the field carries `aria-busy` and says "Searching…" after 150 ms.
    Why: Set a status posted the emoji of the search before the last
    letter, New message opened a DM with the previous match, the list
    filter opened the previous match. `results.mjs` walks
    `slk.results.fields` with a slow stub. Not covered: the pins
    filter and the command line's completion filter what the page
    holds, with nothing on its way, so neither registers; a click on a
    search result whose query the field no longer holds still opens
    it, as the result is labelled with its own query.
  - **A list that redraws** (`slk.rows`, `page.js`). Every menu and
    list keeps the keyboard's row by what the row is; once that row is
    gone the keyboard is on none until the next move, and Enter does
    nothing. A field's list keeps its row through another answer for
    the same text, and starts at the first row for new text. Why: the
    status menu redrew and Enter posted the row that took the old
    one's place. `rows.mjs` walks `slk.rows.lists`, redrawing each
    with its rows reordered, a row added above, and its row gone. Not
    covered: More draws once per open and per view, so nothing redraws
    it while open; the channel list keeps its own row by key (it falls
    back to a section's header, as slk's sidebar does) and does not
    register; a file pinned with no link is kept by its place.
  - **A held key** (`page.js`, Keys). The browser repeats a held key's
    keydown; one listener ahead of every other drops each repeat but
    for the keys that move: the arrows, PgUp, PgDn, Home, End, Ctrl+N
    and Ctrl+P, `j` and `k` with no layer open, the keys the open layer
    names in its `repeats` (`j`/`k` in the menus, Space in All keys,
    `h`/`l` in the viewer), and typing in a field the hold began in. No
    handler keeps its own `e.repeat` test. Why: a held Enter posted 16
    status changes, 16 jumps to a mark, 16 pins and 16 App Home
    presses, each found and guarded one at a time before. `layers-held.mjs`
    holds every layer's own keys, Enter, Space, Esc and Backspace over
    it, and every page key with a message selected, and expects one
    action at most, no second layer and no typed text (a held `i`
    opens the box once); it holds `j` in the thread, ↓ in More and a
    letter and Backspace in the box and expects them to go on;
    `apps.mjs`, `pins.mjs` and `presence.mjs` hold Enter on a Home
    button, a pin and the status form and snooze field. Not covered:
    the arrows go on in every layer, so a held ↓ in a question goes on
    moving between its buttons (it answers nothing).
  - **Every layer alike** (`page.js`). A layer declares `el()`, what it
    draws. One trap keeps Tab and Shift+Tab in the open layer's `el`
    (after a layer that takes Tab itself), stopping only where the
    browser's own order would (a row with tabindex -1, which the
    keyboard's row moves through, is no stop: a redraw of the list took
    the cursor off it, to the page); a layer of rank menu closes
    on a press outside its `el`, and that press and its click reach
    nothing (its row of `outsidePress`, done by the one listener for a
    press outside the top layer; `slk.endBy` does the same for the
    target guard), but for the
    list filter and the command line (`inPlace`), where a click
    elsewhere is the reader's next act; Enter or Space with Ctrl, Alt
    or Shift is no press of a row, a button or an answer, and Enter
    with a modifier does not act in a one-line field; the key line
    draws above every shade, and All keys, the one sheet tall enough to
    reach it, ends above it at every window size (`layers-review.mjs`).
    Why: Tab left eleven layers (from the
    profile card it scrolled the thread and posted `older`), a click
    outside a menu pressed the button under it, Shift+Enter answered a
    question and ran a shortcut, and the key line read at 1.41:1 to
    1.99:1 under the shades. `layers-alike.mjs` walks every registered layer
    for Tab, every menu for a click outside, and the key line and the
    layer's text for 4.5:1 (`lib.mjs` `unreadable`), and `rows.mjs` each
    list's keyboard row. Not covered: whether Slack's own menus swallow
    the first click outside them (the review inferred they do; the page
    follows that); text drawn by `::after` (the "Searching…" mark) is not
    measured.
  - **A menu cannot be left out of the rule** (`static.mjs`). What a
    press outside a layer does is read from `outsidePress` by the
    layer's name, and `static.mjs` holds that table, `layerKinds` and
    `layerActs` to the names it reads in the source. So a layer is
    named with a string where it registers, its name first, and
    `static.mjs` fails one whose name it cannot read. Why: the
    sidebar's five menus (a row's "…", Snooze until, the sessions list,
    a thread's group menu, a group's menu) registered as
    `pinned-${name}`, `static.mjs` read no name and passed, and with no
    row the one listener stopped a press outside one and closed
    nothing: the menu stayed until Esc, and a second click on "…" did
    not close it. `layers-alike.mjs` failed for all five but runs only
    in the full tier. `static.mjs` also names every element a script
    appends to the body (`overPage`) with the layer that draws it, or
    as no layer with why, so a new one fails until it is named.
    `menus-outside.mjs` opens every menu by the mouse and by its key
    and clicks once on each kind of place outside it (a button and a
    message in the channel, the channel list, empty ground, another
    sidebar row, the sidebar's empty space, a thread message, the reply
    box, the Claude Code panel's text and box), then a second time on
    what opened it; `row-actions.mjs`, in the fast tier, holds the
    sidebar's "…" menu by name. Not covered: a popup a script draws
    inside a column is named by no rule (More and the emoji picker are
    layers); a box's completion list is no layer, and closes on a press
    outside it and its box by its own listener (`complete.js`,
    `complete.mjs`).
  - **A layer for a message never scrolls its message away**
    (`slk.placeLayer`, `target.js`). Every layer that declares a
    `target()` is put on screen by this one function: the stream keeps
    the message's last line (or all of a shorter message) in view, and
    the layer takes at most the room left under it, with its own scroll
    inside when it is taller (its list scrolls the keyboard's row into
    view). More and the emoji picker hang under the message, a
    question under the message's text, the mark wait scrolls the message
    into view; the forward, profile and shortcuts panels stay centred
    over their shade, sized by their stylesheet, and only record the
    message. Why: in a window too short for a layer and its message,
    showing the layer whole scrolled its message off screen, and the
    target rule above closed it as it opened (at 420 tall the emoji
    picker never opened, More showed two thirds of itself). The rule
    that a layer whose message is gone closes stays as it is.
    `placement.mjs` (`placement/walk.mjs`) takes the layers for a
    message from the registry, fails on one it does not open, and opens
    each on the newest, the oldest shown and a middle message at 760 x
    420, 1440 x 420 and 1440 x 900: it stays open, its message shows, it
    shows whole, `slk.placeLayer` placed it for that message, the keys
    reach every item and the keyboard's item shows, and Esc gives the
    cursor back. A walk rather than a static rule: placing is what the
    page does at run time, and no reading of the scripts tells a
    layer's own scroll from a list scrolling its row into view. Not
    covered: the edit box is not a layer and keeps its own scroll; a
    resize while a layer is open is not walked.
  - **A kind of control looks one way: menus** (`controlKinds`,
    `static.mjs`). A menu is a card of rows, the same card and row
    whichever script opens it: the card's fill, border, 12 px corners
    and shadow, a row 32 px high with 8 px corners, the row under the
    pointer and the row the keys are on. Its look is written in three
    stylesheets (the list in `look-t3-panels.css`, `.pn-menu`,
    `.sp-menu`), so the rule is on what they say: `static.mjs` reads
    the default look's rules and fails a menu that lacks one of the
    kind's declarations or has a second height, with what to write.
    Every layer of the menus' rank is a menu there or says why it is
    no card of rows (a field, the emoji picker), so a new menu cannot
    be left out. Found when it landed: the workspaces menu's rows were
    34 px high; they are 32 now, and `kindsKnown` is empty. Not
    read: a rule for a size of window (`@media`), the slk look, and
    what a row holds (its icon, its key cap). Rejected: one rule in
    one stylesheet that lists every menu, which is the stronger form
    and waits for the three files to leave other branches; and a read
    of computed styles in Chrome, which costs a browser for what the
    stylesheets say outright. Other kinds (a main button, a panel) are
    not in the table yet.
  - **One function puts a layer on screen** (`slk.placeLayer`,
    `target.js`). Besides a message's layer it places a layer opened
    from a control: `slk.placeLayer(layer, { beside, side, align, gap })`
    puts it under or over that control, on the other side where the
    window ends first, and 8 px inside the window. Why: each menu had
    its own few lines for this (eight copies, with gaps of 4 or 6 px,
    some flipping at the window's edge and some not, two not kept
    inside the window), so a fix to one never reached the others.
    `static.mjs` fails on a line of a script that sets an element's
    left, top, right, bottom, inset or transform outside `target.js`
    unless `tools/pagetest/placers/table.mjs` names it: what places no
    layer (a drag's line and chip, the stack of toasts, the field
    that renames a pinned thread), each with why, and the layers
    that still place themselves, each with the branches its fold waits
    for. The emoji picker opened from a control is folded in. Seven are
    not yet: the command line's list, a box's completion list, a head's
    commands menu, a pinned row's menus, the presence menu, the
    session's option menu and the workspaces menu, whose files other
    branches were changing when this landed. A row whose file sets
    nothing any more fails the check, which says to take it out.
    Rejected: a second function beside `placeLayer`, which would be two
    routines again; and folding all seven at once across files in
    flight on other branches.
  - **A key has one spelling.** A key cap names its key the one way
    the page does (`capSpelling`, `static.mjs`): a modifier by its word
    and a plus (Shift+↵, Ctrl+P, Alt+O; the Mac's command key by its
    sign, ⌘+↵), Enter as ↵, Escape as Esc.
    Why: the reply box and an edit said Shift+↵ where the Claude Code
    panel's box says ⇧↵ for the same key. `static.mjs` reads every key
    a script or a Go template writes in a cap (`<kbd>`, `slk.keyCap`, a
    hint's keys; 310 when this landed) and fails on another spelling.
    The panel's ⇧↵ is the one row of `capsKnown`, until the session
    files are free to change. Rejected for now: one helper for every
    cap and no `<kbd>` written by hand (about 40 are, in 21 scripts
    that other branches were changing, most inside a line of markup):
    the spelling is what drifted, and the rule reads both.
  - **Only the reader's act moves the cursor, the selection or the
    keys; slk's answers move them only with the token of their ask.**
    Each of these is one function every script goes through, and
    `tools/pagetest/static.mjs` reads the scripts and fails on any
    script that goes around it:
    - *The act* (`page.js`, "The reader's input, ahead of everything").
      An act is one input of the reader's and everything the browser
      does for it: a key, with its typing, its paste and the click Enter
      or Space makes on a button; a press, with its mouse events and
      clicks, and the presses of one multi-click; a drop; a move of the
      pointer (Chrome sends mouse events under a pointer at rest too, and
      those are none). `trusted(e)` is the one test that an event is his
      (`static.mjs`: nothing else reads `isTrusted`). `gate`, the first
      listener the page adds, on window in capture for every act's
      event, opens the act an event starts, asks whether it may act
      (`admit`, below), and stops every event of an act it may not;
      keyup, input and the wheel alone start none. Every listener the
      page adds for an act's event or a focus event runs wrapped, and
      after the last one of each dispatch `actEnded` notes whether the
      act's end event has come. An act is judged at its two ends and
      never in its middle (addendum 3, after gate 9): at its first event
      the gate admits or refuses it against the place then; at its end
      `judgeEnd` lands his keys, once, and holds if they are where he
      did not put them. The end is an event, never a timer: a press's
      release (its click comes in the same task; a press released off
      its control gets no click and ends there), a key's keydown with
      the text it types in the same task (Space on a control: the click
      its keyup makes), a drop's, a composition step's or text's input,
      a select's change (an act of its own; a refused change puts the
      old value back). `judgeEnd` runs in a task queued then on a
      `MessageChannel`, which a hidden page does not throttle as it does
      a timer, after the browser's own steps for the input (Tab's focus
      move, a press's focus, the menu its click opens). A place in the
      middle (a field blurred before a layer opens, the cursor at
      mousedown) is never judged: at gate 9 such places landed his keys
      in slk's column or held his own click as "slk moved on its own".
      slk's data that comes while his button is down leaves the press
      his: what his pointerdown did is his move, and the data is judged
      as one that comes after an act of his. The rest of the press, to
      its release, is the same press (`restOf` makes its act from the
      press's own, `{ ...mid }`, so the layer its click closes, the layer
      it began over, its pointer and its aim all stay), let act when the
      data moved neither slk's place (its counter) nor a part the press
      is in (where his keys were, where they are, the part he pressed),
      and held on otherwise, with that part's cause (`heldFor`). Data in
      another part (another person's message in the thread while he
      presses in the channel, someone typing, a count on another list
      row) leaves the press doing what it does with no data. What
      decides the click itself is where it lands: on what the press
      aimed at, it acts; on something else, it is refused (below, "A
      click acts only on what the reader aimed at"). Before, on
      fe30793e, the rest was a new act that lost the press's fields:
      under a question, a press outside it while a count changed sent
      nothing and the question stayed; a link outside it opened its tab
      and the question stayed; a list row asked to open its
      conversation and the filter stayed; and under the list filter a
      press on a box, a link or text held with "slk moved on its own"
      while the button was still down (the checker's matrix, run 247).
      Before that, on the gate 9 tree, the rest was judged against the
      body his mousedown left the cursor on, held naming slk's keyboard
      column, and his next write went there.
      A press that starts with his keys on a selected message (the
      cursor on the body) is held on against that message, not against
      the box his own mousedown put the cursor in: before, his press on
      a box while slk drew that column again held as "slk moved on its
      own ... in the message box" (`pressedFrom` gave nothing for the
      body, and the rest was judged where the cursor had gone).
      The safety rests on a flush, not on the task's timing: an end that
      is due is judged first when the next act starts and when slk's
      data is applied, so neither is ever measured before it. Anything
      else that ends the act (its backstop, a mover outside it, a
      refused click) judges nothing, and an end whose window changed
      size or zoom before its task judges nothing: the next act is
      judged against what that moved. Nor does the end of a move of the
      pointer that finds his keys in another part than it began in: a
      move puts his keys in no part. Before, a window made 250 px high
      over an open question took his choice to the channel with no act
      of his, when Chrome sent a mouse event at the resting pointer's
      new place in the page before the page heard of the size: the
      move was let act with the question still open, what it drew
      again ran the check that a layer's message is on screen
      (`target.js`), which closed the question at the new height, and
      the move's end took the channel as where he chose, so his next
      key held nothing
      (`layers-resize-held.mjs`, order C, in about half its runs: the
      ones where the page had painted the question first; the check now
      waits for that paint, and failed 6 of 6 before). Once judged, an
      act takes no more
      events (a move of the pointer after a click is a hover of its
      own) but the next click of a multi-click. The act ends at the
      first of: the next act, slk's data applied (`slk.watchTyping`), a
      mover called outside it (`slk.may`), and 100 ms (a press's,
      counted from its release; one that began with no button down, the
      second click of a double click whose first was refused or the
      context menu key, is released at its start, else it would stay
      open and bless every later change as his). `slk.inAct()` is true
      while it is open. A token `{ at, acted() }` is taken only inside an
      act; `acted()` turns true at the reader's next key or press, the
      gate's stopped ones too, but for those stopped while the keys wait
      for his request. `slk.may(since)` is the one test: with a token,
      only while it has not acted; without, only inside an act. No other
      script names the token's maker or the reader's last act.
    - *The cursor* (`slk.cursor(el, since)`): the only call of `focus()`,
      `select()` or `setSelectionRange()` in the page (`slk.caret` moves
      the caret in the field that has the cursor). What the page takes
      off and draws again keeps the cursor (`slk.keep`, the marks), but
      only to where the reader had it, and not once the page moved it
      since. A layer gives the cursor back on close with the token of
      the reader's last act in it, to where the cursor left to go into
      it: the cursor coming back into it from nowhere or from the
      hold's banner (a hold that stood while it was open) keeps that, so
      a form slk opened over his box gives the cursor back to his box.
      A layer with nowhere to give the cursor back to (opened with the
      cursor nowhere, or its opener hidden by now, as the channel
      header's commands button under a view) takes it out of what it
      drew as it closes: the cursor is nowhere, as after his Enter on the
      same row, and his keys land as they do after that Enter. Before,
      his press on the row left the cursor on the hidden row, which reads
      as the ground column it sits in, and the press held "slk moved on
      its own." with nothing changed (`layers-key-opener-press.mjs`, the
      checker's 501-504; `hold-gate-layer-acts.mjs`, the channel header's
      menu under a view, 4 cells).
      A press on a control that is no field (a button, a summary) takes
      the cursor at its click, through `slk.cursor`, where the browser
      would take it at mousedown: what the cursor leaving a field redraws
      (the key line, the selection bar) cannot move under the pointer
      while the button is down, so his own press is never refused as
      "The page moved", and a press he releases off the control leaves
      the cursor where it was. The other way, the page's redraws waiting
      for the act's end, would have to reach every script that redraws
      on a focus change. `static.mjs` also fails an opener that blurs a
      field before it opens its layer. What slk's apply takes from under his
      keys lets go of them inside the apply (`letGo`), not in an
      observer's later microtask or at the browser's next frame: a layer
      whose message is no longer the target closes, and a field the
      apply hid (the reply box when the thread closes, the message box
      under a view) gives up the cursor, so a writer takes the place his
      keys are in, not one they are about to leave. Something that
      cannot take the cursor opens without it and says how to take it:
      the edit box ("Press E to go on editing.", also when slk draws an
      edit again after a reconnect took it away), a form slk opens of
      its own accord ("A form from <app> is open. Your next key goes to
      it; Esc closes it."), a form that came after the reader went on
      (it waits for Ctrl+O, which stays).
    - *The selection and the keyboard's column* (`select.js`: `select`,
      `slk.focusColumn`; `slk.col` is written nowhere else) and *a list's
      keyboard row* (`slk.rows`' `set`): moved inside an act or with a
      live token. The keyboard leaves a column the frame stops showing
      all the same (the column, not its messages: a view or a cover hides
      the conversation's messages while the keyboard is in it), and a
      list's row is let go when its row goes. A
      thread slk opens of its own accord at 1440 leaves the keyboard in
      the channel; one the reader asked for (Enter, a Threads row, an
      Inbox row) takes it, with the ask's token. The sidebar and search's hits keep a row
      of their own that only their keys and clicks move.
    - *A token per request* (`slk.post`, `slk.late`): every request gets
      its own token, handed to the late arrivals that answer that type
      (`slk.late(name, { asks })`: the form, a landing, a jump to a mark,
      More's answers, the edit text, the join question, a thread, a
      picker's results). There is no global "last ask". A query a
      results field sends after a pause in typing carries the token of
      the reader's last change to its text. `late.mjs` walks the
      registry against a reader who did nothing, typed, pressed a
      posting key, clicked another message or opened Jump, and fails on
      an arrival it does not walk. It walks each one again against a
      reader who went on in every place that hides the conversation's
      column (each of `slk.viewDefs`, each script that calls
      `slk.cover`), and presses Enter in every view against a reader who
      did nothing, moved in the view or opened Jump, expecting what the
      arrivals answering its action bring; a view or cover it does not
      walk fails. Round 5 walked every arrival from the conversation
      only, and the keyboard's "column no longer shows" exception asked
      about the messages, which a view hides: a thread slk opened late
      for a Threads row took the keyboard after the reader pressed j.
    - *An action runs on what is the target when it acts*
      (`slk.runAction`): `slk.action` keeps an action's run apart, so a
      key line hint, a bar button or More's row cannot run it on the
      message it was drawn for; it runs on the target as the click lands
      (selected, on screen, uncovered), or on none. The target moves only
      in the reader's acts or on a live token, the key line is drawn
      again with it, and More closes when its message stops being the
      target, so what a hint was drawn for is the target at its click.
      Round 5 also compared the two (`drawnFor`); taken out, no check
      failed (the gate's mutation run, `hints` 0), and this round removed
      it rather than keep a rule nothing holds. A view's hint
      acts on its row only while that row is still the keyboard's and on
      screen. A focused control inside a message that is lost is blurred
      (`target.js`), and Enter on a Block Kit button acts only on screen.
      `hints.mjs` clicks every hint and presses Enter and Space on every
      control of each kind of message after losing it by a wheel scroll,
      a script scroll, a pinch zoom and a cover.
    - *What a letter acts on is part of the place* (`page.js`,
      `lettersOf` and `samePlace`). A control's identity leaves its key
      cap (`<kbd>`) out of its label: the page turns a question's caps
      to ↵ as the cursor moves through its buttons, and a press on
      "Join" would otherwise change the button between its press and
      its click. What the caps say still counts: the place carries the
      top layer's letters, each cap with the identity of the shown
      control that carries it, and the keys are where the reader chose
      only when the same letters act on controls with the same
      identities. So a question drawn again with the same words but
      other answers, or its letters on other answers, holds the next
      key, and so does a letter that arrives at a question or a menu:
      any key those do not name closes them, so the new letter would
      turn a key he knew into another act. A layer that says
      `lettersArriveLater` compares one way: every letter he had must act on
      the same control, and a letter that arrives later holds nothing.
      The profile card says it, because it shows Copy email, Copy
      huddle link and Open in Slack only once slk has the profile, and
      comparing both ways held every card the reader opened. That is
      safe only because such a layer swallows every key it does not
      claim, so the new letter takes a key that did nothing before;
      `layers-keys.mjs` presses every letter and digit such a layer does
      not claim and fails if any sends, closes the layer or moves the
      keys.
    - *Keys go where the reader chose* (`page.js`, "The keys go where
      the reader chose"). Where a key goes is one description,
      `keyboardAt`: in a field, which field it is (its id, or its
      place in the page and the layer that owns it), what it writes to
      (`slk.writesTo`: a box's thread or conversation; a form's field,
      its view, its block and the step as the reader reads it,
      `slk.reading`: the step's words and its controls by identity, not
      what he typed or picked, since Submit acts on the whole step, so a
      step changed anywhere is another place and the same step drawn again
      with a new gen is the same; Submit names the step too, in its
      identity), whether it
      shows, and a layer over it; otherwise the layer on top, the view
      or cover over the conversation's column, the column the keyboard
      is in, the conversation the page shows (with its workspace) and
      the thread the thread column shows.
      *The reader's choice names slk's place counter* (design v3).
      slk counts every change of its place (`pagePlace`: the workspace,
      the conversation, the thread, the view, the Home, the open form,
      the edit, and any move it has set up for later) with a counter
      that is a pair, a random id per slk process and a number, and
      each commit carries the counter before it and after it (`Commit`,
      `internal/gui/commits.go`).
      `chosen` is `{ place, gen }`: where his own last input left the
      keys, and the counter that choice refers to. It lives in one
      closure (`choice`) with the counter of the last commit applied,
      frozen through (what `choice.chosen()`, `slk.chosen()` and
      `slk.placeChosen()` hand out cannot be written through), and only
      its writers write it (`static.mjs` fails on any other, and on a
      write through what they hand out):
      W1, his act the gate let act ends, where it left the keys, the
      counter unchanged; W2, a commit by a moving request of his last
      act (waited on or sent, every commit of it, not only the one that
      settles it), when its counter before is his choice's and the gate
      would have let an input act just before it; W3, a commit of a key
      in slk's terminal, on the same two conditions and when the key is
      proven later than his last act in the page; W4, he ends the hold,
      at the place and counter its banner named; W5, his request refused
      or failed, slk settling it where W2 could not take it, or his Esc
      on "Opening…": the place his act left, the counter unchanged; W6,
      a commit by a request of his last act that is no mover (Star turns
      Unstar) which moved nothing of slk's; W8, his press refused where
      slk drew what he pressed again, slk unmoved since he chose (its
      place counter, and its count of moves of his keys, `mayTake`):
      the place the page gave the cursor back to, when he approved it
      (for a key, unless the page changed its control in place: the
      same element with another identity, `keptAim`), keeping what his last act sent and waits for
      (`givenBack`); where slk's data during the press moved his keys
      and left them off what he chose (his selected message or his
      Space's control taken out), the press ends in the hold instead
      (`owesHold`); W7, his window's width moved
      his keys to the column that shows while they were in a layer that
      stays open and slk had not moved since he chose (`mayTake`, as
      W8): the place now, approving no part. A layer the width closes
      (the emoji picker or the More menu over a message it hides), or a
      move with no layer,
      leaves the choice as it was, and his next key holds with "The
      page's size changed.": he did not close the layer, and the keys he
      types next would act somewhere else. A commit by no one and a
      snapshot write nothing. Each writer calls `write` once, and
      nothing else calls it (`static.mjs` names each; a new caller fails
      until it is named there). Why the place each writes is his:
      - `firstPaint`: the page he opened, or the tab he reloaded, as it
        kept it.
      - `actEnds` (W1): his act, which the gate let act.
      - `actSent` (W1): a request his last act sent; the place is kept.
      - `moverCommit` (W2): slk's answer to a moving request of his last act.
      - `terminalCommit` (W3): his own key in slk's terminal.
      - `holdEnds` (W4): his Esc or Go on, at the place the banner named.
      - `stayPut` (W5): his request refused or failed, or his Esc on
        "Opening…"; the place his act left is kept.
      - `ownCommit` (W6): slk's answer to a request of his last act that
        moved nothing of slk's.
      - `givenBack` (W8): his own press, refused; the cursor the page gave
        back, only where slk moved nothing since he chose (`mayTake`).
      - `windowMoves` (W7): his own window's width, only where slk moved
        nothing since he chose (`mayTake`).
      `chosen` notes slk's count of moves of his keys (`keysMovedBySlk`,
      below) when its place is taken; a write that keeps the place (W5,
      `actSent`) keeps the note. The first paint after slk's store is fed
      sets it once, and a reload takes the counter kept for the tab
      (`sessionStorage`), with what the place showed (its workspace and
      conversation, its thread, a view over it), so a reload after slk
      moved opens held and its banner names where the keys are.
      The gate lets an act act only when the counter of the last commit
      applied is `chosen.gen` and the keys are where he chose
      (`samePlace`): the counter covers what slk moves, the identity
      covers what moves without it (the layout, a menu's letters, rows
      redrawn, an app's Home redrawn, a message updated in place). An
      input stamped before the first paint after an apply that changed
      the counter or the place holds (it was aimed at what the page
      showed before), and so does one within 400 ms of the first paint,
      a reload's, or a terminal move's paint. The one exception is the
      answer to his own request (`paintGuardOf`, the only place that
      decides): a commit by a request of his last act that changed only
      what his act declared lets his next key act before its paint, in
      the landing it declared, as type-ahead acts in slk's terminal. What
      a request may change is declared in `groundMoves`, a row for every
      type whose landing is a ground part (static fails on a missing
      row), each part with one rule: `named` (the conversation or thread
      the request names, or closed when it names no thread), `closed`,
      `same`, or `slk picks` (the request cannot name it before slk
      answers: the next unread, history, a link, a mark, a direct
      message Slack finds, a command; each row says why). A reply or a
      send of text declares both `same`, since his next words go to the
      same box; only one whose text is a slash command (`slashMoves`)
      is `slk picks`. The Threads view's open and the Jump list's
      Threads row declare the thread `slk picks` (`threadsViewMoves`:
      slk opens the view's selected thread), a direct message closes the
      thread, and Activity or back keeps it. A spared key writes only
      to a target his request named, and only with text he put there:
      an answer that leaves in the field his keys are in any text he did
      not type there (a saved draft; empty after his own send is his)
      keeps the guard whatever the row, and the banner shows the
      draft's first words (in a box editing a message, "the message's
      text"); a field whose text slk's answer set is marked
      (`unseenDrafts`) until the page painted it, so a send, a reply or
      an edit from it by an act begun before that paint holds wherever
      his spared keys reached it (i, then Enter, from the message list),
      judged by the field whose text it sends, which `box.js` and
      `edit.js` name to `slk.post`, and not by where the cursor is: Tab
      from the box editing a message reaches its Save;
      where slk picked a part's target, a spared key that posts anything
      but a move or an open (`onlyMoves`, which `slk.post` alone tests)
      holds instead, and the banner names where his request took him,
      while a key that only moves or opens acts, as type-ahead does in
      the terminal. Every type slk takes is on `onlyMoves` or on
      `writes`, never both, and `static.mjs` checks the lists against
      slk's handlers (a type on `onlyMoves` settles nothing and answers
      no Pending), so a new type cannot pass by default. Only the answer
      to his newest request whose row declares a part (`newestFor`)
      spares. On 53e4758a, /open #launches and Enter in the channel's
      box, answered with #launches and its saved draft, let a second
      Enter before the paint send that draft to #launches; on 07e337a0,
      i and Enter from the message list after a jump sent the shown
      conversation's saved draft, and j and U after the Activity view
      opened sent activity-read. In the Threads view, whose landing is
      the view, i then Enter before the paint holds at the key, before
      the reply box's draft is read; in another view i opens no box, and
      i then Enter posts nothing (`hold-paint-own.mjs`). The layers his
      act opened are declared while they are about the message they
      were opened for, the layer his act was in may close, and a layer
      that `returns` gives his keys back to the ground part he put them
      in, which must keep its target. A layer that slk's answer to his
      request opened (x's question, the pieces of c, L's list, O's and
      Alt+O's link lists) is declared too, closed or about the message
      his request named, and is never his landing: his key or press
      before its paint holds with "The page had not shown slk's answer to
      your request yet.", so a y typed ahead never answers a question he
      has not seen, and once the hold ends the layer has the cursor; a
      layer about another message is beyond the declaration. "slk moved
      on its own." stays for a change no request of his made
      (`hold-answer-layer.mjs`). Only a key is spared, never a
      press. A part changed beyond the declaration, or one that missed
      its target, keeps the guard, and the banner says so ("Your request
      also changed the thread.", or what the part shows now and that
      the request named another); his keys arriving there later say the
      same, and so does a hold that starts before the paint, before his
      key: what the answer changed beyond his act, or the saved draft it
      put under his keys (`paintCause`). Rejected: sparing the conversation and its thread with any
      target for every ground landing. W2 already approves whatever his
      own request's commit changed, so the guard is the one check left
      between a target he did not ask for and his next key, which can
      be a write; the target has to be exact here. Assumed, not tested:
      a commit by no request keeps the guard, though the gate's counter
      and place checks hold that key first with the same cause (a
      mutant that spares it passes every cell). Every act's first event
      marks the time of his last act (`markActed`): a key and each of
      its repeats, a press, a paste, a drop, a composition, text put in
      with no key. Each step of a composition (an IME's text, which
      comes with no keydown) is gated as a key is, so one that began in
      place and ends after slk moved holds. A terminal key is proven later only when `t0 - age -
      1 - 1000 > actedAt`, with `t0` taken right before each fetch,
      `age` reckoned by slk as it writes the answer, 1 ms for Go's
      truncation and a second for slk to read a key when its loop is
      busy; a slow answer counts against the key. Known limit: slk
      stamps the key when it handles it, not when he pressed it, so a
      stall of more than a second between the two (a paused VM, a very
      long render), with an act of his in the page in between and then
      a second of quiet, lets the terminal commit pass; the 400 ms
      after its paint still apply. Every request the page sends names
      `chosen.gen` as `place` (an upload as `place.process` and
      `place.n` in its query), and slk refuses one whose counter is not
      its own, before any other check, with "slk moved; nothing was
      sent."; the page holds on that refusal. The counter is taken at
      his act and carried with the action, however long it waits (a
      reply waits for its draft write). A request posted with no act
      behind it (a read, a save, a look: postedAlone) is about what the
      page shows, so it names the counter of the last commit the page
      applied: a hold does not stop older messages loading or the look
      marking read. A draft, the completion lists, a draft's preview
      and the pane's show are exempt (slk's table marks them). An upload slk refuses that way keeps its bytes
      and offers Retry, a new act with the counter of that act, to the
      box it was added for. The click guard checks the control's
      identity at the click against the one at its press or key,
      whether or not that act is still open, however long the press.
      When the gate refuses, the act does nothing and the keys are held;
      an apply that leaves them elsewhere starts the hold at once, so
      its banner shows before his next key; when his key came first (the
      browser runs input before the apply's timer), his act is judged at
      its own end instead, as a check in its middle would hold on a part
      his act was about to approve.
      *The place and what he approved* (design v4). The place is one
      value of one shape for every focus (`keyboardAt`): its parts, by
      ids only (the channel list; the channel column's conversation or
      slk's view; the page's own cover over it, a part of its own, so a
      cover he opens is approved without approving what shows when it
      closes; the thread; each open layer, bottom to top, by what it is
      about and its own identity), and the focus, what his next key acts
      on (a field, what it writes to, whether it shows and a picker's
      row; or the column and the row selected). The focus comes from the
      state of what has the keys, never from what the DOM holds or shows
      (`selectedEl`, which `static.mjs` keeps from looking): the open top
      layer's own `row()`, the list's stop, the row of the cover or view
      over the conversation (`slk.overRow`), else the selected message.
      A closed layer gives nothing, and under a view no message of the
      conversation is the focus. (At gate 8 a closed More menu's kept row
      stood as the focus for the life of the page, and a view's banner
      named a message the view hid.) `samePlace` compares all
      of it; the place's key is built in `keyboardAt` and nowhere else
      (`static.mjs`). The gate also asks that every part's target is one
      he approved (`approved`, in `choice`, beside `chosen`): the first
      paint approves every part it shows; W1 approves only the parts his
      own act made or changed (a layer he opened), never the part his
      keys end in, and when his act leaves his keys in a part whose
      target he has not approved, nothing is written and the page holds
      at once; W2, W3 and W6 approve only the parts their commit changed
      (`changedParts`, the place before the apply against the place
      after), and W2 also the parts his request lands him in when it
      names where it goes (`namesPlace`, one table for every type with a
      `groundMoves` row: a row, a link, a mark, a workspace or a tab he
      picked; not a send or a reply, which land where he is, nor the next
      unread, slk's history or a command, which go where slk works out):
      each part its row names that holds what he named, and each open
      part whose target slk picks (`namedLanding`). So his own jump to
      where slk had already moved under the Jump box, the marks list or
      the workspace menu holds nothing (`own-jump-cause.mjs`; before, 6
      of 6 held "slk moved on its own."), and a jump that slk's answer
      leaves elsewhere than he named still holds; W4 approves only the part his keys are in, as the banner
      painted it; W5 approves nothing. What he approved of a layer that
      closes is forgotten (`choice.closed`, after each apply), so a
      layer that opens again is a new one; a ground part keeps it, so
      the thread slk closes and opens again under a form over his box is
      the one he approved, and closing the form by his Esc holds nothing
      (gate 9 (b), the checker's formmove cells: before, it held as "a
      new thread"). A reload keeps what he
      approved for the tab (`sessionStorage`, `slk.place`: the place
      with its layers and its focus, and the hold if one stood); under
      another slk process nothing is approved and the page opens held.
      So a part slk changed without him stays unapproved until his keys
      go there, and the page stops then and names it: a second stop for
      each such part, which is accepted.
      *Where his keys land* (addendum 1, after gate 8). An act that only
      closes something (Esc on a menu, a form's Submit) puts his keys
      back on what is under it, which he did not choose: at gate 8 slk
      closed the thread under a form, and after the form his "on it" went
      to the channel. So `approved.keysIn` keeps the ground focus he put
      his keys in (the list, the conversation's column or the thread's;
      that part's target; and the field with what it writes to, the
      selected message or the list's stop), and a fourth clause of the
      gate asks, whenever no layer takes his next key, that the ground
      focus is that one; if not, the page holds at once, and when a layer
      of his just closed, by his act or by slk's answer to his request
      (a form's Esc, which slk closes), the cause names the layer ("What
      was under the form changed while it was open.", "… under the list
      of all keys …", from the one table of layer nouns, `layerKinds`)
      (or "The page's size changed." when
      his window's width moved his keys and slk changed nothing of the
      part they are in) and the banner compares with the ground he put
      his keys in, with every other part he has not approved read as he
      approved it, so it says they are now in another part and names the
      part that closed: "The thread you were in closed." when it is the
      part he had put his keys in. Only `land` writes it (`static.mjs`), from a
      declaration, never from where the keys ended: each act's own (a
      cursor his act put in a column's field names that column, from
      the ground or from a layer, as what the field writes to must be
      approved anyway; `select`, `slk.focusColumn`, `slk.cursor`, the
      list, its moves and its filter declare their column; at the act's
      end, a cursor in a field or on a control of the ground names its
      column, also under a layer that did not take it (a menu his press
      on that control opened), as that is where the cursor comes back
      to; a cursor left on the body names nothing, but for three acts
      that name the keyboard's column: his key that lets go of a ground
      field and opens nothing (Esc in a box, Enter on an App Home
      select, or his press on its hint in the key line), his press on
      empty ground outside the columns from the body, and his Tab off
      the page's last control (the browser's own bar has the cursor
      then); his Tab or Shift+Tab that leaves the cursor on a control
      outside every column (the pinned sidebar's, the stop before the
      search field at 1440) names the keyboard's column too, as his
      next key is still that column's: before, Shift+Tab from the
      search field held with "slk moved on its own." (`search.mjs`,
      which also holds the same key after slk closed the thread on its
      own); and his press anywhere in the thread or the channel that
      leaves the cursor on the body (the browser lets go of his box at
      mousedown: the title, the empty ground, a message's text dragged
      over to copy it or released off the message) names the column he
      pressed in, as a click that selects a message does
      (`keysToColumn`, the page's own column move, the one `h` and `l`
      make). His keys go to the column he pressed in or stay where they
      were, never to a third column: before, a press on a column's
      title or empty ground named slk's keyboard column, which could be
      the other one. A press on empty ground outside the columns and
      every open layer (the page's margin, the list's empty space, the
      key line's empty space) takes the cursor nowhere: his box keeps
      it. Nor does a press of any button on the key line (its hints,
      All keys, the bare line): each is its key, and a key leaves the
      cursor where it is. Before, a middle or right press on the bare
      line was left to the browser, which took the cursor out of the
      command line's or the list filter's field and so closed it.
      Before, All keys took the cursor at its click, and his Esc that
      closed the list put his keys back on that button, outside the
      box he pressed from, and held with "What was under the list of
      all keys changed while it was open" (fc05d122 and before). His keys are never left in a column the page hides: at 760 the
      page shows the thread alone, and an act that leaves the cursor on
      the body with slk's keyboard on the channel (one that selects a
      channel message, as a jump would) puts them in the thread. In a
      part slk changed and he has not approved (he ended that hold
      elsewhere: "The page stops again when your keys go there"), his
      first press holds before anything is posted or opened, whatever
      it is on: a message, its author, a button of its bar, a link, the
      title, a box, or an item of a layer opened on that part; and so
      does a drop there. The gate checks it for every press and drop,
      before any listener of the page runs
      (`holdUnapprovedPress`, with `pressedPart`: the column, list or
      cover the press is in, or for a press in a layer the part the
      layer was opened on, its message's or where the cursor came from,
      `originOf`); `static.mjs` fails on any exemption by what the
      press is on. In the ground his keys go to that column, or to
      slk's view or the page's cover over the channel's column, as his
      key into that column takes them, and the banner names it and why
      it changed; in a layer they stay, and the banner says what was
      under it changed while it was open. Ending the hold approves the
      part, so his next press there acts. Before, `keysToColumn` took
      nothing for a column a view covers, so his press into a view slk
      showed held at every try with his keys left where they were, and
      he got in only by a key (`press-into-view.mjs`; every part, target
      and pointer beside his key into the part: `pressinto/walk.mjs`).
      The
      gate used to ask only about the part his keys are in, which held
      such a press while a pressed control took the cursor at mousedown
      (the judge at its end saw his keys in the changed part); once a
      control took it only at its click (fad6ac8a), the gate at the
      press's start saw his keys still in his approved box. From then to
      940ca779, More then Mark unread, React then an emoji, More then
      Forward…, Close thread, Copy link and Open thread asked slk first
      and held after, with a false cause ("What was under the More menu
      changed while it was open"), and the author's profile card and
      Message shortcuts… opened with no hold. The time, Reply, Full
      screen, the title, the ground, a message's text and the boxes held
      first. No walk pressed in a part he had not approved, which is why
      none saw it; `hold-gate-unapproved.mjs` does now. The same change
      took away the last guard's catch on this path: `slk.post` refuses
      a write with no admitted act of his behind it, and while an act
      was judged in its middle, the cursor going to the emoji picker's
      button at mousedown held the act before its click posted, so the
      reaction was refused; judged only at its end, the act is still
      admitted when its click posts. The guard never knew a part, and
      every write a press's own listener sends in its act went the same
      way; keys were not affected, as a key's place is where his keys
      already are. The gate's check at the press's start is what closes
      it, and `hold-gate-unapproved.mjs` keeps a cell for the guard
      itself (a write from a timer, with no act of his, is refused and
      slk never hears of it). A layer open before
      slk's change is closed by that change when its message goes (the
      thread swapped, the channel moved), and the next act holds as
      what was under it changed (`closedOver`): every layer the walk
      opens from the changed column before the change (React, More, the
      profile card, and the rest) is closed by it, so no item of a layer
      over an unapproved part is left to press. The origin check
      (`originOf`) stays for a layer that would outlive such a change. A
      layer's origin is recorded once, as a part's name, as it opens
      (`originAt`, in `giveFocusBack`), so no redraw can empty it, and it
      is never empty: the part the layer declares (`origin`: the
      commands menu's is the column whose header opened it), else its
      message's part, else where the cursor came from, else what opened
      it (the element a script's click was on, his press's target, the
      cursor, or slk's keyboard column, the first in a ground part).
      Before, a layer a script opened (the thread's commands menu by a
      script's click) had none, and the check passed its items for
      nothing. One the page still cannot place is `*`, every ground
      part: an item in it acts only when he approved them all.
      `hold-walk-openers.mjs` checks the origin of every layer opened by
      his key, his click and a script's click on the same buttons.
      `hold-gate-origin.mjs` opens a layer from his approved column while
      slk has changed the other, and its item acts with no hold; and it
      has slk change each layer's origin part. Most layers close with
      it; the ones that stay (the key list, the image viewer, the marks
      list, Jump, New message, the command line, an app's form) hold at
      once, and that hold's banner says "The thread changed too. The
      page stops again when your keys go there.": ending it approves the
      layer his keys are in, so a press on the layer's item, or on its
      field when it has none, holds again and sends nothing.
      An act of his in a layer, by key or by press, is judged at its
      start, before any listener runs, against the ground parts the
      layer is over (`layerActs`, the one table of it). Each row comes
      from slk's handler for what that layer posts: a layer is over a
      part when the handler reads slk's channel, thread or selection
      there, or the request names a place there. A message's menu,
      picker or question (More, React, Forward, delete, remove-preview,
      hide, load-images, a button's confirm, a channel's join,
      shortcuts), the commands menu, the list filter and the marks (the
      jump names the selection it leaves) are over their origin; a
      Drafts or App Home question is over the channel, because slk
      refuses `drafts-delete` and `apphome-press` unless it still shows
      that view; the command line is over every ground part, because
      its routes run the item of the column under it. A form slk opened
      (`form-submit` names the view id and the fields, and slk checks
      only that the form is still that view), Jump and New message (the
      conversation or people picked), the profile card, the workspaces
      and presence menus, the image viewer and the key list (they post
      nothing) are over no ground part: they are judged only against
      the layer's own identity, as every key and press in a layer is,
      so a form's Send after the thread or the channel changed posts
      with no hold, and an app's change to the form still holds. A kind
      with no row is over every ground part, and `static.mjs` lists the
      kinds that rest on that default (none today). When a part the
      layer is over changed since he approved it, the act holds and
      posts nothing; his keys, the layer and what he typed stay; the
      banner names each such part as it is now ("The thread under it
      is now ..."); ending the hold approves those parts and the ground
      under the layer, so his next Enter acts. Keys that only move in
      the layer or edit its field, and Esc, are not held. He sees two
      holds for one change here, one at the change and one at his act:
      they are kept apart. Before (fad6ac8a to 399a5f63), the command
      line's Enter after slk changed the thread posted the command, and
      the page held only afterwards: fad6ac8a stopped judging an act in
      its middle, and the middle was where the old code held such a key
      (the focus events of the layer closing, before its listener
      posted). `hold-gate-layer-acts.mjs` reads what each layer is over
      from the table itself and walks every layer, from its own start,
      a channel message, the message box and the reply box, under each
      change (the thread changes, it closes, the channel changes, a
      view over the channel), by Enter and by a press on its first
      item; a More menu whose origin the page could not place holds
      over any change. A press the page holds at its down while a
      layer is open leaves nothing behind: his keys stay in the layer,
      the cursor where it was (the gate prevents the mousedown's focus
      step), the banner names the part he pressed as it is now, and
      ending the hold approves it. Before (fc05d122 to 324a3edf), that
      press moved his keys to its column and left the cursor on the
      body with the command line still open, where Esc, `j` and `:` did
      nothing and only Tab got back into it. One rule holds for the
      cursor and the layers: with a layer open, the cursor is inside the
      top one at the end of every act of his and when a hold ends
      (`cursorToTop`, `holdTarget`), where it last was in that layer,
      else its field, else the layer itself. A layer slk opens and
      closes of its own accord gives the cursor back where it was before
      the layer opened: the Esc that ends a hold into the layer counts as
      his last act there, and a layer opened while a hold has the cursor
      on its banner takes where the cursor was before that hold
      (`layers-given-back.mjs`). Before, the commands, the
      workspaces and the presence menus kept the cursor on their opener
      or the body, a held press over them left it on the body after the
      hold's Esc, and a press in the reply box under a question left the
      question open with the cursor in the box, where Esc only left the
      box and the next one held as if what was under the question had
      changed. Esc with a layer on top and the cursor outside it still
      closes that layer (one rule by the layer stack, not each layer's
      listener on its own element). Every walk checks the rule after
      each key, press and hold end it sends (lib's `layerRule`, on in
      `layers/setup.mjs`), and every reset checks that one Esc closes
      the top layer, or the cell fails naming the open layers. An action on a message
      never reaches slk naming a message the page does not show:
      `slk.post` sends each type in `onAMessage` only when its `message`
      is the id of a message the page shows in the conversation or
      thread the action names (`shownMessage`), so an empty name, one of
      spaces or a zero-width space, another conversation's or one it
      does not show is refused before anything is sent,
      and `static.mjs` reads that list from slk's own handlers (each row
      of `pageActions` whose handler looks its message up), so a new one
      cannot be left out. A press outside the layer on top (the key
      line, its keys and the banner are not outside) has one outcome per
      kind of layer, declared in `outsidePress` and done by one
      pointerdown listener, whichever the button (left, middle, right)
      and the pointer (a mouse, a pen, a touch): it closes the layer and
      does nothing else (the
      menus, the panels, the image viewer, the wait for a mark letter:
      its pointerdown's default is prevented, so no mousedown moves the
      cursor, its click, auxclick or contextmenu is swallowed (no tab from
      a middle press on a link), and his keys and slk's
      keyboard column stay as they were); or it closes the layer and
      acts where it lands (every question, as any key but its own
      answers it, and the command line and the list filter, fields he
      clicks out of), closing it at the press's click, after what he
      pressed has acted on what he saw (the click, a middle or right
      press's auxclick, a touch's click, which comes in a task after its
      pointerup; the list filter's matches and
      the rows under a question move once it goes), with the cursor left
      where his press put it (a click into the channel box under a
      confirm question leaves it in the box, not on the confirm's
      button); or it does nothing and the layer keeps the cursor
      (an app's form, which only slk closes). The layer staying while
      the cursor leaves is no outcome. The key line is no outside: a
      press there closes no layer and takes no cursor, and a click on a
      hint is its key. A layer that draws nothing but its key line (the
      wait for a mark letter) says so (`drawsNothing`, the one kind
      today): its cursor stays where it was when it opened and its key
      line shows its prompt, through a hold too; `placeIn` and the
      checks' layer rule pass over a layer with no element only when it
      says so, and `static.mjs` fails a layer with neither. `static.mjs`
      checks the table names every kind once, and `layers-outside.mjs`
      presses each kind of target outside every layer (a channel
      message, a link, the thread's title, both boxes, the key line and
      its Esc hint, the channel list) with the left button and, taking
      turns, the middle, the right, a pen and a touch, checks a press
      that acts against the same press with no layer open, and sizes the
      window to 760 and back, with and without slk moving the channel
      first. A width that closes the layer (a question about a channel
      message, which the page at 760 no longer shows, or one about a
      thread message that no longer fits on screen at the new size) holds,
      at the latest at his next key, with "The page's size changed and
      closed the question.", and once the hold ends his keys are in the
      part the banner names; before, the banner said only that the size
      changed, or, for the question about a thread message, that slk
      moved on its own. A question keeps the window's size at its last
      check that passed; when its check ends it at another size, the
      width closed it (`ask.js` calls `slk.windowMoved`), as when the
      column it was in no longer shows. A layer his keys were in that
      the width closes while a hold stands (slk moved the channel first)
      is named when he ends that hold: the page holds again with the
      same sentence, his keys in the part it names
      (`layers-resize-held.mjs`, both orders, four kinds of question).
      Only the layer his keys were in when the hold began counts
      (`heldLayer`): a question the size closed before the hold began is
      that hold's own business, its banner says so, and one Esc ends it
      (order C: 1440x250 closes the question, his key holds, the width
      goes to 760 and back; before, ending it started a second hold with
      the same banner, 2 of 2).
      Each cell starts with no message selected, so a press that selects
      one is seen to select it.
      Each press is aimed at least 12 px clear of the layer's box: Chrome
      moves a touch nearer than that onto a control (touch adjustment),
      and a touch 4 px left of the all keys panel landed in the panel.
      Each target is pressed where its column's stream shows it, and a
      channel message is not the first one, whose selection also asks
      slk for older messages: a layer opened on a message selects it and
      scrolls the stream, and the first message's point then lay under
      the channel's header. `layers-outside-rests.mjs` presses outside
      the More menu, the remove-preview question and the delete question
      on seven targets, with nothing changed, released after 0 to 700 ms
      or with his y or j during the press, once the page painted what he
      sees: it never holds, does what its outsidePress row says every
      time (a key during the press is dropped with "Finish the click
      first."), and his next key holds nothing; pressed at once after
      the layer opened, the same, or held with the true cause and the
      layer keeping the cursor once the hold ends. A press that held does
      nothing once the hold ends, and one
      the page refuses ("The page moved. Click again.") closes no layer
      and leaves the cursor in the top one. When slk changed what is
      under the layer while it was open, a press outside that only
      closes it needs no approval and never holds (his next act, from
      where his keys come back to, is judged as any other); one that
      closes it and acts is judged by the part it lands in: when that
      part changed since he approved it, the press holds naming the part
      as it is now (never what was under the layer), the layer stays and
      nothing is sent, and once the hold ends the same press closes the
      layer and acts. A layer that acts on no ground part (the pinned
      title field is the one such layer a press outside closes and acts
      on) approved nothing under it when a hold ended in it, so its press
      outside is also judged by the ground his keys go back to
      (`groundBack`) where the press takes them nowhere: on the channel
      list's empty ground, or outside every column (another row of the
      pinned sidebar, the page's margin). Before, that press was let
      through, closed the field and acted (a sidebar row opened its
      thread), and the page then held with the field gone, saying what
      was under it had changed. A press on a row or a header of the
      channel list is judged by the list alone, as with no layer open:
      a row's click replaces the conversation, so it acts at once
      (`layers-outside` has the title field's cells on the list's empty
      ground, on a list row and on a sidebar row). Ending a hold with his keys in a layer approves the
      parts the layer acts on (the command line: every part), so no
      second hold comes for a change he has seen; "What was under the …
      changed" is only for an act inside a layer that sends. The end of a
      hold approves exactly what its banner named: ending it lands his
      keys under the layer (`landUnder`) only when they come back to the
      column he approved, so when slk closed the thread under the marks
      list or the command line, closing the layer holds again and names
      the channel his keys are now in. Before (032fddb3 to 6972deff),
      ending the hold put his keys in the channel, which no banner named,
      and his next press, send or reaction went there. When the workspace
      of his place changes under a layer, the banner names the workspace
      with the channel (`okTeam` in `nameOfPart`); before, "The channel
      under it is now #launches." named none, and after the hold `j`
      selected in the other workspace. When his outside press closes a
      layer, his keys go where that press put them, never back to the
      opener (`giveFocusBack`, `outsideOf`); before (fad6ac8a to
      6972deff), the layer gave the focus back to its opener while the
      press's act was open, the selection followed it, and his next
      Enter acted on the message he had pressed away from. A layer whose
      letters slk drew on other rows (a workspace renamed under the
      workspace menu) holds his next key with "slk changed the
      workspaces menu your keys are in."; before, the cause read "The
      page's size changed." though the window had not changed. Before, a
      middle press outside a menu opened the link's tab, a touch outside
      it acted under it, and a middle, right or touch press outside a
      question left it open. Before that, only a
      menu's outside press swallowed its click, and its release still
      landed: the emoji picker closed by a press on the thread's text put
      slk's keyboard in the thread, and the mark wait let its click
      select the message under it. `hold-walk-layers.mjs` closes every
      layer by a press on each kind of place outside it. A cursor in a layer
      names nothing, the layer keeps `keysIn`; his act that opens or
      closes a cover names the channel column, where covers draw
      (`slk.cover`, the commands menu's Bookmarks too); an act that
      closes a layer lands where the cursor comes back to, by the same
      rules. slk's keyboard follows the cursor his act put in a field or
      on a control of a column, at the act's end event or as Tab moves
      it (`followCursor`, addendum 3 M8): a click into the reply box, i,
      Tab into a box, a drop into a box and a layer that gives the
      cursor back to a box all leave the box and slk's keyboard column
      in agreement, so his Esc then leaves his keys in the box's column
      and the column a banner names is the one his next key goes to.
      Before, a click into the reply box with a channel message selected
      left slk's keyboard on the channel, and Esc took his keys there.
      The other way holds too: his act that moves the keys to a column
      (`h` to the list, a key or press that picks a message) lets go of
      a cursor left on a control of another column (`letGoOutside`), and
      his press on a column's control that opens a layer (the list's
      Jump to…) lands his keys in that column under the layer
      (`declaredBy`). Before, from fc05d122, `h` with the cursor on a
      search bar's button put the keys in the list and the act's end
      took them back to the search bar (`searchhere.mjs`), and from
      fad6ac8a Jump opened from the list held "What was under the jump
      box changed" when it closed (`jump.mjs`).
      A layer opened from the list by a key (Ctrl+P, Ctrl+N, `:`, the
      status menu's form) keeps slk's keyboard in the list while its
      field has the cursor (`list.js`), so it closes back onto the
      list; a request from that field that may move slk's place (Jump's
      Enter) takes the keyboard to the conversation with him. Before,
      the field took the keyboard out of the list and nothing gave it
      back: Esc in such a layer held "What was under the jump box
      changed", and a status saved from the list held "slk moved on its
      own." (`jump.mjs`, `presence.mjs`).
      This is slk's own way: its compose box belongs to the pane that
      has the focus. A cursor put in a box by what is no act of his
      (slk's apply, a redraw) moves nothing; the next key is judged as
      before, and the Esc that ends the hold it meets is no act that
      acts (a held act only ends the hold), so slk's keyboard stays where
      it was until his next act. A press follows at its click, after
      what it pressed acted: his press on the key line's Esc from the
      reply box leaves the box first, then lands. A key while his button
      is down (not a modifier, not a repeat), in a press that began
      with no layer open, ends the press's landing,
      as its release would (`keyEndsPress`): where its mousedown left
      the cursor (the other box), or the message the click would select
      (by the click's own rule, `slk.pressSelects` in select.js, which
      both call), or else the column it pressed in (a title, empty
      ground), is judged then, and the key is his next act there; the
      release lands nothing more. His x while pressing on a channel
      message's text from the reply box acts on that message, as a
      click there and then x would; a letter while pressing on the other
      box goes into that box. In a press that began with a layer open
      (`overLayer`, the gate) the key is dropped instead, with its keyup,
      and the toast says "Finish the click first.": the press lands
      exactly as its release does, by the layer's `outsidePress` row
      outside it and by the layer inside it, and the key answers no
      question, acts nowhere and holds nothing. On 53e4758a, y while
      pressing outside a question answered yes and the click acted as well, the
      same y outside More, React or the commands held with "slk moved on
      its own", and on a box under a question it did nothing.
      Before, the key was judged against the
      place before the press and held with "slk moved on its own"
      though slk sent nothing (fad6ac8a to 940ca779), on dea17520 it
      acted in the column he left, and on fc05d122 it landed the column
      but not the message, so the key acted on the column's old
      selection: with the channel's selection on his own message with a
      link preview, a press on another message's text with x asked
      "Remove preview?" for the selected one, Enter opened its thread
      and D asked to delete it. `hold-gate-press-key.mjs` presses each
      key that acts on a message with the other column's selection where
      the start leaves it, on another message, and on none. A
      press whose mousedown the page prevents (a button, empty ground
      outside the columns) moved nothing: the key is its own act where
      his keys are, and the press goes on, its click running at the
      release (a hold since stops it). A press lasts from its
      pointerdown to its end (`pressDown`): the click, auxclick or
      contextmenu after its pointerup; with none of those, its own end
      a moment after the pointerup: in the next task for a mouse or a
      pen, whose click comes in the pointerup's own task, and at the
      act's backstop (100 ms) for a touch, whose click comes in an input
      event of its own, 1 to 4 tasks after the touchend in Chrome (under
      1 ms headless), so a task count cannot wait for it. Presses with no
      click: a drag from a message onto the delete question's Yes (the
      question is gone before the click would come), a press whose
      message slk removes while the button is down, two fingers at once.
      A move of his mouse or pen with no button down while the press is
      on ends it as the window's blur does: its release came over a
      frame or outside the window. The page has no frame of its own
      today; the rule is for one a later change adds, and
      `press-ends.mjs` puts one in to try it. A pointercancel (a touch
      that turns into a scroll) ends it the same way, and with it the
      act and a key dropped in it: before, under the More menu and the
      delete question, his next key long after a scrolling touch was
      dropped with "Finish the click first.". One press at a time: another pointer's pointerdown during it
      (a second finger, a touch while the mouse is down) ends it, and is
      swallowed with every event of its own to its click, with "Finish
      the click first."; the same pointer's pointerdown with no pointerup
      between (one the page never got) ends it and starts a new one. A
      press that ends that way, by a move with no button down, a
      pointercancel, the blur or the page hidden, lands
      where its down left the cursor, judged then and inside its act: a
      layer it would have closed at its click stays, and with a layer
      open the cursor is in the top one; its release and its click, if
      they come, land nothing. What a press's focus or blur would redraw
      (a box taking its focused shape) waits for its end
      (`slk.afterPress`), so nothing he pressed moves under the pointer
      before its click: a right press on a box was refused ("The page
      moved. Click again."), the box having grown under it at its focus,
      under every layer kind and with none (`layers-outside.mjs` presses
      both boxes and the key line every way under every kind).
      A drag's click goes to what holds both ends, which
      is no control here, so it acts on nothing and says nothing. Before
      (on 935e6202 with D, R1, S and E), under the More menu, the delete
      question and the command line, a touch while the mouse was held,
      or a press on the key line after a pointerup the page never got,
      held with "slk moved on its own.", and so did two touches at once
      under the More menu; a second finger reached the page's listeners
      under each layer and with none; and a window blur during a press
      left the delete question open with the cursor on the body
      (`layers-press-pointers.mjs`, `press-under-blur.mjs`). A tap's
      click belongs to the press whose pointerup it follows (the same
      pointer, no pointerdown between), however late it comes, and does
      what it does when it comes at once: no clock decides what it
      means. The backstop (`backstopPress`) judges the press's end where his
      keys are and closes its act: what slk does after it is slk's own,
      and a two-finger tap, which gets no click, ends there. The press's
      click, coming after it, opens the same act again
      (`pressClickAgain`: its pointer's click, or a touch's mousedown and
      mouseup before it, with no other act, no pointerdown and no hold
      since), so it runs the same code with the same state as a click
      at once: refused, swallowed (`swallowClick` keeps the press's
      pointerId), closing the layer the press closes at its click, or
      acting; its end is judged again there. Nothing is handed from the
      backstop to the click (`static.mjs` pins `backstopPress`'s body).
      The act is admitted again at the click where his keys are then: a
      move of slk's after the backstop (the channel moved, the thread
      closed) holds with its cause, and the click sends nothing; any
      other change leaves the click doing what it does with no change.
      A key between the touchend and the late click is an act of its
      own, and the click after it is one too. The touch's own mouse
      events (its mouseover and mousemove, before its click) do not stop
      the act from taking its click again; his real mouse moving after
      the pointerdown does, and the click is then an act of its own. Rejected: handing each
      piece the click needs to it (the layer it closes, the refusal), one
      at a time; the third such piece was found by the check below. Also
      rejected: reopening the act without admitting it again (a move of
      slk's after the backstop then went unheld, and the click acted where
      his keys no longer were).
      Before, on 9ba668fa, a tap outside the More menu whose click came
      more than 100 ms after the finger lifted (a busy page) closed the
      menu and then held with "slk moved on its own."; under the delete
      question a tap on a link whose click came 150 or 400 ms late opened
      the link and left the question open; and under the remove-preview
      and join questions a refused tap on a link ("The page moved. Click
      again.") opened the link when its click came late. A tap's late
      click has no check now: its check went with touch input from the
      checks, as the reader uses a mouse. Only his own
      events end a press: the pointercancel, window blur and page hidden
      listeners ask `trusted(e)` first, as the gate does, so a script's
      blur or visibilitychange changes nothing (`static.mjs` lists every
      listener that ends a press). `press-ends.mjs` ends a press each way
      (Escape, another tab in front, a pointercancel, a move with no
      button down, another pointer's pointerdown) under no layer, More and
      delete's question, by mouse; no check walks every target under
      every layer kind, or a finger. The checks blur his window one way
      (`windowAway` in `tools/pagetest/lib.mjs`): a second tab is
      activated and then the page's again, which blurs the window with
      the cursor where it was,
      and the helper fails unless the page heard a trusted blur before
      the hide. Rejected: a frame of the check's that takes the focus
      blurs the window but moves the document's focus too, and with no
      press at all his next key then held with "slk moved on its own."
      (6 of 6 runs); a new tab brought to the front sometimes hides the
      page with no blur; a new window or a popup blurs nothing in headless
      Chrome. Every way a press ends goes through one end (`endPress`):
      its click or release, its backstop, gone (`pressGone`), and his key
      while the button is down (`keyEndsPress`); `static.mjs` fails on an
      end written elsewhere. A press that ends with no click (gone, or a
      key) leaves his keys where its down put the cursor: a layer it would
      have closed at its click stays and the cursor goes inside the top
      one; with no layer open, a link, a button, a reaction or a box of
      the ground the cursor is on takes his keys to its column
      (`followCursor`, which `keyEndsPress` already called). Before, on
      1acf92a9, with the list filter open a press on a link or in the
      reply box that ended with no click held with "What was under the
      list filter changed while it was open.": the filter closed at the
      pointerdown and gave his keys back to slk's keyboard column, then
      the mousedown put the cursor on the link or in the box, and
      `pressGone` ended the press where the filter had declared. A press
      on a message's text leaves the cursor on the body, so it did not
      hold. A press a key let go on (a button's, whose down moves no
      cursor) is ended by `pressGone` too: before, after his key and
      another tab in front, its release still sent the reaction or the
      button's press (`press-ends.mjs`: his j while a Block Kit button is
      down, then another tab in front, sends nothing). A
      modifier alone (Cmd, Shift,
      Ctrl, Alt, Caps Lock, Fn, AltGr, and every other modifier key of
      the UI Events list: Num Lock, Scroll Lock, Fn Lock, Hyper, Super,
      Symbol, Symbol Lock and OS) is no act, in a press or not: its
      keydown and keyup start none and end none, and the key it
      modifies is the act. The gate stops them before any listener
      (`modifierAlone`, the one test of it), so no layer or field keeps
      a list of modifier names of its own; before, those lists lacked Fn
      and AltGr (one also Caps Lock, the Block Kit buttons all but
      Shift), and a lone Fn or AltGr closed 13 layers and took the
      cursor off a message's buttons. Before, Cmd going down during a press was a
      key act of its own that ended the press with no landing, so the
      press into the other box then held with "slk moved on its own",
      and a press on the thread's text did not land. A modifier held over
      the whole press (a Cmd+click, a Shift+click) or let go after its
      release lands the press as a plain one does, and a click on a link
      is left to the browser alike. On a Mac the browser takes a click
      with Ctrl down at its release as the secondary click (the context
      menu's, as in Slack's app), so that one is no press to compare:
      it sends nothing and holds nothing. The page tests' reader key, which ran a script inside an act of
      his, was a Shift alone; it is Cmd+F24 now (`BLANK`, lib.mjs). A
      key he held since before the press repeats while the button is
      down: a repeat ends nothing and cuts nothing, and the press lands
      at its release. Before, the first repeat ended the press with no
      landing, and a click into the other box left slk's keyboard in
      the column he left. A move of the pointer
      puts the cursor nowhere and moves nothing), each request's in `landings` for W2 (every type the page
      can send has one, `static.mjs`: a ground part; `channel|thread` where
      slk picks, as Slack does, for a next unread, a jump, a mark, an
      Inbox row, a link, another workspace, or his own command (a slash
      command, the command line, the commands menu, a message shortcut),
      from a box or a layer; `here`, the column he sent it from;
      `returns`; `opens a layer`; or `stays`, for a request that
      moves no keys), the terminal's ground after a W3 key (under any
      layer his keys are in, where the cursor goes back to when the
      layer closes, a box too, as that ground is now: before, with his
      keys in the reply box, a terminal key that changed the thread and
      opened a form in one commit landed nothing there, and his Esc
      closing that form held, saying what was under the form changed
      while it was open; an element inside a closed layer is no ground
      either, `groundBack`: the emoji picker's search field stays on
      the page once the picker closes, and when a form opened next
      over it, ending the hold that named the thread under the form
      took that field for the place, and closing the form held a
      second time, "What was under the form changed while it was
      open"), and a banner
      that named a ground part (W4). W2 also takes the requests whose
      answer the page itself lands his keys on (`slk.pageLands`: a pin
      opened, a search match and its next, a saved edit closing its
      box, his deleted message going) when slk's place does not move,
      though slk does not mark them as moving: his search in the
      conversation closes its view and selects the match, and W6, which
      never writes `keysIn`, would hold his next key. W5 and W6 never
      write it. In a column, what his next key acts on is the selected
      message or the list's stop whatever
      control has the cursor, so a button whose menu gives the cursor
      back to none (the header's ⋯, the status button) leaves his keys
      on what they were on. A choke point's declaration that names a
      ground part lands at once, so an act that selects a message and
      opens a question on it leaves his keys on that message under the
      question; and the page does not judge the moment the cursor passes
      from one element to another (a blur with somewhere to go). When
      his window's width hides the column his keys are in, the column
      that shows takes them, under any layer, and when he had approved
      its target that is where he put them (`slk.windowMoved`, W7). A layer
      that takes his next key is the focus even while a ground field has
      the cursor (a form slk opens takes any key; its line now says so).
      A part that closed is named in the banner's last line ("The thread
      closed too."), once: a part under his layer that closed has its own
      line ("The thread under it closed.") and is not named again. A reload keeps `keysIn` and puts his keys back in
      that part when it still shows the same target; when the target
      changed the page holds once, which is accepted.
      *The banner.* While held, everything but the key line and the
      banner is inert and the cursor is on the banner, so typing, a
      paste, a composition or a drop has nowhere to go. The banner is
      its own element (`#held`) over the bottom of the column his keys
      are in (the thread's or the conversation's; for a layer or the
      list, the first reading column that shows), the whole width of
      that column so nothing of its box shows beside it, above every
      layer, and takes no room from the reading area, so nothing moves
      under the pointer; it wraps, with the name's wrapped lines under
      the name, not the triangle, and has no short form and no title. `render` makes its text, a pure function of the
      place it compares with (the place he chose; the kept place after a
      reload; where his keys were before his key in slk's terminal; none
      on a page that has just opened), the place now with its names, why
      the keys are held, and what he approved. First "Keys held" with a
      pause shape at an amber edge, and the cause, one sentence from a
      fixed table and never one that is false ("slk moved on its own.",
      "You moved slk in the terminal.", "The app changed this form.",
      "The page loaded again.", "The page loaded again, and slk had
      restarted.", "slk restarted.", "The page's size changed.", "The
      page's size changed and closed the question.", "Your
      scroll closed what was open for a message.", "The message your
      keys were on is gone.", "slk moved while the page was opening.",
      "The page has just opened.", "Your earlier request finished after
      you stopped waiting.", slk's reason for refusing his request, "The
      page had not shown slk's answer to your request yet.", or "More
      than one thing moved slk."). Then the headline ("Your keys
      are now in a different thread:", "a new form:", "Your keys are
      still in the form, which the app changed:", "Your keys are now in
      the channel:", "Your keys are where they were:" when the part's
      target and the focus are the base's, "Your keys are in:" with no
      base, or that the part they were in is closed); the part by its
      real name in bold, beside a blue triangle (a conversation by its
      #name or every one of its people; a view, Drafts or a search by
      its name, a search's by its query and scope too; a thread by its
      conversation, its first message's author and time and its first
      words; a layer by its kind, its title and what it is about; each
      with more, from the record of names below, when another place
      reads the same; one slk has not named yet by its id), its quoted
      words untrusted, stripped of newlines and direction controls,
      cut at a word's end to 40 characters at most, never bold; where in it the keys are (in the reply box, on a
      message, on a row, in a field, a row in a message with that
      message when another reads like it); and, when other parts are still
      unapproved, one line naming them and saying the page stops again
      when his keys go there. The key line shows only `Esc` Go on. The
      banner is drawn again at any frame where its text would change (a
      name that came later, a layer that closed by itself, a move during
      the hold), and the 400 ms start again. *Two places never read
      the same.* The page keeps a record of names (`nameRecord` in
      page.js): one per page, in sessionStorage (`slk.names`) so a
      reload keeps it, and in memory, so a page whose sessionStorage
      throws keeps it for as long as it stays open. It holds
      conversations, threads, views and forms, each with the parts its
      name is built from (title, workspace, id; a thread's conversation,
      author, time stamp and words; a form's app, title and open time),
      and the one target each name line it has shown stands for. A place
      goes in when a banner names it, when he approves it, and when it
      is met as a rival. A name is a function of the place's parts and
      the record, and nothing else: it takes the rungs of its ladder,
      readable first and an id last, only as far as it must to read
      unlike its rivals, the record's places of its kind and, for a
      conversation, the channel-list rows that read the same; for a
      thread, every thread root loaded on the page (the channel column,
      Threads, Activity, the inbox). A thread's rungs: its workspace
      when a rival is in another one, then the day, the date, the time
      with seconds, more of its words up to about 120 characters, then
      the seconds with the Slack time stamp's fraction, which no two
      messages of a conversation share. A conversation's: its workspace,
      then its id in brackets ("Ana Ruiz (D04QX7K2LM)"); the person's
      handle would read better, but the page has no handle until
      gui.Channel carries one. A view's and a search's: the workspace
      (a search is keyed by its query and scope, so another search is
      another place). A form's: the time it opened, with seconds, then
      its view id. A name can change when a rival enters the record;
      two places never share one. A form is one place by its view, the
      same form when the app draws it again. The backstop: `nameOfPart`,
      the one function that finishes a part's name line, climbs again
      when the line is already the record's for another place, and so
      when the pair of it and the focus line is another focus's (what
      the focus names: a field by its id, not the words its layer
      shows, and nothing of the column under a layer, which no line
      draws; a message the focus names then takes every rung of its
      time); static.mjs fails if a name reaches the banner any other
      way, or the focus line is keyed without its part's name line. From
      1e6b9cc5 to this change the focus key of a form's own focus held
      the column under it, so the same form over the thread after a
      reload climbed to "(opened 1:03:13 PM)" against itself over the
      channel before; the gate's one cell that saw it
      (`a form field|another conversation|reload same slk`) sat past the
      900 s `hold-gate.mjs` never finished in. Conversations stay in
      the record until the page closes; threads and forms are capped at
      500, the least recently used going first, but never one he
      approved or one the banner compares with. Limits: the record is
      one page's at one address. slk serves its page under a new token
      at each start, on a free port unless `SLK_THREAD_PAGE_ADDR` fixes
      it (as in docker), so a restarted slk's page starts a new record;
      a reload of the same address keeps it. A thread root met only as a
      row (Threads, Activity, the inbox) has no clock, so it is taken to
      tie at a time rung unless its time stamp tells the two apart in
      every time zone (the minute, a day or more apart, the seconds, the
      fraction). No position ("the 2nd of
      3"): it changes as messages load. `hold-gate-names.mjs` generates
      sittings of A, then M, then B (and A again), M made by slk, by his
      click, by his key and by his key in slk's terminal and A reached
      by his own act: threads at each rung and in two workspaces, direct
      messages with people of one display name (one of them only in the
      channel list), groups, Drafts in two workspaces, searches, a file,
      forms of one title (two opened in one second, and one over B),
      a conversation he opened himself that then left the channel list,
      a thread root shown only as a row of Threads, a message in the
      channel column that reads as the root of the thread slk opens
      (never entered), ids shaped like
      Slack's, a reload in the middle, a sitting whose sessionStorage
      throws, one with the cap at 3 and one with the cap at 2 over three
      forms drawn in one hold, and asserts over the whole sitting that no
      name line stands for two targets or reads as the plain name of
      another place he was put in, the channel list or a row shows, and
      that no thread's name line reads as the plain name of another
      message the page shows (any column, a Threads, Activity or Inbox
      row). The
      gate's own look-alike cells (five thread twins, one per ladder
      step; two direct messages with people of one name; two groups
      with the same first three people; Drafts in another workspace;
      another form of one title; a file link in a message that reads
      like another) assert the same per cell. Esc is refused when the
      text painted is not the text now, and when the keydown is a
      repeat. The hold ends only with an Esc at least 400 ms after the
      banner painted, or a press on Go on, while the counter and the
      place it named still hold; while slk keeps moving it cannot end,
      which is accepted. Rejected at gate 7: notes built from what moved
      (`whatMoved`, `groundMoved`, with a short form for a narrow line);
      in three rounds the page checker found a note that left out
      something that moved, so the banner names only the part the next
      key acts on, and every other part waits for its own stop.
      `hold-gate.mjs`, `hold-gate-pairs.mjs`, `hold-gate-under.mjs` and
      `hold-gate-width.mjs` (on `holdwalk/gate.mjs`) ask the gate's question with the check's own
      record as the oracle: his keys in seven places (the reply box,
      the message box, a message in each column, a form's field, his
      emoji picker, a Drafts row) crossed with slk's moves (another
      thread, one that reads alike, one in another conversation, one
      whose first message has no text, the thread closed, another
      conversation, workspace, direct message or group, Drafts opened or
      closed, a form opened, drawn again or closed, his message gone),
      alone, with slk's counter pinned, two and three in one commit or
      one after another in each order, away and back, after a reload
      under the same slk and under a new one, and seeded random pairs
      by name (`HOLD_GATE=<words>`); the thread closing under a form with every other move; the
      moves made by his key in slk's terminal, with its time proof,
      alone, with a key of his in its quiet, from a key before his last
      act, and in pairs with moves by no one, the hold ended between and
      not; a name that changes with no commit while a banner stands,
      which the banner must read at the end of its quiet and at his Esc;
      and the part under a layer of his (every kind in the page's table,
      `layerKinds`, opened as `layers/setup.mjs` opens it; a kind with
      no opener fails, and `hold-walk-layers.mjs` fails on a kind that
      is neither a layer's row nor a field's) changing or closing while
      it is open, then the layer closing by his Esc or by slk, where the
      banner after his Esc must say what was under it changed and name
      the thread that closed, and one after slk's close that slk moved;
      the form and the More menu again with text that comes with no key
      as the first input after the close (a hold stands then, or no
      field has the cursor: it holds and nothing is sent); an app's form
      slk opens over his reply box or message box, where the close gives
      the cursor back to his box: a move under it that left his own part
      as it was holds nothing, his text goes into his box, and the part
      the move changed holds when his keys go there, naming it;
      and his window going to 760 from a channel message or the message
      box, under a layer he opened there (All keys, the jump box, a form,
      the emoji picker, the More menu) or none, alone or with slk
      changing the thread or the conversation before or after: under a
      layer that stays open nothing holds, a layer the width closes, no
      layer, or a box the width hid holds once for the page's size, and
      with slk's change a hold gives slk's cause; after the hold for the
      size, his i or his Enter, then text that comes with no key (an IME
      or dictation, which the page lets in when nothing but where his
      cursor is in a part he approved moved since he chose, and only in
      the part and target he last put his keys in, with no layer of his
      closed over a ground that changed: `admitsText`; no state the stub
      reaches puts the cursor in a field with the last two failing and
      no hold standing, so `static.mjs` pins them; and a text input
      event, never a file picked, starts an act of its own), then Enter,
      holds nothing and writes only to the thread his keys are in; and
      the width closing his emoji picker or More menu, or hiding his
      box, then text with no key first: it holds for the size and
      nothing is sent. Text the gate refuses is not kept: the reply box
      stays empty and slk gets no draft of it (a real IME's composition
      text, which the browser does not let the page cancel, is not
      checked). `hold-walk-openers.mjs` presses every key of the page
      from a message in each column and from the channel list, its Ctrl
      keys and Tab and Shift+Tab from each box, and clicks every button
      that opens a layer from each box: where a layer opened, the
      ground he last put his keys in (`slk.keysIn()`, read only) is as
      it was, or the ground place of the control he pressed when its
      menu left the cursor on it; with none, it moved only to where his keys are when the
      act is over; his keys off the ground are in a layer; his own Tab
      inside his part holds nothing; and a banner puts a control in the
      part it is in. `hold-walk-middle-1440.mjs`
      (`holdwalk/middle.mjs`) start from his box with slk's keyboard in
      the other column (the reply box with the channel's, the message
      box with the thread's) and from the two agreed starts, at 1440,
      and act every key a box takes (each Ctrl+letter,
      Tab, Shift+Tab, Esc, Enter, the arrows), typed text, a drop, and
      a click on every control and patch of ground the start shows,
      each press quick, held 150 ms and held 400 ms, with slk refusing
      every request: after each act `keysIn` is as it was or the ground
      place his keys are in, a mixed start ends as its agreed start
      does or holds, no hold stands and no "The page moved" shows; then
      slk closes the thread or covers the channel with Drafts, he ends
      each hold and writes, a hold names slk's move or a layer's ground
      that changed; right after the act the box with the cursor, or
      slk's keyboard column with the cursor on the body, is where the
      walk's own model says he put his keys (the box he started in, the
      column of what he clicked, or the keyboard's column after his key
      let go of the box), and his write after slk's change goes there,
      or, when the change took that column away, only where a hold he
      ended named (the channel on a banner line of its own, as the
      thread's name holds the channel's too); his keys are never in a
      column the page hides; and when his cursor is in a ground box at
      an act's end, slk's keyboard column is that box's column (the
      openers walk and every table walk check it too). His click into
      the box now agrees the two, so each mixed start's setup by his
      click is checked to end agreed, and the walk forces the mixed
      start by a focus that is no act of his and ends the hold that
      follows. `static.mjs` pins the starts and the
      sizes. `hold-walk-middle-cells.mjs` holds the cases between an
      act's two ends: slk's commit between his button going down and
      its click, inside a composition, after his key and before its end
      task (the page kept busy 400 ms), a drop into a part that changed,
      a press released off its control (nothing happens at all), two
      keys in one frame, Esc in a box then text with no key from each
      start, a click on a thread message's text from the reply box
      with slk's keyboard on the channel, which selects that message,
      slk's data while his button is down on a thread message's text or
      the thread's title from the reply box with slk's keyboard on the
      channel (the thread drawn again holds nothing and his write goes
      to the thread; another thread put there holds naming it, and his
      write goes to it), a press on a column's title or empty ground
      from the other column's box (his write goes to the column he
      pressed in), a press on the list's empty ground (the box keeps
      the cursor), and at 760, after a channel message is selected,
      slk's keyboard in the thread and a press on the thread's title or
      empty ground and his Esc keeping it there, and the acts that end
      in a box: a click into either box with the other column's message
      selected (slk's keyboard goes to the box's column, and Esc leaves
      his keys there), a drop into the reply box, and Ctrl+S's menu
      opened from the reply box and closed by Esc; and, in each column,
      slk changing it while his keys are in the other column's box: his
      first press on a message's author there holds, naming the column,
      and asks for no profile, and after he ends it the next opens the
      card and its Esc holds nothing; i while his button is down on a
      channel message's text; and a form slk opens over each box with
      nothing else changed, closed by his Esc with no hold and the
      cursor back in the box. `hold-gate-press-key.mjs` presses down on
      the other column (its box, a message's text, its title) from each
      box, presses j, i, a letter or Enter with text in his box, and
      lets go (24 cells: no hold, nothing he typed sent, his keys in the
      column he pressed in, the key acting there, the release landing
      nothing more), and presses down on a button of the other column
      and types a letter (it goes into his box, and the button's click
      runs at the release). `hold-gate-unapproved.mjs` makes
      that sitting at 1440 from each box, and presses once each kind of
      control of the changed column (each button and link by its
      words, a time, a select, an author, a message's text, the title
      and the box, and what each message's bar shows under the
      pointer), and every item of each layer a press there opens,
      opened before slk's change: no request leaves the page before a
      hold that names the changed part with a true cause. At 760 one
      column shows, so neither start has the other column on screen;
      the walk lists them. It presses no link to find layers: a link
      opens nothing over the page, and one the browser opens in a tab
      of its own hides the page. The cells that need the mixed
      state make it by a focus that is no act of his.
      Then he goes on as he would: he ends each hold, writes where his
      keys are, by key and by click, each write slk's table of page
      actions has there (reply, send, react, edit, delete, a Block Kit
      button, Mark unread and Copy text from the More menu, a form's
      submit, a Drafts row's delete), closes the form, goes to the other
      column and writes there. `stepTable` holds the walk's writes, and
      the table's other writes on a message, a box or a conversation
      with the reason each is left out, to `pageActions`; `stepsDone`
      fails when one was not done by key and by click in each column it
      fits. Every write must name what the record says he approved for
      its part, and his one-key write (U) right after Esc must act on
      the message the banner said his next key acts on, and on none
      where it named none (after a reload or his message gone no message is
      selected, and U and E do nothing); each banner must name his keys' part as slk shows it, by
      the name the record gives it, with the headline the record's own
      comparison gives, list the other unapproved parts and no more,
      show whole, and read unlike any other place's; Esc must leave his
      keys in the part it named; a repeated Esc and an Esc at a stale
      banner end nothing. `HOLD_GATE=quick` walks a slice.
      `hold-notes.mjs` walks every way into a hold (refused, failed, no
      202, no answer, not said, Esc on "Opening…", an app form's box,
      the terminal, a snapshot, a reload) with every kind of move and
      fails on a banner that does not name where the keys are or gives
      the wrong cause.
      The text stays in
      its box for its old target, as a draft. The terminal is less
      careful: `openThreadPanel` keeps the old thread's text as its
      draft (`SetDraftContext`) and stays in Insert mode, so the next
      keys type into the new thread's box; the page holds them instead.
      *His own request.* slk marks the action types that move the keys
      in `<meta name="moves">`, beside `postedAlone`; a send or a reply
      whose text is a slash command is a mover too (`slk.movesPlace`,
      the test of slk's `parseSlashCommand`, checked against the wire
      fixture's cases by `wire.mjs`). An act that sends a mover leaves
      `chosen` waiting for it: every input until slk answers does
      nothing, and the key line says a quiet "Opening…" ("Sending…" for
      a form's Submit and a slash command); Esc stops waiting, which is
      an act (W5); a move nobody asked for while he waited holds at that
      Esc. Refused or failed, or answered with no 202, or let go of
      before the page saw how it ended: in place (slk's counter his
      choice's, the keys where he chose) nothing holds, its sender says
      slk's reason (the key line says one slk let go of), and his next
      key acts. Where the keys can no longer act where he was, the hold
      starts, its banner giving slk's reason as its cause,
      unless that apply opened a question on the request's own token
      (the join question, `slk.askedOn`), which is its answer. A form
      slk opens after he stopped waiting does not open on the page (the
      toast offers it), but it moved slk's place, so the keys hold until
      he goes on.
      Rejected: v2 wrote "the place now" in the writers and trusted a
      `moved` flag; the page checker's seven probes (a stranger's move
      approved by a terminal commit in the same fetch, a late terminal
      commit, Esc on "Opening…", a stale note, a non-mover's commit that
      moved the box, the first act of a new page, a slash command) each
      sent a reply to a thread he never chose. A counter-only gate was
      rejected too: the layout, a menu's letters and rows redrawn change
      where a key acts without moving slk's counter.
      The stub the checks run on (`tools/pagetest/lib.mjs`) is never
      kinder than slk by default: it ignores a type with no row and an
      id taken, then refuses an old counter (uploads too), reads its
      exempt and quiet types from slk's table, moves its counter by
      itself when its place parts change (`s.moved` for a move they do
      not show: the app, an edit, a move set up for later), and settles
      a mover in the commit of its move; slk's split order, the move
      after the settle, is a named option (`splitSettle`), and the
      move without the name throws. A check that stands in for a
      feature's action gives it a row (`rows`). `wire.mjs`
      holds its counter rule and its order to slk's, and counts the
      table's anyCounter and quiet fields a second way, so the stub's
      reader of the table misses no row.
      `choice.mjs` checks each writer, each clause of the gate, the
      probes and the paper attacks' sequences (the More menu's letters
      approved by a terminal key, a key queued before the paint, a
      narrowing during a hold, text put in without a key, slk
      restarting, a terminal move before a reload, a first paint of an
      empty store, one conversation id under two workspaces, a stale
      request refused). `chosen-commits.mjs` checks commits pushed
      together, which the page fetches together, and walks every
      non-mover type; `chosen.mjs` checks the wait, the
      hold's ending (an Esc sooner than 400 ms after the banner painted
      does nothing), the race of a key with an apply, and the plain
      flows that must not hold: typing while messages arrive, his own
      switch and then typing (it waits, then lands), a click into a box
      and typing, layers opened and closed fast, a wheel scroll and a
      click, a double click (Tab through a form is `apps.mjs`'s).
      The walk (`hold-walk-box.mjs`, `-fields`, `-keys`, `-layers`, on
      `holdwalk/table.mjs`) is a table: each way in (the channel box by
      a click and by `i`, the thread box, an edit, the field of each
      layer that has one, the pins' filter and the search field, the
      channel list, a message in each column, the Inbox, an app's Home,
      the Drafts view, each layer without a field) by the reader's last
      act there (a typed character, an arrow, Home and End, Cmd+A, a
      paste, a click in the field, none) by what slk changes (each view,
      the conversation, the workspace, a thread at 1100 and at 760,
      another thread in the thread column, the thread closing,
      the window narrowing to 760, the message the place is about gone,
      every part drawn again unchanged); then " jj fine" and Enter. The
      boxes are crossed with every last act and every change that takes
      a box away; the other rows take every last act with the first
      change that moves them and every change after one act, and one of
      the four views, which are one mechanism to the hold. Each row
      says what it hangs on and each change what it affects; where they
      meet the first key is held, the hold's line shows and nothing is
      posted, and elsewhere nothing is held, and a field whose target
      stayed sends nothing to the new conversation. It reads
      `slk.layers`, the server's view parts and the scripts that call
      `slk.cover`, and fails on one it has no row or change for.
      `hold.mjs` keeps its
      walk of every part the server lists and of the line at each
      width.
    Why: four rounds closed the late arrivals and stale targets their
    checkers found one caller at a time (`slk.since` at each place, a
    `focusMoved` test, a global `slk.asked`), and each next checker found
    a caller that forgot: the edit box took the cursor after the reader
    went on, a view over the box turned "Thanks jj" into a Home button
    press, a landing moved the selection, a hint drawn for a message
    acted after it scrolled away. Round 6 compared the place at every
    key but decided whose change it was from tokens (the newest request
    of a kind, live until the next key) and from queued callbacks, and
    the third deep check wrote through each: a late answer to an older
    request of the same kind, a timer's move taken for his act. Now
    nothing decides by timing. Round 5's hold started only when the
    reader's last act was a typed character in the field, so a click
    into the box, `i`, an arrow, Cmd+A or a paste followed by a view
    over the box let " jj fine" press a Home button, and a picker that
    closed because its message went let the next keys act on the page.
    Rejected: a hold that starts on any blur of a field (it fired on the
    page's own blurs and on a script blur in a check); the gate's try
    of holding when a field had the cursor and none does at the key
    (`inField()` then and now): the edit box closes as its own save or
    cancel lands, so it held the edit's Enter and Esc, and it cannot
    see a place that changes with no field in it (a menu that closes
    under the keys, a view over the list's keys); comparing places by
    the focused element rather than its identity: a field the page
    draws again is a new element in the same place, so a redraw held
    the keys (an app form's box when slk draws the form again
    unchanged: `hold-walk-fields.mjs` fails seven cells on it); and
    form answers kept
    in the tab's storage (they are in memory only); a grace window after
    each act in which slk's changes count as his (any delay of slk's
    breaks it, and any change inside it passes).
    Not covered: `moves` is the page tests' list until slk serves it
    with each update's author (the commits of one update applied as one,
    each saying which request made it): until then an apply that
    settles his request and carries a change slk made on its own in the
    same update takes that change as his; a request whose outcome the
    page never saw and slk still holds waits until Esc; a form an app
    opens on his press holds unless slk ties it to the request; what the browser does with keys during a pinch zoom
    in terminal-browser; how late slk's answers come in practice; a
    thread slk opens while the page's own cover (Inbox, pins, search)
    is up at 1100 or 760 does not show until the cover closes, so the
    keys stay in the cover, which is where they were.
  - **A click acts only on what the reader aimed at** (`page.js`, "A
    click on what the reader aimed at"). A press acts only on a control
    that has lain under that point, unmoved, for 400 ms from the frame
    that showed it there, whoever moved it; the click must land on the
    control its press (or, for Enter and Space on a button, its key)
    began on, the same element with the
    identity it had then; the second press of a multi-click acts only on
    the control the first one hit. Otherwise the rest of the act does
    nothing and the toast says "The page moved. Click again." ("Press
    again." for a key).
    A control his own click changed in place is still the control he
    aimed at (`clickChangedAim`): a list section's header turns its
    `aria-expanded` as it folds, and the draft preview's button its
    `aria-pressed`, both part of the identity. The change counts when
    the page made it after the click was let through, on the element
    he pressed, with the act still open; slk's apply never counts, and
    a control drawn again is another element. The control keeps its
    record, and with it the box it stood still in: the still time
    holds for what moved under the pointer, not for the thing just
    pressed that stayed under it. A second press acts at once where
    that box and the control's box now both hold the point (a pinned
    group's header ends 3 px lower after its own fold and still holds
    the point pressed), and waits the still time anywhere else: a
    control its own change took elsewhere (the Snoozed shelf's header,
    which opens upward from the sidebar's foot and ends 165 px higher;
    a sticky header, a list that scrolls to keep its header in view)
    is pressed at a point its still box does not hold. The point is
    all that tells the two apart (`groups.mjs` holds both). Both clicks of a
    double click on a section header now act, as in the Slack app.
    Before, the second was refused with the toast on the very header
    the first had folded (`listsort.mjs`, 0 of 5 double clicks, now 5
    of 5), and a second click on the draft preview's button was
    refused whenever it came inside the browser's 500 ms multi-click
    time (`draftpreview.mjs`, 3 runs of 7).
    *When a change showed* (`page.js`, `whenShown`) is the time every
    still, hold and "has he seen it" rule reads: when a control moved,
    when the hold's banner, the first paint or a draft painted. It is
    the presentationTime element timing gives for the frame that
    painted the change, plus `shownSlack`, 17 ms. A move has no text of
    its own to time, so `whenShown` puts a marker in the page in the
    same script run (`.shown-mark` in `page.css`): one dot of 1px type
    at 1% ink, fixed in the window's top-left corner above everything,
    under no pointer, inert, hidden from the accessibility tree, outside
    the body. It paints in the frame that paints the change or a later
    one; its 'element' entry gives that frame's time, and the marker
    goes. Only painted text gets an entry: a marker with transparent
    ink, opacity 0 or at the window's bottom edge got none, so the 1%
    ink is load-bearing, and static pins the rule as it is. A marker
    serves the calls of the script run that put it in (it ends with that
    run's microtasks, so no frame can come between); a hidden page draws
    no frames, so there one marker serves every call until the first
    frame after it shows. The page so holds one marker for each script
    run that asked while entries were still to come (12 to 16 in a
    burst of 40 changes at about four a frame), and one while hidden. A
    marker shared across a frame that could paint it would give a stamp
    up to a frame early, inside the slack, so the checks hold each stamp
    less the slack to the change's own presentationTime within Chrome's
    4 ms grain, not merely to "not before". A marker whose entry does
    not come (one taken out before it painted) takes the time of a
    newer marker's entry: the newer marker's frame began after both
    went in, so it showed the older change too; if the older one had
    already shown, the later time is the safe side. An entry whose time
    is not after its marker went in (none, or 0) stands for no frame of
    it, and the time the entry came stands in. The page takes
    `performance.now()`, an event's timeStamp and an entry's times as
    one clock, as a browser gives them; a check that moves time moves
    all of them (`read.mjs`, held to it by static). Until its entry
    comes a stamp is pending: the change counts as just made, so a
    press then is refused. Chrome gives the time in whole 4 ms; it
    looks rounded up (in
    a run of 200 no entry's presentationTime was below its paintTime),
    not proven, and the slack covers it either way, as it covers the
    step from Chromium's frame to the terminal's screen, which the page
    cannot see. Measured in the checks' headless Chrome (`still-clock`,
    `still-shown`): the stamp less the slack fell on the change's own
    presentationTime in every change compared (372, among them 56 whose
    frame repainted 160 blurred boxes and took about 0.9 s to paint, 56
    second moves across one such slow frame, and 28 made in a press's
    own task; and 400 more in a probe before); an entry reached the page
    0.6 to 166.1 ms after its presentation. Measured in
    terminal-browser (0.19.0, Chrome 156), the pane the thread page
    opens in, by a probe page with `.shown-mark` as built: 240 of 240
    entries came (light changes, 160 blurred boxes and long text, on a
    dark and on a white background), each presentationTime non-zero,
    after its marker went in, equal to renderTime, in the same 4 ms
    grain and never below paintTime (0.6 to 27.1 ms after it); an entry
    came 0.2 to 22.6 ms after its presentation, one marker at most was
    live and none was left. An earlier probe there, with a 7px opaque
    marker, found 120 of 120 at about 120 frames a second.
    The rule before: `performance.now()` three frames deep (three
    nested `requestAnimationFrame` callbacks) plus the slack. It held
    under busy work on this machine (never early in 1,761 changes quiet
    and 1,742 under 16 to 36 busy threads or processes), but a slow paint
    beat it: with those 160 boxes repainted in the task of the move its
    stamp came before the presentation in 40 of 40 changes, by 622 to
    1,107 ms; the page checker found it early in 9 of 40 with a lighter
    layer. It stays only where the browser has no 'element' entries,
    decided once at load (`still-shown` loads the page with none): there
    a marker's stamp would never come. A frame's own time, which the
    page read before that, came before the change itself in 12 of 20
    tries; no asset script reads one (static).
    The first cost is the over-hold. A correct click on a control that moved
    waits past the 400 ms until its stamp comes: 17 to 151 ms past it
    in 40 tries (the checks accept 240); after the answer to his own
    switch a press on a control that did not move is first taken 17 to
    133.2 ms after the paint in 130 switches (the checks accept 220; 20
    to 266 under the rule before). In terminal-browser the entries come
    within 22.6 ms, so there the wait is about the slack and that; this
    is reasoning from the probe's delivery times, not clicks measured
    there. Keys in fast use wait for nothing.
    A second cost: when a message moved under his resting pointer and
    then changes in place without moving under the point, it keeps its
    still box only once 400 ms have passed from the first move's stamp
    to the second move's measure. The measure runs in a frame's
    callback, before that frame is shown. So the still box comes later
    than the two stamps would grant it, by that frame's lag to the
    screen plus the slack. A press in that time is refused with the
    toast, where the rule before let it act. It never lets a press act
    early.
    Known: on a visible page in a browser that has 'element' entries,
    if none came at all, every stamp would stay pending: a click on what
    moved is refused ("The page moved. Click again."), and after slk
    moved his place his keys and clicks hold ("Keys held · slk moved on
    its own.", or after his own request "The page had not shown slk's
    answer to your request yet.") until an entry comes. No case of it
    was found. The bound on markers holds only while frames come: on a
    page the browser calls visible that draws no frame, each script run
    that asks puts in a marker of its own, and so does each run of
    microtasks in one task after the last one's ended; they would add
    up. No such state was found. A key in the 17 ms between the first
    paint's presentation and its stamp is held, as it should be, but
    the banner says "slk moved on its own." where the page has just
    opened, and the same after a move in slk's terminal: admit asks the
    paint guard before the quiet, and both hold then. Time the page
    spends behind another tab counts as still time: a control that
    moved less than 400 ms before the page went behind another tab can
    be pressed at once when it comes back. The page before this change
    did the same; the next change fixes it.
    What acts is one test, `slk.acting`: a link, a button, a field, or
    what the stylesheet gives the pointer cursor; a control is named by
    `slk.identity`, the same names the keys' place uses: what it belongs
    to, what its handler reads, its pressed or current state and its
    label, so for the keys' place and the still time one the page draws
    again in its place is the same, and one slk drew again with another
    meaning is not; a click needs the element itself. Each control in
    view keeps its box, when it last moved, and the box it had when last
    still for 400 ms, measured at most once a frame and only after a
    change: the DOM, an image or a font that loaded, a transition that
    ended, a resize, a scroll the reader did not make. What his own act
    draws or moves is dated like any other move, at the frame that shows
    it: the menu his click opens, the action bar his pointer shows, the
    question his key opens and what his key scrolls each wait 400 ms
    under the pointer. Before, a measure while an act of his was open
    (a 1 px move of the pointer opens one for 100 ms) took every move
    it saw as his and still at once, whatever made it: a control a
    script moved under the resting pointer right after that 1 px move
    acted at once, 10 of 10 (`still-bless.mjs`), and so did one an
    image, loading in that act, pushed there (`still-real.mjs`). A
    layer that closes uncovers what lay under its box, which is then
    new under any pointer (the message it was opened for stays, as a
    press on its text). His own scroll, his wheel, a scroll key of his
    (see "His scroll keys", below) or a drag
    of a scroll bar while his press is down, moves the boxes with the
    content; a script's scroll moves
    them. A scroll is his drag only if
    its event came after his press went down, and the press is gone at
    whatever ends it (the window's blur, the page hidden, a move with no
    button down, a pointercancel, another pointer), so a release the
    page never got leaves no scroll his (`still-held.mjs`). His drag's
    last scroll can reach the page after his release: the browser sends
    the pointerup at once and the scroll's event with the next frame.
    So a scroll whose event's time (when the scroll was made) is after
    his press went down and before his pointerup is his too
    (`heldScroll`). A scroll made after the pointerup has a later time
    and is not his. Of the window's four rules, two have a cell and a
    mutant that fails it (`still-scrollown.mjs`). Only a release the
    page saw opens it: a press that ends otherwise opens none
    (drag-late-gone, his press ended by a move with no button down).
    His window's blur and the page hidden end the press (`pressGone`)
    and close the window, so a scroll whose event comes after he left
    the window is not his (drag-late-then-gone: his release, then his
    window's blur, then the scroll's event). Two only limit how long the window lives, and no check fails
    without them: the first frame after the pointerup closes it (that
    frame's scroll events come before its animation callbacks, the
    first of which is the close), and his next pointerdown closes it.
    Chrome sends a scroll's event in the first frame after the scroll,
    and a scroll made after his next pointerdown is that press's, so no
    case is known where either changes a result; they can only take a
    scroll from him. Before, the press's end was read when the scroll's event came, so
    his drag's last step before his release was not his: a click on
    what it brought under the pointer was refused (`still-scrollown.mjs`,
    his-drag-late). A key's
    scroll was a move for a while (still rule A dropped the scroll keys
    because the page's own scroll in a key's act counted as his); with
    the page's part taken out, his End that brings a message under the
    pointer acts again. Of a scroll,
    only what the page did not make itself can be his: every scroll the
    page makes (`scrollIntoView`, a `scrollTop` it sets, a focus that
    scrolls) goes through `slk.ownScroll`, which notes how far it moved
    each scroller, and the scroll event (`scrolledBy`) takes that part
    out first, then the browser's pull back into range when what the
    scroller holds got shorter; only what is left, with his wheel, his
    key or his held press there for it, moves the boxes with the
    content, and the rest is a move. Before, a scroll was his by the
    time alone: any scroll within 1 s of his wheel, inside an act of
    his, or while his press was down, slk's own included: in
    `still-scrollown.mjs` a click 150 ms after the stream's own
    keepScroll brought the mention under the resting pointer, 100 to 900
    ms after his wheel, acted 24 or 25 of 25 per delay, after the
    browser's pull back into range 22 to 25 of 25, and after slk's
    scroll while his button was down 25 of 25; now each is refused,
    and a click after his own End or drag acts. A scroll's owner is
    known by who made it, not by the time it came: any window of time
    left slk's scroll inside it his.
    A scroll of his moves every box the scroller holds, but those in a
    sticky or fixed box inside it, which the scroll leaves where they
    stand (the list's header with the workspace picker and the
    new-message button, its filter, its presence foot): the measure
    notes that box when it makes a record (`pin`, `pinOf`), so a scroll
    reads no style. While a measure is due (something changed since the
    last one), a scroll is his only if every other box it holds now
    stands where the scroll moved it (`movedWithScroll`); else it is the
    browser's scroll anchoring (on in every scroller but a stream), which
    keeps the rows in view in place when slk changes what is above them,
    and it is measured. Before, that anchoring scroll inside his wheel's
    second was his: in `still-anchor.mjs` a click 150 ms after slk swapped
    a row above the list's view, so the row above his came under the
    pointer, acted 25 of 25 at 100, 300 and 600 ms after his wheel, and
    one on the row his wheel brought under the pointer, after slk added
    rows above, was refused 25 of 25. Without the pin the check took
    every scroll of the list as not his while a measure was due, for its
    sticky header stood (208 of 208 in a probe): a click on the row his
    wheel brought under the pointer waited 232 to 248 ms (25 of 25), and
    the picker's record, carried along by his scroll though the picker
    stood, made a click on it wait 400 ms after a tick of 2 scroll events
    (25 of 25; 3 of 10 in a probe of ticks of 1 or 2). A sticky box that
    is not stuck does move with the scroll. Its record, left in place,
    then differs from the control at a press, which measures it and
    refuses the press: slk's own case is the filter's field above the
    presence foot, which moves with the list's last 66 px of scroll
    (refused with the pin and without it), and the cost is a sticky box
    that is not stuck and goes with the whole scroll, whose click waits
    400 ms where the scroll used to carry its record along (a box of the
    test's own: acted 25 of 25 without the pin, refused 25 of 25 with it;
    slk draws no such control). A cost the anchoring commit's message
    did not name: when slk's change to the list lands in the same frame
    as his wheel's scroll, a click on a row that moved only with his
    scroll waits, for `scrolledBy` takes the whole scroll as not his when
    any box moved otherwise, so the measure counts that row's move as
    slk's. In the checker's cell slk moves a row from above the view to
    just above the row his wheel brings under the pointer, which stays
    where it was: a click sent right after his wheel was refused 3 of 3
    (clickWaits 242 to 245 ms; on ff497ebe it acted 3 of 3), and one sent
    100 or 300 ms later acts 6 of 6. A rule per box (a box that moved
    exactly by his scroll stays his) would remove it; it is not built, as
    the cost is one wait of about 245 ms when a change to the list and
    his wheel share a frame. The cost of the check, under 20 to 22
    page tests at once: one pass is under 0.1 ms at the median and 0.2
    ms at most on the stream with 1,040 messages (67 boxes measured, 31
    in the stream), about 12 µs in a timed loop, and the scroll event's
    whole time with and without it differs within the noise. In the
    stream a measure is due at every scroll of his wheel while the
    pointer rests on messages (the action bar follows the pointer), so
    the pass runs at each scroll event there; in the list with nothing
    changing it never runs. The pin reads take at most 0.1 ms in a
    measure, 37 µs for all 65 records read anew.
    `static.mjs` fails a scroll call in the assets that goes around
    `slk.ownScroll`, and a focus outside it that does not say
    `preventScroll: true`, in every script of the assets folder: a write
    of `scrollTop` or `scrollLeft` (`=`, `+=`, `-=`), `scrollIntoView`
    and `scrollIntoViewIfNeeded`, and `scroll`, `scrollTo` and
    `scrollBy` on an element, on `window` or bare (the scripts are
    classic, so a bare call is the window's; the one bare call is
    ownScroll's own of the scroll it is given, named by its text); and
    it fails a write of `location.hash` or of a location with a `#`.
    This rule carries the lent second of his scroll keys and his wheel
    (under "His scroll keys"): a scroll the page made and did not mark
    is the one kind that could use it. Not held by it: a scroll through
    a computed name (`el[k] = 0`, `el[name]()`); `select()` and
    `setSelectionRange`, which the focus rule holds to the caret's
    choke points and which scroll no pane (the checker's figures under
    "His scroll keys"). The cost: everything his own act draws or
    moves under the pointer waits 400 ms (the hover bar's React, the
    Delete his d opens, a row the page scrolls under the pointer for
    his j), and so does the viewer's Next after his step, which acted
    3 to 20 ms after the first on b64afe4d and waits 404 to 420 ms
    since 6a035705, whose message named it only through its general
    sentence. A second click on a section header waited the same way
    until `clickChangedAim` (above). His scroll's
    delta is taken from where each scroller stood at the last measure,
    which records every scroller's position again (`scrollers`): a
    scroll put back within one frame sends no scroll event (slk takes
    the last message away and puts it back in one pull, and keepPlace
    returns the stream to its bottom), and the position the last event
    left was then stale by that message's height, 56 px in one scene and
    103 px in `still-wheel-keep.mjs`'s, standing at his wheel in about
    13 of 36 loads. With it stale, a button his plain wheel brought
    under the pointer was refused for longer than 400 ms (13 of 13
    clicks at 60, 150 and 300 ms, by mouse and pen; it acted at 450 ms,
    4 of 4), and a real move in his wheel's frame within about 12 px of
    the stale amount was let through: a 28 px button moved 44 to 68 px
    against a stale 56 acted, and moved 41 or 71 px was refused. Within
    0.5 px the page saw no move; further off it saw the move, but the
    still box (the box before his wheel shifted by his scroll and the
    stale amount) sat where the button arrived, so the press counted as
    aimed at where it had stood still. `still-wheel-keep.mjs` checks
    the click 150 ms after his wheel (it acts) and a block coming in
    above the control in his wheel's frame, moving it by that message's
    height or by a third of the control's height more (both refused;
    before, both acted, and the plain wheel's click was refused, 30 of
    30 cells each in five runs). A press is judged by what is on screen
    at the press. A scroll shows in the frame that makes it, and its
    event reaches the page only with a later frame: when slk's note
    under the box made the channel's stream shorter, the stream's own
    keepScroll, run inside the frame's update, brought the mention under
    a resting pointer, and a press 1 to 11 ms after that scroll, its
    event still 30 to 152 ms away, was judged by the boxes from before
    it and acted. So at each pointerdown, first in the gate, the page
    takes in every scroll whose event has not come, through the scroll
    listener's own code (`scrollsSeen`, `scrolledBy`): his own wheel
    still moves the boxes with the content, and a scroll of the page's
    is a move. And a press on a control whose box differs from its
    record (the layout changed with no event the page listens for, or
    the control is new since the last measure) measures first
    (`stillLeft`). `slk.clickWaits` does both. A picture whose size
    arrives before its body moves what lies below it with no such event
    (its load waits for the body). `still-unseen.mjs` presses in the
    picture's window by construction: before, the press acted, 25 of 25
    cells each in five runs; now it does nothing and says why, and his
    own wheel's press acts as before. The scroll's window it no longer
    reaches: in every try slk's note scrolled the stream outside a
    frame's update, so its cell could not set up its moment and was
    cut; no check fails with `scrollsSeen` taken out. Not covered: a change that leaves a
    control's box where it was but changes what is drawn over it with
    no DOM change, and a control the measure does not take, which
    `stillLeft` takes as unmoved. A control still
    on screen for 400 ms is never refused, whatever moved elsewhere:
    `layers-still-controls.mjs` opens every layer kind in each column at
    1440 and 760, waits, and right-presses each of its controls and the
    links and reactions beside it. A
    click on no control acts as before (a field that grew as the press
    gave it the cursor leaves its click on the column), and so do a
    label's click on its control, Enter's on its form's submit button
    and an arrow's on the next radio of its group. Whether the pointer
    rested or moved is not used. 400 ms is the
    gate's figure, about the time a reader takes to see a move and aim
    again; nothing measured here pins it closer (the walk clicks at
    0 ms and after 600 ms). The gate's cases moved Delete 31 px and the
    emoji picker 66 to 196 px under a pointer at rest. `pointer.mjs`
    walks every acting control in the stream (read with `slk.acting`,
    so a new kind of control is walked with no edit) by construction:
    a dry run drops a message above or below and learns where each
    control lands, and the real run rests the pointer on that spot
    before the message goes, so every control that moves comes under
    the pointer (21 of 21 tries), and the click at once does nothing.
    It also clicks the gate's Drafts question at 0 ms and after 600 ms,
    and checks the emoji picker's full grid from the gate, a click on a
    question a key opened, and a double click on a list row.
    It also clicks after a 1 px move before the press, on two controls
    with the same name in one message, on a control changed in place
    between press and release, after an image load shifts the list,
    after a script scroll (nothing), after the reader's wheel scroll
    (acts) and after a key of his in the frame slk moved the control
    (nothing), and the Drafts question at 1100 and 760 wide too. Its cost (`pointer.mjs` prints
    it): with nothing changing it measures nothing; on a stream of
    1,000 messages with ten arriving it measures at most once an
    arrival, 3 to 6 ms each on average and 7.5 ms at the slowest seen,
    as it walks only the controls outside messages and in the messages
    in view; a fast wheel scroll of 30 turns measures at most once a
    frame, each measure asked by his scroll or by the action bar
    following the message under the pointer: 30 or 31 measures, the
    31st when the bar moves in a frame after the scroll's, 3 to 6 ms
    each on average and 11.1 ms at the slowest seen. Those are headless
    Chrome's figures on the development Mac, with 1 to 5 other checks
    running beside it; `pointer.mjs` bounds the mean of each at 8 ms,
    the slowest measure of each under 3 times its gesture's median and
    under that median + 8 ms (the gesture tried up to 4 times, as a
    stall of the machine's lands on one), and each measure of the
    wheel's to a cause the check heard an event for since the measure
    before (a scroll, the pointer onto another message, a mutation, a
    page event), and prints every measure. Where the bounds stand (the
    checker's runs on the page before the held-Space change, page.js md5
    cead8812, with the machine under load 2.5 to 3.9 throughout): one
    measure about 8 ms or more above its gesture's median fails; a
    12 ms spike added to one measure failed both cells on 24 of 24
    tries; a 9 ms spike passed the arrivals cell (3 of 3 runs) and
    failed the wheel cell (12 of 12 tries); a 7 ms spike passed both
    (3 of 3 runs). The 3 times bound decides only when the median is
    under 4 ms (above it, 3 times the median is more than the median +
    8 ms); loaded runs have had medians of 3.15 to 3.6 ms. A spike the
    cells let through kept every measure at 13.5 ms or less, below one frame
    (16.7 ms); the 12 ms spike they catch put the slowest measure at
    15.3 to 18.7 ms, past a frame in 14 of 24 tries. Nobody has compared
    a quiet machine with a loaded one cleanly: those runs were never
    quiet, and the least loaded had the slowest measure. Rejected: measuring only
    where parts and late arrivals are applied; telling a move from the
    pointer resting (the old guard's test: a page that moved under a
    pointer the reader had just moved there went through). It misses what moves with no part: the emoji picker's grid
    the page fetches itself, a layer `slk.placeLayer` moves with its
    message on a scroll or a resize, an image that loads and pushes the
    rows under it, and a note fading. What his scroll brings into view
    is still only when nothing else can have brought it: see "What his
    scroll brings into view", below. The action
    bar that follows the pointer is new under it, so a click on its
    buttons within 400 ms of the bar arriving asks for a second one.
    The same rule holds for a press on a message: selecting is an act,
    so a press acts only on what it would act on (`pressOn`: the control
    under it, else the stream message it lies in, its text, image or
    replies line), judged against the still time at the pointerdown by
    one code path (`stillUnder`), which the checks' own wait
    (`slk.clickWaits`) asks too. A check sleeps its answer and asks
    again until it says 0 (`untilClickActs`, `lib.mjs`): Node's sleep
    clock is not the clock of the event's timeStamp, and a press after
    sleeping exactly 69.1 ms came 1 ms early and was refused.
    `static.mjs` fails a check that sleeps one answer, or that waits out
    the still time with a sleep of its own before a press, except the
    sleeps its `stillSleeps` table lists, each with its reason. A message is recorded by its name, so a
    reaction or an edit in it, or slk drawing it again, keeps its
    record: a press where it lay still acts, and one on what it grew
    into is refused. Before, the rule took only controls, and a press on
    a message's text that slk moved under a resting pointer selected
    the message that came under it. A press's click is then checked
    against its aim, the control under the pointerdown and the message
    it lay in, with the identity it had: a click in another message is
    refused, whatever it lands on, and a layer opened for a message
    outside it (the delete question, More, React, Forward, the profile
    card, the shortcuts) names that message in its controls' identity
    (`data-of`, `slk.layerOf`), so the same Yes for another message is
    another control. A late click (a busy page delays a tap's) is
    checked against its aim the same way before it is admitted again,
    so what slk changed after the press's backstop has nothing to hold
    for: before, a tap on a link whose message slk removed was refused
    and held. A late click of a press that only closed a layer lands
    nothing, as its click at once does. Chrome sends no click when the
    release lands on another element than the press, so the page judges
    the release itself: a mouse let go within 4 px of where it pressed,
    off its control or message (`releasedOffAim`), is refused at its
    mouseup; a finger is refused at its pointerup, judged by what lies
    where it lifted (a touch's pointerup goes to its pointerdown's
    element wherever that is now), before its mousedown, mouseup and
    click come on what lies there and move the cursor. Chrome moves a
    tap near a control onto it (its touch adjustment), so the
    pointerdown also notes what lies at its point (`aim.under`), and the
    same element there at the pointerup is the press's own target
    (`liftedOn`): judged by the point alone, a tap Chrome had moved onto
    a message's author name was refused with nothing moved. At a zero
    contact radius Chrome puts only the pointerdown on the control beside
    the point (within about 8 px) and the mousedown, mouseup and click on
    the element at the point: that click is a press on that text, never
    the control's, and selects its message when the message there was
    still at the pointerdown (the still rule) and the element was never
    taken out since; before, 21 of 30 such taps beside a link, a name, a
    reaction or a Block Kit button said "The page moved." with nothing
    moving (the checker's run 297). The check comes before the one for
    another message: the point is his aim for a press on text. In the
    page a message below another starts 10 px or more under the other's
    lowest control, and at radius 0 Chrome put no pointerdown across that
    gap (`press-still.mjs`, nine taps).
    `press-still.mjs` moves
    what a resting pointer is over (a message at the end, a photo above,
    a message removed above, an edit below) and presses 0, 100 and 300 ms
    after and after the still time, with the mouse and with a finger,
    and presses what did not move while another part changed.
    Between the pointerdown and the click, the rule is the one in the
    act paragraph above: the same element still under the point acts,
    however far it moved; another element there, or the pressed one
    gone or drawn again in its place, even with the same identity,
    refuses the click ("The page moved. Click again."), sends
    nothing and selects nothing. Chrome also sends no click for a mouse
    press whose element left the page while the button was down, even
    if it was put back, so such a press (`detached` on its aim, noted
    by a MutationObserver) is refused at its mouseup too. A finger on
    such an element is refused at its pointerup: Chrome would send its
    click to what was put back, but slk took what he pressed out from
    under him, as with the mouse. What his button is down on stays in
    the page through slk's redraw: a commit takes out only the messages
    and rows it changed (`slk.keyed`, below), and an open question stays
    where it is while its message does (`ask.js`). Before,
    a press on a reaction, a button or a link in the channel, held while
    slk applied anything to the channel, and Delete pressed with the
    mouse while anything came (someone typing, a count on another list
    row, a message out of view), got no click and said nothing. What is
    still taken out (a message slk drew anew, such as the one under a
    question when his own request added a reaction to it) is refused at
    the release: a redraw of the message
    under a press refuses that press once, mouse or finger, and he
    clicks again: a finger's click, which comes after its pointerup on
    what lies there then, is refused when what it pressed was taken out
    at any time before it (`detached` is watched until the next press)
    or the click lands on another element than the one pressed (`isAim`
    takes no control drawn again in its place), where Chrome would send
    it; before, a tap on a reaction or a Block Kit button whose message
    slk drew again between the pointerup and the click sent it, and a
    tap on the text selected the message. `press-still.mjs` replaces the
    pressed message while the mouse or the finger is down, and for a
    finger after its pointerup. The page putting the cursor back in the
    top layer after a refusal (`cursorToTop`) keeps where the layer
    gives the cursor back on close: before, a refused press on a link
    under the delete question left the question giving his keys to that
    link's column when it closed. A question open in the channel moved
    the channel 20 to 70 px on every commit while it was taken off and
    put back around slk's redraw; it now stays in the page (below).
    Escape while his button is down cuts the press (`escapeCutsPress`): its release and
    click land nothing and send nothing (a finger's mousedown too, which
    comes after its pointerup: before, it started an act of its own,
    which held while the form Escape closed was not yet shown), what its
    pointerdown already did stays, and Escape then acts as Escape (it
    closes the top layer, as Slack's dialog does); any other key during
    a press that began over a layer is dropped until the press's click
    or its end, also after its pointerup ("Finish the click first.").
    `press-commit.mjs` is the matrix: every layer kind and none, a press
    with the mouse and with a finger on each kind of target (each box, a
    channel link, a message's text, a reaction, a Block Kit button, a
    list row, the top layer's own first control), and slk's commit 120
    ms into it, of each kind (another person's message in the thread, in
    the channel out of view, at the channel's end with the stream at its
    bottom; someone typing; a mention count on another list row; a
    reaction count and an edit in the thread; the answer to his own
    request; slk switching the channel or closing the thread; the
    press's target removed), each against the same press with no commit,
    and a refused press under a layer that stays open against the same
    commit with no press. Under each layer over a list or a stream (the
    workspaces, the status menu, More, the picker, the delete and the
    Drafts questions) a press on the layer's own control meets a commit
    to another row of that list, which must give what no commit gives,
    and one to the row or message the layer was opened for, which must
    hold with its cause or refuse.
    Every press ends in one result: it acts, or one toast, or one hold
    with its cause (`refuse` is the one place a refused press says so).
    The second press of a double click is a press like any other: the
    end its first click had due is judged before it (`judgeDue`), and a
    message that came under the resting pointer inside the still time
    refuses it once, whatever the first click's end did. Before, the
    second pointerdown dropped the first click's due end, so a link's
    focus was never judged and slk's next commit held "moved". A press
    his keys' wait stops (a Block Kit button's press waits for slk's
    answer, "Opening…") is judged all the same (`waited`): `aimed`
    judges its pointerdown, and `waitedEnd` its release and click, also
    when slk's commit cut it in two (`restOf`) or closed it. Before, the
    second press of a double click on a Block Kit button had no still
    check while the wait stood, and once slk's answer closed its act its
    click started a press of its own on the button of the message that
    came under it (3 of 6 such double clicks on 7d641633), or, with the
    message landing between its mousedown and mouseup, ended in silence.
    A Space on a control stays his press until its keyup (`spaceDue`):
    a control drawn again or changed since the keydown refuses it there
    ("The page moved. Press again."), and a message slk drew again gives
    the cursor back to the control with the same identity (`slk.keep`).
    A Space whose keydown acted already (a question's answer or its
    dismissal, which take their own button out) has no click left, and
    its keyup refuses nothing, whatever it sent (`spaceActed`: the
    keydown's default was prevented, so the browser clicks nothing at
    the keyup). Before, only an act that sent was spared: Space on a
    question's dismissing answer closed it and, in 25 of 35 (every
    question), toasted "The page moved. Press again." at its keyup
    (`questions-answers.mjs`, Space on each dismissing answer). A refused Space whose control slk
    drew again, the cursor given back to a control of the same
    identity, his place unmoved, ends in the toast alone: the place the
    page gives the cursor back to is his choice (W8). Before,
    slk's next commit held "moved" after the toast. One whose control
    slk drew again with a new address, so that no control of its
    identity came back and the cursor left it, ends in the hold
    (`owesHold`, below): his keys are no longer where he chose, as the
    same commit with no Space in flight holds them at once
    (`press-key-commit.mjs`, the Block Kit button and the reaction,
    2 of its 6 changes, where they ended in the toast). A Space whose control
    the page changed in place under it (the same button, Archive turned
    Delete) is no such give-back: the toast, and his next key holds
    (`pointer.mjs`). slk's swap replaces a message whole when anything
    of it changed, so a control slk changed is always a new element,
    and only the page's own code changes one in place. The cost: an edit
    of a message's words between a Space's keydown and its keyup
    replaces its buttons too, and a Space on a button nothing changed is
    refused with the same toast (`press-key-commit.mjs`, another
    person's edit of the message's words).
    That Space is one act that ends at its click, whatever event comes
    between its keydown and its keyup (`actEnded` marks it,
    `endsAtClick`, by `spaceClicks`: a button, a summary, a check box, a
    radio button or an input of a button's type, where the browser
    clicks at the keyup; a link scrolls on Space, so it is not one). Its
    keyup and its click are the act's own, so a change of the control
    before the click refuses it at the keyup with the key's words, in
    every order. Before, the exception skipped only the keydown: the
    keypress that comes with it ended the act a task later, and a keyup
    that found the act judged but not closed was refused by no one, so
    its click started a press of its own, which held with no toast when
    the control changed after the judging, and said "The page moved.
    Click again." when it changed before (`pointer.mjs`, 3 of 55 logs,
    and every forced order). A check box and a radio button are inputs,
    which the keyup's refusal (`aimed`, `spaceOff`) left out as fields
    where Space types: a changed one said the click's words ("Click
    again.") in most orders. Both now ask `spaceClicks`; the act's end
    at its click needs them to, for with it alone a changed radio
    button was checked. Naming the keypress beside the keydown was
    rejected: a repeat or another event between would open the hole
    again, where the mark holds for the act whatever comes. When no
    click comes (the control went or was disabled), the act's 100 ms
    backstop closes it, as before, and nothing is said: Space pressed
    nothing. A Space held past the backstop is closed by it before the
    keyup, and the keyup refuses a changed control (`spaceDue`), as
    before. A held Space is one key: its repeats keep the aim of the
    last keydown the page saw that was no repeat (`keyDown`), its own
    first keydown whenever the page saw it, and leave its click due at
    the keyup to that keydown's act (`aimed`), so a control changed
    before or between the repeats is judged at the keyup against the
    control the key went down on. The repeat's key is not compared with
    that keydown's: a repeat whose first keydown the page never saw
    takes the aim of the last other key. A check box or a radio button
    changed in place, and a reaction pill slk drew again for a new
    count, end in "The page moved. Press again." once, nothing checked
    or sent. A Block Kit button changed in place, with a repeat after
    the change, ends in the hold ("Keys held · slk moved on
    its own."), nothing sent: the gate names a focused button by its
    identity, so the first repeat after the change is not let in, where
    a check box and a radio button are fields to it
    (a held Space's rows are in `press-key-commit.mjs`). Before, each repeat took its aim from the
    control as it was then: the check box and the radio button were
    checked at the keyup with nothing said, and the pill ended in
    silence (that check with the repeats' own aim back: 6 of 6).
    A change after his last repeat comes when no act of his is open:
    by slk's commit (the star its starred commit turns, a Block Kit
    button slk draws again changed) it ends in the hold, and by a
    script of the page in place in "The page moved. Press again." once,
    nothing sent either way (on the page before the owed hold below,
    slk's commit there gave the toast too).
    A script's change in place inside an act of his that is still open
    (between its click and its end) is approved by that act's end as
    his, by the act rule, a script-only order: his next Space presses
    the changed control. A write of the page's own in a POST's
    continuation is outside the commit path: a track callback, when
    slk's outcome reaches the page before the 202 (by reading slk writes
    the 202 right after it queues the action, so this is a race the 202
    should usually win; not measured), and the box's handling of an
    answer that is not 202. On the page before this change a second
    reader staged each such write (Send's words after a failed or a
    settled send, the presence pick, the thread header's back link,
    the workspace pick), each forced inside another act's gap and
    outside one, and every mouse press on the changed control inside
    the still time was refused ("Click again." once, nothing sent) or
    held; they were not run on this page. Enter in the box right after
    a failed send's answer sends the draft again, by design: the key's
    aim did not change, at most one message goes out, and the Slack app
    does the same.
    Enter needs neither rule: the browser clicks a control in
    the task of Enter's keydown (with its keypress), before the act's
    end task runs, and a held Enter's repeats are dropped (Keys) and
    click nothing.
    slk's data that comes while a press of his is in flight, moves his
    keys and leaves them where he did not choose (his selected message
    taken out, or the control his Space was on) owes the hold that the
    same data with no press in flight raises at once; `holdIfMoved`
    leaves it to the act's end, and the act's end raises it, whatever
    that end is (`owesHold`, in `refuse` and at a Space's keyup). A
    refused press ends in the hold alone, no toast and nothing sent, and
    his next key is held under it. The test is whether slk's change
    moved his keys (below) and they are not where he chose
    (`choice.admits`), not slk's place counter alone, which his selected
    message taken out does not move. Before, such a press ended in "The
    page moved. Press again." or "Click again.", and his next key acted
    from the place the page gave the cursor back to (W8): with c-990
    selected and taken out under a Space on its button, j selected
    c-991. That give-back now stays for a control slk drew again with
    the cursor given back to it (a Space on a button whose message slk
    drew again: one toast, then j acts) and no longer applies to a
    control slk took out. A press that acted owes no hold: his act put
    his keys where he pressed, off what slk took out (a mouse press on
    the presence button opens its dialog, and Esc gives the cursor back
    to the button; a mouse press on a channel message's button with his
    selected thread reply taken out sends its press, and j selects in
    the channel). Nor does a press with his keys elsewhere: a mouse or
    held press on the taken-out message's button with another message
    selected ends in "Click again." once, and j acts. The star and each
    header's commands button (⋯) are taken out and put back at every
    commit of any part (`header.js`), and the cursor comes back by
    itself; a Space or a mouse press on one of them at the moment a
    commit lands gets no click (for Space, Chrome clicks nothing at the
    keyup once the control has left the page, even if put back:
    `detached`, `spaceOff`) and says "Press again." or "Click again."
    once. The press must overlap the commit: with a message every 10
    seconds and a press of about 100 ms, that is about 1 press in 100.
    A mouse press that ends anywhere still gets a click, on the element
    its press and its release share, so it has no end with no click:
    released outside the window, below the page, on the list and on the
    key line, each was clicked. `press-removed-held.mjs` has a cell for
    each end (refused, acted, no click; the toasts with his keys
    elsewhere, drawn again and a message landing), each followed by j.
    A Space whose keyup refuses nothing raises the hold its act owes at
    that keyup all the same (`raiseOwedHold`): one whose keydown acted
    (Ship on a button's confirm question sends the press once, then the
    hold), and one whose act his window's blur ended (the hold at the
    blur, nothing sent). Before, both left the hold to his next key,
    which it held, so nothing acted either way.
    Whether slk's change moved his keys is counted in the commit path,
    in one place (`keysMovedBySlk`, in `watchTyping`): after slk's apply
    and before any writer takes the commit, his keys' place with its
    letters, or the ground his next key acts from (`groundOf`: the
    selection, when his keys are on a control), is not what it was
    before the apply. No writer moves his keys, so the count is the same
    on either side of them; counted first, a writer that takes this
    commit as his (`write`) notes a count with this commit's move in it,
    and `mayTake` does not read that move as one of slk's after he chose.
    Counted after the writers, his own 👀's answer (its pill drawn again
    under his keys, taken by `ownCommit`) left chosen noting the count
    before that move; his next press, on a link while a message landed,
    was refused with nothing of slk's moving his keys, `mayTake` said
    slk had moved since, the refusal gave nothing back, and his j held
    ("slk moved on its own.", 2 of 2), where it now selects the message
    below (`hold-wait-moved.mjs`).
    The place and the ground are what `choice.admits` asks of the place
    he chose, by the same functions
    (`samePlace`, `groundOf`); the count does not call `admits` itself,
    which asks the ground of the place he approved (`groundOk`), and a
    before and an after are no approved place. slk's place counter is
    not asked: a commit that moves it holds at once (`holdIfMoved`), or
    at the answer his keys wait for. An act notes the count when it
    begins, and the press a commit leaves in flight keeps that note
    (`restOf`); `owesHold` asks whether the count moved since, and
    whether his keys are not where he chose. What his own press does to
    his keys, before or after slk's change, owes nothing and is never
    counted: a mousedown that takes the cursor (a link, a form's text
    field or radio), or closes the layer his keys were in (the command
    line and the list filter close when the cursor leaves their field),
    and the release that puts his keys in the column he pressed. Three
    earlier forms of this change, never committed, judged a press by the
    place his own press made, taken at its focusin, at the field's
    focusout, then at a listener on the field's blur; each missed a move
    of his own (the layer's blur takes its field out of the page before
    the focusout reaches the document; the release moves his keys to the
    pressed column after any place taken at the mousedown) and held
    where only his press had moved his keys: a press on a message's text
    while another person's message landed, with his keys in the command
    line, the list filter or the reply box, or on a link or a Block Kit
    button. The selection is in the count for the star: a Space on it
    with his selected message taken out leaves his keys on the star and
    nothing selected; without the selection, "Press again." once and j
    selected c-991. Without slk's place counter, the 24 cells of
    `press-commit.mjs` where slk switches the channel or closes the
    thread under the view question or the App Home question hold as on
    the page before this change, and a press on a workspace row while
    slk shows another channel inside his switch's wait holds with or
    without it. 382 commits with no press, under every layer and with his
    keys in nine places, count a move only where his keys moved: the
    channel switched or the thread closed (but under the view question
    and the App Home question, whose place the switch leaves), his own
    reaction's answer drawing its pill again under his keys, the current
    workspace renamed in the workspaces menu, and slk setting him away
    in the status menu; an app form's rows count none.
    `press-removed-held.mjs`: a press on c-990's link while a message
    lands, or while c-990 is drawn again, with the link's words as they
    were or changed, moves nothing of his keys by slk's change: one
    toast, no hold, and j selects c-991. An earlier form of this change
    held for the link's words changed. With his keys in the command line
    before that press, the hold "slk moved on its own.": slk's change
    moved the link his press put the cursor on, and his keys are not
    where he chose. c-990 taken out, or slk showing another channel on
    its own: the hold. The app form's text field and radio: the form
    drawn again holds ("The app changed this form."; every update of a
    form moves slk's place counter, `pagePlace`); a message landing under
    the form changes nothing he pressed, and his click acts, no toast.
    `press-commit.mjs`: a mouse press on a channel link from the command
    line or the list filter, which the press closes, with the link's
    message taken out, ends in the hold "slk moved on its own. Your keys
    are now in the channel" (before, "Click again." once); a finger's
    press there, which leaves the cursor in the field until its click,
    and the same press with no layer open, end in "Click again." once,
    his keys where he chose.
    A multi-click's next press is the same act and keeps the note of the
    count its first press made: what slk's change did to his keys
    between the clicks is still owed at the second press's refusal.
    `press-double.mjs`: T4 landing above T2 in the workspace menu during
    the second press takes its number key 2 and T2 becomes 3: the hold
    "slk moved on its own." alone, his keys on T2's row with its new key
    (before, "Click again." once and no hold); C9 landing above C3 in the
    channel list during the second press, whose rows have no number
    keys: "Click again." once, no hold.
    The same T4 landing between the two clicks says "Click again." once
    with no hold, nothing sent beyond the first click: T4 lands while his
    keys wait for slk's answer to the first click's switch, and no hold
    comes inside his own request's wait. That answer then holds: failed,
    refused as slk took it, or an HTTP 400, in slk's reason's words
    ("Keys held · slk did not take your request: …"), and his 2 sends
    nothing; done, slk shows T2, his switch, and holds ("slk moved on
    its own.", his keys in the channel list), and his 2 sends nothing.
    On the page before this change the same double click ended with no
    hold at that answer, and his 2 sent switch-workspace to T4. The
    check draws T4 as slk numbers the menu, by place (T4 takes 2, T2
    becomes 3); an earlier form drew T4 as a copy of T2's row, two rows
    with key 2, and the answer held there on the page before too.
    A press refused inside his own request's wait, and his window's
    width moved there, take where his keys are now (W8, W7) only where
    slk moved nothing since he chose, his keys included (`mayTake`).
    Before, they asked slk's place counter and the cursor alone: the
    changed menu became his place, slk's answer raised no hold, and his
    next key acted there. `hold-wait-moved.mjs`: in the workspaces menu
    (T4 taking key 2) and in the pins cover (pin A unpinned under his
    keys and his pointer), each cell ended each of the four ways, a
    press refused 120 ms after slk's change, the same press then Esc,
    and in the menu the width moved from 1440 to 1200: each ends as the
    same wait with nothing of his in it (the same hold, the same words)
    or, after Esc, in the hold "slk moved on its own." at once, and his
    next key sends nothing. On the page before this change each of the
    20 ended with no hold, and in the menu his 2 sent switch-workspace
    to T4 (after done, Esc's hold came at slk's answer, "Your earlier
    request finished after you stopped waiting."). Twins, slk's change
    leaving his keys where he chose: pin C pinned between his keys on
    pin A and his pointer, Lee Park added between his keys and his
    pointer in New message, and the width moved with no change of
    slk's: one toast at the press, no hold, and his next key sends what
    his first act sent. slk's change that moves his keys and moves them
    back inside the wait counts as a move all the same: a press refused
    or a width moved after it is not taken, and where that leaves his
    keys off the place he chose his next key holds (the safe side; the
    count does not ask whether his keys came back). No width from 600 to
    1200 moved his keys' place in the workspaces menu, the pins cover or
    New message, so there W7's write changes only what slk changed.
    Known over-hold, not fixed: T3 renamed below T2 in the open
    workspaces menu, his keys on T1, changes the menu's letters (each
    row's label is in its identity), so the count moves and his 2 holds
    ("slk changed the workspaces menu your keys are in.") where T2 still
    has key 2 (4 of 4; with nothing changed his 2 switches to T2).
    Known over-hold with words that blame slk, not fixed: his own switch
    done after slk changed the menu inside his wait holds with "slk
    moved on its own.", where the menu closed and his keys are in the
    channel list his own switch put them in. With nothing of his in the
    wait the page before this change held so too; a refused press or
    the width in the wait ended there with no hold, and now holds as
    that row does (Esc after the press held there only at slk's answer,
    "Your earlier request finished after you stopped waiting.", and now
    holds at Esc and says at the answer "More than one thing moved
    slk.").
    Some controls the page keeps while slk shows another place under
    them: each header's ⋯ (slk's commands) and the channel header's
    star; each box's Send and its emoji, mention, attach and preview
    tools; the thread box's #broadcast; and the list's presence button.
    They are the same element after slk's switch, their identity does
    not name the place, and the box's text becomes the new place's
    draft (`box.js`, show), so neither the still rule nor the identity
    check refuses a press on one. Two guards stand before it. The hold
    that slk's switch by no request of his raises at once
    (`holdIfMoved`) tells him where slk moved before he acts, the
    banner naming the new place, and closes the layers opened over the
    place it left. The gate at his press refuses the press itself, his
    keys' place not the one he chose, and raises the hold then, after
    his click where the first raised it before. `press-kept-switch.mjs`
    presses Send with a draft in each place and the star: with no
    switch, each acts on the first place; after slk's switch the hold
    stands before his click, and nothing is sent or starred; with
    `holdIfMoved` off, the gate refuses the press, the same banner
    naming the new place, and nothing is sent or starred. Without the
    first guard, other checks fail: `hold-gate-unapproved` (a press
    held at the press with words that do not name slk's move) and
    `hold-gate-origin` (layers left open over the place slk left).
    A question's key caps are all as wide as Esc, and a button with no
    key keeps an empty one (`ask.css`), so ↵ moving with the cursor
    moves no button: at 760 the hide question's Cancel took ↵ at a
    press's focus step, fitted on the first row and left the pointer,
    and every first press on it was refused. A pointer's click acts
    only if its own pointerdown was judged and let through (`ownDown`,
    against `downJudged`, which the gate records for every pointerdown
    it decides); a pointerdown a gate stops (his keys' wait, a hold,
    the paint guard) is judged and refused, so its click is too. Before,
    a second pointerdown stopped by the wait sent no mousedown, and its
    click, once slk's answer had ended the wait, opened the row that
    landed under it (C9 over C3, 3 of 10 double clicks on 316aa1cd);
    `static.mjs` pins the rule, and that no return in the gate before
    its decision is one a pointer's press can take. A pointerdown inside
    the multi-click time and place of the last press is that press's
    next click even when slk's answer to the first click already ended
    its act (`nextClickOf`): it acts only on the control and in the
    message the first one hit, and only if what the first one pressed
    never left the page (`detached`), else it is refused once with the
    toast; a link it lands on is not followed. Before, what the
    first click's own answer moved under the resting pointer counted as
    his: a double click on the Drafts question's Delete opened the draft
    that came under it. The workspace menu draws its rows keyed by team
    (`slk.keyed`), so a row landing in the menu takes no other row out
    of the page. A redraw of the message a layer was opened for (an
    edit, someone's reaction, a reply count) is no change for the layer,
    which acts on the message by its name, as Slack's menu and picker
    do; a question lives inside its message, so a press on it is refused
    once when slk draws the message anew under it. Its known cost: he
    may confirm a question about a message whose words changed after he
    opened it. Rejected: naming the drawing in the layer's part, which
    held his keys at once on every such redraw, with no act of his and
    a false cause ("a different emoji picker"). `press-double.mjs`
    double clicks a message's text, a link, a reaction, a Block Kit
    button, a replies line, a list row, a row of the workspace menu, a
    Threads view row and a Jump to result, with a message or row landing
    between the clicks or between the second press and its release, and
    a neighbour's count changing between the clicks; and each question's
    first answer, slk's answer to the first click coming before, during
    or after the second press, which must end in exactly one result;
    `press-key-commit.mjs` presses Space and Enter on a Block
    Kit button and a reaction while slk commits nothing, another
    message, the target itself (its address, its words, its count), the
    thread closed, or both. Not covered: a Space refused for a redraw
    that also took the cursor out of the page ends in the hold with
    slk's place unmoved, a false cause on the safe side.
    Open: a press 80 ms after his key answered a question acts on what
    came under the pointer when the page took the question out, as the
    still rule counts what moved during his own key's act as his
    (`press-after-answer.mjs`, failing until that rule changes).
    `press-ends.mjs` presses Escape during a press on the top layer's
    first button (delete's Delete, More's first row) and on a Block Kit
    button with no layer. Rejected: taking a
    control drawn again in its place with the same identity as the one
    pressed (Chrome clicks it for a finger, but not for a mouse, and the
    press would rest on the identity naming everything that matters);
    refusing every press whose element moved at all between its
    pointerdown and its click (a message slid by a commit elsewhere is
    still what he pressed, and the browser clicks it); making the rest
    of the press a new act that copies the press's fields (it lost five:
    the layer its click closes, the layer outside which it began, the
    layer it began over, its pointer and its number).

    What his scroll brings into view. A control the measure draws with
    no record (in view now, not drawn since the last measure) is still
    where it is, as his scroll brought it, only when all of these hold;
    otherwise it moved now and waits the 400 ms. Each row's mutant takes
    out that part alone and fails the cells named, 3 of 3
    (`still-scrollown.mjs`):

    | it needs | how the page knows | fails without it alone |
    |---|---|---|
    | his scroll taken in before the measure judges | `scrollsSeen` at the measure's start | measure-takes-own |
    | a place his first scroll of a scroller counts from | `scrollersHeld`: a scroller is taken in the first time a measure draws a control it holds | first-wheel-450, first-wheel-at-once |
    | nothing the page heard of since the last measure | `measureSoon` marks every cause (`changedSince`) but his own two: the bar following his pointer (`his-hover`) and his scroll (`his-scroll`); slk's changes and a timer of the page's (one that clears a note) come in through the DOM's mutation observer | wheel-timer-same-frame |
    | no stream's box or content changed size since the last measure | `paneSizesSeen` at the measure: each stream's client width and height and its content's offset width and height | wheel-far-picture-same-frame |
    | the measure is the one in the frame after his scroll | `measureSoon('his-scroll')`: his scroll's mark (`hisScroll`) ends there | wheel-far-then-move-300 |
    | it stood out of view before the scrolls since the last measure | `cameFrom`: its box moved back by how far each scroller holding it scrolled since the last measure (`measuredAt`), whoever scrolled it | hover-same-frame, hover-after-wheel |
    | no sticky or fixed box holds it still in a scroller that scrolled | `pinned` in `cameFrom`, from the record's `pin` (`pinOf`): such a scroller's scroll is left out of the move-back, so the box stands where it was drawn, in view | pinned-after-wheel, picker-sticky |

    Most cells are stopped by two of these, so one taken out fails only
    the cells where it stands alone. The move-back also stops
    wheel-then-move-300 and wheel-picture-same-frame: the box moved back
    by his 300 px wheel lies in the window. So each has a far twin whose
    600 px wheel leaves the moved-back box above the window. The
    stream's size also stops wheel-change-same-frame and
    wheel-then-shrink-*. The mark and the measure after his scroll each stop
    wheel-then-timer (a note a timer of the page's clears 395 ms after
    his wheel; the check's own note, since what an action did is said in
    a toast and no script clears a note by a timer): with both taken
    out, it acts, 3 of 3. A control the browser shows on hover after his wheel (a Drafts
    row's Delete) is caught by the move-back: moved back by his scroll it
    stood in the window, in place all along (without the move-back both
    hover cells act, the measure after his scroll in place). On the page before this
    change every one of these cells acted, 5 of 5, and a click 450 ms
    or 2 s after his first wheel in a view just opened was refused
    (first-wheel-450, first-wheel-at-once: clickWaits 400); now that
    click and one his wheel alone brings under the pointer
    (wheel-brings-unseen) act at once.

    What comes back. A control the measure saw in view and a later one
    out of view or hidden (display, the hidden attribute, a look whose
    rules make it no control) has left (`left`), and the box it stood
    still in goes with it. When it is in view again, wherever it stands,
    it came now and waits the 400 ms, unless his scroll brought it back
    by the rules above. Before, the measure kept its record from when it
    was last in view, so a control back in that very box counted as
    still, though another stood there meanwhile: the Claude Code panel
    shown and hidden again under the thread, g g then G, a thread taking
    the conversation's column and q (session.mjs, pinflow.mjs; a message
    selected and a reaction pill's react posted 40 to 360 ms after). One
    exception: a measure that sees a control out of view while its
    stream's keep is due (`slk.keepDue`: the content changed height and
    `keepPlace` has not run yet) does not count it, and the next measure
    judges it again. The frame's measure runs before the ResizeObserver
    that keeps the place, so it can see a message out of view that the
    reader never sees out: press-still's "a photo above every note
    loading, X in the middle", where X stays in place. In view means in
    the window and in what the control's stream shows: one in the window
    but clipped by its stream (`unseen`) has left too, by the same rules
    and the same exception. At 500 px the state line's "Waits for you"
    takes three rows, the thread's top edge goes down 42 px and the
    messages there stay where they stood, clipped; when the ask ends a
    reaction pill comes back in its box, and a press on it 40 to 350 ms
    after posted a react (session.mjs, "what the state line uncovered").
    What a layer covered comes the same way when the layer closes, and so
    does what the hold banner or the completion list covered: they are no
    layers, drawn over the page and taking no room. Before, the banner
    held over a reaction pill of a thread slk showed on its own, and
    Escape uncovered it in a box it never left: a press 60 to 370 ms
    after posted a react (session.mjs, "what the hold banner uncovered").

    A pin counts only between the control and the scroller that scrolled
    (`pinned`): a box that is fixed or sticky outside it, or the scroller
    itself fixed (the presence menu), moves with nothing and says nothing
    of that scroller's scroll. At first every pin above the control
    counted, so in every scroller that sits in a fixed box (Jump, the
    forward, marks and New message pickers, the shortcuts menu, the
    profile card, the form, the presence menu) a control his wheel alone
    brought up was refused (clickWaits about 390 ms), where in a pane it
    acted. `still-scrollers.mjs` has a cell for each scrolling element of
    the page, from a table of every stylesheet rule that lets a box
    scroll (`scrollers/table.mjs`, checked against the stylesheets by
    `static.mjs`): his wheel alone brings a control with no record (wholly
    past the window before it) under his resting pointer, and a click at
    once acts. The measure's view is the window, not the scroller's clip:
    a control the clip hides inside the window has a record, which his
    scroll moves as before. Where slk's own content cannot reach past the
    window the cell adds copies of the scroller's last control (the
    presence menu, the form, the draft preview). The More menu and the
    emoji picker have no cell: no fixed or sticky box holds them or
    anything above them (`static.mjs` checks the chain), so the pin never
    counted there, and slk's own content in them never reaches past the
    window, so no control with no record can be brought up in them; they
    are not covered until the measure's view is the scroller's box. Two
    cells of the test's own: a scroller inside a sticky box in a stream
    (nested-inner) acts, for the sticky box holds its controls still for
    the stream's scroll, not for the inner one's; a sticky box at the
    foot of Jump's rows (picker-sticky) is still refused, as it stands
    still inside the scroller that scrolled.

    Why the size is read at the measure and not heard from the streams'
    ResizeObservers: an observer's callback runs after the frame's
    animation callbacks, so it marks after the measure of the frame it
    reports, and with it (and no size read) wheel-picture-same-frame
    acted. The size read cannot see a change that keeps all four sizes
    (a transform, a style that only moves). Such a change after his
    scroll's frame is caught by the measure in that frame, which ended
    his scroll's mark: what it brings is a move.

    Why the move-back refuses nothing his scroll brought: a no-record
    control that only scrolled was outside the window at the last
    measure, since the measure records every control whose box meets
    the window, and its box moved back by the scrolls since then is that
    box. The move-back adds up every scroller holding the control, his
    scroll and the page's (a script's scroll is refused by
    `scrolledByScript` anyway). The action bar that follows his pointer
    is drawn anew on each hover, so it never reaches this branch.

    Not covered: a change heard of by nothing, keeping every stream's
    size, in the very frame of his scroll, that brings in a control
    which stood out of view before (a transform moving a control in from
    outside the window). slk's assets have none: slk's changes go
    through the DOM, and the only CSS motion is two chevrons turning for
    0.12 s and the hints' 150 ms show, each started by a change the page
    hears. A scroller that holds no control in view is taken in at its
    first scroll event, with no delta: a control his first scroll of it
    brings under the pointer waits once (`.dpreview`, the draft preview,
    whose visible part may have no link). A code block is no scroller:
    `.code` hides its overflow and wraps every line (page.css), so it
    holds nothing his scroll could bring in.

    Every caller of `measureSoon`, and whether it marks:

    | caller | what it hears | marks |
    |---|---|---|
    | `changed`, from the DOM's mutation observer | slk's changes, the page's own (its timers' notes among them), his act's | yes |
    | `slkApplies`, before and after slk's apply | slk's changes | yes |
    | `slk.hisHover` (select.js) | the bar following his pointer | no (`his-hover`) |
    | the document's `load`, `transitionend`, `animationend`, `resize`, the fonts' `loadingdone` | a picture, a motion that ended, the window, a font | yes |
    | `scrolledBy`: slk's own apply's scroll, a scroll not his, one in his act that is no wheel or key of his, the page's or the browser's part of his, an anchoring scroll | a scroll that is not his | yes |
    | `scrolledBy`: his scroll | his wheel, scroll key or drag | no (`his-scroll`) |

    `paneSizesSeen` marks at the measure itself.

    The costs: a control a change brought into view in the frame of his
    scroll waits the 400 ms, as do the controls in the older messages
    slk loads when his wheel reaches the top; a pinned control that
    shows after his scroll waits (slk's two sticky boxes, the list's
    header and foot, are always in view, so none does today). Pictures
    with no size loading while he scrolls make some controls wait, and
    this change adds nothing to that wait. slk gives no size to a Block Kit image block and to a legacy
    attachment's image (an unfurl, a bot card, a forwarded message); a
    file's picture has its size, and the small images of a context block
    or a section are sized by the style sheet. How common the unsized
    ones are in his channels is not known. Measured in probes (not
    checks): his wheel steps a channel 100 px up every 350 ms, 50 steps,
    and at 80 and 300 ms after each step the controls in view whose
    click would wait are counted, summed over the steps. With the
    pictures in ordinary messages, whose place keepPlace holds as they
    load, the page waits as the one before this change did: 27 of 396
    controls at 300 ms on both, 30 of 390 at 80 ms against 74 of 393.
    A second probe samples clicks after each 100 px wheel step, at 3
    points across and a row every 23 px, so a control under all three
    points counts three times; these figures are of the page before the
    held Space kept its first keydown's aim. With no pictures, 0 of 681
    to 804 sampled clicks on a control his scroll brought would wait, at
    click delays of 80, 300 and 600 ms. With pictures (9 load in a
    pass), the page makes 7 to 9 scrolls of its own in a pass, and 30 of
    345, 18 of 399 and 3 of 396 sampled clicks on a control his scroll
    brought would wait at 80, 300 and 600 ms; each figure is one pass,
    and the 80 ms figure moved between 42 of 288 and 59 of 300 on one
    earlier commit. Where loading pictures push the
    view (one message of 300 linked lines with a 480 px picture after
    every 6th, which no place-keeping holds), about 88 to 107 of 355
    wait at 300 ms against 53 to 61 before, and the difference is no
    cost: it is clicks on controls a loading picture had just pushed
    into view, which the page before let act (the fault this change
    closes), and controls that moved with his scroll alone counted at
    two readings when the measure of the picture's move landed late,
    260 to 303 ms after the step, so one move was still inside its 400
    ms at the next reading. The measure after his scroll costs one
    measure in each frame he scrolls, where with his pointer on no
    message (no hover bar asking) there was none: 20 wheel ticks of 40 px made 20 measures,
    14.5 to 15.2 ms in all, where they made 0 before (with his pointer
    on the messages, 20 against 19). A measure of 61 controls takes 0.29 to 0.30
    ms at the median here, 0.25 to 0.29 ms before (5 batches of 100).
    Rejected: marking from the streams' ResizeObservers (above); keeping
    his scroll's mark until the next measure, however late (before this
    change a change of slk's seconds after his wheel gave what it
    brought under the pointer as his).

    His scroll keys. A key opens his scroll second when
    `scrollKeyScrolls` says so, asked once at the top of `actEnded`,
    when the key's event is done; nothing else tests a key against the
    scroll keys (`static.mjs`). It asks that the key is PageUp,
    PageDown, Home, End or Space; that its default is not prevented
    (neither the page nor a layer took it); that it is held with no
    modifier but Shift on Space; that it is not in a field (an input, a
    text area, a select, editable text); and, for Space, that it is on
    the page, on a link or on an element that takes no focus of its own
    (a button presses on Space and keeps it). The page does not test
    that a pane really scrolled: a scroll key on a control outside
    every pane, or before his first press, opens the second and scrolls
    nothing; and his wheel opens the second (the window's wheel
    listener) for every pane, not only the one under the pointer. The
    checker's figures on 360163df, the test's own scroll of the channel
    300 ms after the key: Space or PageDown on a link of the channel's
    header, and PageDown or End on the header's star, each scrolled
    nothing, and the click on what the test's scroll brought acted, 2 of
    2 each, where with no key it was refused 2 of 2; his wheel over the
    header (nothing scrolled), over the list (the list scrolled) or over
    the channel, then the test's scroll of another pane 300 ms later:
    acted 2 of 2 each, refused 2 of 2 with no wheel. It is left so: only
    a scroll that neither he nor the page made, and that the page did
    not mark, can use the lent second, and none is known. The static
    rule holds every scroll the page makes to the mark (`slk.ownScroll`,
    above), `scrolledBy` takes the browser's pull back into range out,
    and the browser's scroll anchoring moves nothing under the pointer;
    the checker found no unmarked scroll, fragment link, smooth scroll
    or `reportValidity`. Its figures on 360163df, not rerun here: the
    page's `select()` and `setSelectionRange` (the caret's moves in
    page.js) scroll no pane (the field partly below the view, and its
    end with the field's top 300 px under the view's bottom, 2 of 2
    each); the only pane move there is the focus inside
    `slk.ownScroll` (1572 px, all of it marked), and a click on what it
    brought acted 0 of 8, with his wheel over the header and without.
    The window growing taller with the channel near its end (pulled
    back 100 px), wider from 1100 to 1440 px with no thread open, or
    taller with the list at its end (pulled back 200 px): the click on
    what came under the pointer was refused 12 of 12, 2 of 2 in each
    case with his wheel over the header inside his second and 2 of 2
    without. Tightening it would lose real scrolls of his: his
    PageDown, End and Space on a pane have the body as their target,
    and Chrome scrolls the pane of his last press. Not verified: a real
    trackpad gesture that runs on after the pointer leaves the pane. By
    where his cursor is, with the `still-scrollown.mjs` cell for each:

    | where his cursor is | PageUp, PageDown, Home, End | Space | Shift+Space | an arrow | with Ctrl, Alt or Cmd |
    |---|---|---|---|---|---|
    | the page or a pane | his: the pane scrolls (his-end, his-pagedown) | his (his-space) | the page takes it (shift-space-on-pane) | the page takes it, j and k (down-on-pane) | not his |
    | a link his Tab focused | his: the pane holding it scrolls | his (his-space-on-link) | the page takes it | the page takes it | not his |
    | a button | his: the pane holding it scrolls (his-pagedown-on-button) | the button presses (space-on-star) | the page takes it | the page takes it | not his |
    | a text box (the message box) | the box's caret or text (pageup-, pagedown-, home-, end-in-box) | types (space-in-box) | types (shift-space-in-box) | the caret (up-, down-, left-, right-, shift-down-in-box) | the box (cmd-down-, alt-up-in-box) |
    | a one-line field (the emoji picker's search; Jump's, the forward and New message pickers', search's) | Home and End move the caret; PageUp and PageDown are not the field's: the pane holding it scrolls, not his, so what it brings waits | types | types | the caret or the picker's rows (down-in-jump) | not his |

    The one-line field's PageUp is the checker's on 360163df: in the
    emoji picker's search it scrolled the stream that holds the picker,
    and the page counted it not his (a field takes every key, for
    `scrollKeyScrolls`). A named cost: what that scroll brings waits
    400 ms. Its PageDown, Home and End, and the other one-line fields,
    are from reading: the same kind of input; which pane each scrolls,
    if any, is not measured.

    Shift+Space outside a field is the page's wherever his cursor is:
    the page's listener for Enter or Space with Ctrl, Alt or Shift (in
    the keys section, after the held keys) stops it outside a field,
    and on a select, and does nothing else, so it scrolls nothing and
    opens nothing, and its default is prevented before `actEnded` asks.
    The Shift that `scrollKeyScrolls` lets by on Space is therefore met
    only where the page has stopped the key already. No cell covers
    Shift+Space on a link.

    The arrows are not scroll keys: wherever the page lets one by, a
    listener takes it (select.js's j and k on the streams and the page,
    the list's rows, the pickers' rows, the menus) or a field does.
    With a modifier an arrow can scroll a pane natively: Alt with an
    arrow, and on a Mac Cmd+Up and Cmd+Down, which the page lets by and
    Chrome turns into a scroll to the pane's top or end. A key with a
    modifier is never his: a hold on the safe side, where what that
    scroll brings waits 400 ms. A link takes no key of these, so Space
    on a link scrolls its pane; a button takes Space alone. Each
    not-his cell is refused 5 of 5 (361 to 378 ms) and each gain cell
    acts 5 of 5, clickWaits 0; on ff497ebe every not-his cell acted, 5
    of 5. Taken out, 3 reps each: the target test (every scroll key his
    wherever it lands) fails the box's PageUp, PageDown, Home, End,
    Space and Shift+Space and Space on the star; the link allowance
    fails his-space-on-link; a button taking every key fails
    his-pagedown-on-button.
  - **A commit takes out only what it changed** (`slk.keyed`, page.js).
    Every list a commit of slk's draws again goes through one keyed
    update: the channel's and the thread's messages (`slk.swap`), the
    Threads, Activity and Drafts views with their header (`views.js`),
    the Inbox, the channel list's sections and rows (`list.js`), the
    presence menu's rows and the message shortcuts. Each element of the
    new drawing is matched by the name it has in slk's data (a message's
    id, a view row's `data-key`, a list row's `data-id`, a presence row's
    kind and label, a shortcut's app and action; one with no name by its
    tag and its place among its kind). An element whose drawing did not
    change stays the same element in the page, moved by `insertBefore`
    only where the order changed; one that changed is replaced; a part
    named as holding rows (a view's group, a list section, a presence
    group) stays and is brought up to date in place, its attributes set
    and its children matched in turn, and what the page put in it (the
    Jump to button at the list's top) stays where it is. A drawing is
    compared with the copy
    the page drew (`drawn`), so the page's own marks on an element (the
    selection, a question, a row's wait mark) are no change; what the
    page puts on an element it now takes off itself, where the list
    drawn whole took it off before (the workspace button in the list's
    name goes when slk is signed in to one workspace). A view row's
    buttons (`mark`) are built once and kept while the keys that apply to
    the row stay the same. Chrome sends no click for a press whose
    element left the page, and the page refuses such a press, so an
    element slk did not change must never leave: before, the views, the
    Inbox, the channel list, the presence menu and the shortcuts were
    drawn whole on each commit of their part, and a press on a row or a
    row's button while anything came (someone typing, a count on another
    list row, a message in the other column) was refused, with nothing
    of what he pressed changed. The channel's and the thread's messages
    were kept already (`slk.swap`, 7d641633); they now go
    through the same update. An open question lives inside its message
    (`ask.js`): it stays while its message does, and goes back under the
    new element when slk drew the message anew (where it ends if what it
    asks about changed). It was taken off and put back on every commit:
    that took out what his button was on, and while it was off the
    content was shorter, so the browser pulled a stream near its bottom
    up, which the page gave back with a write of its own beside the keep
    (`keepPlace`), a second writer of the stream's scroll in one frame.
    The keep is again the one writer of a stream's place in a commit.
    The other marks slk's redraw clears and applies on the messages
    bring themselves up to date in place too, where they took off and
    put back: a note stays while it is current (`noteMark`,
    page.js), a long card's fold row stays while the card's fold and
    the column's width are the same (plans.js), and the Deleting,
    Editing and Saving words beside a name are set by `slk.retag`,
    which adds or removes only the word that changed (delete.js,
    edit.js). More's menu and the reaction picker were never taken off;
    they are placed again in apply. What a mark's `clear()` still
    removes is named in `static.mjs` with its reason (none of it is in
    a stream: the agents' pills inline in a replies line, a Block Kit
    button's Sending word, a deleted thread's gone state, the column
    headers' controls).
    `commit-keeps.mjs` marks every element of each message or row in the
    nine lists, gives one commit (its own list's: a message or a row
    landing, another edited or removed, a count, a presence;
    and another part's: the typing line, a list count, a message in the
    other column) and fails for any element of a message or row the
    commit did not change that leaves the page, even if put back; and
    presses a message's text, link, reaction and Block Kit button, a view
    row and its button, a list row and the Jump to button, a presence row
    and a shortcut while
    each commit lands: one whose element stayed under the pointer does
    what it does with no commit, and one the commit changed is refused.
    `question-stays.mjs` opens the confirm question at the stream's end
    and in its middle, and with nothing open, and gives a message above
    edited longer, the asked message deleted, and both in one commit:
    what he reads stays within 1 px, a stream at its newest stays there,
    the question's element never leaves the page while its message
    stays, and no write of the stream's scroll comes from `ask.js`; with
    a long card's fold row, a note and the question open on
    messages near the end, a message landing or an edit above takes
    none of them out.
    `static.mjs` holds every `replaceChildren`, `replaceWith`,
    `innerHTML` and removing loop on a list of messages or rows to
    `slk.keyed` or to a named list with its reason, and names every
    element the page puts in a list `slk.keyed` merges in place (the
    Jump to button), so a new one is not forgotten. Known fault: the
    pins and bookmarks list is still drawn whole when slk reads it again,
    for each row carries its index (`data-i`, pins.go) in its drawing, so
    a pin added above changes every row below; keying it needs the Go
    side to leave the index out. Rejected: a morph that patches every
    element in place (an element whose meaning changed would stay the
    same element, and a press on a reaction whose label changed would act
    on the new label; the page refuses a press whose element is not the
    one pressed); holding slk's commits while his button is down (a long
    press would hold slk's data, and a commit in a press is judged by
    his keys' rules already); matching by name and comparing text only
    (an attribute such as `aria-current` would not count as a change).
  - **A request goes to slk only for the reader** (`slk.post`). Every
    action type is refused when no act of the reader's is behind it,
    unless the request answers one of his whose token is still live
    (`since`), or holds the ticket of the act that opened what sends it
    (`slk.ticket(el)`: a native select's change comes from the
    browser's own list, after the act; the ticket has acted once the
    reader acts again or the select is no longer the control it was;
    a file the browser's file dialog gives back holds the ticket of the
    click on Attach, taken over where the box writes, so if slk moved
    the box meanwhile nothing is attached and the box says to attach
    it again),
    or slk lists the type as one the page posts alone:
    `postedAlone` in `internal/gui/actions.go`, beside `actionArgs`,
    each with its reason, served to the page in its template. The list
    is what the page may send with no act of the reader's: reads; the
    page's own saves (`draft` writes slk's box for that conversation,
    which slk's draft sync then saves to Slack, as the terminal's box
    does); and what the reader sees (`look` marks read what the page
    shows, as the terminal's focus does).
    `TestPostedAloneOnlyReadsSavesOrReportsWhatTheReaderSees`
    (`internal/ui`) posts each listed type with real arguments and fails
    on what its kind may not do: a read that calls Slack to write, sends
    a read mark, or changes the terminal but for rows added to a list; a
    draft that changes more than its target's box and draft; a look that
    marks more than what the page saw. A new action is guarded with
    no one remembering to list it. A refusal reaches no slk and logs a
    fault, so a check fails on it. `postguard.mjs` posts every action
    type in `actionArgs` from a script and inside a key of the reader's,
    and checks the token each request gets: its own, spent by his next
    act; and, posted alone, one that has always acted. `static.mjs`
    fails on any other `fetch` of the action endpoint, and on a listener
    for an event that is neither an act's nor on its short list of
    passive ones, each with its reason. Every write asks one test,
    `slk.mayWrite`: `slk.post` for an action, and `files.js` before it
    queues a file's upload, which goes by its own request (for its
    progress) and wrote with no test before, so a file picked while
    slk switched went into the new conversation's box.
    `static.mjs` names every place the page POSTs (the action, a
    file's upload, and two searches, which read) and fails on another.
    `chosen-races.mjs` picks a file while slk switches, and pastes and
    drops one from a script. Why: the gate
    posted `form-submit` from the form part with no act behind it, and
    nothing refused it. A scroll event comes after the wheel's act is
    over, so a list that loads more as the reader scrolls posts alone:
    `scroll-more.mjs` scrolls every list on the page with the wheel
    alone and checks that each whose part carries `data-more` loads its
    next rows and that nothing is refused. Its rows are the page's: the
    views in `slk.viewDefs`, the scripts that call `slk.cover`, the Go
    files that render `data-more`, and the element of every scroll,
    wheel and intersection listener the scripts add (noted before they
    run); one with no row fails. The Threads view's `threads-more` was
    refused that way and no check scrolled it. Rejected: listing the
    writing actions in the script (a second list that a new write would
    miss).
- **A note never sits in the key line.** What slk says about an action
  shows where the user acted, each kind in its own place: under the
  message (`notes`, and the questions before a join, a
  preview's removal or a load), under the box (the box's own note, and
  the files' note after it), under a column's header (Close thread's,
  then the commands', then the moves', each in its own line), and just
  above the box the typing line, which sits over the messages and moves
  nothing. Only slk's own toasts sit there (slk's toasts, below), as
  slk's status bar shows them. A note under a message comes through one
  function (`note`, page.js; `static.mjs` fails on any other write),
  which scrolls it into view when its message is on screen, once what
  drew it is done: the edit's "Press E to go on editing." at the foot
  of a column was drawn under the box below the fold, and nothing
  showed it; it stops above the fade the box lays over the messages'
  foot (`.note`'s scroll margin, page.css), where it read washed out
  (`late.mjs` checks it seen, under nothing and above the fade, at
  1440x900, 1440x560 and 760x560).
- **The stream keeps its bottom edge** when its height changes (the box
  growing with its text): the messages at the bottom stay and the ones
  at the top give way. A stream at its newest message stays there when
  the page's width changes and rewraps it, as Slack's does; one the
  reader scrolled up keeps its place. When the stream grows, the
  browser holds its scroll in range during layout, before the observer
  runs; that clamp is not the reader's place. The observer keeps the
  scroll top that the reader's last scroll at the old height left
  (scroll events at another height are skipped), and reads a scroll top
  at the end of the range and short of that one as the clamp. A scroll
  the page made in the same layout (keepPlace) stands. Before, the clamp
  read as "at its newest", so hiding the Claude Code panel under the
  thread (below 1100 px) from 120 px above the newest message took the
  thread to its newest message, and it stayed there when the panel
  showed again. Rejected: reading `top` in every case. That undid the
  scroll keepPlace makes in the same layout as a look switch rewraps a
  stream, and in the slk look at 1100 px Enter then opened no thread
  (pinflow, 2 of 2 runs).
- **A batch of parts and marks leaves each stream where it was.** Each
  commit takes the marks off and puts them back (`slk.marksOff`,
  `slk.marksOn`), and the thread's marks are partly outside the
  messages: the state sentence under the header, the header's title and
  controls, the line above the box, the New line. A layout read in
  between (columns.js's `keepPlaces` is the first) lays the stream out
  without them, taller or with its content shorter, and the browser
  pulls its scroll back into that range. By the next frame the sizes are
  back, so neither observer above sees a change, and the pull stays: a
  reader at the end of the thread, after any commit (a typing line, the
  header's reply count, the sentence going from "1 new" to "Working"),
  was left 57 px short of it in the t3 thread view, 22 px in the Slack
  view's thread and 38 px in the slk look, the last message's foot under
  the box. The page notes each shown stream's place before the batch
  (`notePlaces`, at the commit's start and at `marksOff`), "at its end"
  or its scroll top, takes the scrolls the page itself makes in the
  batch as the new place (`slk.ownScroll`), and at `marksOn` puts back
  through `keepScroll` each stream the browser moved (`givePlacesBack`).
  When nothing else moved, the put-back lands where the stream already
  stood on screen, so no row moves under the pointer and no press is
  refused for it. `stay-at-end.mjs` checks 18 changes with the reader at
  the end in the three views at 1440 and 760, and 6 of them 60 and
  800 px of wheel above the end, where the last message in view keeps
  its distance from the stream's bottom edge. Not taken, and not
  measured: holding the streams' sizes with inline styles through the
  batch (a style write on every commit, which the click guard's watch
  takes as a change), and leaving the rows in place in threadstate.js's
  mark (the header's `.x` comes off in columns.js's mark too, and any
  mark added later that takes room would bring the pull back).
- **What he reads stays where it is** when a stream's content grows or
  shrinks by anything but his scroll: a photo or an emoji image loading,
  a message edited, deleted or put in, older history coming in at the
  top, a link preview or a reaction row coming in, a question opening,
  the lines wrapping again at another width. One helper keeps it
  (`keepPlace`, page.js). It runs from a ResizeObserver on each stream's
  content, from each swap, and once more in the frame after a swap. It
  notes, in the content's own coordinates (y from the top of what
  scrolls), where each message in view sits, and which one is the
  anchor: the message of a layer of his open in the stream, else the
  selected message, known by its name (select.js's `slk.pickedIn`) and
  not by its `.sel` class, which a swap takes off while it keeps the
  place, else the first message fully in view. When the
  content changes it scrolls the stream by just what the anchor's place
  in the content moved, through `keepScroll`, so a change below the
  anchor writes nothing. A stream at its newest message stays at its
  newest message, the bottom of all the stream shows, a layer hung in it
  included. When slk takes the anchor away, the nearest message
  above it stays where it was, so the gap closes from below, as a list
  closes one; with none above, the one below. A layer hung in the stream (More's menu, the
  reactions picker) is placed again by its own `place` after such a
  scroll, so it stays with its message. The scroll this makes is not
  counted as his: it goes through `slk.ownScroll`, and his scroll's
  delta leaves it out. His
  own scrolls note the place again, but only while the content is the
  size the last keep saw, so a wheel tick in the frame something grows
  keeps both. At a scroll in that frame only whether the stream is at
  its newest message is noted, so his first scroll away from its bottom
  ends that whatever the content's size: before, a tick and a growth in
  one frame left the stream marked at its newest, and the next keep took
  him back to the bottom. The keep's own scroll of a stream to its
  newest message ends it for no scroll event either: the event comes
  after the scroll, and what made room under the newest message in
  between is no scroll of his. Only a scroll of the page's that reached
  the newest message counts: one that left the stream short of it can
  come between his wheel and the wheel's scroll event, and his scroll
  away from the newest stands (`stay-at-end.mjs`, "t3-thread not at the
  end: a new reply"). Before, in the slk look, a window
  narrowed from 1440 to 800 px with the keyboard on the thread's newest
  reply kept the thread at its newest reply while the columns were still
  side by side (619 px of replies), the resize hung that reply's bar
  under it (`select.js`, `placeBar`: 6 px of room past the bottom), the
  keep's scroll event then read the stream as 6 px short of its end, and
  once the thread took the channel's place the next keep held a message
  in the middle: the thread stood 29 px from its top, 104 px short of
  its newest reply, and the page told slk nobody saw it, there and at
  1440 px again (`read.mjs` in the slk look failed 47/6 since 759159b2).
  A tick's scroll also lands before its scroll
  event, so the keep can run in that frame before the listener notes it:
  the keep judges "at its newest" from where the stream is when it runs,
  its view's bottom at the bottom of the content as noted (it grew below
  that), or, the content having shrunk, at its bottom now and noted
  there, or noted there and not scrolled since: a view that got shorter
  while the stream was not shown leaves the scroll top that reached the
  bottom short of it. Before, a conversation at its newest message
  whose column a thread took as the window went from 1440 by 440 px to
  760 by 340 came back, when the thread closed or the window widened to
  900 px, 100 px short of its newest message and was kept there as if
  he had scrolled up, so the page told slk it was not seen (`read.mjs`).
  Before that, with the delete question open, one tick up from the
  bottom and a photo in the newest message in that frame took him back
  to the bottom, and his tick was lost. A stream that is not shown (a
  thread taking its column) notes no place: the one from before it hid
  is kept, so the scroll `columns.js` gives back when it shows again
  holds. Before, the place noted at no height read as at its newest, and
  closing the thread with q took the conversation to its newest message
  (760 and 800 px in the t3 look, under 1280 px in the slk look). The keep in the frame after a swap is there because the
  swap measures at once: an image it put in can take its size before
  the browser draws and leave the content the size the observer last
  saw, so that no observer runs, and without that keep the next one
  would move the stream by the image's height. A check of whether a
  message is on screen (`slk.ask.onScreen`, which ends a layer whose
  message is no longer shown) first keeps the place if the content
  changed size since it was noted (`keepPending`): a change's microtask
  runs before the observer, and a photo that loaded above in that task
  put More's message below the stream for that check alone, which
  closed the menu over a message that never left the screen. Rejected
  (measured): a keep at every check, which acted on a place noted
  before a scroll the scroll listener left unnoted, and took More's
  message off screen as it opened.
  The browser's scroll anchoring is off in every stream (`.stream`,
  page.css), so the helper is the only keeper. `stream-still.mjs`
  checks it in three states (the first load, after a reload, after a
  reload and one wheel scroll), in the channel at 1440 and the thread
  at 1440 and 760, with nothing, More, delete, a confirm question or the
  viewer open, with the anchor the newest shown, the oldest shown or in
  the middle, each cell twice: the anchor's text moves under 1 px in
  every painted frame, the page writes the change above the anchor in
  one write and nothing for a change below it, the element under a
  resting pointer does not change, a layer open on his message stays
  open, and More's menu keeps its place by its message under 1 px. Its other cells: his wheel ticks across a
  photo's load, and a tick in the frame something grows, end at the
  wheel's sum; older history put in after his wheel asked for it is
  written once (the swap and the observer do not add) and asks for
  nothing more; a swap whose image takes its size before the next
  frame moves nothing; his D on a message above the one he reads leaves
  the question's message where it is; a width change keeps the top of
  the message he reads, or the newest message; the anchor deleted leaves
  the message above it under 1 px and brings the one below up by the
  gap it left (from its top to the next one's, margins included); a
  stream at its newest message stays there as a photo loads in its last
  message; More's row still acts after a photo above loads. Each
  change with nothing open is also made after his selection, by a click
  and by j or k, the place noted before he selected: with the anchor
  read from the `.sel` class the swap took off, the keep fell back to
  the first message in view and moved the one he selected. The cells
  that selected before placing did not catch it, because placing is a
  scroll, which noted the place with the selection. His eight wheel
  ticks up from the bottom, down to it and down from the top, a photo
  loading after 0 to 8 of them, with nothing open and with the delete
  question, move the first message fully in view at the start (what he
  reads) by what the ticks alone move it, within 1 px, plus the photo's
  height when the stream was at its newest as it came; the delete
  question closes when its message leaves the screen at the stream's
  top, so those cells are listed as not run; j and k four times with
  a photo above loading after the first end on the same message at the
  same place as with no photo; PageUp, PageDown, Space and End after his
  click on a message, six times from the bottom and from the middle, a
  photo in the last message loading after 0, 1 or 4 of them, end where
  his steps put the stream, the photo's height kept at the bottom only
  when he was there as it came (his scroll is never undone: before, two
  PageUps from the newest with the photo after the first ended back at
  the bottom). A stream at its newest message keeps the bottom of all
  it shows: the layers hung in it are placed again before the keep
  scrolls to the bottom, so the reactions picker or More's menu open on
  the newest message is whole in view after a photo loads in it or
  above; before, with the picker open, a photo in the newest message
  left the stream 78 px above its bottom and the picker cut by 77 px.
  It also
  opens nine layers at 1440 and 760 with his pointer resting on a link
  or a reaction of the stream, on the walks' message, on it as the
  newest message near the bottom of its stream, and on both after his
  column's box had the cursor: no stream scroll is the browser's while
  it opens and after his Esc closes it, and nothing under his pointer
  moves after either paint.
  `static.mjs` names every writer of a stream's `scrollTop` and every
  caller of `keepScroll`, and fails on a rule or a script that turns
  anchoring on. Not covered: a real trackpad with momentum in
  terminal-browser while the helper writes (the checks use headless
  wheel events only), and a drag of the scroll bar, which the headless
  page does not draw (its scroll bars are overlays). The page cannot keep
  an image's room before it loads where slk gives no size: a file's
  image has its size and is drawn with it; a Block Kit image block has
  none (slack-go drops Slack's `image_width` and `image_height`), and a
  legacy attachment's image has one in slk's data that the page does not
  pass yet. The helper keeps his place as such an image loads, but what
  is below the image moves down.

  Why one keeper: the browser's anchoring cannot be relied on, and two
  keepers cannot share a change. In headless Chrome a photo loading above
  his view moved his text by its whole height (346.6 px in the channel,
  267.5 px in the thread) in 5 of 6 cells after a reload or a
  navigation, and in 0 of 6 once one wheel scroll had passed over the
  stream: until then the browser anchors nothing, and a reader who only
  uses keys (j, k, selecting) never sends that wheel scroll. With the
  browser's anchoring on beside a helper that corrects only what is left
  over, his wheel tick and a growth in one frame leave the layout the
  browser's correction would also leave, so the helper cannot tell his
  scroll from the browser's correction, and either undoes his tick or
  doubles the growth.

  Rejected: the browser's anchoring for reading, switched off only while
  a layer of his is placed in a stream (measured first): a photo above
  moved an open question's message by the photo's whole height (346.6 px
  in the channel, 267.5 and 291.2 px in the thread), and a reader after a
  reload moved by it with no layer open. Rejected: the helper correcting
  only the browser's leftover with anchoring on (measured): the same
  frame's wheel tick and growth cannot be told apart, as above, and the
  browser keeps the anchor node it chose earlier: after his box took 39
  px of the stream and gave them back, that node sat under a question's
  place and moved the stream 39 px at a layout no script asked for.

Rejected for questions:

- **One more event per fix.** Three rounds closed the cases their
  checkers had found (a resize, a click elsewhere, Enter off the
  buttons) with a call at each place (`dropQuestions` on resize and on
  a selection), and each next checker found a hiding event with no call
  (a thread slk opens under 1280 px, a second question, a scroll). The
  check at answer time holds for events nobody listed.
- **slk refusing a channel message's action while the page's look
  report says the channel is hidden.** The look report lists a column
  only while someone looks at it and it shows its newest message, so a
  reader scrolled up, or a page whose window lost focus, would have an
  honest delete refused; two pages report apart, and a report can be
  seconds old. The page's own check is exact and immediate; slk's
  check stays what slk can know (the message is in the pane it shows,
  the draft shows what the page showed).
- **Checking on every animation frame** while a question is open: it
  would hold too, at a layout each frame; the two observers fire only
  on a change.

The selection (`select.js`):

- **The selected message is the page's own**, one in each column.
  `j`/`k` (or the arrows), `g g`, `G` and a click move it; slk's cursor
  in its thread panel stays where it is, and the page never moves slk's
  mode or focus. An action names its target (and its message, when it
  acts on one) instead, and slk checks it. Keys follow slk's: `g` then
  any other key cancels the chord and the key acts alone. A hold drops
  a waiting `g` as it begins, in every place that has the chord (the
  columns, the Inbox, the pins, a view: each registers it in
  `slk.chordDrops`), so the key that ends the hold and the next start
  afresh in the place the hold showed (`chord-hold.mjs`; before, a
  single `g` after Esc went to the top of the new place). With nothing
  selected, `j` or `k` starts at the newest.
- **It survives a swap of any part**, by message ts, and is let go when
  its message leaves its column. Marks (the selection, the bars, notes
  under a message) come off before a thread swap, so a message compares
  as slk drew it, and go back after every batch.
- **Looks**: the selected message has a fill, a bar at its left while
  the keyboard is on the messages (no field has the cursor), and the
  buttons of the actions that apply at its top right. One message has
  the buttons at a time: while a menu of a message is open (More, the
  emoji picker), that message; else the message under the mouse; else
  the selected one in the keyboard's column. Before, the selected and
  the hovered message both showed theirs. The bar's colour, and the
  quieter fill where the keys are not: "One mark for the part that has
  the keys". A message slk is still
  sending has none.

Keys across the columns (`columns.js`, `list.js`):

- **The keyboard is in one place at a time**: the channel list, the
  channel or the thread, left to right as the frame shows them. `h` (or
  ←) and `l` (or →) move it as slk's `h` and `l` move between its panes:
  `l` goes right, and from the last place round to the first; `h` goes
  left and stops at the list, as slk's stops at the sidebar. With no
  list, both go round, as slk's do with its sidebar hidden. A column the
  frame does not show (the channel, while a thread takes its place under
  `besideFrom`) is not a stop. A click in a place moves the keyboard
  there, and the cursor going into a field takes it out.
- **The key line names them as one pair** (`hl Columns`; All keys
  says `h l Move between columns`) and leaves out a key with nowhere to
  go. Naming where each goes read `h List`, `l List` whenever both went
  to the list.
- **In a column**, `j`/`k` move that column's selection, Enter opens the
  selected message's thread, `i` writes in that column's box, and `q`
  closes the thread. A thread that opens takes the keyboard; one that
  closes gives it back to the channel, whose place and selection were
  kept. A thread opened by a link in a message (`open-link`) does not:
  slk keeps its focus for a link the page opened (`threadPage.linkNav`),
  so the keyboard stays in the conversation while both columns show. A
  link button on an app's Home (`apphome-press`) opens its thread with
  slk's focus on it, and the keyboard goes there too
  (`tools/pagetest/split-moves.mjs`).
- **In the list**, `j`/`k`, the arrows, `g g` and `G` move its row (which
  it keeps, as slk's sidebar keeps its cursor), Enter opens the row's
  conversation, Ctrl+B hides the list, and the key line names the list's
  keys; the selected message keeps its fill and loses its bar. The list
  takes its keys ahead of the page (a capture listener), so `j` never
  moves a message selection while the keyboard is in the list. Tab is
  left to the browser, where slk's Tab cycles panels.

Actions and their targets (`threadpage_actions_fork.go`, `internal/gui/actions.go`):

- **One table on each side.** `actionArgs` in `internal/gui` is the
  allowlist of action types and the shape of their arguments;
  `pageActions` in `internal/ui` has a row for each with what slk does
  (`do`), how a Pending outcome ends (`settle`), and where its target
  may be (`targets`): the thread slk's panel shows (`threadTargets`, the
  default: reply, close-thread), the conversation slk shows, with no
  thread (`channelTargets`: send, open-thread, older), either
  (`threadOrChannelTargets`: every action on a message), any
  conversation in the active workspace's sidebar (`conversationTargets`:
  open-conversation), the active workspace (`workspaceTargets`: Jump,
  search results and the views, whose `do` checks the conversation or
  view it names), or any box (`draftTargets`: a draft and a box's
  completion lists go to that box wherever slk is).
- **One target check.** `reducePageAction` runs `refusePageTarget`
  before `do`, for every action, the quiet ones too: the workspace must
  be the active one, a thread target the thread slk's panel shows, a
  conversation target the one slk's focused messages pane shows (and not
  a view slk shows in its place), and a named message must be in that
  pane. Each action then makes its own checks in `do`: the reader's own
  message for an edit, a button slk holds for a press, and so on. A look
  report is not in the table: `reducePageAction` hands it to `pageLook`
  first.
- **One message lookup.** `pageMessage` finds a message where its
  target says the page shows it: the thread panel's parent or replies
  for a thread target, the focused messages pane for a conversation
  target. Every action on a message goes through it, so each works the
  same in both columns (`TestPageMessageActionsWorkInBothColumns`) and
  refuses a message that is no longer in its column ("That message is
  no longer in the conversation, so nothing was sent.",
  `TestPageMessageActionsRefuseAMessageNotInTheirColumn`).
- **One wording for a busy terminal** (`pageTerminalBusy`). Opening a
  conversation or a link to Slack, or opening or closing a thread, is
  refused while slk is busy in the terminal: "slk is uploading a file.
  Try again when it finishes.", "slk is editing a message. Finish or
  cancel the edit there first.", "slk has a prompt or picker open. Close
  it there first.", and
  "slk is writing a message in the terminal. Send it or press Esc there
  first." (for a thread, only while the writing is in slk's thread box,
  whose text would move to another thread's draft).
- **An action carries what the page drew.** The page shows what slk
  held when it drew, and slk may have changed it before the action
  arrives. An action that acts on something drawn carries enough of it
  for slk to see the change, and slk refuses it with a sentence when it
  no longer matches, as the terminal's Enter cannot press what its
  redraw replaced:

  | Action | Carries | slk compares |
  |---|---|---|
  | press (a message's button) | `drawn`: `gui.ButtonsDrawn` of the message | the message's buttons now |
  | apphome-press | `drawn`: block id and the control's JSON, hashed (`apphome.Model.drawn`) | the control at that block and action id now |
  | pins-open | index and key of the row (a pin's ts, a bookmark's link) | the row at that index |
  | delete-mark | the place the mark held | the mark's place now |
  | form-submit | the form's version (`gen`) and its fields | the form slk holds |
  | presence | kind, label, minutes of the row | the rows slk's menu offers now |
  | open-direct-message | ids and slk's names for them | slk's names now; an id slk has no user for is refused |
  | profile, copy-profile | the person and the message | the person wrote or is named in it |

  Actions that name a conversation, a letter or a query (open-conversation,
  jump-to-mark, search-step, set-status) act on what slk holds under
  that name now, as the terminal's key does. A page question asked
  about a drawn control ends when slk redraws it in other words: the
  control carries `data-drawn`, and `ask.js` ends the question when it
  changes (`TestPageAppHomePress_CarriesWhatThePageDrew`, the Home
  redraw rows of `TestPageDoesWhatTheKeyDoes`, `apps.mjs`).
- **A switch checks the busy rule where it lands.** An action that
  switches conversation in a later message (a link, a bookmark, a
  walk, a direct message Slack opened, a slash command's switch) hands
  the switch to `landPageSwitch` (`threadpage_switchlands_fork.go`),
  which checks `pageTerminalBusy` again: if the terminal started
  writing meanwhile, slk stays, drops the link's pending navigation, and
  says "slk did not switch to #x. slk is writing a message in the
  terminal. ..." in the action's outcome or a toast
  (`TestPageSwitchLandingChecksTheBusyRuleAgain`). A workspace switch is
  the exception: slk's client has moved to the other workspace before
  the switch lands, so slk lands it and the conversation it opens there
  (`landingWithWorkspace`), as the terminal's switch does. A refusal
  reaches the page while the action's answers count as its own
  (`pageCauseLasts`, 10 s); after that only the terminal says it.
- **The same change once.** An action identical to one still Pending
  (same type, target and arguments, `pageChange`) is refused in
  `reducePageAction` before `do` runs: "slk already sent that and is
  waiting for the answer, so it was not sent again." So a held key, a
  double click or a request sent twice calls Slack once, for every row
  of `pageActions` (`TestEveryPageActionMakesTheSameChangeOnce` walks
  the table; `TestPageSameChangeOnce` posts a press, a confirmed press,
  a delete, an edit, a herdr tab, a join and a Jump twice through HTTP,
  and `TestPageShortcutRunOnce` a shortcut run). An action is Pending
  only until Slack answers it, so the same action after the answer
  goes; mark unread and star are Pending until Slack answers too, so a
  second one while the first waits is refused.
  Four rows are marked `again`, where the second is what the reader
  meant: reply and send (the same text twice; their boxes already
  refuse a send whose text changed), attach (a file twice), and react,
  which toggles: posted twice it adds the reaction and takes it off,
  as the terminal's key does pressed twice, so refusing the second
  would make the page differ from the key. Presence names its own
  change, with the minutes only for Snooze custom, the one row that
  reads them. Forward and remove-preview keep their own checks, which
  also catch the same message from the other column.
  Slack's failure toast for a status change does not say which change
  failed, so slk lays a failure at a change only once it can tell: when
  no more of the page's changes are pending than failures came
  (`blameStatusFailures`, `TestPageStatusFailureIsLaidAtTheChangeThatFailed`).
  A failure of the terminal's own change while one of the page's is
  pending can still be laid at the page's.
- **No path or token in what slk says.** An outcome's reason and a toast
  kept for the page pass through `pageSafeText`, which puts "(a file on
  this machine)" for a path of two parts or more and "(a Slack token)"
  for a token, whatever error slk passes on; a failure slk words itself
  says the os error's cause only (`couldNot`: "slk could not hide Pilot
  (permission denied)."). Slack's ids stay: the page's data holds them
  already (`TestPageSaysNoPathOrToken`).
- **On the page**, `slk.message(el)` reads a message element into
  `{id, ts, own, place, col, ...}`, `slk.target(msg)` builds its target
  from the column it is in, and `slk.find(msg)` finds it again after a
  swap. A thread's parent can show in both columns (`c-<ts>` in the
  channel, `m-<ts>` in the thread), so a script keeps that object, not a
  ts, and listens on every column (`.stream-in`).

Replying from the page (`threadpage_reply_fork.go`, `internal/gui/reply.go`, `box.js`):

- **The box.** It sits outside every part, so a swap of any part never
  touches it or its caret, at the bottom of the text
  column. Enter sends, Shift+Enter starts a new line, a click on Send
  sends too, and "Also send to #channel" ("Also send as direct
  message" in a direct message, as Slack words it) is the broadcast
  flag. `i`
  puts the cursor in it when no field has it; Esc takes it out. Its
  look follows the design spec's box: resting with the `i` key cap,
  resting with a draft (its first line in the quote colour and an amber
  DRAFT tag) while it holds text and another place has the keyboard,
  writing with the checkbox and Send (amber once there is text) only
  while it has the keyboard, an
  amber caret, 220px at most, the messages fading over the 12px above
  it (`--fade` in `page.css`, one number for every column's box and for
  a note's scroll margin; the ramp is eased. 20px on a straight ramp
  dimmed a whole line of text).
- **The page sends actions, never keys.** `POST <token>/action` takes a
  JSON action naming its target: the team, channel and thread the page
  shows, the text and the broadcast flag. The handler reads nothing of slk's state: it queues the action
  on a buffered channel the `Server` owns (`Actions`) and answers 202,
  or 503 when the queue is full. `listenThreadPage`, the command that
  already waits for a page to start reading, waits on that channel too,
  so actions arrive in order through one command at a time and no
  upstream line was added; `reduceThreadPage` takes them.
- **slk checks each action against its own state** (`pageReply`): the
  team must be the active one and the thread the one the thread panel
  shows, or nothing is posted. Then the Enter key's own checks run in
  its order: an upload in flight, an edit in progress in the thread,
  `sendBlockedReason`, the terminal's test for a slash command
  (`parseSlashCommand`; a command runs as the Enter key runs it, see
  "One composer" below, and is never posted as text), then mention translation, the thread box emptied and its
  draft marked sent (`noteDraftSent`), and the same
  `SendThreadReplyMsg` into the same reducer. It leaves out
  `exitInsertAfterSend` and `tryOpenActionPrompt`, which move the
  terminal's mode and open dialogs in it: **a page send leaves slk's
  mode and focus alone, and selects the new reply in slk's thread panel
  as slk's own send does** (the page and slk share one thread panel).
  `TestPageReplyMatchesTheEnterKey` sends one reply each way through
  `App.Update`, the Enter key in insert mode and the page's action
  through `reducePageAction`, and checks they leave the same post
  (channel, thread, translated text, broadcast flag), placeholder, slk
  box and its broadcast toggle, draft bookkeeping and selected reply.
- **Drafts stay one thing.** The page's box and slk's box are one text
  ("One composer" below). The page writes its last change into slk's
  box before it sends, and slk sends only when its box holds exactly
  the text the page sent: a draft slk sent is never sent again.
- **Where a send stands reaches the page as the thread does.** slk keeps
  the outcomes of the page's last 16 actions (id, state, reason) in the
  `outcomes` part, and when a 17th comes the oldest that is no longer
  Pending goes first, so a reply waiting on Slack keeps its place while
  actions that settle at once come and go; the placeholder slk shows
  while it posts
  says "Sending" where its time will be. The page's box keeps the text
  and takes no typing until slk answers: it empties when the reply shows
  as sending, so a double Enter sends once; a refused or failed send
  puts the text back and says why under the box, in amber beside a mark.
  slk ignores an action id it already took, among the last 256 ids it
  remembers apart from the outcomes (`took`):
  when the page's POST gets no answer, slk may have queued it, so the
  page says to check the thread, and the same text sent again goes
  under the same id.
  A conversation slk takes no messages in turns the box off and says
  why, read when the thread renders; slk refuses in any case.
- **Every write passes four checks** (`refuseWrite`), on top of the
  token in the path: POST only (405), `Content-Type: application/json`
  only (415; another page can send a form or plain text without a
  preflight, but not JSON, and the server answers no preflight),
  `Origin` equal to the page's own, or with no `Origin`,
  `Sec-Fetch-Site: same-origin` (403; keeps out other pages in the same
  browser, which terminal-browser shares across panes, even with the
  URL), and `Host` equal to the page URL's host and port (403; DNS
  rebinding). Only the action types on the allowlist (`actionArgs`)
  are queued, with arguments of their shape (400).
  No cookie: any local process that can read the URL can already type
  into slk's pane through herdr.
- **Every read is held to the Host too** (the server's handler, 403
  "Wrong host."), behind the token: a page that rebinds its own name
  to this machine and somehow learns the token still reads nothing
  (`TestReadsCheckTheHost`).

Rejected for replying:

- **Forwarding keys to slk.** A key acts on the terminal's mode, focus
  and selection, which the page cannot see: a forwarded `r` types into
  a message being written in slk, `D` deletes whatever slk selected, and
  every follow-up (pickers, confirms) opens in the terminal. Keys sent
  one request each can arrive out of order, and one endpoint that can do
  anything a keyboard can would make a leaked URL full control of slk.
- **A synthetic Enter into `handleInsertMode`.** The literal key path,
  but it needs slk's mode and focus moved to the thread box first.
- **Moving the Enter branch out of `mode_insert.go` into a shared
  helper.** The truest single path, but about 40 upstream lines moved;
  the parity test holds the two together instead.
- **`p.Send` handed to the App from `cmd/slk/main.go`.** A new upstream
  line and an App field holding the program; the channel the server
  owns needs neither.

The channel view (`threadpage_channel_fork.go`, `threadpage_send_fork.go`,
`threadpage_threadnav_fork.go`, `internal/gui/channel.go`, `channel.js`,
`columns.js`):

The page shows the conversation of slk's messages pane in a column of
its own (`#col-chan`), and `w` opens the page with no thread open. With
no thread the channel shows alone; with one, the thread sits beside it
from `slk.layout.besideFrom` (1280px, with a close button) and takes
its place under it (with "‹ #channel" to go back). The page shows what
slk shows: it never keeps a thread open that slk closed, or the other
way round.

- **Parts.** `channel-head` (the name and topic; a direct message has
  no `#`), `channel` (the messages) and `channel-box` (the conversation
  a message goes to, slk's draft for it, why slk takes none). The
  messages render through the thread's renderer, grouped by
  `core.Continues` with a divider for each day, with ids of their own
  (`c-<ts>`, `cd-<ts>`), since a thread's parent can show in both
  columns. Under a thread's parent: its reply count, "new replies" when
  slk knows of unread ones, and the time of its last reply when slk
  knows it. A "New" line stands before the first unread message, where
  the terminal draws its own (`NewLineTS`, from `unreadLandmarkAt`).
- **What feeds it.** The feeder compares the active team and channel,
  the focused pane, its `ContentVersion` (`messages/contentversion_fork.go`:
  moved by `dropCache`, `markStale`, `markRelayout`, `markChangedStale`
  and `ReplaceEphemeral`, never by a cursor move, a scroll or a focus
  change), the name and topic, the window, the Threads view's version,
  the open thread's newest reply and the day. A cursor move feeds
  nothing: `BenchmarkChannelPageCursorMove` measured 568-582 ns with the
  page closed and 710-719 ns open (`BenchmarkThreadPageCursorMove` in
  the same run: 500-504 and 643-646), with every part fed. Each
  message slk takes runs every action's `settle`, from a slice built
  once (`pageSettles`): ranging over the `pageActions` map cost a
  cursor move about 70 ns.
- **A window, not every loaded message.** The page renders the newest
  200 messages slk holds (`channelWindow`), on slk's update loop.
  Rendering every one costs, measured (`BenchmarkRenderChannel`): 100
  messages 1.0 ms, 1,000 7.8 ms, 5,000 29.4 ms; the window keeps a
  change at 0.8-1.6 ms however many are loaded
  (`BenchmarkChannelPageChange`). The reader scrolling up near the top
  asks for more (`older`): the window takes 200 more, and once it holds
  every loaded message slk loads older ones by its own scroll-up path
  (`maybeFetchOlderHistory`). Only a scroll up asks, so a message
  arriving at the bottom of a short channel loads nothing; nor does a
  scroll up that ends at the bottom, which is the browser keeping the
  scroll in range as the column shrinks (a question closing under the
  last message of a short channel did ask). While the
  window is wider the root says so (`data-wide`), and the reader back at
  the bottom asks for the newest again (`newest`): the window is the
  newest 200 once more, so a change costs what it did before the reader
  scrolled up. A window left wide grew a change's cost with it: a
  reaction with 5,000 loaded, measured, cost 1.8 ms with the window at
  200, 5.5 ms at 1,000, 9.9 ms at 2,000 and 21.7 ms at 5,000.
- **Splits.** The page shows the focused pane (`a.messagepane`, whose
  channel is `activeChannelID`): it is the one slk's keys, its message
  box and its checks act on, so what the page sends goes where the page
  shows. Focusing another split switches the page.
- **What slk shows instead.** Threads, Drafts and Activity take the
  conversation's place in the column (the views, below). An app's Home
  tab and search results put one line there naming the view ("slk is
  showing search results, which this page can't show yet.") and hide
  the box; in every case an action naming the conversation is refused.
- **Sending** (`pageSend`) runs the Enter key's channel send
  (`mode_insert.go`) through the reply's own checks (`pageCompose`, the
  reply's code, not a copy): an upload, an edit in the messages pane, a
  read-only or archived conversation (`composeDisabled`), slk's box not
  on the conversation, holding other text or a file, nothing to send, a
  slash command (which runs as in "One composer" below); then mention translation, the box emptied, the draft
  marked sent, and the same `SendMessageMsg` into the same reducer.
  Pending and failed reach the page as a reply's do, by the
  placeholder's ts. `TestPageSendMatchesTheEnterKey` sends one message
  each way through `App.Update`. A send names the conversation it was
  written for, and slk refuses it when its focused pane shows another.
- **Opening and closing a thread** (`open-thread`, `close-thread`) run
  slk's own paths: `openThreadPanel` (`openThreadForPermalink` for a
  reply shown in the channel) and `closeThreadByUser`, as Enter and `q`
  do. slk's focus stays where it was. Both are refused while slk is
  busy in the terminal (above), since each would undo something there.

Rejected for the channel view:

- **A last-reply time on `core.MessageItem`** (Slack's `latest_reply`):
  it would change upstream's history parsing and types. The page uses
  what slk already knows instead: the Threads view's rows and the open
  thread.
- **Rendering every loaded message**: 29 ms at 5,000 on slk's update
  loop.
- **Asking for older messages whenever the column sits near its top**:
  each new message in a short channel loaded older history from Slack.

One composer: the page's boxes are slk's boxes
(`threadpage_draft_fork.go`, `compose/pagebox_fork.go`,
`threadpage_complete_fork.go`, `compose/complete_fork.go`,
`internal/gui/complete.go`, `threadpage_slash_fork.go`, `box.js`,
`complete.js`):

- **One text per thread and conversation.** The page's box and slk's
  box hold slk's slot for it (`compose.Slots`), which the draft tick
  saves to Slack as it saves the terminal's typing. The page writes the
  slot with `draft` actions, at once for the first change and then at
  most every 300 ms while it types, chained so slk takes them in order,
  and never waits on the answer. The box part says what the slot holds
  (`data-draft`) and where each page's writes stand
  (`data-acks="page:taken:applied"`).
- **The rule that keeps both writers' text.** A write carries its page,
  a sequence number per box, the write it follows (`after`), the slot
  text it was made from (`base`) and the new text. slk takes each
  sequence number once. It applies the write directly when the slot
  still holds `base`; when the terminal or another page changed the
  slot meanwhile, it merges the two changes (`compose.MergeText`):
  changes to different parts both apply, and so do two texts typed at
  one place, the box's first and the write's after it (on two lines
  where that place begins a line, on the one line elsewhere). Other
  changes to the same part leave both texts, one under the other. An
  emptied box wins: when slk's box is empty and `base` was not (the
  text was sent or cleared), only what the write typed after the end
  of `base` stays. A write that follows one slk
  did not apply is not applied either, and the page writes its text
  again from what it last knew. While slk's box is sending a file or is
  open in an external editor (both write the box back over anything
  written meanwhile), slk applies no write and the page says why
  under the box (`data-hold`). The page keeps what is typed and writes
  it when the hold ends; a page that goes away meanwhile (a reload)
  hands its text to slk (`gone`), which writes it in when the hold ends
  (`applyHeldDrafts`, merged as any write is). A write while the terminal edits a
  message in that box goes into the draft the edit put aside.
- **An input method's text is written once it ends**
  (`compositionend`), and slk's text waits until then: writing a
  half-made word, or changing the box's text under it, would break the
  composition.
- **The page follows slk's box only once slk took everything typed
  there**, so a part rendered before its last write landed never
  replaces what was typed since. The caret moves as slk moves its own
  cursor (`movedCaret`, `compose.movedOffset`). A write made for one
  conversation lands there even when slk has switched since. A reload or
  a closed pane writes what slk has not taken on a `keepalive` request.
- **A send goes only when slk's box holds exactly the text sent**
  (`pageCompose`): the page writes its last change and sends after it.
- **Completion uses slk's own lists.** `@`, `#` and `:` (two letters
  after `:`, or none from the button) open a list over the box, as do
  the box's emoji and mention buttons. Opening one posts
  `complete-list`, which takes `compose.Completer()` on the update loop
  (slk's mention list rebuilt for the box's conversation, then copies of
  its people, groups, channels, emoji and frecency) and hands it to the
  store. Each letter after that asks `GET complete?box=&list=&q=`,
  which ranks on the server's goroutine with fresh `mentionpicker`,
  `channelpicker` and `emojipicker` models, so the rows and their order
  are slk's own. A pick inserts what slk's Tab inserts (`@Name `,
  `#name `, `:name: `). ↑ ↓ (and Ctrl+P, Ctrl+N) move, Enter or Tab
  picks, Esc closes. A press anywhere outside the list and its box
  closes it and leaves the text as typed, as in the Slack app; the key
  line's Choose and Close are the list's own keys, pressed. Why its own
  listener: the list is no layer (the box keeps its keys), it closed as
  the box lost the cursor, and a press on empty ground outside the
  columns moves no cursor, so the list stayed open.
  `TestPageComplete_MatchesSlksOwnLists` compares
  row k of each page list with Down k times then Tab in slk's box. The
  caret leaving the end of the word typed (a click, a selection) closes
  the list, as a key that moves slk's cursor does, and a pick made with
  the caret elsewhere puts nothing in, so a pick never replaces text
  that is not the name being typed (`complete-guards.mjs`).
- **Slash commands run as the Enter key runs them** (`pageSlash`):
  `trySlashCommand` from slk's box, which holds the page's text, with
  the same built-ins, the same remote run and the same text given back
  with slk's reason when it does not run. Around the call the page sets
  `stayInInsertAfterSend` and empties `actionQueue`, so the terminal
  keeps its mode and opens no queued dialog. The commands that follow
  come back as `pageCommandMsg`: a switch of conversation keeps focus
  (`KeepFocus`), and a join, lookup or remote run settles the page's
  outcome. `/open`, `/join`, `/msg` and `/dm` follow the busy rule
  above; `/msg` and `/dm` open the conversation as the people section
  below says, their text going to its box as slk's prefill.
- **Typing tells Slack**, as a key in slk's box does: a write slk
  applies calls `typingOut.MaybeSend` for its conversation, under the
  terminal's own three-second throttle and setting, shared by both
  boxes. Only a write of what the user typed (`typed`) that changed the
  text tells it, and only for a conversation of the active workspace,
  whose connection sends it: the write a box makes as the page moves to
  another box or reloads, and text a failed send gives back, are not
  typing.
- **What goes out while the page types, and its cost to slk**: one
  `draft` POST per 300 ms at most (about 1.4 µs on the update loop for
  a write into a 1000-reply thread, `BenchmarkPageDraftWrite`); one
  `complete-list` per list opened (about 140 µs with 2,000 people); one
  `GET complete` per letter while a list is open (ranked off the update
  loop, about 2 ms with the round trip); one "typing" to Slack per 3 s.
  A cursor move costs the same as before the composer (thread 0.52 µs
  with the page closed and 0.67 µs open, channel 0.59 and 0.73).

Rejected for the composer:

- **The page keeping its own text**, given to slk only while slk's box
  was empty or unchanged: text typed on one side was hidden from, or
  dropped by, the other.
- **The last write wins**: a write made before the page saw the
  terminal's typing would remove it.
- **One sequence number per page** for all its boxes: a write into one
  box stood in for a write into another, so a late write could apply.
- **A request per key that the next key waits on**: typing would wait on
  slk's update loop.
- **Ranking on the update loop**, or the lists sent in a part: every
  letter would cost slk's loop, and the part would carry every person
  and emoji while nobody completes.
- **Forwarding keys** to slk's box (above).

The channel list (`threadpage_list_fork.go`, `sidebar/pagelist_fork.go`, `internal/gui/list.go`, `list.js`, `list.css`):

- **What it shows is slk's sidebar** for the active workspace: its
  sections in its order (custom sections and Slack's included), and in
  each the conversations the sidebar lists, under its hidden
  (deactivated, stale, `active_only`), name filter and muted rules. A row
  has a shape for its kind (`#`, a lock, presence as a filled dot, a
  ring or a ring with a slash, a box with a group's size, a rounded
  square for an app), unread as weight and a dot, the mention badge as
  an amber pill with the number (99+ past 99, quiet on a muted row, which
  slk badges too), and muted as grey with a crossed bell. The
  conversation slk shows is filled and follows slk.
  `TestPageListMatchesTheSidebar` holds the list to the sidebar's own
  `nav` in config mode and with Slack's sections. "Jump to…" sits under
  the workspace's name, and Threads, Drafts and Activity head the list
  (the views, below); the footer holds your status ("Your status and
  presence", below).
- **Folding is the page's own.** Each section starts folded as slk
  collapses it, and a click on its name, or Enter or Space on it, folds
  or opens it on the page only. A folded section keeps the rows slk keeps
  in a collapsed one (the active conversation, and with
  `show_unread_in_collapsed` the unread ones) and its header carries the
  amber count, else a dot and the number of unread conversations.
- **`/` filters the list in place, as `/` in slk's sidebar does**
  (`listfilter.js`, `internal/gui/listfilter.go`). With the keyboard in
  the list, `/` opens a field at the list's foot, where the terminal
  draws its filter line, and every letter narrows the list: each section
  shows its matches, a folded one too, a section with none goes, and the
  keyboard goes to the first match. ↑ ↓ (or Ctrl+N, Ctrl+P) move over
  the rows and the headers that show, as the sidebar's cursor does;
  Enter opens the row (on a header or with no match it only closes), Esc
  clears, and either puts the whole list back with the keyboard in it.
  The field goes when the keyboard leaves the list. The match is slk's:
  `GET <token>/list-filter?q=` answers with the conversations of the list
  the store rendered last whose names hold the query, case and accents
  not counted (`text.Fold`, the sidebar's rule), on the server's
  goroutine; `TestPageFilterMatchesTheSidebarFilter` types the same
  queries into slk's sidebar filter and the page's and compares what each
  keeps. It moves nothing in slk and calls nobody, so it is a GET. The
  three ways to find a conversation each have one key, named in the key
  line: `/` narrows the list, `Ctrl+P` (Jump) asks slk's finder, `Ctrl+F`
  searches messages.
- **Opening a conversation is the sidebar's Enter**
  (`pageOpenConversation`): slk's sidebar cursor goes to the row
  (`SelectByID`, as the finder does) and the same `ChannelSelectedMsg`
  goes into `reduceChannels`, its only reducer, in the step that checks
  the terminal is not busy, with `KeepFocus` as under
  `enter_keeps_focus`, so the terminal, herdr's tab title and the page
  move together, and an open thread closes as it does from the sidebar.
  A click on a row, or Enter on it, sends it, and the page follows slk
  to the conversation: its row filled, its header, its messages and its
  box. Its target is any conversation in the active workspace's sidebar
  (`conversationTargets`). It is refused while slk is busy in the
  terminal (above): a switch while writing there would carry the
  writing to the other conversation, and a picker or prompt belongs to
  the conversation it opened in.
  `TestPageOpenConversationMatchesTheEnterKey` holds it to Enter.
- **Cost: a cursor move in slk's sidebar renders nothing and reads no
  database.** The sidebar's `Version()` moves on every cursor move, and
  its read state is a sqlite read (175 µs for 300 conversations,
  measured on a file database). The feeder's key has two steps: while
  `Version()`, `readStateGen` (moved by `notifyReadStateChanged`, the
  one hook every read state change goes through), the workspace and its
  name are what it last fed, it returns at once; when only `Version()`
  moved, it takes the sidebar's rows without read state
  (`sidebar.PageList`, one read of the sections provider) and returns if
  they are the rows it last fed. Read state is read and the list
  rendered only when the rows or the read state changed. Measured with
  300 conversations (`BenchmarkThreadPageListSidebarMove`): one `j` or
  `k` in the sidebar costs 0.50 µs with the page closed and 13 µs with it
  open, in config mode and with Slack's sections; rendering the list
  (`BenchmarkThreadPageListRender`) costs 0.23 ms plus the sqlite read,
  and happens only on a change. A thread cursor move is unchanged
  (`BenchmarkThreadPageCursorMove`: 0.50 µs closed, 0.64 µs open).

Rejected for the channel list:

- **Keying the list on `Version()` alone.** Every cursor move would read
  sqlite and render the list (about 0.4 ms for 300 conversations, the
  sum of the two measured above); the
  store's compare would stop the page waking, not the work.
- **A content version on the sidebar**, as the thread has: the sidebar
  marks itself dirty in 53 places, cursor moves among them, so
  it would take a hook in each.
- **Calling `sectionFor` per row**: with Slack's sections each call asks
  the provider, which locks the section store and rebuilds its ordered
  list; `pageSections` asks once per feed.

Reacting from the page (`threadpage_react_fork.go`, `internal/gui/react.go`,
`internal/gui/emoji.go`, `react.js`, `react.css`):

- **A reaction is a button.** A click sends `react` with the emoji's
  name and the message. slk finds the message where the page shows it
  (`pageMessage`, in either
  column), refuses a placeholder still
  being sent, a message only the reader sees (the terminal's
  `ephemeralGuard`), an empty name, and a name slk knows no emoji by
  (`emoji.Known`: a standard name, a custom of the workspace's, either
  with a skin tone) unless that reaction is already on the message,
  which a shared channel's other workspace may have put there; then runs
  `toggleReactionOnMessageItem`, what a click on a reaction in slk runs:
  the same add-or-remove choice, emoji history, optimistic update, and
  rollback in `reduceReactions` when Slack refuses. The page shows both
  because the thread renders again. The outcome is Pending until
  `ReactionSentMsg`, and a failure says Slack's reason under the
  message. The toggle reads `a.reactions` in its command, off the UI
  goroutine; `SetReactionService` runs once in `main.go` before the
  program starts, so that read is safe.
- **The picker is the page's own.** `r` on the selected message, or
  React in its bar, opens it under the message, right-aligned, with the
  cursor in "Search emoji". It sits in the stream outside every part,
  follows its message through every swap, and closes when the message
  leaves its column. The arrows move (up and down by the rows as drawn,
  since "Often used" can end in a short row), `Ctrl+N` and `Ctrl+P` one
  emoji as in slk's list, Enter or a click reacts, Esc or a press
  elsewhere closes. A message being sent or only the reader sees has no
  React.
- **slk searches for it, with the terminal's function.** Each open sends
  `emoji-list`; the emoji part's feeder then reads the emoji history
  (`LoadFrecent`, as the terminal's picker does on each open) and gives
  the store the workspace's custom emoji map, shared rather than copied
  since slk publishes a new map for every change. `GET <token>/emoji?q=`
  answers from `emoji.Match` with the reaction picker's options over
  `emoji.BuildEntries`, built on the first search off the UI goroutine
  and kept per map, 400 at most. Each emoji carries the name it reacts
  under (`CanonicalSlackName`, as the terminal's Enter sends) and its
  HTML drawn as a reaction's is; a custom emoji's image joins the emoji
  part's images, so `img/<id>` serves only what the last two searches
  showed (two typed fast may be answered out of order). Nothing is read
  or built before the first open, and the list and its entries go with
  the last reader; once a picker opened, a page that joins later is fed
  the list at once, so a second page joining never stops the feed of
  the first one's picker. `TestPageReactMatchesTheTerminalPicker` types
  the same letters into both pickers and checks the same call reaches
  Slack and the same reactions show.
- **`settleOutcome` settles the oldest Pending outcome for its key.** A
  reaction's key (channel, message, emoji, add or remove) comes again
  when the same emoji goes on a second time.

Rejected for reacting:

- **Ranking in the page's script.** `Match` folds accents and ranks
  aliases through `CanonicalSlackName`'s tables; a copy in JavaScript
  would drift from the terminal.
- **A search action per letter, answered through a part.** Every letter
  would take one of the 16 outcomes kept and run `Match` on the update
  loop.
- **Feeding the list with the thread.** `BuildEntries` over tens of
  thousands of custom emoji on the UI goroutine, for pages that never
  open the picker.

Editing and deleting your own message (`threadpage_edit_fork.go`,
`threadpage_delete_fork.go`, `internal/gui/edit.go` and `delete.go`,
`edit.js`, `delete.js`):

- **In place, as in the Slack app.** `E` on the page's selected message,
  or Edit in its bar, turns the message into a box with an amber EDITING
  tag; Enter saves, Shift+Enter starts a new line, Esc cancels, and text
  saved unchanged sends nothing. `D`, or Delete in the bar, asks under
  the message ("Delete this message? It goes away for everyone and
  cannot be brought back.") with Delete focused, as slk's prompt
  highlights its yes: Enter or `y` deletes, Esc, `n` or any other key
  keeps, Tab moves to Keep. Only messages slk marks as the reader's own
  (`own`) have the two buttons. One edit at a time; the reply box keeps
  its text throughout.
- **slk serves the edit's text when the edit starts.** The page sends
  `begin-edit`; slk checks the message and answers in the `edit` part
  with `MentionsForEdit(EditBoxSource(msg))`, the text its own edit box
  starts with, mentions as names and its invisible style edges kept,
  under the action's id so only the page that asked opens it. No
  message's source rides on the thread part.
- **The terminal's paths, without the terminal's state.** `pageEdit`
  runs `submitEdit`'s rules (a text an edit of the message opens with
  is done with nothing sent, a text of only spaces is refused), the
  `TranslateMentionsForSend` of the box for the message's column, and
  sends `EditMessageMsg` into `reduceSend`; `pageDelete` sends
  `DeleteMessageMsg` there, which slk's prompt would. Neither touches
  `editing`, a compose box, a draft, the mode or the focus, and slk's
  prompt never opens. `TestPageEditMatchesTheEKey` and
  `TestPageDeleteMatchesTheDKey` hold each to its key: the same starting
  text and the same call to Slack. `pageOwnMessage` refuses one that is
  not the reader's (`isOwnMessage`), is still being sent, or is the one
  slk is editing in the terminal: the two saves would overwrite each
  other, and a delete would cancel the terminal's edit. Slack's answer
  to a save from the page never reaches `MessageEditedMsg`'s arm, which
  ends a terminal edit of the same message, so an edit the terminal
  begins while the page's save is on its way keeps its text; a failure
  still toasts in the terminal (`EditFailedMsg`), as for its own save.
  An edit while slk uploads a file is refused, as the terminal's Enter
  is.
- **Where it stands.** A save stays Pending until Slack answers that
  save (`chat.update`): `pageEdit` hands the answer to the page as
  `pageEditedMsg` under the action's id, and not to slk's reducer
  (above), so two saves of one message settle apart and no other change
  to the message (a link preview, say) settles one. The new text
  shows when Slack's echo arrives, as in the terminal. A delete stays
  Pending until Slack's echo of it (`WSMessageDeletedMsg`), under its
  own key (`messageAwaits`: kind, message, id). The page says "Saving"
  or "Deleting" beside the name and greys the text meanwhile. A refusal
  or failure shows under the message, and a save that fails puts the
  box back with the text typed.
- **A deleted first message.** Slack deletes the whole thread with it
  and slk closes the thread panel. The `gone` part remembers that the
  thread the page showed went that way, and the page shows "This thread
  was deleted." in place of "No thread is open" until slk opens another.

Rejected for editing and deleting:

- **slk's `editing` state and compose box**, the terminal's own edit:
  the page would take over the terminal's thread box and stash its
  draft, and an edit begun in one view would trap the other.
- **The message's source on every message of the thread part**: each
  render would carry every message twice, and a page only ever needs
  one.
- **A GET endpoint for the source**: the server reads nothing of slk's
  state off the UI goroutine, so it would have to wait on the update
  loop for an answer; the action and a part already cross it.

Buttons, links and plans on the page (`internal/gui/press.go`,
`links.go`, `threadpage_press_fork.go`, `threadpage_links_fork.go`,
`press.js`, `links.js`, `plans.js`):

- **The buttons slk's terminal presses are buttons on the page**, and
  no others: an app's Block Kit buttons in the message's own actions
  blocks, and the legacy buttons of a message only the user can see.
  `gui.Buttons` mirrors `messages.ButtonActions`, which the renderer
  cannot import; `TestPageButtonsMatchTheTerminal` renders a set of
  messages and checks the page draws the terminal's buttons in its
  order, by its ids, with its confirmation words (`gui.ConfirmWords`
  mirrors `actionConfirmChoice`'s defaults). A menu, a section's button
  and a button in an attachment's card stay labels.
- **A press is an action naming the button as drawn**: the message, the
  button's place among the message's buttons, its block and action ids
  (a legacy button: no block, its id or else its name), and a digest of
  the message's buttons (`gui.ButtonsDrawn`). `pagePress` refuses unless
  all of them match a button slk holds for the message at that moment,
  so a press on a message the app edited since is refused, as the
  terminal closes its dialog when the buttons change. It then runs
  `buttonAction`, the step a click in the terminal runs
  (`pressButtonAt`), so Slack gets the same `blocks.actions` or
  `chat.attachmentAction` call and slk's terminal toasts as for a click
  (`TestPagePressMatchesAClickInTheTerminal`).
- **A confirmation is the page's own**: the design's notice under the
  buttons, with Slack's title, text and button words, the OK on Enter
  and the dismiss on Esc. The page's script sets `confirmed` on the
  press once the question was answered, and slk refuses a press of a
  button that asks first unless the request says so, so a script that
  skips the question gets nothing pressed. Nothing proves a person saw
  the question: `confirmed` is a flag in the request, and whoever can
  send the page's requests can set it. A delete carries no such flag:
  the page asks first (above), and slk deletes on any delete it is
  sent. slk never opens its dialog for a press from the page.
- **Where a press stands**: the button says "Sending" until slk's
  outcome is done, failed or refused; a failure or refusal shows its
  reason under the message. An app that answers with a form opens it on
  the page (Apps on the page, below). `press.js` reads the outcomes part
  on every batch instead of `slk.track`.
- **`b`** puts the keyboard on the selected message's buttons: Tab or
  the arrows move between them, Enter presses, Esc leaves, and any
  other key leaves them and does what it does.
- **A button that is a link** opens like a link on the page (below),
  after its confirmation; slk refuses a press of one. A link button
  whose target the page would not draw as a link stays a label.
- **Links to Slack.** A plain click on a link to a conversation or a
  message (`slackurl.ParseChannel`, `slackurl.Parse`) on one of the
  active workspace's subdomains, which the `links` part names, is an
  `open-link` action; slk hands `reduceLinks` the same `OpenLinkMsg` a
  click in the terminal sends (`openPressedLink`), in the step that
  checks the terminal is not busy, which moves slk there, or opens the
  browser for a conversation slk does not know, and the page follows
  slk. slk's focus stays where it was, as for the page's other opens:
  the move is `threadPage.linkNav` while it lands, and the conversation
  switch it sends carries `KeepFocus`; only a focus in a thread the
  move closed goes to the messages pane. Any other link, and a click
  with a modifier, opens in a new tab as before.
- **Long cards and plans fold on the page as in the terminal**
  (`plans.js`): a plan starts folded to its title with a chevron, and a
  card whose text runs to 6 lines or more (images not counted) shows its
  first 3, up to its first image, with a fold row under it ("▸ 4 more
  lines · z to expand"). `z` on the selected message, a click on a
  plan's title or on a fold row opens or folds every card and plan of
  that message at once, and the click selects the message, as the
  terminal's z and its clicks do. The two numbers are blockkit's
  (`PageCardFold`; `TestPageCardFoldIsTheTerminals` holds the script to
  them). The page counts lines as its own column wraps them, so a card
  can fold on the page and not in a narrow terminal, or the other way.
  The fold is the page's own and starts folded on every page load; slk
  is told nothing.

Rejected for buttons and links:

- **`pressButtonAt` itself.** For a button that asks first it opens
  slk's dialog in the terminal; the page asks on its own and runs the
  step after the dialog.
- **The page deciding alone which links slk opens.** It cannot tell
  whether slk knows the conversation; slk decides, and for one it does
  not know it opens the browser as from the terminal.

Jump and search (`threadpage_jump_fork.go`, `threadpage_search_fork.go`,
`channelfinder/pagerank_fork.go`, `internal/gui/jump.go` and `search.go`,
`jump.js`, `search.js`):

- **Both are the page's own.** Neither opens slk's finder or search in
  the terminal, and neither moves slk's mode or focus.
- **Jump opens with `Ctrl+P` or "Jump to…"** at the top of the list.
  `Ctrl+P` is slk's other key for its finder, and the one the page names
  (the key line, the button, All keys): terminal-browser keeps `Ctrl+T`
  for a new tab. `Ctrl+T` works where the browser passes it, unnamed.
  The arrows or `Ctrl+N` / `Ctrl+P` move, Enter or a click opens, and
  Esc or a press beside the panel closes.
- **slk ranks Jump with its finder's own filter.** Each open sends
  `jump-list`. The jump part's feeder then copies the finder's rows
  (`PageCopy`, with the sidebar's unread set as `Ctrl+T` takes it) and
  each conversation's look from the list. `GET <token>/jump?q=` ranks
  that copy with the finder's `filter` (`Rank`) on the server's
  goroutine, 500 rows at most.
- **Jump asks Slack as the finder does.** Once typing pauses for the
  finder's debounce (the jump part carries it), the page asks again with
  a `POST <token>/jump?q=`, which passes the four write checks, and slk
  calls `SearchRemote` for the query. A GET only ranks slk's copy and
  calls nobody. The newest answer stays for
  later queries, as `SetBrowseable` keeps it, and an older answer that
  comes late changes nothing. Rows found this way are kept for Enter
  and never join slk's finder.
- **Enter is the finder's Enter** (`pageJump`). Threads shows slk's
  Threads view. A conversation the user is in goes through
  `openChannel`'s switch in the same step. A channel the user is not in
  goes through `openChannel`'s join and stays Pending until Slack
  answers, and a failure says Slack's reason.
  `TestPageJumpMatchesTheTerminalFinder` types the same letters into
  both finders and compares the lists, and
  `TestPageJumpMatchesTheFindersEnter` compares what Enter changes in
  slk.
- **Search opens with `Ctrl+F`** in the conversation's column, where
  Threads, Activity and Drafts show, by the same mechanism
  (`slk.cover`, below): it never moves what slk shows, and Esc goes back
  to it. Under 1280px it takes the column back from an open thread, as
  a view does. While it shows and the keyboard is in its column, the
  key line is search's even with the cursor out of the field, and those
  keys work there; `?` and the Jump key work over it.
- **Each Enter runs one search.** `POST <token>/search` takes the query
  as typed and runs `SearchWorkspace` on the server's goroutine, so
  every modifier Slack's search takes (`from:`, `in:`, `before:`) works
  as in the terminal. Nothing searches while the user types, and no
  second search starts while one is running, as in slk. An Enter on
  another query meanwhile is not lost: the page says it is next and
  runs it once the first is answered. Results never stand under a query
  they are not for: with the field changed since, the count names their
  query. The answer goes only to the page that asked.
- **Results show as messages.** Each sits under a line that says where
  and when it was, with the words the terminal's search lights up
  marked (`workspaceHighlightTerms`, `HighlightSearchTerms`).
- **Enter or a click on a result is the search's Enter**
  (`pageOpenSearchResult`). In the conversation slk shows, the message
  is selected through `completePendingLinkNav`. In another conversation
  slk knows, the message waits in `pendingLinkNav` while slk switches
  there. A channel the user is not in is refused, where the terminal
  shows a toast.
- **Both are refused while the terminal is busy** (`pageTerminalBusy`).
  The refusal uses the same words as opening a conversation from the
  list.
- **Cost.** One Jump open copies the finder and the list's looks once
  on the update loop: 0.24 ms at 300 conversations
  (`BenchmarkPageJumpOpen`). Each search after that runs off the loop
  (0.11 ms, `BenchmarkPageJumpSearch`). Until Jump first opens, neither
  part does anything but compare a counter or a team.

Rejected for Jump and search:

- **Ranking in the page's script.** The finder's tiers, last-visited
  order and rules for deactivated DMs would drift in a copy.
- **Opening slk's own finder or search.** Both move slk's mode and take
  over the terminal.
- **Search, or Jump's ask of Slack, as a GET.** Each spends a Slack
  request under the user's account. Any page in the browser can make a
  GET, so both are POSTs under the write checks. The origin checks alone
  on a GET would not do: a same-origin GET carries no `Origin`, and
  Chrome sends `Sec-Fetch-Site` only to a trustworthy origin, which
  `http://<backend>.orb.local`, the page's address in docker before it
  moved to `localhost`, was not.
- **Results through a part.** Every page would get them, and the store
  would hold them.

Moving between conversations and workspaces (`threadpage_moves_fork.go`,
`threadpage_channelmention_fork.go`, `threadpage_workspaces_fork.go`,
`internal/gui/moves.go`, `channelmention.go`, `workspaces.go`,
`moves.js`, `channelmention.js`, `workspaces.js`, `moves.css`,
`workspaces.css`):

- **slk's keys, through slk's code.** `a` and `A` (`walk-unread`), `Z`
  (`walk-mentions`), Ctrl+H and Ctrl+L (`walk-history`) and Ctrl+A
  (`toggle-activity`) are actions that run the code of the terminal's
  key: `NextUnread`/`NextMention` and `openSidebarChannel`, `walkNavCmd`,
  and ctrl+a's own steps. slk works out where to go, marks read by its
  own rules, and the page follows slk there. Each names only the
  workspace, which must be slk's active one; a step other than 1 or -1
  is refused. When slk has nowhere to go the page says what the key
  would leave unsaid ("No other unread channels.") under the header of
  the keyboard's column.
- **slk's focus stays.** Every move runs with `KeepFocus` on the
  channel it opens (`keepingFocusAll`) and `pageMove` puts the focused
  panel back afterwards, unless that was a thread the move closed; a
  link landing keeps focus through `threadPage.linkNav`, as Jump's
  does.
- **The busy rule.** Every move is refused while
  `pageTerminalBusy(true)`: text typed in slk's box, an edit, an upload,
  or a prompt or picker open. Each would leave the terminal on another
  conversation with that text or prompt behind it.
- **A pasted Slack link** goes through Jump: P opens it asking for a
  link, and while its field holds a link to a Slack message its rows
  give way to one row that opens it (`open-slack-link`), and Jump asks
  slk and Slack nothing: its search returns at once while the panel
  holds a link (one line in `jump.js`), so neither its wait before
  asking Slack nor a list slk sends meanwhile sends the link. slk checks the link with `slackurl.Parse` and opens it
  with `openFinderPermalink`, the code of slk's Open Slack link dialog,
  so a link to another workspace switches there first, as in slk.
- **A `#channel` mention is a button** (`channelMention` in
  `mrkdwn.go`; rich text channel elements render through the same
  token), so Tab reaches it and Enter or a click opens it
  (`open-mentioned-channel`). The action names the message the mention
  is in (its Target, the conversation under `channel`) and the
  mentioned channel under its own key, `mentioned`: no action field
  shares a key with the Target or another field
  (`TestActionKeysAreDistinct`), since the page sends them as one JSON
  object and a shared key would carry one value for both. slk renders that message again (`gui.MentionedChannel`) to
  check the mention is there, so a page cannot open a channel no
  message names. slk then runs `openChannelLink`, the terminal's click
  on a `slack://channel` link. A channel slk's finder lists as joined
  opens at once. Any other would be joined, so the page asks first,
  here more careful than the terminal's click, which joins without
  asking: a join shows to everyone in the channel, a stray click is
  likelier on a page, and the Slack app previews such a channel rather
  than join it. The action carries `join`, and slk refuses one without
  it with `gui.MentionJoinAsk`, so a page that never asked (an old one)
  joins nothing. The page asks on that refusal, matched word for word
  (`TestMentionJoinAskIsWhatThePageWaitsFor` holds the two together): a
  notice under the message, "You are not in #name. Join it and open
  it?", with Cancel focused; Enter answers with the focused button, Esc
  or any other key cancels, and only Join sends the action again with
  `join`. The question names the channel by slk's own name, which the
  button carries as `data-name`, never by the mention's label: the
  label is the author's text, and `<#C7|announcements>` can point at
  any channel. With no name of slk's the question says slk does not
  know it. The join carries the name the user said yes to, and slk
  refuses it ("That mention calls the channel #a, but slk knows it as
  #b. Nothing was joined.") unless that is still its own name for the
  channel, taken in `openChannelLink`'s order: the finder's, the
  workspace's, the resolved name. A join asked with no name, for a
  channel slk has learned the name of since it drew the mention, is
  refused with "slk now knows this channel as #b. Ask again."
  (`gui.MentionNowKnown`); the page reads the name back from it, so its
  next question names the channel. A label of `unknown` counts as no
  name, as in `openChannelLink`. A channel slk knows only by name, or
  by `Lookup` outside the finder, is asked about too, though the user
  may be in it. A mention
  outside the two columns (a search result, a view's row) draws the
  same but does nothing. `MentionedChannel` recovers from a panic in
  rendering, as `Store.render` does: a message it cannot render names
  no channel.
- **The workspace switcher** draws only with more than one workspace:
  the `workspaces` part lists slk's rail in its order, and with one
  workspace it is empty and nothing on the page changes. The
  workspace's name at the top of the list stays the header's one
  thing; it becomes a button with a chevron, and a dot beside it when
  another workspace has unread messages. Its menu lists each
  workspace with its initials, a check on the current one, a dot for
  unread and its number. 1 to 9 switch from anywhere, as slk's number
  keys do, but never while a field has the cursor or a layer is open;
  the menu takes ↑ ↓ (j k), Enter, the digits and Esc, and any other
  key closes it.
  `switch-workspace` runs `switchWorkspace` and reduces its
  `WorkspaceSwitchedMsg` through `pageMove`, which keeps slk's focus;
  the outcome waits for it,
  and a switch that leaves slk where it was fails with slk's toast.
  Every part then follows slk to the other workspace, so no box text,
  selection or cover carries across (each is keyed to its
  workspace). The feeder keys on the rail's `Version()` and the
  active team, so a cursor move costs a comparison.

Rejected for moving:

- **A dialog of the page's own for P.** It would be a second Jump;
  Jump already takes a typed name, and a pasted link is a row in it.
- **Joining from a mention without asking**, as slk's terminal click
  does: see the mention above.
- **Marking membership in the message's markup**, so the page could
  ask without a round trip. Membership is not the renderer's input, and
  every cached message would go stale on a join or leave.
- **A key to open the workspace menu.** slk has none (`:ws` is a
  command); 1 to 9 switch directly, and the menu is for the mouse.
- **The switcher as a rail beside the list.** It would take width from
  the list on every page for a choice made rarely; with one workspace,
  the common case, it would be empty.

People (`threadpage_people_fork.go`, `internal/gui/people.go`,
`userprofile/page_fork.go`, `newmessagepicker/pagerank_fork.go`,
`people.js`, `people.css`):

- **A person's card is slk's K card.** An `@person` mention is a
  button (`personMention`, for mrkdwn and rich text alike). A click on
  it, Enter on it, a click on an author's name, or `K` on the selected
  message sends `profile` naming the message and, for a mention, the
  person; slk checks the person is the message's author (with K's rule
  for a huddle's starter) or a mention the page draws in it
  (`gui.MentionedPerson` renders the message again), so a page cannot
  ask for anyone else. slk fills the card from its own `userprofile`
  model (`Model.Page`), cached profile first, Slack's answer after,
  with the sidebar's presence and the huddle slk knows: the rows of
  the terminal's K dialog, in words. The `profile` part holds one card,
  keyed to the action's id, so only the page that asked opens it; a
  workspace switch empties it and the card closes.
- **Its buttons.** Message (`m`) opens the direct message as below.
  Open in Slack (`o`) is a link to `slackurl.ProfileURL` in a new tab:
  slk's browser opener runs inside docker, where no browser is.
  Copy email (`e`) and Copy huddle link (`c`) are `copy-profile`, which
  copies through slk's clipboard path and toasts as the K dialog's e
  and c do; slk copies only from the card it holds. The email reaches
  the page on the card and nowhere else: no log line, no outcome text.
- **New message is slk's Ctrl+N picker.** Ctrl+N, or the pencil at the
  right of the list's header, opens the page's picker. `people-list`
  has slk seed its picker's list as Ctrl+N does (unless the terminal's
  picker is open) and copy it; `GET <token>/people?q=` ranks that copy
  with the picker's own filter (`newmessagepicker.Rank`), 200 rows at
  most. Enter opens the direct message with the keyboard's row, as in
  slk. Tab or a click picks a row for a group, with a tick and a chip;
  with two or more picked Enter only moves to the Open button, whose
  words name everyone by slk's own names, and only that button opens a
  group. Eight people at most, as slk's picker.
- **Opening runs `openConversation`** (`open-direct-message`), with
  slk's checks first: the names the page showed must still be slk's
  names for those people, nobody twice, not the user in a group, eight
  at most, and the busy rule. Its answer is reduced by
  `pageConversationOpened`, the page's form of the picker's
  `NewMessageOpenedMsg` arm: the same hydrate and switch, with
  `KeepFocus`, and no insert mode. A conversation that lands while the
  terminal is busy is opened but not switched to, and the page says so;
  a `/msg`'s text then goes back to the box it was typed in
  (`abandonMsgPrefill`). A later open makes an earlier answer stale, as in the picker.

Rejected for people:

- **Reducing through `reduceNewMessagePicker`.** Its arm enters insert
  mode, which clears the terminal's selections; no undo afterwards
  puts them back. The page's arm repeats its steps without that, and
  `TestPageOpenDirectMessageMatchesTheTerminal` holds the two to one
  result.
- **The mention card (`profilecard`) as the page's card.** It has no
  email, phone or huddle; K's model has every row.
- **Opening a group from Enter alone.** A group message is new to
  everyone in it, so the page names them first.
- **A letter key for New message.** Ctrl+N is slk's; where a browser
  keeps it, the pencil opens the picker.

Threads, Activity and Drafts on the page (`threadpage_views_fork.go`,
`threadpage_threadsview_fork.go`, `threadpage_activityview_fork.go`,
`threadpage_draftsview_fork.go`, the views' `page_fork.go` files,
`internal/gui/views.go`, `threadsview.go`, `activityview.go`,
`draftsview.go`, `views.js`, `views-*.js`, `views.css`):

- **One state: the page shows the view slk shows.** While slk's
  messages pane shows Threads, Activity or Drafts, the view's part
  (`view-threads`, `view-activity`, `view-drafts`) takes the
  conversation's place in the channel column, with its header and no
  box; every other view part is empty. `pageViews` is the table: a
  later view (an app's Home) is a row there, a feeder in
  `threadPageParts` and a part in `internal/gui`, and `views.js` takes
  its script from `slk.viewDefs`. slk's own search in the terminal
  covers any view (`shownPageView`), and the page then says so in the
  column, as for an app's Home.
- **One place, one way back.** The column shows one thing: the
  conversation, slk's view, or the page's own search, which
  `slk.cover({head, body, closed})` puts over whatever slk shows. The
  page's search goes on Esc (`slk.cover(null)`), and when slk moves
  (another conversation, view or thread), so the column always comes
  back to what slk shows, scrolled where it was and with its selected
  row. slk's views have no Esc in slk, so on the page
  too they are left by opening something else. A thread opened from a
  view under 1280px names the view in its back link ("‹ Threads"), and
  `q` goes back to it.
- **The list marks what the column shows**: the conversation's row, the
  view's row, or no row while the page's search covers the column.
- **The list's top rows are the sidebar's**: Threads with the count of
  threads with new replies, bright; Drafts with how many drafts, grey;
  Activity with the unread items addressed to the reader in the amber
  pill. The row of the view slk shows is filled. A click or Enter on one
  sends `open-view`, which runs Enter on the sidebar row
  (`pageOpenView`): the sidebar's cursor goes to the row and the view's
  own `…ViewActivatedMsg` goes into its reducer, keeping slk's focus.
  Threads' activation opens its selected thread, as in the terminal.
  Refused while slk is busy in the terminal (`pageTerminalBusy`), and
  Drafts with draft sync off, as the sidebar refuses it.
- **Each view's feeder keys on little and returns early.** A view's
  `Version()` moves on every cursor move in slk's view too, so when only
  it moved the feeder compares the rows it last fed with the view's
  (`slices.Equal` on the summaries, `PageRows`, the drafts' rows and
  ids) and returns: a cursor move renders nothing. Threads shows a
  window of `threadsWindow` (50) rows, widened by 50 as the reader nears
  its end, and once it holds every loaded row, slk asks Slack for its
  next page by the call its own view makes (`threads-more`,
  `RequestNextPage`, `ListFetch`). The page asks once per row count:
  again only after slk gave more rows, or refused or failed the ask.
  Activity holds at most 50 items and
  Drafts a few, so they show all of theirs.
- **Rows say what slk's rows say.** Threads: where, when it started,
  who started it and its first message, and the replies line as the
  channel draws it ("new replies" in amber beside a dot). Activity: the
  card's author and its "what, where" (`PageRows`, held to the card's
  own words by `TestPageRowsHeadItemsAsTheCardsDo`), when, "unread" in
  amber, the message. Drafts: the destination, age and marker slk's row
  shows, over the text. `TestPageViews_RowsAreSlksRows` holds the rows,
  their order and their unread marks to the views'.
- **Enter or a click on a row is the view's Enter**, for the row the
  page names, with the view's cursor moved to it: `threads-open` runs
  `openSelectedThreadCmd` past its dedup (`handleEnter`),
  `activity-open` the same `ActivitySelectedMsg`, `drafts-open`
  `jumpToDraft`. slk's focus stays where it was. Each is refused while
  slk is busy in the terminal. The `*MatchesThe…Enter` tests run both
  ways through `App.Update` and compare what slk shows. A click on a
  mention in a row's text is a click on the row, in the Inbox too: slk
  draws a person's mention as a button, which opens the person's card
  only in a message (`people.js`), and the row's click left out every
  button, so a click on "@Rowan Ashby" at the start of an Activity row
  did nothing (`commit-keeps.mjs`, the Activity row pressed with no
  commit, once the fixture drew the mention as slk does).
- **The views' other keys** are actions where slk has them: in
  Activity `U` (`activity-read`, toward the state the page asks for,
  Pending until Slack answers, put back on its refusal) and `u`
  (`activity-unread-only`), which the view's header also shows as a
  button, "Unread only", drawn in Go from the view's state: pressed
  and led by a check while it is on, so the view says it is filtered
  when the key line does not show. A click on a header button that
  names a key of the view (`data-key`) does what the key does
  (`views.js`); in Drafts `d` asks under the draft on the
  page, then `drafts-delete` runs the step after slk's prompt
  (`reduceDraftDeleteConfirmed`), Pending until Slack answers. slk's
  prompt never opens. A delete empties slk's box for the draft, so it is
  refused while slk is busy in the terminal, as an open is. It names
  what the row showed (`shown`, a hash of the row's conversation, kind
  and text, not its age) and slk refuses it when the draft no longer
  shows so: edited on another device after the page asked, the question
  was about other words. The Threads
  view has no other keys in slk.
- **Cost**: a `j` / `k` in the Activity view with a full feed costs
  0.5 µs with no page and 8 to 11 µs with one reading (`PageRows`
  rebuilt and compared, all of it); in the Threads view a move also
  opens the thread under the cursor, in slk (40 to 60 µs) and on the
  page (about 100 µs, the thread part).

Rejected for the views:

- **Keying on `Version()` alone.** Every cursor move in a view would
  render it.
- **A content version on each view**: each marks itself dirty from
  every setter, cursor moves among them; splitting them takes a hook in
  each upstream setter.
- **The search results in the same part.** Search has its own worker
  and answers only the page that asked; it only covers the column.
- **Search over the columns, as a layer of its own** (how the search
  branch first drew it): from 1280px Threads opens a thread beside it,
  and the layer covered that thread, and its Esc and the views' way back
  differed. One place (`slk.cover`) gives every view one way back.

The Inbox, and the agent's state on a thread (`threadpage_inbox_fork.go`,
`threadpage_agents_fork.go`, `internal/cache/inbox_fork.go`,
`internal/gui/inbox.go` and `agents.go`, `inbox.js`, `agents.js`,
`inbox.css`, `agents.css`):

- **A view of the page's own.** slk has no Inbox, so the page has its
  own, as it has search: the list's first row opens it over the
  conversation's column (`slk.cover`, reached from the list through
  `slk.ownViews`), and Esc, or slk moving elsewhere, goes back. The row's
  amber pill counts the rows that wait. The Inbox shows the workspace slk
  shows, in four groups, each conversation or thread in one group only:
  Waiting for you, Agents working, New in Slack, Earlier today. A row
  says where, why (a word beside its own shape: amber for what waits,
  blue for an agent at work, the ink's colours for the rest), when, and
  who wrote what.
- **Where each reason comes from.**
  - *Mentioned you*: the cache's `counted_mentions` (the mentions slk
    counted as they arrived, joined with the message for its author and
    text), and the Activity feed's mentions (`at_user`, `at_user_group`,
    `at_channel`, `at_everyone`) for mentions in threads, which
    `counted_mentions` leaves out unless broadcast; only those from the
    last 24 hours, as the cache's asks, since the reader's answers are
    read back only that far.
  - *Direct message*: `counted_mentions` too, which holds every message
    from others in a DM or group DM. A DM with an app is not an ask.
  - *Waits for you*: the tracked agent thread is blocked
    (`agentSidebar`, `effectiveState`).
  - *Done*: the tracked thread is idle with replies the reader
    has not read. The Inbox keeps it from then on, in memory, so reading
    does not close it.
  - *Working*: the tracked thread while it works, and every thread an
    assistant says it composes in (`AssistantStatusMsg`), until it says
    it stopped or says nothing for 10 minutes.
  - *New in Slack*: every other conversation the list shows unread,
    with its newest cached message.
  - *Earlier today*: where the reader wrote, or marked a row done, since
    local midnight, with nothing waiting or working there now.
  - What an author hidden in slk (`:suppress`) wrote is left out, as the
    terminal's panes leave it out: their ask does not wait or count, and
    no row shows their words (`TestInbox_LeavesOutHiddenAuthors`).
- **The leaving rule.** A row stays while one of its reasons is open. A
  reason closes when the reader answers it: a message of theirs after the
  ask where it was asked (the conversation, the thread, or the thread a
  conversation's ask starts), or their reaction on the asking message.
  Reading closes nothing. `e` marks a row done (`inbox-done`): the
  cache's `inbox_done` keeps the newest ask the row held, so a newer ask
  brings the row back; marks go after 7 days. A row shows its strongest
  open reason (agent waits, mention, direct message, agent finished), and
  Waiting is sorted by it, then newest first.
- **Keys.** `j`/`k`, `g g`, `G` move; Enter or a click opens the row
  (`inbox-open`) by the path a search result's Enter takes, at its
  message in its conversation or thread, or by the list's Enter for a
  conversation slk knows no message of; it is refused while slk is busy
  in the terminal, and the Inbox goes once slk has opened the row,
  unless the reader went on since.
  Opening is opening in slk: slk's usual read marks follow, as after
  Enter in the list or on a search result, so the conversation reads as
  read in Slack once slk's rule marks it (a row that waits stays: the
  Inbox does not close a row for being read). `e`
  marks the selected row done (not refused while busy: it moves nothing
  in the terminal). A key that names a row no longer fed, or another
  conversation or thread than the row's, is refused. All keys has an
  Inbox group. `a` and `A` are the terminal's here too, the next and
  previous unread conversation; the Inbox's keys stand aside while any
  layer is open, as the pins' and search's do.
- **Done marks only what the reader sees.** `e` acts at once, with no
  question, so it holds the rule a question holds (`slk.ask`): the page
  sends it, from the key or its key line hint, only for the selected
  row with at least half of it on screen and no layer open; and it names
  the newest ask the row showed (`data-ask`), so slk refuses a done on a
  row that holds a newer ask by then ("That row changed since the page
  showed it"), and an ask the page had not drawn is never marked.
- **The page's rules, as a view's.** The Inbox goes through the choke
  points every script does (page.js "The reader's act"): its keyboard
  row is a `slk.rows` list named `view inbox`, so the checks that walk
  the views walk it (held keys in `layers-held.mjs`, modifiers in
  `layers-mods.mjs`, redraws in `rows.mjs`); its key line hints act on the row as the click lands, and
  only while it is the selected row, on screen, with the keyboard in the
  Inbox (`hints.mjs`); and slk's answer to its Enter is a late arrival
  (`slk.late('inbox open')`, walked by `late.mjs`): the Inbox closes on
  it, and the thread slk opens takes the keyboard (columns.js's thread
  answers `inbox-open`), only while the reader did nothing since. A
  thread or a new row arriving while the reader types beside the Inbox
  is in `hold.mjs`. The agents strip's Reply puts the cursor in the box
  through `slk.cursor`.
- **The Activity feed is read only when asked.** The page sends
  `inbox-fetch` (quiet) when the Inbox opens and when the workspace's
  activity count moves while it shows, and slk reads the feed by the
  calls its Activity view makes (`activity.Fetch`, then the messages).
  Nothing on the update loop calls Slack. The read feeds the Inbox only:
  slk's Activity view keeps its list and the keyboard's place, so a read
  by the page never moves what the next key in the terminal acts on
  (`TestPageActionsPostedBareLeaveTheTerminalAlone` posts every action
  of the table bare and checks the terminal shows what it showed, but
  for the actions listed as moving it). One read is out at a time; a
  post while it is out reads once more when it lands.
- **Four ranks in the t3 look.** Waiting for you is a card with the
  amber edge, its name amber beside an amber count and its text in the
  full ink; Agents working is a plain group under a name in the full
  ink; New in Slack's name is lighter and its text muted; Earlier today
  is quiet, its rows one line each in the muted ink. With nothing
  waiting the card stays, says "Nothing waits for you." and drops the
  amber. A row's first line is where it is and its note (the agent's
  task, "2 new", how long an agent has worked), with why and when at
  the right, as T3 sets a thread's state. In the slk look the Inbox is
  drawn as slk's views are, each group under a rule.
- **The agent's state on a thread.** The `agents` part names each thread
  slk knows an agent in, with its state. The page puts a pill (the
  state's word and shape, and the task's title) on the replies line
  under the thread's first message in the channel, and a strip over the
  open thread: the state, the agent, the title, and Reply, which puts the
  keyboard in the thread's box. There is no Approve or Deny: slk cannot
  answer an agent's prompt.
- **Cost.** The Inbox's feeder keys on counters: messages that arrived
  or went in the active workspace and the reader's own reactions
  (`msgGen`), the read state (`readStateGen`), done marks, and the day.
  Only when one of them moves does it read the cache (four queries) and
  the read state. A move of the Activity view's version, which a cursor
  move there makes too, has it compare the feed's mentions and return
  when they are the same. The agent's state, the composing threads and
  the minute ("working 3 min", the window's edge) are in memory. Every
  page feeder reads the clock once per update (`threadPage.now` and
  `day`, set in `followThreadPage`): a clock read costs about what a
  feeder's early return does, and the two new feeders' reads would have
  slowed a cursor move with a page open by 0.12 µs. A cursor move costs
  what it did before the Inbox (0.69 µs in a thread, 0.76 µs in a
  channel, with a page open: `BenchmarkThreadPageCursorMove`,
  `BenchmarkChannelPageCursorMove`). After a message, the four queries
  take 1.2 ms on a busy cache (200 channels, 60,000 messages:
  `BenchmarkInboxQueries`), on the update loop, and the Inbox's rebuild
  and render 0.16 ms (`BenchmarkInboxBuild`).

Gaps, and what stands in for each:

- **Before the cache, slk knows no asks.** `counted_mentions` keeps 24
  hours and starts when slk does. A mention or direct message from
  before shows from the read state alone (a mention badge): the row is
  the conversation, with its newest message for a DM and none for a
  channel, and it closes when the reader reads the conversation, the one
  row reading closes, since slk has no message to see an answer to.
- **Answers slk did not see**: a reply or reaction made while slk was
  not running, and not in the cache since. The row stays until the
  cache has it, or until the reader marks it done.
- **A mention in a thread older than 24 hours is not in the Inbox**,
  even while Slack still calls it unread: an answer from before the
  window would not close it.
- **Mentions in threads wait for the feed.** Until the Inbox first opens,
  slk has not read the Activity feed, so a mention in a thread is not in
  the list's count.
- **Done lives in memory**: it is lost when slk restarts, and
  it is noted only while a page reads.
- **Only the tracked thread has every state.** Another agent shows only
  while it says it composes (Working), and only if slk was running when
  it said so. Tracking an agent's thread needs herdr.
- **A thread's row says "Thread"**, not who started it: the cache's ask
  names only the thread's ts.
- **A rename or a mute in the list** reaches the Inbox at its next
  rebuild.
- **The 10 minutes after which a quiet assistant leaves Working is a
  guess.**
- **The threads where an agent works drop stale entries only while a
  page is open**: the 10-minute expiry runs in the Inbox's feeder, so
  with no page an entry stays in memory until the next page reads.
- **Marking a row done writes the cache on slk's update loop**, so if
  another slk holds the cache's write lock, `e` can hold slk's screen
  for up to the cache's 5-second busy timeout.
- **The t3 Inbox is not the concept mock's.** The mock's rows carry the
  agent's task and what it is doing in a chip under the message; here
  the task is the row's note on its first line and what the agent says
  is its text. The mock's strip has Approve and Deny, the agent's branch
  and its diff, and Show beside; slk has none of them, so the strip has
  the state, the agent, the task, what it says, and Reply. The mock's
  list ends in the agents that need the reader; the page's list does
  not, and Working is a still dot where the mock spins.

Rejected for the Inbox:

- **An Inbox in slk's terminal, fed to the page as one of slk's views**:
  slk has no such view, and the page's own changes nothing in the
  terminal.
- **Closing a row when it is read**: reading is not answering, and a row
  that waits would go the moment the reader glanced at it.
- **Reading the cache on every update**: a cursor move would run four
  queries. The counters move only with what the queries answer for.
- **Fetching the feed from the feeder**: a feeder cannot return a
  command, and fetching on every badge change while nobody looks would
  spend Slack calls for nothing.
- **Done marks in memory**: they would be lost on a restart, and the
  rows would come back.
- **`a` as "next row that waits"** (the Inbox's first key): everywhere
  else `a` is the next unread conversation, on the page and in the
  terminal, and every row that waits is in Waiting, the first group, so
  `g g` and `j` reach them.
- **A question before done**: a row marked done comes back with its
  next ask, and Slack marks Activity items done without asking; the
  check at the key holds what a question would.
- **The t3 look's Inbox rules inside `inbox.css` and `agents.css`**,
  each behind the look's attribute: the slk look's files would carry
  both looks. `look-t3-inbox.css` keeps them apart, as `look-t3.css`
  does for the rest of the page.

Files on the page (`internal/gui/files.go`, `filesrender.go`,
`threadpage_files_fork.go`, `internal/filedl/open_fork.go`, `files.js`,
`viewer.js`):

- **A file goes into slk's own message box.** Attach (a file picker), a
  paste that carries files and a file dropped on a column each send the
  file to slk, which adds it to the box for that thread or conversation
  as a pasted file goes in (`AddAttachment`). The terminal's box shows
  it, the box part names slk's files back to the page, and a send from
  either box uploads them. Each way is offered only where the browser
  has it: Attach where a file input works, drop where drag events
  carry files; a paste attaches only when it carries files. A pasted
  image is named as slk names one (`slk-paste-<time>.png`). The page
  checks size first (10 MB, slk's `maxAttachmentSize`; empty files are
  refused, as `smartPaste` refuses them) and slk checks again.
- **The bytes travel on their own request**: `POST <token>/upload`, the
  file as an `application/octet-stream` body and the action's id,
  target and file name in the query. The four write checks hold as for
  an action: POST only; the body type, which no other page can send
  without a CORS preflight that the server never answers (a form,
  `multipart/form-data` and `text/plain` are refused); the page's own
  Origin, or `Sec-Fetch-Site: same-origin`; and the Host. The request
  builds only an `attach` action, and `actionArgs` has no row for one,
  so no JSON action can carry bytes. slk reads two uploads at once at
  most (one more is told slk is busy, and its chip keeps the file and
  offers Retry) and gives each body two minutes
  to arrive, on the upload alone: a server-wide read timeout would end
  the event stream. The name is cut to its last path
  element, control characters become `_`, and it is escaped wherever it
  shows. slk then checks the target, whether the box is free (not
  uploading, not editing in that panel, not in an external editor),
  whether the conversation takes messages, and the 10-file cap.
- **The page takes a file out** (`detach`) only when it is still in the
  place the page showed it, and not while the terminal has one of the
  box's pasted images selected: the terminal's selection is a place in
  its row of thumbnails, so a file taken out before it would move the
  selection to another image or off the row, and the terminal's next ⌫
  would remove another image, or its Enter, meant to view the image,
  would send the message. The page says to press Esc there first.
- **Send names the files it sends.** The box part lists slk's files;
  Send reads "Send with 2 files" or "Send 2 files" before Enter, and a
  send carries the names and sizes the page showed. slk sends only when
  they are the files its box holds, in order (`pageFilesDiffer`), so a
  file the terminal added or removed meanwhile is never uploaded by
  surprise. Then it runs the Enter key's checks in the key's order
  (busy, editing, blocked, slash command, files) and uploads through
  `submitWithAttachments`, the key's own path, with the text as the
  caption (`TestPageSendFiles_MatchesTheEnterKey`). The send stays
  Pending until `UploadResultMsg`: the box keeps text and chips, muted,
  with "Sending to Slack: 1 of 2 files done" from `UploadProgressMsg`;
  on success slk empties its box, and on failure the files and text
  stay, with Slack's reason (web addresses removed: an upload address
  lets anyone send to it). While slk uploads, every page action that
  would change the box or move slk is refused, as the terminal's keys
  are.
- **Files go to the thread only.** slk's upload has no broadcast flag:
  with files in the box the "Also send to" tick greys and says "(not
  with files)", the key line drops Alt+↵, and Alt+Enter sends them to
  the thread, as the terminal's Alt+Enter does.
- **Downloads go through slk.** A message's file links to
  `file/<id>` under the token; the id is one the rendered part holds,
  so the path serves nothing else. slk fetches the file with
  `filedl.Downloader.Open`, the `d` key's credentials in the same order,
  with Slack's HTML sign-in page counted as a failure, and the bytes go
  out as `application/octet-stream` with `Content-Disposition:
  attachment`, never as a page of the origin. A request another site
  starts is refused where the browser sends `Sec-Fetch-Site`. `d` on the
  selected message downloads its file, or with several puts the keyboard
  on them (Tab, Enter, Esc), as slk's picker lets you pick one. An
  inline image counts as a file: its caption is its download link, so
  `d` and the More menu's Download reach it, as slk's `d` does.
- **The viewer.** `v`, or a click on an image, shows it at full size
  over the page: the image slk's preview would pick
  (`PickPreviewSource` for a 2880x1800 screen, under the preview's own
  cache key), falling back to the inline image when that does not
  load. `h`/`l` (or the arrows) step and wrap, `d` downloads, Esc or `q`
  closes; every other key waits, as the terminal's preview takes every
  key. Opened from a selected message (the cursor on the body), its
  close lets go of the cursor on its Close button inside his act:
  before, the browser moved it off the hidden button only at its next
  frame, after his act was judged, and his next key after a click on
  the key line's Esc hint held, saying "slk moved on its own."
- **Images slk holds back** under `image_loading` show as a line with
  the image's name, its host and Load, never as an address the page
  fetches. `I` on the message, or Load, asks under the message in the
  words of slk's `I` prompt (with the warning for a host Slack does not
  run); Load or `y` loads these images and `a` trusts their hosts for
  the session. The answer is a `load-images` action naming the images
  the question showed (each by `gui.ImageKey` of its URL, so no Slack
  URL reaches the page) and their hosts, as slk's prompt binds them when
  it opens (`loadImagesChoice`). slk refuses it when what it holds back
  on the message no longer matches (another host, a named image no
  longer held), and otherwise runs the prompt's reducer
  (`reduceLoadImages`) on the named images, each with every held size,
  or their hosts, so the panes and the page draw them; the terminal's
  prompt never opens. The question ends as soon as the held images
  under it change. With images off the line
  says so and offers no Load.
- **The `/` list.** `/` typed into an empty box lists slash commands, the
  workspace's and slk's own, ranked by slk's `commandpicker` from the
  same source as the box's picker; Tab or Enter puts in `/name `, and a
  space closes the list (`TestPageComplete_CommandsMatchSlksOwnList`).
- **Cost.** Nothing renders until a page reads. The box parts' feed key
  gains the upload's count; the box's version already moves with its
  attachments. A cursor move with the page open costs
  what it did before: `BenchmarkThreadPageCursorMove` 706-710 ns
  (before 707-711), `BenchmarkChannelPageCursorMove` 768-828 ns (before
  777-782), 64 B and 3 allocations each.

The draft preview (`threadpage_draftpreview_fork.go`, `internal/gui/draftpreview.go`, `draftpreview.js`):

- **Ctrl+R in a box, or its Preview button (an eye), shows above the
  box what its text will look like once sent**, as slk's Ctrl+R does,
  and hides it again; while it shows it follows the text. All keys
  lists it under Write. The box keeps Ctrl+R from the browser, whose
  own Ctrl+R reloads the page; outside a box Ctrl+R is still Reload
  connections.
- **slk draws it.** The page sends the box's text (`draft-preview`, an
  action with no outcome); slk converts it as a send does (the box's
  mentions, `mrkdwn.Convert`, `convertForPlaceholder`) and draws it with
  the renderer that draws every message, into the `draft-preview`
  part. A test holds it to the message the page shows while that text
  is being sent. A slash command, a caption sent with files and an
  empty box get the terminal's note instead (`pageDraftPreviewNote`,
  held to `draftPreviewNote` by a test). Each ask carries a count, and
  the page shows only the answer to its newest.
- **Each box's own.** It never turns on the terminal's preview, which
  stays as Ctrl+R there left it.
- **Off the update loop, bounded.** The page asks on every typing
  pause with any text it likes. Before the parser's linear fix, `~_*`
  16 times took it 3 minutes; with it, 40,000 characters of the worst
  patterns still take 170 to 430 ms, too long for the loop at every
  pause. So the conversion runs in its own
  goroutine, one at a time; a text over 40,000 characters (the most
  Slack takes in a message) is not converted, and one that takes more
  than a second gets "No preview: slk took more than a second to lay
  this text out." while it runs on. Asks that come meanwhile wait, and
  only the newest converts once it ends ("No preview yet: slk is still
  laying out an earlier text."). `TestPageDraftPreviewNeverHoldsSlk`
  runs the review's texts through App.Update, shaped as
  `TestSendOfUnclosedMarkersReturnsAtOnce`: it returns in under 40 µs
  and each answers within the wait.

Rejected for the draft preview:

- **Drawing it in the page's script**: a second renderer, which would
  drift from what slk sends.
- **Previewing slk's box text instead of the page's**: the page writes
  its text a few times a second, so the preview would lag what shows.

Rejected for files:

- **Base64 inside the JSON action**: a third larger, held whole in the
  1 MiB action body (which would have to grow for every action), and
  no upload progress. A separate octet-stream request keeps its own cap
  and the browser's progress events.
- **`multipart/form-data`**: any page can send it without a preflight.
- **Files kept by the page and handed over on send**: slk's box would
  not show them, and the terminal's Enter could send the box without
  them; one box with one set of files keeps the two in step.
- **Broadcasting files** by posting a link after the upload: slk's
  terminal does not, and an upload cannot be taken back.

Reading on the page, and mark unread (`threadpage_look_fork.go`,
`threadpage_unread_fork.go`, `internal/gui/look.go` and `unread.go`,
`look.js`, `unread.js`):

- **Reading on the page counts as reading.** slk marks read what arrives
  in the conversation and the thread it shows while someone can see
  them: an arrival is staged (`recordChannelMark`, `recordThreadMark`)
  and sent after the 5 s debounce while the terminal has focus and the
  herdr tab is viewed, else when focus comes back. With the keyboard in
  the page's pane the terminal has no focus, so the page reports what
  someone is looking at (`look`): which of its columns shows its newest
  message, by the column's place (`C1/`, `C1/1.0`). slk takes a page's
  look where it takes the terminal's focus: `scheduleMarkFlush`, where it
  arms no tick of its own, arms the page's (`schedulePageMarkFlush`), and
  the page's tick sends through `flushPendingMarks` only the staged marks
  a looked-at page shows (`flushPageSeenMarks`); the others stay staged.
  The arrival's own check (`reduceNewMessage`) takes the look too, so a
  looked-at arrival draws no unread dot, as a focused one draws none.
  A thread opened from the page while the terminal has no focus is
  staged (`markFetchedThreadRead`) and sent the same way. The list's dot
  and count go with the mark's echo (`ChannelMarkedReadMsg`, then
  `notifyReadStateChanged`), and the "New" line stays where it was, as
  the terminal's divider does after a focused arrival.
- **What "looked at" means.** On the page: visible, and the reader's
  key, click, wheel or mouse within the last minute (`lookIdle`), with no
  blur since; after a blur only a focus, a click or a key counts again,
  since a mouse or wheel passing over the page on the way to another app
  is not a reader. A column counts while it is shown, its newest
  message's bottom on screen, and not under a shade (Jump, All keys),
  whatever is typed in the shade. The end of the scroll was the test
  until a message's bar, drawn half below or under the newest message,
  was found to make room to scroll past it: with the mouse on the newest
  message the column stopped counting. terminal-browser's focus and visibility events were not
  measured, so the page trusts none of them to start a look
  (`document.hasFocus()` is not read): input proves a reader, and a blur
  or a hidden page, if they come, end the look at once. In slk: the
  report is renewed within `pageLookLasts` (35 s; the page sends it on
  every change and every 15 s while it sees anything), a page still
  holds the event stream open (`Store.Reading`), the report names the
  active workspace, and slk's herdr tab is viewed (`PaneViewed`): the
  page's pane is split beside slk's, so a hidden tab hides it whatever
  the browser says. A look counts for the conversation only while slk
  shows it: not while slk shows Threads, Activity, Drafts, an app's
  Home or its search in its place (`TestPagePairs_ALookInAViewMarksNothing`).
  Typing in either box is input, so it counts. No report means nobody is looking, and with no page,
  or none looked at, slk does what it did before
  (`TestPageLook_NoLookWaitsForFocus`; the focus tests in
  `reducer_focus_test.go` are unchanged).
- **The page marks nothing itself.** No scroll, selection or timer of the
  page marks anything: a look only lets slk send marks its own rule
  staged, for messages that arrived in the conversation and thread slk
  shows while its layout draws them. A crafted report (anyone with the
  page's URL and its origin) can at worst do what the terminal's focus
  does: mark read the messages that arrive in the conversation and the
  thread slk shows, while slk's tab is viewed. It cannot reach another
  conversation, move a read cursor past the newest arrival, or mark
  anything slk did not stage (`TestPageLook_MarksNothingSlkDidNotStage`).
- **A report is not an action the page waits on.** It goes through the
  same POST and its four checks, but `reducePageAction` hands it to
  `pageLook` before the table: it keeps no outcome and no id, so a
  heartbeat never pushes an action's outcome out of the 16 kept. Each
  page names itself (one name per load), so two pages report apart and
  either one looked at counts; slk keeps 8 pages' reports at most. A
  report costs the update loop 0.43 µs (`BenchmarkPageLookReport`), and
  arrives on a change and every 15 s while someone looks; a page that
  goes away says so (`pagehide`).
- **Mark unread** (`U`, `mark-unread`) sends the `MarkUnreadMsg` that U
  on the same message sends (`markUnreadOfSelected`'s boundary: the
  message before it in its pane, the reply before it in the thread) into
  the same reducer, so Slack gets the same call and slk moves its unread
  line, sidebar and the page's "New" line as for the key
  (`TestPageMarkUnreadMatchesTheUKey`). The outcome stays Pending until
  `MessageMarkedUnreadMsg`; a failure shows Slack's reason under the
  message. A thread's first message has none in the thread, where slk
  cannot select it. It undoes nothing in the terminal, so it is not
  refused while the terminal is busy. It is in the key line, All
  keys and the More menu, not on the bar. slk has no "mark all read" key, so the page
  has none.

What is happening now, and slk's own commands, on the two headers
(`threadpage_live_fork.go`, `threadpage_status_fork.go`,
`threadpage_commands_fork.go`; `internal/gui` `live.go`, `status.go`,
`commands.go`; `live.js`, `header.js`):

- **Who is typing and what apps are doing** shows in one grey line just
  above each column's box, the words slk's terminal draws there
  (`renderTypingLine`, and `ThreadBotStatuses` joined with " · " in the
  thread). The line lies over the fade the messages already have, so
  it comes and goes without moving anything. The thread's line has only
  apps' statuses: slk records typing per conversation, not per thread
  (`events.go` drops Slack's `thread_ts`), and so does the terminal. Off
  when slk's typing is off. The feeder reads the tracker only when its
  maps for the conversation are non-empty.
- **A person's status** (huddle headphones, else their status emoji)
  follows their name in both columns and on a direct message's row in
  the list, its words as the mark's label (`peerstatus.PageWords`);
  slk's expiry tick drops it on the page as in the panes.
- **The headers' commands.** A star after the conversation's name (an
  outline, filled amber once starred, and labelled) and a ⋯ menu at
  each header's right; `H`, `S` and `Ctrl+R` work as in slk, and so
  does slk's `:` line (below). Each item is one action naming its
  thread or conversation, checked by `refusePageTarget` against the
  command's own targets, and runs slk's own code, which says the
  outcome in slk's toast words (`toastOf`):

  | Page | slk's code | Writes to |
  |---|---|---|
  | Mark / Unmark agent thread | `cmdAgent` | slk's marks (its database), herdr's row and tab |
  | Name the tab from this thread | `cmdRetitle` | herdr's tab name, through the tab-name model |
  | Save the thread as a file (`S`) | `saveThreadToFile` | a file in slk's export folder; the page downloads it from `saved/<id>` |
  | Copy the huddle link (`H`) | `cmdHuddle` | nothing: slk's copy (OSC 52) |
  | Reload connections (`Ctrl+R`) | `reloadConnections` | nothing: reconnects and refetches |
  | Star / Unstar | `setStarredChannel` | Slack (stars.add, stars.remove) |
  | Hide an author, Show again | `addSuppression`, `:suppressed`'s removal | slk's rules (config.toml) |

  The first two are offered only when slk runs in a herdr pane (the
  thread's entry carries `data-herdr`): in slk gui they could only
  refuse, so the menu leaves them out. Typed on the `:` line they still
  go to slk, which says why it does nothing there ("Agent threads need
  slk in a herdr pane.").

  `H` and `S` read slk's focus to find their target; the page sets the
  focus to the column it names for that one call and puts it back
  (`withFocus`). Hiding asks `:suppress`'s question under the message
  (only here, or everywhere in the workspace); the rule and its note are
  the ones that answer makes. None of these undoes anything typed in the
  terminal, so none is refused while it is busy. `saved/<id>` serves
  only the 8 newest files slk saved for the page, under random ids, so
  it names no path of the machine; a failed save says only the os
  error's cause ("permission denied"), never the file or folder it names. The commands part is keyed on what
  slk shows, the header's star, a counter every command moves and one
  every `:agent` moves (`marksGen`), so a terminal `:agent` redraws the
  menu; the agent mark (a database read) is read only when that key
  moves, and the hidden people only after a page asks for them. `:agent`
  is a toggle, so the page's run carries the mark its menu showed
  (`marked`), and slk refuses it when the mark is not that one (another
  slk sharing the marks database can move it unseen): "This thread's
  agent mark changed in slk. The menu shows it now."
  An open menu is not drawn again, so the star and `:agent` rows send
  the state their words promised, read from the entry the menu was
  drawn from (`items`, then `star` and `command` read `shown`): Unstar
  asks for the conversation unstarred, Unmark sends `marked: true`.
  When slk moved the star or the mark while the menu was open, slk
  refuses the stale `:agent` in the words above, and sets the star the
  row promised. Enter closes the menu before slk answers, so the
  refusal's "The menu shows it now" holds when he opens it again.
  Before, both rows read slk's entry at the press and could send the
  opposite of their words (`header.mjs`, each beside the same with
  nothing changed; `static.mjs` pins the rows). The header's star, the
  Activity view's `u` and a file chip's × also read slk's state at the
  press, and are safe: slk draws each again in the commit that changes
  it (`header.mjs`, `views.mjs`, `files.mjs`).
  A ⋯ menu is for the place it opened on: when slk shows another thread
  or conversation in its column, or a view over it, the menu closes,
  as More and the reaction picker close with their message. Before,
  slk sending the commands for the new place left the menu open, and
  its rows acted on the place that came in under it, after a banner
  that had named the change (`header-menu-place.mjs`, both menus by
  each change, by slk and by his press; `hold-gate-under.mjs`).

slk's `:` line (`threadpage_cmdline_fork.go`, `internal/gui/cmdline.go`, `cmdline.js`):

- **`:` opens a field at the start of the key line**, where slk's
  prompt is, in a column or in the list. Tab completes a command's name
  as slk's prompt does: the names that start with what is typed, sorted
  (`matchingCommands`), Tab again for the next, Shift+Tab for the one
  before; a line with a space completes nothing. Tab leaves out the
  names the page refuses every time (slk's windows: `compact`, `on`,
  `only`, `q`, `sp`, `vsp`), which typed by hand still get slk's
  reason. The names matched
  show in a box over the key line from the field, wrapping onto more
  rows, so every one shows whole at any width (in the key line itself
  they were cut, at 760 and at 1440 alike); a click on a listed name
  takes it, the cursor still in the field. Enter runs the line, Esc or Backspace on an empty
  line cancels, and the line closes when the cursor leaves it.
- **slk decides every command** (`pageCommandRules`, one row per name
  in slk's `commands`; a test fails when a name has none). The
  `command-line` part gives the page each name and its decision, fed
  once a page reads. What each does from the page:

  | Command | From the page |
  |---|---|
  | `version` | runs: `cmdVersion`, its toast the outcome's words |
  | `ws` | the workspace menu (said when slk has one workspace) |
  | `activity`, `drafts` | the view, as its row in the list opens it |
  | `help` | All keys, as `?` |
  | `huddle`, `reload`, `suppress`, `suppressed` | the ⋯ menu's item of the keyboard's column, with its own refusal |
  | `agent`, `retitle` | the thread's ⋯ menu item, from either column, as slk's act on the open thread from any pane ("Open a thread first." with none) |
  | `sp`, `vsp`, `q`, `only`, `on` | refused: slk's windows are the terminal's |
  | `compact` | refused: it changes the terminal's look |
  | `marks`, `pins`, `bookmarks` | the page's marks list and pins view, as the ⋯ menu's Marks…, `p` and `B` open them |
  | `delmarks` | runs: `cmdDelMarks`, its toast the refusal's words |

  A line the page does not route goes to slk as `command-line`, on the
  workspace slk shows (`workspaceTargets`); slk refuses a name it does
  not have in its prompt's words ("Unknown command: frob."), naming at
  most 32 characters of it with control characters escaped
  (`shownCommandName`; the terminal's prompt shows the name as typed,
  but only what one can type there). `:version`
  moves nothing, so no busy terminal refuses it. What slk says once it
  ran shows in a toast, a refusal in the key line, amber with "!"
  (`slk.toast`, "Confirmations are toasts" below).

Rejected for the headers:

- **The `:` key opening the ⋯ menu**: slk's `:` opens its command line,
  and the page's does too now (below); the menu opens by its button.
- **Sending every line to slk**: slk's handlers for the routed commands
  open the terminal's overlays (`:help`, `:ws`) or read the terminal's
  focus (`:huddle`, `:suppress`); the page's own actions for them
  already run slk's code with the target the page names.
- **A field for `:retitle`**: slk's command takes no text; the model
  names the tab.

slk's toasts (`threadpage_toasts_fork.go`, `internal/gui/toasts.go`, `toasts.js`):

- **What slk says because of the page reaches the page.** A toast slk
  sets in its status bar while it takes a page's action, or a message
  that action's commands answered with, shows as a toast in the window's
  corner for 4 s ("Confirmations are toasts" below). slk's toasts carry
  no kind, so a failure among them ("Couldn't set star") shows there
  too, and they keep the 4 s the key line gave them. In the slk look
  they show at the right of the key line, as the page's other words do:
  one line, the newest only, with the info mark, gone after 4 s, cut at
  a word's end when the line is narrower than its words (its title
  keeps them whole). A word in the key line takes room from the hints,
  so the key line is drawn again when one shows and when it goes: a
  hint it leaves no room for goes whole, never part-way, and is back
  when the word is gone (`tools/pagetest/toasts.mjs`). The rule is the
  key line's at every width: a hint is whole or gone, and a key never
  stays without its label (`tools/pagetest/session.mjs` holds it at
  1100 px with the keyboard in the Claude Code panel).
  "Marked unread" from the page's mark unread arrives a step after
  Slack's answer settled the outcome, so the rule follows answers, not
  steps.
- **How slk knows a step is the page's.** `reducePageAction` hands the
  action's command back wrapped (`causedBy`): what it answers with
  arrives as a `pageCausedMsg`, which `reduceThreadPage` unwraps and
  takes through `App.update` as any message, wrapping what that answers
  with in turn. The chain ends at bubbletea's own messages (a sequence,
  exec) and after 10 s (`pageCauseLasts`), so a loop an action starts
  (reload's connections) stops counting. A step whose message is a key,
  a click or anything from Slack is the terminal's, and its toast stays
  in the terminal.
- **Never twice.** No toast reaches the page for an action that was
  refused or failed (its reason shows where the user acted), for one
  whose outcome already says slk's toast (the commands' `toastOf`), or
  for the actions whose script shows what they did (`pageSaysDone`:
  reply, send, copy, open in herdr, forward, remove preview, save, the
  profile card's copy, a search step's "Search wrapped"). slk
  keeps the last 4 with an id each, and the page shows only ids it has
  not seen; the first toasts part a page reads only fills that set, so
  a reload says nothing again.
- **Cost**: `notePageToast` compares the status bar's toast counter on
  every step while the page's server runs and returns when it has not
  moved; the toasts part renders only when a toast is kept.

Rejected for toasts:

- **The same step only**: missed "Marked unread" and every toast that
  answers Slack (a history load, a join), which come a step or more
  after the action.
- **Every toast while the page is open**: the terminal's own toasts
  would show on the page too.
- **A pill over the columns**: it covers a header or the box; the key
  line is where slk's status bar is.

Rejected for reading on the page:

- **Treating the page as terminal focus** (setting `terminalFocused`, or
  sending a `FocusMsg`): focus covers the whole screen, while a page
  shows a column at its newest message or not, and the terminal's own
  focus events would overwrite it.
- **Trusting `document.hasFocus()` and visibility alone**: in a browser
  drawn into a terminal pane they may stay true while the reader is in
  another pane or app, and every arrival would be marked.
- **Marking from the page's scroll or a timer of its own**: slk's rule
  decides; the page only says someone is looking.
- **One hook instead of two.** Only `scheduleMarkFlush`'s hook is needed
  for marks; without the arrival's, each looked-at arrival drew the
  unread dot for the 5 s debounce in the list, the sidebar and herdr's
  tab title.

Why:

- **Every herdr integration stays where it is.** The tab title, the
  agent row and the resume command start from the thread panel
  (`setThreadPanel`), and slk still owns the thread panel.
- **slk knows which thread the page shows**, because the page shows the
  thread panel.

Switching between the terminal and the page
(`threadpage_paneswitch_fork.go`, `internal/herdr/panezoom.go`,
`internal/gui/paneswitch.go`, `switch.js`, `switch.css`):

- **One key, alt+w, on both sides.** In slk it fills herdr's tab with
  the page, with the cursor in it, opening the page first when it is
  not open (as `w` opens it). On the page, Alt+W or the "Alt+W
  Terminal" button at the key line's right fills the tab with slk's
  terminal. `w` puts the two side by side again. Both panes stay open
  and slk keeps running in its own, so the tab title, the agent row and
  every other herdr integration stay where they are: only what herdr
  shows changes.
- **What herdr offers** (0.9.5, from `herdr --help`, the bundled API
  schema and its socket API page): `pane.zoom` with a pane and a mode
  (`on`, `off`, `toggle`). Zoom belongs to the tab, the zoomed tab
  shows its focused pane, and zooming a pane focuses it (the answer's
  `changed` covers "either zoom state or focus"). `pane.focus` takes a
  pane id; `pane.swap` swaps two panes' places; `pane.layout` reads
  `zoomed` and `focused_pane_id`. Nothing hides a pane but zoom.
- **The requests.** alt+w in slk: what `w` sends to find or open the
  page's pane (`pane.process_info`, then `pane.focus`, or a new
  `pane.split` when the browser is gone), then `pane.zoom <page> on`.
  The page's switch: `pane.zoom <slk> on`. `w` in the tab on screen:
  its own requests, then `pane.zoom <page> off`.
  `TestPaneSwitch_HerdrRequests` holds the exact list for every start
  state.
- **The key.** alt+w is free in slk's every mode and on the page, pairs
  with `w` as alt+o pairs with o, and is kept by neither Chrome nor a
  terminal. On a Mac, Option+W types "∑", so the page knows it by its
  key's place (`code`) too. In slk it works in every mode, insert
  included: it changes nothing of slk's, so the text being typed, a
  prompt or a picker is there when the terminal comes back. On the page
  it is the one key that acts while a layer is open or a field has the
  cursor (`layers-mods.mjs` checks it as the exception): page.js hands it to
  `slk.switchKey` from a listener registered ahead of every layer's,
  and it leaves the layer, the cursor and the typed text as they were.
- **The page's action** (`show-pane`, with `pane: "terminal"`) names
  the side it asks for, never "toggle", so a late press cannot switch
  back. It takes no target (`herdrTargets`) and is not refused while
  the terminal is busy: it changes nothing of slk's. Pending until
  herdr answers; a failure or refusal shows under the header.
- **Only in the tab on screen.** herdr focuses the pane it zooms, and
  a focused `pane.split` in a hidden tab made that tab herdr's focused
  one when the page's pane was measured (`PaneViewed`), so alt+w sent to a
  hidden slk and the page's switch from a browser elsewhere are
  refused, with the reason, and ask herdr nothing.
- **The button shows while slk runs in herdr and the page has a pane
  there** (the `pane-switch` part). Outside herdr there is no page at
  all; alt+w in slk says slk must run inside herdr.
- **Cost**: the part's feeder compares two booleans. A cursor move with
  a page reading costs 0.79 µs on the thread and 0.86 µs on the channel,
  against 0.77 and 0.84 µs without the part, measured side by side.

Rejected for the switch:

- **Moving the cursor between the two panes, both shown**: it leaves
  the page at half the window, which the switch is for getting past;
  herdr's zoom fills the tab.
- **`pane.swap`**: it swaps the two panes' places, and the one shown
  is still half the window.
- **Focus, then zoom**: herdr's API page says zooming focuses the pane,
  so a `pane.focus` first is one request more. If a real tab shows the
  zoomed pane without the cursor in it, that request comes back.
- **One toggle action**: a press that arrives after another would
  switch back.

Limits of the switch:

- **Not tried in herdr.** The requests are held by tests against a
  fake; nobody has run them in a real tab. A full-window browser pane
  was rejected above because it passed herdr's 30 MiB image cap and
  went dark in the middle; a zoomed page is nearly that size, so the
  same may happen.
- **A browser elsewhere at the page's address** (plain Chrome) shows
  the button too while the page's pane is open, and its switch changes
  what herdr shows in slk's tab, when that tab is on screen.
- **Whether terminal-browser hands Alt+W to the page** was not
  measured; the button is there for when it does not.

The message's More menu (`threadpage_more_fork.go`, `threadpage_copy_fork.go`,
`threadpage_openin_fork.go`, `threadpage_forward_fork.go`,
`threadpage_preview_fork.go`, `channelfinder/pageforward_fork.go`,
`internal/gui/more.go`, `copy.go`, `openin.go`, `forward.go`,
`preview.go`, `more.js`, `forward.js`, `more.css`):

- **One list under the message.** More on the bar, or `M` (a key slk
  does not use), opens it: Copy text `y`, Copy link `Y`, a code block or
  URL `c`, open a Slack link in a new herdr tab `O` or a pane to the
  right `Alt+O`, Who reacted `L`, the files' View image `v`, Download
  `d` and Load images `I`, Mark unread `U`, and under "Cannot be
  undone" Forward `F` and Remove link preview `x`. Each key works on the
  selected message without the menu too; `C` copies the link as in slk.
  Copy link is also on the bar. The rows that cannot be undone come
  last, so the keyboard never starts on one.
- **slk says what the menu offers** (`message-more`): the `more` part
  carries, for the page that asked, the pieces `c` lists
  (`messages.Copyables`, labelled as `c`'s picker labels them), the
  links `O` opens (`linkOpensInApp`, less `slack://`), each named by
  the conversation slk knows for it, who reacted (`buildReactionGroups`,
  as `L`), and on your own message the previews `x` removes
  (`RemovablePreviews`). A copy of a piece names the list it chose from
  by a digest, and slk refuses it when the message changed since.
- **Copy goes through slk's copy, then the browser's** (`copy`). Text
  is `y`'s (`copyMessageText`), the link `Y`'s (Slack's permalink, then
  the write), a piece `c`'s (`copyCopyable`). slk's copy reaches the
  Mac's clipboard through pbcopy or the terminal (OSC 52), and `slk gui`
  has no terminal (its program writes to `io.Discard`), so the outcome
  also gives the page what slk copied (`Outcome.Copied`, `data-copied`;
  `TestPageCopyGivesThePageWhatSlkCopied`), and the page writes it with
  the Clipboard API (`slk.copy`, `copy.js`), on its `localhost` or
  `t3slack.localhost` address, a secure context. Chrome takes a write only inside the reader's press,
  for about 5 s after it, and only with no permission override (measured
  in headless Chrome: a write 6 s after a click, or with no click, got
  "Write permission denied"; one started in the click with a
  `ClipboardItem` whose text came 6 s later was taken). So the write
  starts in the press, with the text a promise that slk's answer keeps;
  slk refusing rejects it, and the clipboard keeps what it had. The page
  says "Copied" only once the write is done; refused, it says "Not
  copied" with the browser's reason and offers the text in the key
  line, where a click writes it again inside that click and selects it
  for ⌘C. Header `H` and the card's Copy huddle link copy the same way;
  Copy email writes the email the card shows, which stays out of the
  outcomes. With a terminal beside the page both copies land, with the
  same text. `tools/pagetest/copy.mjs` runs on the checks' stand-in
  clipboard ("Checking the page in a browser", below), which refuses a
  write as Chrome was measured to here, so a write outside the press
  fails there as it does for the reader.
- **Open in herdr** (`open-link-in`) runs `O`'s and `alt+o`'s path
  (`reduceLinks` with `OpenLinkMsg.InHerdr`), for a link slk itself
  found in the message. Outside herdr it is refused, and the menu has
  no such row; the terminal's keys open the link as `o` does there.
- **Forward** (`forward-list`, `GET forward?q=`, `forward`): the page has
  its own picker, in Jump's look. Each open has slk copy its finder's
  list, and the GET ranks it with the finder's forwarding filter
  (joined, not a hidden conversation), never asking Slack. Choosing a
  row asks "Forward to <name>? It posts there at once and cannot be
  undone."; Enter or a click forwards. slk checks the destination
  against the same filter and forwards through `F`'s call
  (`chat.shareMessage`, `forwardSource`); its finder never opens and
  `pendingForward` is not touched. Pending until Slack answers; the same
  message to the same conversation is refused until then
  (`forwardedKey`), since Slack would post it twice. If the
  message leaves the page while the picker is open, the picker says so
  and forwards nothing until it comes back.
- **Remove link preview** (`remove-preview`) asks under the message,
  naming the preview, as `x`'s prompt does, then runs `removePreview`
  with the same checks (your own message, the preview still there, the
  copies agreeing, one removal at a time). Pending until Slack answers.
- **None undoes anything in the terminal**, so none is refused while it
  is busy (`TestPageMoreActionsWorkWhileTheTerminalWrites`).
- **Cost**: nothing renders until a page asks; each feeder compares a
  counter. A cursor move costs what it did before the menu: 0.70 µs on
  the thread and 0.76 µs on the channel with a page reading, 0.53 and
  0.58 µs with none (`BenchmarkThreadPageCursorMove`,
  `BenchmarkChannelPageCursorMove`).

Rejected for the More menu:

- **Writing the clipboard when slk answers** (`writeText` then): Chrome
  refuses it once 5 s have passed since the press, which a slow Slack
  permalink can take.
- **`document.execCommand('copy')`**: the Clipboard API does every case,
  and its refusals say why.
- **Opening slk's finder for Forward**: it moves slk's mode, and the
  terminal's own forward (`pendingForward`) would be overwritten.
- **Falling back to `o` outside herdr**, as the terminal does: the row
  would promise a tab and open the browser.
- **A copy button on each code block**: nothing ties a block the page
  draws to one of `Copyables`, so a button could copy the wrong block;
  the menu lists slk's own pieces instead.

slk's marks (`threadpage_marks_fork.go`, `internal/gui/marks.go`,
`marks.js`, `marks.css`):

- **slk's keys and slk's store.** `m` then a letter marks the page's
  selected message, or the list's row while the keyboard is in the list
  (`set-mark`, `set-channel-mark`); `'` (or `` ` ``) then a letter jumps
  (`jump-to-mark`) and `''` goes back (`back-jump`). The marks are slk's
  one store (`marksStore`): a mark set on the page is one the terminal's
  `'` finds, and the other way. A lowercase mark lasts until slk quits
  (unless `[marks] persist_all`), an uppercase one is kept in slk's
  database; marks belong to a workspace, not to a conversation. No
  Slack call.
- **By target.** `setMark` reads the terminal's selection; the page
  names its own, and `pageMessageMark` builds the mark `setMark` builds
  for that message selected: the same location (the thread's channel,
  message and thread; the conversation and message) and the same
  snapshot (`TestPageSetMarkMatchesTheMKey`, a reply, a thread's first
  message, a conversation's message, a list row). The target passes
  `refusePageTarget` first; a list row must be in slk's sidebar.
- **A jump runs `jumpToMark` (or `takeBackJump`) itself**, after the
  page's own checks found it would jump, so a refusal ("Mark q is not
  set.") shows on the page and puts no toast in the terminal. It runs
  through `pageMove`, so slk's focus stays, and **lands in the step that
  checked slk is not busy**: a jump to another conversation is a
  `ChannelSelectedMsg` the jump makes at once, which goes into its
  reducer there and then (`TestPageJumpLandsInTheStepItIsChecked`). It
  is refused while slk is busy in the terminal (`pageTerminalBusy`). As
  in slk, a jump stays in the active workspace: marks are listed per
  workspace and slk refuses a mark of another.
- **The back-jump returns to the page's selected message**, which the
  jump sends (`from`) and slk checks as a target, not to the terminal's
  cursor, which the page never moves; with none it is slk's own
  `departurePosition`. The marks part says where the page's last jump
  went (`data-landed`), and the page selects that message once it shows
  (for 10 s, until the reader's own key or click).
- **The wait is a layer** (`marks-wait`), not a question (it asks
  nothing yes or no), but it holds its target as `slk.ask` does: the
  key line says what it waits for, Esc or any key that is not a letter
  ends it and does nothing else, a click or a field taking the cursor
  ends it, and **m's wait ends, setting no mark, once what it marks is
  no longer the page's selected message (or, in the list, the
  keyboard's conversation with the keyboard still there) or none of it
  is on screen**: any change to the page, a scroll or a resize checks
  it, and the letter checks it again before it sends. m scrolls the
  message (or the list's row) into view as it starts. It never starts in a field. With `show_jump_overlay` on (slk's default) `'` opens the marks
  list, as in slk; off, it waits for the letter alone.
- **slk moving under the wait or the marks list holds** as under any
  layer. The banner says his keys are where they were (the column under
  a layer is no place of his keys; its under line says what became of
  it), and m on a list row names the conversation it marks ("Prompt
  for a mark letter for #kiosk-app"). After he ends the hold, a mark's
  letter jumps from the wait as from the list: a request of his act
  that names where it goes (`namesPlace`) lands his keys as its type
  declares when the act ends (`choice.actEnds`), and the jump's own
  landing puts them at the mark, so nothing holds again
  (`mark-prompts.mjs`; before, the wait's jump held a second time:
  "What was under the prompt for a mark letter changed while it was
  open.").
- **The marks list** (`marks-list`, a panel in Jump's look; also
  "Marks…" in the ⋯ menu, slk's `:marks`): each mark's letter, where,
  who and how the message began, from slk's snapshot (`marksRows`'s
  words). A letter or Enter jumps, `'` goes back, Backspace or a row's ×
  deletes (`delete-mark`), as slk's list does, without asking. The delete names the
  place the row showed and slk refuses it when the letter now names
  another (the terminal set it again since). j and k are letters there,
  as in slk: ↑ ↓ move.
- **The marks part reads slk's store only when asked**: when the list
  opens, after a change the page made, and once listed when the
  terminal's mode or its pending `m` changes (the terminal sets and
  deletes marks only through those). A cursor move compares a small key
  and reads nothing: 0.75 µs on the thread with the list read, as
  without the part (`BenchmarkThreadPageCursorMoveWithMarksListed`).

Rejected for marks:

- **A mark drawn on the marked message.** slk draws none; the list is
  where marks show.
- **Cross-workspace jumps.** slk refuses them, and its marks list shows
  only the active workspace's.
- **Landing in the next step.** The switch a jump makes would reach its
  reducer after whatever the terminal did meanwhile, text typed among it.

Your status and presence (`threadpage_presence_fork.go`,
`presencemenu/page_fork.go`, `internal/gui/presence.go`, `presence.js`,
`presence.css`):

- **One control in the list's footer**, as slk's status bar shows it:
  Active, Away or Do not disturb with its end, each as the list's shape
  for it (filled, a ring, a ring with a slash) beside its word, and your
  status's emoji and text under it, cut with an ellipsis. A click, or
  Ctrl+S as in slk (in a message box too, where slk's Insert mode takes
  it only with `stay_in_insert_after_send` on and the box empty: the
  box keeps its text and gets the cursor back when the menu closes),
  opens slk's status menu above it, over the list;
  the opening (`presence-open`) has slk fetch the recent statuses again,
  as Ctrl+S does.
- **The menu is slk's Ctrl+S menu.** Its rows come from the menu's own
  `buildItems` (`presencemenu.PageRows`), in its order, grouped under
  Presence, Status, Recent and Do not disturb, the state in force
  checked and labelled "current". ↑ ↓ (or j k, Ctrl+N Ctrl+P) and Enter,
  or a click, choose; Esc or any other key closes. Each row is one
  `presence` action naming its kind and slk's label for it; slk builds
  its rows again and acts only when it still offers that row, as its
  menu keeps the selection across a rebuild (`sameRow`). So End snooze
  after do not disturb ended, Clear status after the status went, or a
  recent status Slack dropped is refused, and Active and Away carry the
  state they ask for. What runs is what Enter runs in the terminal:
  `applyPresenceAction` for presence, the snoozes, ending one and the
  presets; `SetCustomStatus` with the recent status's own expiry for a
  recent row (`fetchRecentStatuses` runs on each open, as Ctrl+S runs
  it). `TestPagePresenceMatchesTheCtrlSMenu` presses every row of the
  terminal's menu, in two states that show them all, and sends the same
  row from the page: the same call reaches the service and slk's
  presence and do not disturb end the same.
- **"Set a status…" is slk's dialog in the menu**: an emoji (Tab, or its
  button, opens the page's emoji picker, `slk.pickEmoji`, fed by
  `status-emoji-list` with the workspace as its target), the text (100
  characters), ↑ ↓ for when it clears (slk's choices, Today first), and
  Enter or Save sets it (`set-status`). slk runs it through its own `StatusDialog`
  (`Insert`, `MoveClearAfter`, `Submit`: the same cleaning, the same
  "A status needs text or an emoji", the same expiry), never touching the
  terminal's dialog, and records the emoji in the history.
  "Snooze for a number of minutes…" asks for them in the menu: digits
  only, six at most, as slk's field.
- **Done only after Slack.** slk's setters run off its UI goroutine and
  say nothing when they work, so each change is Pending until Slack's
  echo (`StatusChangeMsg` with the presence or do not disturb asked
  for, `UserStatusChangeMsg` for your status), failed by slk's toast
  ("Status change failed: …", its reason shown in the menu, or under the
  control when the menu was closed). No timer reports success: when
  12 s pass with neither (`pagePresenceWait`; each setter gives up
  after 10 s and toasts), the menu says "slk did not confirm this.
  Check your status." and the control keeps showing what slk holds.
  The menu closes when the last change is done.
- **Not refused while the terminal is busy**: a status change undoes
  nothing typed there, and the terminal's own menu, dialog and snooze
  field keep their state (`TestPagePresenceWorksWhileTheTerminalIsBusy`).
- **It follows slk.** The `presence` part's feeder compares the
  workspace, your presence and do not disturb, your own status in the
  store the panes draw from, the recent list and the custom emoji map,
  so a change from the terminal or from Slack shows, and a cursor move
  renders nothing: with a page reading, `BenchmarkThreadPageCursorMove`
  measured 767-791 ns with the part and 819-918 ns without it, and
  `BenchmarkChannelPageCursorMove` 840-895 ns and 843-850 ns, the same
  within the noise of a shared machine. Times are a clock
  time, a weekday and a time, or a date, never "tomorrow", so they stay
  true without a redraw.

Rejected for status and presence:

- **The page's own menu rows.** The rows and their labels would drift
  from `buildItems`; slk names them and checks them.
- **Done at once for presence**, which slk shows at once: the page would
  say a change took that Slack then refused.
- **Done when the wait passes with no failure**: a change that never
  reached Slack, or that Slack dropped, would show as made.
- **The page sending the minutes of "Snooze until tomorrow morning"**:
  slk works them out again when it acts, so a menu left open overnight
  snoozes to the right morning.

Limits of status and presence:

- **A refused presence change stays shown.** slk shows Active, Away and
  do not disturb before Slack answers and does not take them back when
  it refuses (the terminal's status bar keeps them too); the page says
  Slack's reason and shows what slk shows.
- **The menu has no type-to-filter**, which slk's has; any letter
  closes it, as the page's other menus do. Its rows fit on screen.
- **The emoji is recorded as used when the status is saved**, where the
  terminal records it when picked.
- **A change Slack does not echo says slk did not confirm it**, even
  when it took: choosing the presence you already have may bring no
  echo, as Slack may announce no change (not checked against Slack). A change slk
  could not send at all (no workspace connected) says the same, where
  the terminal shows nothing.

Pins and bookmarks, the direct messages' order, search in the
conversation, Ctrl+] and the thread at full screen
(`threadpage_pins_fork.go`,
`threadpage_landing_fork.go`, `threadpage_dmorder_fork.go`,
`threadpage_searchhere_fork.go`, `internal/gui/pins.go`, `landing.go`,
`listsort.go`, `searchhere.go`, `pins.js`, `landing.js`, `listsort.js`,
`searchhere.js`, `threadkey.js`, `zoom.js`):

- **Pins and bookmarks are a view of the page's own** (`slk.cover`), opened
  by `p` and `B` or two rows in the conversation header's ⋯ menu, with
  the dialog's keys (`j`/`k` across both lists, Tab, `g g`, `G`, `/` to
  filter, `r` to read a failed list again, Enter, `O`, Alt+O, Esc, `q`).
  `pins-list` reads both lists as the dialog does on every open
  (`readPinsBookmarks`, shared with it); the dialog never opens.
  `pins-open` names its row by list, index and key, refused when the
  row changed, and runs the dialog's Enter: `openPin` with its
  `pinOpensAsLink` and `pinLocation`, so a reply opens its thread; a
  bookmark to this workspace through `reduceLinks`. A bookmark slk
  would hand to the browser, and a pinned file, open from the page in a
  new tab: through slk they would ask the terminal to confirm. slk
  cannot pin or unpin, so neither can the page.
- **A landing** (`landing` part): a message a page action moved slk to,
  which the page selects once it shows it, in the column it shows in.
  The page's selection is its own, so slk's moving there is not enough.
  When the message is older than the page's window of the conversation,
  `landingPart` widens the window to hold it.
- **The direct messages' order** is the sidebar's own state
  (`SetSortDMsByRecency`): `sidebar.PageSection.Sort` carries it, the
  list draws it beside the section's name ("Recent" or "A–Z"), and
  `dm-order` sets the order the page asks for, not a flip, so a click
  that crosses a change made in the terminal lands where the reader
  meant. The terminal's control focuses the sidebar; the page's moves
  nothing.
- **Search in the conversation is slk's `/`.** The search view's scope
  (All of Slack, or the conversation; Tab switches it, and `/` in the
  conversation's column opens it there) sends `search-here`, which does
  what Enter in slk's search prompt does, generation and status line
  included, and brings the answer back through
  `reduceChannelSearchResults`. `search-step` is `n` and `N`
  (`searchStep`), naming the query and the match the page shows, so it
  is refused once slk's search moved on. The `search-here` part is slk's
  search, whichever view started it; the page draws it as a bar under
  the conversation's header, marks its terms (CSS highlights, folded as
  `text.Fold` folds), and selects each match by a landing. Esc there
  ends the search, as Esc on it does in slk. Both wait while the
  terminal has a prompt open.
- **Ctrl+] closes the thread**, as `q` does: in slk it never opens one
  again either.
- **`t` puts the thread at full screen** (`zoom.js`), as slk's `t`
  zooms its thread, and so does the button before the ⋯ menu in the
  thread's header: the channel list and the channel column go, the thread keeps
  its reading width and its box, and its header names the channel. `t`
  again, the button, or the thread closing goes back, and a list hidden
  with Ctrl+B before stays hidden. The zoom is the page's own: it does
  not zoom slk's terminal, and slk's `t` does not zoom the page. A
  hidden column takes no space, so the look report (`look.js`) does not
  count it seen, and `h` and `l` skip it. In the t3 look the pinned
  sidebar stays: the zoom fills the Slack part of the page, right of the
  sidebar, in the Slack view and in the pinned thread view, at every
  width, and the sidebar's rows stay where they were, so a press on one
  right after `t` acts. `h` from the thread reaches the sidebar, and
  opening another pinned thread keeps the zoom (the reader asked for a
  full thread). In the pinned thread view, where the thread already has
  the pane, `t` changes only the button, the key line's hint and the
  thread column's 1 px left border at 1100 px and up; the Claude Code
  panel stays as it was. `zoom-sidebar.mjs` checks it at 1440, 1100 and
  760. Before, the zoom hid the sidebar too.

Rejected for these:

- **A flip action for the order**: two clicks crossing a terminal toggle
  would undo each other.
- **The page asking Slack for a conversation's search** (`in:#channel`
  in the workspace search): it asks Slack, not slk's cache, and has no
  next or previous match.
- **Letting slk's move select the message on the page**: a page reading
  `pendingLinkNav` alone does not select it, and a pin or a match
  outside the page's window would not be drawn.

Apps on the page (`internal/gui/form.go`, `threadpage_forms_fork.go`,
`appshortcuts/page_fork.go`, `forms.js`):

- **An app's form opens on the page** when the app answers something
  the page did: a press of a message's button, a slash command, a
  message shortcut, a press on an app's Home. A form the terminal asked
  for stays in the terminal. The page's form is slk's own form model
  (`appshortcuts.Form`), so it holds the same fields, checks and state
  as the terminal's `.` form; the page draws the same field kinds
  (one-line and several-line text, radio buttons, a static select) and
  a form with anything else says "This form needs Slack" with Open in
  Slack (`form-open-in-slack`), as the terminal's does.
- **Which form is the page's**: a run the page asked for (a shortcut)
  by the client token its form echoes, as the terminal's run; a press or
  a slash command, whose call makes its own token, by its window: a
  form arriving within 10 s of the page's last ask whose token was made
  from 1 s before the ask to 2 s after it (`pageFormTokenLag`: the
  call goes out as the ask's command runs), or that carries none, and
  that no one else claimed (`pageFormAsked`, taken where the terminal
  would have toasted that it cannot show it). The Slack app makes the
  same kind of token, so a form opened there in those 3 s could still
  open on the page, if Slack sends its view_opened to slk too, which
  was not checked; passing the press's own token from the Slack call
  back to the page would close that, at a few lines in upstream files.
- **One state, two views**: slk holds the form; the page holds what is
  typed in it until Submit, across every update of the form part, in
  the page's memory only: nothing typed in a form goes to the browser's
  storage, and a reload starts the form empty (a half-written form is
  lost; that is the price of keeping answers out of the browser). Submit (`form-submit`) names the team,
  the view and the Gen the page drew it at, and carries every field as
  shown. slk refuses a form no longer open or replaced, a Gen that moved
  (the app updated it since the page drew it, so values for fields the
  page did not show are never sent), a field set that differs from the
  form's or a choice the form does not offer, and a form being sent.
  Then the terminal form's own checks run (`ctrl+s`), and slk submits
  the form's state through the same `views.submit` as the terminal
  (`TestPageFormSubmitMatchesCtrlSInTheTerminal`). The app's errors
  show under their fields; the form closes when Slack took it. Cancel
  and Esc close it in Slack too (`form-close`, `views.close`), as Esc in
  the terminal.
- **Only Submit submits**: a click on it, or Enter or Space on it. Enter
  in a one-line field does nothing, as in the terminal's form; in a box
  of several lines it is a new line. The panel is a layer over
  everything: Tab stays in it, and a key while the keyboard is outside
  it goes back to where it was in the form.
- **Message shortcuts** (`shortcut-list`, `shortcut-run`,
  `threadpage_shortcuts_fork.go`, `shortcuts.js`): `.` on a message, or
  Message shortcuts in its More menu, opens a panel listing the
  workspace's message shortcuts with their apps, from the list the
  terminal's `.` loads once per workspace (whichever asks first loads
  it). A pick names the shortcut by app and action id; slk finds it in
  that list and runs it through `.`'s call (`apps.actions.run`, a fresh
  client token, the 10 s wait), so the form it opens is claimed by its
  token and opens on the page
  (`TestPageShortcutRunMatchesTheDotKey`). The panel says "Waiting for
  <app>…" until then, and a failure or a run with no form says what the
  terminal's toast says. Esc closes the panel; a form that comes after
  still opens, as in Slack.
- **An app's Home** (`apphome-tab`, `apphome-press`,
  `threadpage_apphome_fork.go`, `apphome/page_fork.go`,
  `views-apphome.js`): while slk shows an app DM's Home tab, the page
  shows it in the channel column as a view (a `pageViews` row), its
  blocks drawn as a message's, each button or select a row `j` and `k`
  move between, with the Home and Messages tabs under the header (over
  the DM's messages, the `apptabs` part). A tab click, or `m` with the
  keyboard in the channel column, is slk's `m` (`showHomeTab`,
  `showMessagesTab`), refused while the terminal is busy or its Home
  question is open; there `m` sets no mark, as in slk. A press names the Home's view id and
  the control's block and action ids; `Model.PageIntent` finds that
  stop by its exact ids and builds Enter's intent on it without moving
  the terminal's focus, and slk sends it through `appHomeClickCmd`
  (`TestPageAppHomePressMatchesEnterInTheTerminal`). A button with a
  confirm asks under its row in the app's words, and slk refuses one
  the page did not ask. A select's arrows move its choice on the page
  and Enter sends it; the same choice again sends nothing, as in the
  terminal. A link button opens through `openAppHomeLink`, as Enter.
  A form the app opens in answer opens on the page (`homeClick.page`,
  the one hook in `openHomeModal`).
- **Cost**: the form and shortcuts parts render only when their counters
  move; nothing loads before a page asks. The Home renders when the
  Home model's version moves, while slk shows it. A cursor move with a
  page reading costs 0.77 µs on the thread and 0.85 µs on the channel,
  against 0.75 and 0.84 µs before these feeders
  (`BenchmarkThreadPageCursorMove`, `BenchmarkChannelPageCursorMove`).

Rejected for apps:

- **The press's "answer it there" note**: the form now opens on the
  page.
- **Matching a press's form by its client token**: `blocks.actions`
  and `chat.command` make their own token, which the page never sees;
  passing the page's token through would change upstream's calls.
- **The Home's `o` and `O`** (press, then open the link the app's
  redraw adds): the page has no second link-opening path to wait on;
  Enter on a link button opens its link.
- **Matching a Home control by its action id alone**, as the terminal's
  focus does across a redraw with new block ids: the page then refuses,
  and shows the redraw.
- **Sending each keystroke to slk's form**: the terminal's form and the
  page's would fight over one cursor, and a key lost in flight would
  lose text. The page sends the values once, at Submit, against the
  Gen it drew.

Rejected for the page itself:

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

- **Reading counts only after input.** A page left on screen with no
  key, click or mouse for a minute stops counting, and a look starts
  only at the reader's first input after `w`; what arrived meanwhile is
  marked at that input. A message arriving where slk's terminal layout does not
  draw it (full screen, stacked panes) is not marked even when the page
  shows it.
- **"new replies" has no count**, and the last-reply time shows only
  for threads in the Threads view (once it has loaded) and the open
  thread: slk keeps no more than that.
- **The page's selection is its own**: Enter opens the thread of the
  page's selected message, not of slk's cursor.
- **Jump and search differ from the terminal in small ways.** Jump's
  field takes a space, which the terminal's finder cannot type. A
  search result's line says "in a thread" for a reply but gives no
  reply count, because slk's results carry none. Each matched word is
  marked on its own, as slk's highlighter marks it, rather than the
  whole phrase.
- **No "threads you follow" column** beside the Threads view on a wide
  page, and no slk's terminal search results in the channel column: the
  column says slk shows them.
- **A draft being deleted is greyed** only until the view draws again;
  the row stays until slk drops it.
- **Slack's "Save for later" is not on the page**, nor in slk: the
  page's save is slk's `S`, a Markdown file.
- **A group's size is counted from its name**, which slk writes as the
  others' names joined with ", " (`slackfmt.FormatMPDMName`); a name with
  ", " in it counts one too many.
- **Do not disturb ending** shows at the sidebar's next change, as in the
  terminal, which draws it from its own cache.
- **The list's fold lasts until a reload.**
- **An echo that never comes leaves "Deleting"** on the message until
  the page reloads. The terminal then shows the message too.
- **A deleted first message** is told on the page only for the thread;
  in the channel the message goes as any delete does.
- **The emoji picker** shows 400 emoji at most for a search, with no
  categories and no skin-tone choice; who reacted is in the More menu
  (`L`). It opens under its message and scrolls the messages to show
  itself; it never opens above.
- **Not on the page**: a menu and a Block Kit button on an ephemeral
  (slk's terminal does not press one either).
- **A link to a Slack profile in message text opens in a new tab**;
  the terminal shows its card. A mention and an author's name open the
  page's card. A usergroup mention opens nothing.
- **Ctrl+N is the browser's on Linux and Windows Chrome** (a new
  window); there the list header's pencil opens New message.
- **Files: a failed batch is kept whole.** When Slack refuses a
  batch part-way, every file stays in the box, as in the terminal, so a
  second send uploads again the ones that went. A box takes 10 files at
  most, the Slack app's limit; the terminal's box has none.
- **slk's mode stays as it is** when the page sends files; the
  terminal's Enter with files leaves insert mode.
- **Forward sends no note.** slk's forward sends an empty `text`, the
  recorded `chat.shareMessage` call has none to copy, and nothing shows
  which field Slack would take one in, so the page offers none.
- **The pins view reads its lists when it opens**, and `r` reads a
  failed one again; a pin made while it is open shows at the next open.
- **A match slk's own `n` or `N` moves to** shows in the bar, but the
  page selects only the matches its own search and steps land on.
- **Ctrl+H, Ctrl+L, Ctrl+A, Ctrl+] and the box's Ctrl+R were checked in
  headless Chrome only.** Whether terminal-browser hands those keys to
  the page, and whether its Chrome reloads on Ctrl+R before the page
  can keep it, was not measured.
- **A toast slk says more than 10 s after the page's action** (a slow
  answer from Slack) stays in the terminal (`pageCauseLasts`).
- **A workspace switch can land on a busy terminal.** The page's switch
  is refused while the terminal is busy, but that is checked when the
  page asks: cmd/slk's `router.Set` has switched before slk's reducer
  sees the answer, so the reducer cannot hold it back. Text started in
  the terminal in that moment goes to its conversation's draft, and the
  switch leaves insert mode and cancels an edit or a prompt, as the
  terminal's own switch does. A join from Jump or a mention that lands
  while the terminal is busy joins but does not switch: the channel
  joins the sidebar, and the page says slk did not open it.
- **A `#channel` mention outside the columns does nothing**: in the
  page's search results and slk's views it is drawn as in a message.
- **A link to a workspace slk is not signed in to** goes where slk's
  Open Slack link dialog sends it: slk's browser opener.
- **The lists differ from the design spec**: emoji come as slk's list
  (five rows, ↑ and ↓), not a grid; mentions show slk's seven rows, not
  six; no presence shapes beside people.
- **A command Slack answers with an app's form** opens it on the page,
  as a button's form does.
- **The "Also send to" tick is the page's own**, kept per thread until
  a reload; slk's box has its own.
- **slk keeps where the last 16 boxes' page writes stand.** A page that
  comes back to a box past that has its next write there not applied
  once, and writes it again; nothing typed is lost.
- **A send and a new letter in one write gap bring the old text
  back.** If slk's box sends and types again within about 300 ms while
  a page edit in the middle of the sent text is on its way, the box is
  not empty, so the merge keeps both texts: `ship it` sent, then `x`
  typed, against the page's `ship that`, leaves `x` with `ship that`
  under it (pinned in `TestMergeText`). Nothing is sent.
- **A failed reply is not kept as a message.** slk removes the
  placeholder of a post Slack refused, so the page puts the text back
  in the box with the reason, where the design spec shows a "Not sent"
  message with Try again, Edit and Discard.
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
  feedback controls, which the page cannot press. Every
  other block the page cannot draw keeps its "open in Slack" line.

Adding an action:

- **Go.** One file `internal/gui/<action>.go`: `const Action<X>`, its
  argument struct, and a row in `actionArgs`. One file
  `internal/ui/threadpage_<action>_fork.go`: `do(a, act)` returning a
  command and a `pageOutcome` (`Done`, `refused(why)`, `Failed`, or
  `Pending` with an `awaits` key that `settle` later passes to
  `settleOutcome`), and a row in `pageActions` with its `targets`
  (`quiet` for one that takes no outcome and no id, as `draft` and
  `complete-list` do: a page typing for minutes would wear them out).
  `reducePageAction` runs `refusePageTarget` first, notes the outcome
  and ignores an id it already took. An action on a message takes
  `threadOrChannelTargets` and finds the message with `a.pageMessage`,
  so it works in both columns; add it to the cases of
  `TestPageMessageActionsWorkInBothColumns` and its refusal test.
- **Page.** One script `internal/gui/assets/<action>.js` (listed by the
  server on its own) calling `slk.action({name, label, key, icon,
  order, applies(msg), run(msg)})`; `run` usually calls
  `slk.act(action, msg, fields)`, which posts the action with
  `slk.target(msg)` and shows a refusal or failure under that message.
  The bar and the key line read the registry, after Move, by `order`
  (the key line by `line` when an action sets one). An action with no
  icon has no button on the bar; one that acts on a message belongs in
  the More menu too (`more.js` lists them by name).
  Keep the `msg` object (find it again with `slk.find(msg)`) and listen
  on every `.stream-in`, so the action works in both columns.

Adding a question: declare its kind once, `const ask =
slk.ask.kind('<name>')`, and ask with `ask({ el, msg, put, answers,
dismiss, focus })`, plus `since` and `missed` for one that opens on
slk's answer and `target` for one whose target is more than its
message (the contract is at the top of `ask.js`); its answer names
everything the question showed that slk could see change, and slk
compares it. The
question's own script keeps no state of it and handles none of its
keys. A click that asks selects its message first. Add an opener for it
to `tools/pagetest/questions/stub.mjs`: the questions checks fail until
it has one, then walk it through every row of their matrix.

Checking the page in a browser (`tools/page-test.sh`, `tools/pagetest/`):

- **One command, by hand.** `tools/page-test.sh` runs every check in
  `tools/pagetest/`, one after another; `tools/page-test.sh edit list`
  runs those two. `still-clock` measures on a quiet machine and times
  its presses to a few ms, so a run that splits the checks into
  streams runs it alone, never beside another check. Each check serves
  the page's real assets from `internal/gui/assets` through a stub
  that plays slk (`lib.mjs`: the parts, their versions on the event
  stream, every action POST recorded and answered, never sent
  on, and the page's look reports kept apart from them), drives
  headless Chrome over the DevTools protocol with real key and mouse
  events, and prints PASS or FAIL per expectation. The script
  exits non-zero on any failure. Screenshots go to a temporary folder it
  removes at the end (`PAGE_TEST_KEEP=1` keeps it and names it), or to
  `PAGE_TEST_SHOTS`, which it keeps.
- **It needs Node.js 22 or newer and Chrome**, and nothing of slk's: no
  build, no docker, no Slack. Without either it says which is missing
  and stops; `CHROME` names another Chrome or Chromium binary. Chrome
  resolves no host but 127.0.0.1, and nothing at port 7740, where a
  person's own signed-in app answers (`lib.mjs`, `browser()`, which a
  check cannot override; `shortaddress` alone also resolves
  `t3slack.localhost` and `other.localhost`; `reach.mjs` holds it). So
  no check reaches an app running on the machine, whatever it opens.
  Chrome runs in a process group of its own on
  a temporary profile, and both go when the check ends, however it
  ends: done, a thrown step, a signal, or the 4-minute deadline.
- **The content is invented.** Most checks build their parts in the
  file; `fixture/` holds parts internal/gui rendered from invented
  content when the checks were written (`scenes`, `merged`, `button`,
  `list`). A change to how internal/gui renders a part does not reach
  those files: a check of such a change writes the new HTML into its
  stub.
- **What a change ran**: `node tools/page-test-lists.mjs RUN KNOWN`
  prints its checks in three lists, run, known to fail and not run,
  from a file of the checks run with their tallies and a file of the
  ones known to fail. It fails when a check that reaches a file the
  change touches did not run (it, or a module it imports by `import …
  from` or `await import`, imports the file, names its path to read it
  (`holdwalk/gate.mjs`, `fixture('inbox', 'list.html')`), or lists the
  folder it is in with `fs.readdirSync`: lib.mjs lists internal/gui, so
  a change to a Go file there reaches every check that imports lib.mjs;
  a listing the script cannot place from the code is placed by hand in
  its `placedByHand`, or fails it), and when a check failed and is not
  in the known list. Every check reaches a page asset: it says so, and
  counts the checks not run as owed to the full pass after the commit.
  The checks are the directory's, in git or not. `node
  tools/page-test-lists.mjs --reaches PATH` names the checks that reach
  one file; static.mjs asks it about one file for each way above that a
  plain import does not show.
- **Openers**: a check opens a layer the way a reader can, by a press
  on its opener or his key; a script's click inside his key
  (`clickJS`, `page.asReader`) only where a cell names it as its made
  case. The stub's headers' commands follow its place and come again
  with every column change, as slk sends them. A press into a view slk
  showed under his keys holds once, with his keys put in the view: the
  openers of the Drafts question and the App Home confirm end that
  hold and press again.
- **A check waits for the page's first draw, never for a time**: a
  check loads the page with `open` and loads it again with `reload`
  (`lib.mjs`), and both end in `drawn`: the new document loaded, slk's
  first commits applied, and what they show painted, which is when the
  page sets where his keys are (`paintFirst`). A page whose commits
  show nothing to choose is drawn two frames after them. `seen` after
  it waits out the quiet after the first paint, for a check that reads
  or presses what a reader would. How long a page takes to draw is the
  machine's: a landing gate's `button` read no buttons 1000 ms after
  `Page.navigate` while 15 other checks held slots. After 30 s `drawn`
  throws what the page still waits for. `PAGE_TEST_SLOW_START=1500`
  answers each page's first pull that much later, and a check that
  waits for a time fails under it. Rejected: longer sleeps, which only
  move the load at which the check fails and cost every run their
  length.
- **A hold never comes back by itself**: with `PAGE_TEST_HOLD_REPEAT=1`,
  `lib.mjs` notes the act of his (a key, a press, or a key run as his,
  `asReader`) that raised each hold, and after `endHold` does that act
  again with nothing changed since; a hold with the same cause and the
  same named parts fails the run (a loop: he could end it for ever and
  never get in). A walk whose holds only slk's changes raise says so.
  Two twins run a walk that way, its own checks as INFO (an act done
  again can leave the page elsewhere than the walk's next press
  expects, so a press the page then refuses at its start is listed, not
  thrown): `hold-repeat-gate.mjs` over the gate's quick slice and
  `hold-repeat-walk-box.mjs` over the box walk. A twin for every walk
  re-ran each whole walk to judge this one rule (about 300 minutes of
  the full run), and neither the history nor this file records a loop
  one of them found; `static.mjs` holds the two.
- **Adding a check**: a file in `tools/pagetest/` that calls `stub()`
  and `browser()` from `lib.mjs`, then `check(name, ok, detail)` for
  each expectation, and ends with `done()`.
- **The clipboard in a check is a stand-in, never the Mac's.** Headless
  Chrome on a Mac works on the system pasteboard: a check that copied
  put its text where the person at the Mac pastes from, a failing row
  printed what he had copied, and two such checks at once failed each
  other's rows. So `browser()` puts a stand-in (`clipboardStandIn`,
  `lib.mjs`) in every document of the check's tab before the page's
  scripts: `navigator.clipboard`, and `document.execCommand`'s copy,
  cut and paste. Its text is kept in the check's own process, where
  `clipboardOf` reads it, marks it, denies the page's write
  (`denyWrites`) and presses the reader's own ⌘C (`copyKey`). It refuses
  a write as Chrome does: with the document not focused, with the
  permission denied, and with no press of the reader's behind the call
  (measured: "Copy goes through slk's copy", above); a page that is not
  a secure context has no clipboard. `b.cdp` refuses Chrome's own copy,
  cut and paste commands, and `static.mjs` fails on a check file that
  reaches for the Mac's clipboard. The limit: no check exercises
  Chrome's own clipboard permission, its prompt or the real pasteboard,
  so a change in how Chrome judges a write shows in no check. A second
  tab (a link the page opened) has Chrome's own clipboard still; no
  check sends input there, and Chrome took no write without a press.
- **Each look and theme is a run of its own**: `tools/page-test.sh`,
  then `PAGE_TEST_THEME=dark`, then `PAGE_TEST_LOOK=slk`, with
  `PAGE_TEST_CONTRAST=1` on the t3 runs to measure every screenshot's
  text (`<shots>/contrast.jsonl` keeps each lowest ratio).
  `PAGE_TEST_ASSETS` serves another folder of assets, as an older
  commit's, to compare screenshots of two versions.
- **A press meant for a moment carries its time** (a timed press,
  `lib.mjs`). A row that presses so long after a change (a click 30 ms
  after the button changed, a key 250 ms after a card opened) names the
  moment on the page's clock: `page.whenTrue(test)` gives the time the
  document first held the change, and `page.key(k, { unseen: true, at })`
  or `page.refusedPress(why, { at })` sends the press with that time.
  Chrome gives the event the named time as its `timeStamp`, which is
  what the page judges a press by, so the press is inside the still
  time however late it reaches the page; the press goes out once the
  page's clock is at its moment, and the row sleeps nothing before it
  (`static.mjs`). A row that says a press acts after the still time
  waits on the page's own word (`untilClickActs`, `slk.keyStill`): the
  page counts the still time from its paint of the change, later than
  the change itself. Before, a row slept on Node's clock and then
  pressed, and beside other checks the press went out 400 to 750 ms
  late, past the 400 ms it was for. `page.timedPresses()` is the first
  row of a check that times presses: a key sent with a time 300 ms back
  must reach the page with that time, so a Chrome that stops keeping it
  fails that one row. `PAGE_TEST_LATE=500` sends every press a check
  times itself 500 ms late; a row that fails under it still counts on
  the press arriving in time. `session.mjs` and `session-composer.mjs`
  are converted, and `resize.mjs`'s two clicks after a drag, which
  count from the page's own time for the control's last move
  (`slk.movedAt`). Nothing in the page changed for it, so only a
  debugger's client can name a press's time. Rejected: reading back
  what the page saw and running a late row again, which still races and
  on a loaded machine runs until the check's deadline; and a clock in
  the page that the checks step, because the still time compares the
  event's `timeStamp` with paint times, both Chrome's, so the page
  would need a seam for each and a guard to keep all but checks out.

Running the page checks at once (`tools/page-test.sh --fast`,
`--area NAME`, `--per-commit`, `--all`, `--lanes N NAME…`;
`tools/page-test-run.mjs`):

- **Four tiers.** `--fast` (`tools/page-test-fast.txt`, about 3
  minutes) on every round of work: static, wire and the checks that
  guard a send or act the reader did not make, a press on what he had
  not seen, a lost draft, his keys writing where slk moved them, and
  the Claude Code session's allow and deny. `--area NAME`
  (`tools/page-test-areas.txt`) once before asking for review, for each
  area the change touched: `sidebar` (pinned threads, the channel list,
  the Inbox), `session` (the Claude Code panel), `composer` (the box and
  every act that sends), `thread` (the columns, reading and scrolling),
  `hold-press` (the hold, the gate, the press and still rules), `look`
  (themes, looks, sizes), `keyline` (the key line's hints at each width
  and the name in front of them), `server` (the stub's wire and the
  stream).
  Every check is in at least one area (static.mjs). `--per-commit`
  before a landing; `--all` rarely.
- **One guard per class of fault, not one walk per combination.** A
  check keeps a cell where breaking its rule in page.js on purpose
  fails that cell, not every layer crossed with every target. The press
  checks press with the mouse: a finger runs only when asked
  (`press-commit`: `PC_INPUTS=mouse|finger`, and `PC_LAYERS=all` for
  every layer rather than one of each kind; `press-still`: `PA_INPUTS`;
  `press-under-blur`: `PB_FINGER=1`).
- **Lanes, longest first, under a cap for the whole machine.** A check
  spends most of its time in its own waits: on 8 to 11 lanes the
  machine's CPU was 20 to 55% busy, and 12 checks took 140 s where one
  after another they take about 585 s. A lane starts a check a second
  after the last start, and no more than 16 page checks run on the
  machine, anyone's (the queue of slots, next), so several checkouts'
  runs share the machine instead of each picking lanes as if alone.
  Default 8 lanes.
- **One queue of slots for every page check on the machine**
  (`tools/pagetest/slots.mjs`). A check's Chrome starts only once its
  process holds one of 16 slots (`lib.mjs`, `browser()`), so the runner's
  lanes, `tools/page-test.sh NAME` and `node NAME.mjs` are all held to
  the cap, from every checkout, and served in the order they asked. The
  slots are files under `$HOME/.cache/slk-sandbox/page-test-slots`
  (`held/`, and a waiter's ticket in `queue/`), each named for its
  process: a slot goes back when its process exits, and a killed
  process's files are removed by the next taker to look, within 200 ms.
  Only the waiter with the lowest ticket takes a slot, so nothing needs
  a lock; a waiter picks its ticket's number while a file in `choosing/`
  says so, or a ticket written late with a lower number would come up
  after another waiter had seen itself first. A landing's checks go
  ahead of every check that waits: `tools/land.sh` sets
  `PAGE_TEST_LANDING=1` for its gate and nothing else may
  (`slots-test.mjs`), and their tickets count up from 1, under every
  other ticket, whose number is a time, so a waiter that runs an older
  copy of `slots.mjs` lets them by too (measured: 6 of them, asked
  behind 24 such waiters, were the next 6 served). Such a ticket is the
  one kind written below a ticket already there, so the waiter that was
  first may be taking a slot at that moment: a landing's check counts it
  as holding one and takes a slot when two are free, but not as a quiet
  one, which would hold a landing to 3 slots for as long as a quiet
  waiter is first of the others (5 of 36 waiters were quiet when
  measured), so a quiet check that was taking its slot at that moment
  can run with one more beside it. `node
  tools/pagetest/slots.mjs status` prints who holds a slot and who
  waits. A check that cannot write the folder fails and says so: it
  never runs without a slot. A check's time in the runner's table, and
  its deadline, leave out its wait. The cap holds the checkouts whose
  `lib.mjs` takes a slot; a checkout from before this takes none, is
  not counted and can still crowd the machine. What it replaced: the
  runner counted the machine's page-check Chromes with `ps` before each
  start, with no lock, so runners that counted at the same moment all
  started, each runner started at least one check whatever the count,
  and a check started without the runner was not held at all. Left
  out: one lock file around the count (taking it over from a killed
  owner races between two takers), and slots numbered 1 to 16 each
  made with an exclusive create (the same race, on a killed holder's
  file).
- **Timing rows.** Rows that press a few hundred ms after a change, or
  hold a cost under 8 ms, fail when the machine is short of CPU, from
  anyone's work: the page's own 13 ms of work ran at a p99 of 16 ms with
  about 13 checks on the machine, 26 ms at 22, and 265 ms at 24 with
  short checks starting often; pointer's cost rows failed with no other
  check of the run beside it while other work held the load at 50. The
  runner runs a check that failed on the lanes again alone, after the
  lanes, and reports each row that failed on the lanes and passed alone
  as a timing row, counted, not as a failure of the run. That holds
  only when both runs read the same files: the runner hashes
  `tools/pagetest` and the page's files as each run starts, and a check
  that passed alone after they changed (a builder mended it while the
  run went on) is reported as that, and writes no timing row. A check that
  needs a quiet machine says `// page-test: alone` (still-clock) and
  runs only in that tail. An alone run waits at the head of the queue
  of slots for a quiet one: until 3 other checks at most hold a slot
  (`QUIET_OTHERS`, a first number, not measured), and nobody takes one
  above that while it runs. So a row that fails alone too was not
  crowded out by the checks that take slots, and many runs failing at
  once slow every run. Each timing row is written to
  `timing-rows.jsonl` in the slots folder with the slots others held as
  its check started and as it failed, the checks waiting, the
  page-check Chromes on the machine and the load: the data to set the
  cap and `QUIET_OTHERS` from.
- **Measured and left out**: Chrome's flags against background
  throttling (`--disable-renderer-backgrounding` and the timer ones):
  the same cost rows failed with the same 15 to 26 ms medians, so it is
  not throttling; the load average as the gauge of room: here it read 60
  with the CPU 35% busy (the machine's file scanner and Chrome starts
  hold it up), so the cap counts checks instead; marking every
  timing-sensitive check alone: pointer, still-bless, still-wheel-keep
  and press-key-held passed on 8 and 11 lanes, and their serial tail
  would cost more than the rare rerun.

Adding a part:

- **Go.** A type and `Set<X>` in its own file in `internal/gui`, which
  calls `s.keep(emptied, s.render("<name>", ...))`; a feeder in its own
  `internal/ui` fork file with `feed(a)` (compare a small key, return
  when it matches; the clock is `a.threadPage.now` and `day`, never
  `time.Now()`) and `forget()`, and a line in `threadPageParts`
  (`partOf[*<feeder>]` finds it there for an action that needs it).
- **Page.** A slot in `index.html` if it needs one, and
  `slk.part('<name>', (html) => ...)` in its own script. A part that
  draws on messages registers in `slk.marks` with `clear()` and
  `apply()`, and finds messages in both columns.

Adding a view:

- **A view slk shows** (an app's Home, pins). Go: a row in `pageViews`
  (the `View`, the page's name, its title, `open` as Enter on its
  sidebar row with `KeepFocus`, and `off` when slk may refuse it); a row
  in `pageListViews` and its shape in `gui.viewIcons` if the list
  carries it; its part `view-<name>` as "Adding a part" says, whose
  feeder feeds only while `shownPageView` is its row and compares its
  rows before it renders; and an action for each of the view's keys
  with `workspaceTargets`, whose `do` starts with `refuseView`. Page:
  `views-<name>.js` pushing `{name, open, keys, more}` onto
  `slk.viewDefs` (the shape is in `views.js`'s header); `views.js` draws
  it, moves its selection, names its keys in the key line (those that
  apply to the selected row) and in All keys (every key of every view,
  from the mode's `all()`), and marks its row in the list.
- **A view of the page's own** (as search is): a script that builds a
  header and a body and calls `slk.cover({head, body, closed})` to show
  them in the conversation's column and `slk.cover(null)` to go back;
  `closed` runs when anything else takes the column. Its keys work only
  while the keyboard is in that column (`slk.col === channel`) and no
  layer is open (`slk.top()`), and a key the terminal gives a meaning
  keeps it there (`a` and `A` pass through the Inbox). With a
  row in the list (as the Inbox has): a `gui.ListView` from `listPart`,
  `slk.ownViews[name] = show` so the row's click and Enter open it, and
  its group in `allkeys.js`'s list.

## Pinned threads

A prototype in the page's t3 look: a sidebar of the Slack threads the
user pinned, ordered by what needs them, as T3 Code lists its agent
threads.
The slk look draws none of it. Built in packages; today the frame and
the rules exist, and every action on a pinned thread is refused.

- **The rules are one pure package, `internal/pinned`.** It reads no
  clock, cache or Slack: slk hands it what it knows (`pinned.Thread`:
  the stored `Pin`, the live `Facts`, the `Session`) and draws what it
  answers (`Order`, `WordOf`, `SentenceOf`, `ThirdLineOf`, `Notice`,
  `TabTitle`, `HerdrEntry`, `NextDue`).
- **A pin is a row of `agent_thread_marks`**, the table `:agent`
  writes, with nine more columns (`pinned_at`, `settled_at`,
  `auto_settled`, `unsettled_at`, `snooze_until`, `until_woken`,
  `woke_at`, `verdict_key`, `verdict_state`; times in Unix seconds, 0
  for none), so a thread marked with `:agent` is pinned and unpinning
  removes the mark. The migration copies `marked_at` into `pinned_at`
  once. `agent_thread_marks_version` holds one integer that moves with
  each write, so every slk sharing the cache sees another's change by
  reading it. Rejected: renaming the table (an older slk still running
  on the same `cache.db` would fail on it) and a table of its own (a
  thread would have two stored states, `:agent`'s and the pin's, that
  could disagree).
- **An older binary still works against the new table**: its
  four-column `INSERT OR IGNORE` fills the new columns with their
  defaults. Its rows have `pinned_at` 0, which a reader takes as
  `marked_at`, and its writes do not move the version, so other slks see
  them at their next load.
- **The code says "pinned thread"**, never "pin" alone: pins are
  Slack's pinned messages in slk (`p`, `PinsBookmarksService`).
- **The frame** (`index.html`, `look-t3-pinned.css`,
  `look-t3-pinned.js`): the `#pinned` slot sits left of the channel
  list and takes no room while empty, and always in the slk look. The
  frame's `data-view` is the view, one of `slk.pinned.views`: `thread`
  (the pinned sidebar and the open thread), `slack` (plain Slack: the
  list, the conversation and its thread) or `pick` (the picker). The
  frame is born in `slack` (its markup in `index.html`, before any
  script runs), so the sidebar shows from the first paint; that first
  state moves no keyboard, cursor or selection (`pinned.mjs` checks
  them against the build before it, in both looks and after Ctrl+E).
  It is born in `thread` when slk says a pinned thread is open as the
  page loads (`internal/gui/firstview.go` puts that in the markup it
  serves): a reload of the tab then shows the thread and its session,
  where it came back in plain Slack with the thread in a side column.
  slk keeps no view, so a pinned thread the reader had open in plain
  Slack's side column also comes back in the thread view
  (`TestServerServesTheFirstView`, `tools/pagetest/reload-view.mjs`).
  Rejected: the page keeping its view in the browser's storage (a tab
  the browser did not keep, and the app's window after its restart,
  would still come back in plain Slack).
  After that `slk.pinned.view(v, since)` is the one way to change it;
  with none the frame is what it was before pinned threads. A view
  hides the columns the keyboard and the cursor may be in, so it
  changes as the selection does: inside the reader's act, or with the token of the
  request whose answer asks for it while the reader did nothing since
  (`slk.may`); otherwise it changes nothing and says so (`false`).
  `static.mjs` fails on any other write of a `data-view`, a script's
  first write at load among them. `late.mjs` walks every arrival under
  each frame view that hides the conversation's column (the thread
  view, the reader going on in its sidebar), found by showing each of
  `slk.pinned.views`, and fails on one it has no walk for. `h` and `l`
  (`columns.js` `places`) skip a slot the view hides, judged by its
  column, so a cover of the page's own inside the conversation's column
  (search, pins, the Inbox) leaves the column a place.
  `slk.pinned.keys` holds the design's keys, one line each.
  `tools/pagetest/pinnedframe.mjs` checks the frame in both looks, and
  the view against a script, a stale token and a live one.

Each package below owns its files: another package changes one only
after telling its owner. Every package calls `internal/pinned` for
every order, word and time, and keeps `docs/fork.md` to its own heading.

### Rules (P1.1, built)

Owns `internal/pinned`. Imports only the standard library.

### A thread and its session show one status

A pinned thread and the Claude Code session beside it are one unit with
one status, because the reader looks at the two as one piece of work: a
thread whose Slack side is quiet is not idle while its session works.
Only the status is one. The session keeps its own word on the header's
chip, the panel and the sessions list, and nothing else of the two
merges.

`pinned.UnitKind(hasSlack, slack, session)` (`internal/pinned/unit.go`)
is the rule, a pure function of the word the Slack thread has alone
(`slackWord`) and the session, by the first that matches:

0. **He parked it.** His snooze or his settle stands at read time,
   whatever either side does. An ask from either side brings it back by
   a write (below).
1. **Either side needs him.** A session with a permission question open
   is Waits for you: it is stuck until he answers. Else Slack's own
   Waits for you or Mentioned you stands, also while the session works
   a turn.
2. **Either side works** (Slack's agent, or the session on a turn):
   Working, in the Working shelf.
3. **A turn of the session ended and he has not opened the thread
   since**: Done, the word and check a thread wears when Slack's agent
   finished, ranked with the rows that have news, until he opens the
   thread. It stands over unread replies and the time, under Woke.
4. **Else the Slack thread's own status.** A session that is between
   turns (Following) or that he stopped changes the unit's time
   (below) and nothing else.

`WordOf`, `SentenceOf` and `GroupOf` read it, so the row's word and
mark, the shelf or list it sits in, the sentence under the header, the
count in the tab's title, herdr's entry, the picker's preview and the
word on a channel's replies line all follow. The row says which side
needs him on its third line, the writer in bold before what is asked:
"Session:" for the session's ask, the agent's name ("Claude:") for
Slack's agent's, a mention's writer for a mention. When both need him
the session's ask shows first, and Slack's once he answered it.

The header's sentences name each side one way, so the session's chip
can say another thing than the sentence without reading as a second
status: Slack's agent is "Claude in Slack" (its name, then "in
Slack") and the session "your Claude Code session". "Waits for you.
Claude in Slack asked you a question at 9:52 AM." beside a chip that
says Working; "Working. Your Claude Code session has been working
since 9:58 AM."; and while both work, "Working. Claude in Slack and
your Claude Code session have been working since 9:58 AM.", the
earlier start.

**The unit has one time of newest activity**, `pinned.ActivityAt`
(beside `UnitKind`): the later of the thread's own (a message, his pin,
a wake, a verdict; `slackActivityAt`) and its session's. The session's
is when its work or its question began, and between turns or stopped
the end of its last finished turn (`Session.TurnEndAt`). Every reader
of a thread's activity takes it: the idle age on the row, the sentence
with nothing pending ("Your Claude Code session finished a turn at
10:05 AM." when the turn is the later, else "Nothing new since..."),
the order of the list and of the Working shelf, the tie among rows
that need him, and the seven quiet days before slk settles a thread.
So a thread he opens minutes after its session finished does not read
"1d" and "Nothing new since yesterday". A working session counts from
when its state last moved (the turn's start, a question, his answer),
not from each step of the turn: rows of working threads would trade
places as their sessions ran.

The status is worked out when the row is drawn. What slk stores of the
thread's Slack side (the judge's verdict) and what the judge is asked
do not change, and nothing more is sent to Slack or to the model. A
session's change reaches the row through `followChanged`, which every
change to a transcript calls, a turn's start and end among them
(`TestUnitStatus_ATurnStartingAndEndingRedrawsTheRow`). The thread that
is open keeps its row's slot while it is open, as before
(`pinned.Held`): its word changes in place, and it takes its new place
when he opens another thread. The status now changes at every turn of
a session, so the line under the thread's title is one height whatever
it says (`threadstate.css`: no message moves when it changes), and
every turning arc on the page turns in step (`spin.js`).

**Both sides bring a parked thread back the same way.** When a
session's state moves, `sessionMoved`
(`internal/ui/threadpage_unitstatus_fork.go`, one line in
`claudeEvent`) does two things:

- *The session starts to ask*: `pinned.Returns(SessionAsked)` lifts his
  snooze or settle in the store, as `AgentAsked` does when a verdict
  says Slack's agent asks him and `MentionArrived` when a mention
  lands. `Returns` named the session's ask from the start, and nothing
  fired it. So a parked thread comes out among the rows that need him
  when either side asks, stays in his list once he answered, and he can
  park a thread again while it waits for him: a question that was open
  when he parked it stays parked with it, either side's.
- *A turn ends* (the session goes from working or asking to
  Following): the time is kept on the thread's entry
  (`sessionTurnEndAt`, `pinned.Session.TurnEndAt`), the unit's newest
  activity. *While the thread is not the open one* it is kept again as
  its Done (`sessionDoneAt`, `pinned.Session.DoneAt`), cleared when
  slk's thread panel shows the thread (`notePinnedOpen`, where "Woke"
  is cleared).

Only news counts: an event of the replay that follows the host's
welcome (its number is at most the count the welcome names for the
run) is one the session made before, which he may have answered or
seen in another slk, so it lifts no snooze, marks no Done and is no
turn's end: slk's clock at a replay is not when the turn ended.

**A thread with no Slack thread** (`Key.HasSlack`, "A thread with no
Slack thread") has no word of Slack's for rule 4 to fall back to. Its
status is its session's alone: Waits for you when it asks, Working
when it works, Done after a turn that ended unseen, and idle the time
since its activity, as a quiet Slack thread reads. His parking, and
the Woke after a snooze, stand as for any thread. Nothing shows such a
thread on the page yet; the step that does has two things to settle:
after a restart of slk its activity is its pin's again (the end of a
turn is kept in memory), and its Done has nothing to clear it, because
slk's thread panel never shows it.

Limits, on purpose:

- Work lifts no snooze and no settle, the session's any more than
  Slack's agent's.
- Work a session leaves running after its turn ended (a background
  command, an agent) does not count. slk knows of it ("What the session
  runs in the background", `claudesession.WorkState`) and
  `pinned.Session` does not carry it yet. When it does, it joins rule 2,
  with a sentence of its own to word: the session's "working since" is
  a turn's.
- The end of a session's turn, and the Done it leaves, are kept in
  memory: a restart of slk forgets them, and a turn that ended while
  slk was not running is not counted. The unit's time then falls back
  to the thread's own, and the row reads as it did before this rule
  (its newest message's age, "Nothing new since..."). Slack's Done is
  read from Slack's last-read mark, so it outlives a restart. Keeping
  the session's would take a column on the pinned thread's row; the
  host's events carry no time of their own.
- An ask that began while this slk was not connected to the host does
  not bring a parked thread back when slk takes the session up: slk
  cannot tell it from one he parked the thread over. The sessions line
  at the sidebar's foot still counts it first.
- A halted session, which no host reports today, keeps the place it
  had: among the rows that need him, under his parking, and
  `SessionHaltedEvent` is still fired by nothing.
- A mention that arrives while slk is still checking the thread keeps
  the row among those that need him under the word Checking, while its
  session works as with no session (`unitKind`): a row's word says why
  it is where it is (`kindsbygroup_test.go`). The session's chip says
  it works.
- The Inbox is not part of it: the t3 look leaves pinned threads out of
  the Inbox, and only a pinned thread has a session.

Rejected: a second mark on the row for the session (the row would say
two things; `pinned.ShowsSessionMark` is still drawn by nothing);
storing the combined status (two stored states that can disagree, and
a write at every turn); Working over Slack's needing him (a question
from Slack's agent would sit folded under Working for as long as the
session ran); showing a parked thread among the rows that need him at
read time while its session asks, back on its shelf once he answered
(built first: it differed from Slack's side, whose ask lifts the
parking for good, and he could not snooze a thread whose session
asked, since the row came straight back); a new word for a finished
turn ("Completed"), where Done and its check already say an agent
finished and he has not looked.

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
  here two are such: the picker's pin (`pin-thread`) and the command
  line (`command`, for `:agent`). The wait is for the store's answer;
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

### What a pinned page package must use

`pinned.js`, `picker.js` and `threadstate.js` hold the page's rules as
every script does ("One rule per class, not per case" in the page's
section): each move below has one function, and
`tools/pagetest/static.mjs` fails on a script that goes around it.

- Change the frame's view: `slk.pinned.view(v, since)`
  (`look-t3-pinned.js`); it answers `false` when it may not.
- The design's keys: `slk.pinned.keys` (`look-t3-pinned.js`),
  registered with `slk.key(keys, fn, help)` or `slk.action({...})`
  (`page.js`).
- Show a part: `slk.part(name, apply)` (`page.js`). Every part applies
  inside `slk.watchTyping`; a field that writes to a target names it
  with `slk.writesTo(field, target)` (`page.js`).
- Move the cursor: `slk.cursor(el, since)`, and the caret in the field
  that has it, `slk.caret(el, start, end, dir)` (`page.js`).
- Select a message: `select(el, since)`; move the keyboard's column:
  `slk.focusColumn(col, since)` (`select.js`).
- Own a keyboard list (the sidebar's rows, the picker's lists, a
  menu): `slk.rows(name, rows, key, { wrap, mark })` and its
  `kb.set(el, since)`, `kb.move(d)`, `kb.mark()` (`page.js`).
- Whether the page may move anything now: `slk.may(since)` (`page.js`).
- Post with a token: `slk.post(action)` (`page.js`), which takes the
  request's own token; `slk.act(a, msg, fields)` for an action that
  needs only its message; `slk.track(id, settle)` for where it stands.
- Register a late arrival (an answer that opens, selects or moves):
  `slk.late(name, { asks })` (`page.js`), then its `since()`, `of(id)`,
  or `ask()` for an ask that is no post.
- Run an action: `slk.runAction(a, drawnFor)` (`page.js`); the message
  an action acts on now: `slk.target.message()` (`target.js`).
- A field that shows what slk found for its text (the picker's
  search): `slk.results(el, text)` (`page.js`).
- Open a layer for a row: `slk.layer({ name, rank, open, el, mode,
  target, close, inPlace, repeats })`, ranks in `slk.rank`,
  `slk.keepField(layer, panel, field, close)` and `slk.endBy(e, layer)`
  (`page.js`); its placement by the message it targets,
  `slk.placeLayer(layer, { hang, right, scroll })` (`target.js`).
- Ask a question: `slk.ask.kind(name, { over })` once as the script
  loads, then `ask({...})` (`ask.js`).
- Say something: `slk.toast(text, kind)` (`toasts.js`): kind `'done'`
  for what an action did (a toast), `'refused'` or `'failed'` for why it
  did nothing (the key line).

The checks that walk a package's new things by themselves:
`static.mjs` (every script in `internal/gui/assets`), `hold.mjs` (every
part the server names, `partX = "name"` in `internal/gui`, swapped for
nothing under the reader's typing), `targets.mjs` (every key in
`slk.keys` and `slk.actions` under every view and cover) and
`hints.mjs` (every key line hint of each kind of message the stub
shows). The checks that walk a registry but fail until the package adds
its case by hand: `late.mjs` (`things`, one per `slk.late`),
`rows.mjs` (`cases`, or `once` with the reason, one per `slk.rows`),
`results.mjs` (`cases`, one per `slk.results`), `layers/setup.mjs`
(`layers`: an opener and the layer's own keys, which `layers-keys`,
`layers-alike`, `layers-review`, `layers-mods` and `layers-held` walk),
`menus-outside.mjs` (`ways`: how the mouse and the key open each menu), `targets.mjs`
(`openers`, one per layer with a `target`), and
`questions-answers.mjs`, `questions-lost.mjs` and `questions-late.mjs`
(`openers` in `questions/stub.mjs`, one per `slk.ask.kind`). For slk to
draw a new part with something in it under the typing, `hold.mjs`
needs its HTML in `slkDraws`. `lib.mjs`'s stub serves
`fixture/pinned/day.html` as the `pinned` part unless a check serves its
own (`''` for none), so every check runs with the sidebar on the page in
the t3 look; a check that measures a column or the key line takes the
sidebar's width from `#pinned`.

### The sidebar on the page (P1.4)

Owns `internal/gui/pinned.go` (the view types, `SetPinned`,
`renderPinned`, the seven actions on a pinned thread),
`internal/ui/threadpage_pinned_fork.go` (`pagePinned`, `pinnedPart`,
`buildPinned`, `refusePinnedTarget`, `showPinnedNotice` and the seven
`do` funcs), `pinned.js`, `pinned.css`, `tools/pagetest/pinned.mjs` and
the fixtures in `tools/pagetest/fixture/pinned/`, which
`TestPinnedSidebarFixtures` writes from slk's own rules
(`-args -write-fixtures`) and fails on when they drift.

slk decides, the script draws. Go orders the rows (`pinned.Order`),
words them (`WordOf`, `ThirdLineOf`), ranks them (`data-rank`: needs,
news, quiet, shelf), groups the shelves, cuts Settled into chunks of 10
then 25, names the snooze menu's items and their times, the tab titles
and the notice. The script keeps only what is the reader's: which shelf
is open (one at a time), how much of Settled shows, where the keyboard
is, and the menus. A rank reads without colour: a needs row is bold on
a ground of its own with a shape beside its word, news is bold, quiet
is regular, a shelf's row is smaller and grey.

The part is fed only while a page reads, keyed on `pinnedView`'s third
value, the minute, the team, the open thread, the notice, the inbox
count and whether slk is offline: a cursor move in slk sends nothing (`TestPinnedSidebar_APinnedReplyFeedsThePartACursorMoveDoesNot`).
`BenchmarkPinnedSidebarFeed` builds and renders 50 pins.

Safety. `pinnedTargets` refuses a thread of another workspace or one
not pinned before a `do` runs; `open-pinned-thread` is refused while
the terminal is busy where the open would undo something
(`pageThreadBusy`) and keeps slk's focus; `undo-thread-move` acts only
for the thread its notice named and only while the row is as the move
left it (`undoPinnedMove`). The page never sends a time: a snooze names
the menu's item (`1h`, `3h`, ...) and slk turns it into a time.

Keys and the frame. The frame is born in the Slack view, so the sidebar
shows from the first paint, with the keyboard where it was before
(`pinned-at-load-<width>.png`). `h` at the channel list's left edge
(`columns.js`) stops at the sidebar and puts the keyboard on the open
thread's row. Under 900 px the sidebar shows beside one column, the
keyboard's (P1.5, which replaced this package's rule that gave the
sidebar's room to the channel list there). A
thread zoomed full screen keeps the sidebar and fills the room right of
it (`zoom.js`). The tab's title follows
`pinned.TabTitle` for the view at any width. A column's own keys
(the Inbox, search, pins, a view, the App Home tabs) are off while the
keyboard is in the sidebar, as while it is in the channel list. In the
sidebar: `g g`, `j`/`k`,
`G`, Enter (open, or fold a shelf), `e` settle, `w` snooze (its menu)
or wake, `f` unpin, `[`/`]` previous and next thread, Esc back to the
thread. `[` and `]` are also actions in the thread view. `e` is free in
slk's terminal; the other keys are under "Key collisions kept on the
fork's side".

A hovered row, and the keyboard's row, shows two buttons of its own
left of its "…", as T3 Code's sidebar shows Snooze and Settle on a
hovered thread: Snooze (Wake on a snoozed row), which opens the snooze
menu at the button, and Settle (Un-settle on a settled row), one click.
Go draws them from the row's menu items (`pinnedRowActsHTML`), and a
click runs the path of the key the menu item names (`w`, `e`), so
Undo, the notice and slk's refusals are the same; it opens no thread.
Unpin stays in the menu and on `f`: it is the move that loses
something. Each is named with its key ("Settle (e)") in its aria-label
and title, and takes no Tab stop. They sit on the title's line, which
gives them its room, so a needs row's word on the top line stays
readable. Like the "…" they are in the page all along, unseen and not
pressable until shown, so the still rule treats them as it treats the
"…": a click at once after the hover acts, and one on a button slk
moved under the pointer (a reorder, the row above leaving after a
settle) is refused for the still time (`row-actions.mjs`). Rejected:
the buttons in the top line's time slot, as T3 Code has them (on a row
that needs the reader they would cover its word); buttons put in the
page on hover (each would be a new control to the still rule).

The menus (Snooze until, a row's "…", the sessions list, a thread's
group menu, a group's menu) are `slk.layer`s of rank menu
drawn in `body`, placed by `placePinnedMenu(el, anchor)` in
`pinned.js`. Each is named in full where it registers (`pinned-snooze`,
`pinned-row`, `pinned-sessions`, `pinned-groups`, `pinned-group`) and
has its row in `outsidePress` (`page.js`): a click outside one closes it
and does nothing else, as for every menu. `placePinnedMenu` is one
of the placers still to fold into `slk.placeLayer({ beside })`
(`tools/pagetest/placers/table.mjs`).

The notice of a move (settle, snooze, wake, unpin, pin) is a toast in
the window's top right corner, 12 px under the column headers and the
open thread's line under its header (`place` in `toasts.js`, each
frame while a toast shows: that line holds Un-settle or Wake at its
right), 16 px in,
at most 360 px wide, where T3 Code shows its toasts, drawn
by `pinned.js` from the part's hidden `.pn-notice` into the stack every
toast shows in (`#toasts`, "Confirmations are toasts" below); the
sidebar shows none, so its rows never move for one. It stays 5 s from
its first showing, twice a plain toast's time since its Undo is to be
read and reached, held while the pointer is on the stack (T3 Code's
toasts pause on hover), goes at once by its close button or its Undo,
and a newer notice takes its place (slk keeps one notice, the newest
move's); one there when the page loads does not show. It rings its row (or the
folded shelf's header) for 2.4 s. It is two lines, the same for every
move (`pinned.Notice`): what happened, ending where the thread is now,
in the strong ink ("Back in your list", "Snoozed until Tomorrow",
"Unpinned"), over the thread's title, muted and cut past two lines.
Undo names its key, `u`, which works wherever the keyboard is but a
field or a layer, while a toast with Undo shows. It takes no Tab stop
and never the cursor. The still rule treats it as the hold's banner:
`measure` counts what it covered as just uncovered when it goes, its
Undo (a new control, its `data-move` its notice's) is refused for the
still time after it shows or another notice takes its place, and `u`
then says "The notice just changed" (`slk.keyStill`), so neither ever
undoes a move the reader did not read (`notice-toast.mjs`). It only
fades in: a slide would move its Undo and hold it for the slide's
length too. Its corner: the top right below the headers holds message
text, the Claude Code panel's talk or the thread's day line, and none
of the controls that matter (the header's, the thread line's
Un-settle, the panel's Stop, Allow and Deny, the box's Send, the "slk
stopped" notice at the top middle), measured at 1440, 1100 and 760, in
both views. At a fixed 64 px it covered the thread line's Un-settle.
Rejected: the notice in the sidebar's foot (it read as one more row and
moved the list); the bottom right corner (Allow, Deny and Send sit
there); a second notice with Undo beside the first (slk keeps one
notice, and Undo of an older move from a toast under a newer one is a
press on the wrong move).

**Confirmations are toasts** (`toasts.js`, `toasts.css`,
`confirmations.mjs`, `toasts.mjs`). What an action did ("Copied the
link to this message", "Marked as a", "Forwarded to #launches", "Sent
to Fixit", "Theme: Dark", what slk's command line and header commands
answer, what slk says in its status bar about the page's action) is
said one way: `slk.toast(text, 'done')` shows a toast in the stack the
pinned move's notice shows in, with its look. Before, each showed where
its script put it (a grey line under the message for 2.5 or 4 s, a line
under the header or the list for 6 s, the profile card's own line, the
key line for 4 s), small and easy to miss, and a line under a message
moved what stood below it when it came and when its timer took it
away. Now nothing in the page moves for a confirmation, and no script
clears a note by a timer.

- **One life.** 2.5 s, held while the pointer or the keyboard is on the
  stack, and each has a close button ("Dismiss", inside its box). Two
  kinds stay longer, each for a reason: the pinned move's, 5 s, for its
  Undo, and slk's own words, 4 s, since some are failures. No key
  closes a toast: `u` is Undo's, and a toast takes no Tab stop and
  never the cursor. The pointer holds the stack only once the reader
  moves it there (`slk.pointerMoved`, `.pointer-on`): a toast that
  comes under a pointer at rest would otherwise stay until he moved
  the pointer away.
- **One at a time.** A later confirmation takes the place of the one
  that shows, with its own time: the corner never says what a later
  action made untrue ("Copied the link" after the text was copied
  since), and a run of actions never grows a pile over the messages.
  The same words said again while they show start that toast's time
  again. The still rule knows a toast by its box (`measure`,
  `page.js`), so what one uncovered by going or by moving counts as
  just uncovered.
- **A failure is never replaced by a confirmation.** The page cannot
  tell which of slk's own words are failures (the toasts part carries
  no kind; `ToastMsg` is text only), so each is held as one: slk's
  word has a card of its own kind, which only a later word of slk's
  replaces, and a confirmation goes under it. In the key line a
  confirmation waits for a word that is a refusal, a failure (its
  kind) or slk's own to go, then shows.
- **Two toasts at most**, the later under the earlier, 8 px apart: of
  the pinned move's toast, slk's word and a confirmation, the
  confirmation gives way. One that would come as the third is said in
  the key line; one that shows when the third comes is taken away
  (the reader has seen it).
- **The words.** The first sentence is the title, in the strong ink,
  without its full stop (slk's words end in one, the page's own do
  not); what follows sits under it, muted, as the thread's title sits
  under a pinned move's words. A key the words name is a key cap, as
  in "Undo `u`" beside it: `slk.toast` takes words, or a list of words
  and key caps (`slk.keyCap`), so "Marked as `a`" does not read as a
  sentence cut short. The key line, in the slk look, says the same
  words plain.
- **What it covers.** The corner holds none of the controls that
  matter (above). A message's bar is the exception: in a thread that
  reaches the corner, the first message's bar sits there. So where a
  bar (the selected message's, or that of the message under the
  pointer: one shows at a time) or the control the reader pressed with
  the pointer stands in the stack's place, the stack starts 4 px under
  it (`place`, each frame while a toast shows): its top edge then falls
  between the message's name and its first line of text, and it hides
  whole lines instead of slicing one. Its place is where those stand
  now: it steps down for a bar that opens under it and back when that
  bar goes, never while the pointer is on it.
- **Never where a menu or a dialog is open.** A toast of these and an
  open layer (`slk.layers`) are never in the same place: a toast there
  covers a row of what the reader opened and takes his press on it. A
  layer he opens where a toast shows takes the toast away (`watch`,
  each frame); a confirmation or a word of slk's that comes where one
  stands is said in the key line instead, as the slk look says it, for
  the key line's time. So "Copied the email" shows as a toast beside the
  profile card it came from where the two do not meet (a 1440 px
  window), and in the key line where they would. The pinned move's
  toast is not taken away, since its Undo would go with it: it is out
  of sight while the layer stands where it is (`.under-layer`, its
  place kept) and back when the layer goes, for what is left of its
  5 s. `u` undoes nothing while a layer is open, as before: the layer
  has the keys. Its return counts as newly shown for the still rule.
- **Read aloud once.** The stack is one polite live region
  ("Notifications"); no toast in it is a live region of its own.
- **What stays where it was.** A refusal or a failure stays where the
  reader acted (under the message, the header or the list, in the menu)
  or in the key line (`slk.toast(text, 'refused')`), which mirrors slk's
  status bar and covers no control. What lasts while something is so
  ("Getting the link from Slack…", "Saving the thread…", a draft's
  state) stays in place, and so does "Saved <file>. Download" under the
  thread's header: it holds the file's link for 30 s. The slk look
  draws no toasts in the corner (it has no pinned sidebar and no
  notice either): there a confirmation shows in the key line.

Rejected: a toast kept over a layer that was open when it came (built
first: slk's "Marked unread." covered the key of the More menu's first
row); a stack of confirmations, one under another, three at most
(built first: the third covered the bar of the message just acted on,
and the upper ones went on saying what was no longer so); T3 Code's
deck (toasts collapsed behind the newest, opened on hover), since a
confirmation gone in 2.5 s is read at once or not at all; a stack that
keeps the place it stepped down to (not built: each bar the pointer
then crossed would push it one message further down the thread); 12 px
under a bar (built first: its edge cut a line of text through the
middle); a toast beside the
control that was pressed, as T3 Code shows its "Copied" (most
confirmations here come from a key, with no control to stand beside);
`u` undoing the move while a menu is open, the key line saying so (not
built: an open layer has the keys, so `u` would need a way past every
layer, and a menu may give `u` to a row of its own; the toast coming
back is one class).

The list scrolls only to bring a row into view, by the smallest move
(`reveal`), so a row that shows never moves it; slk drawing the part
again keeps the reader's scroll. Scrolled from its top, the list draws
a hairline under the "Pinned" label, over the row it cuts.

For P1.5 and P1.6: `slk.pinnedList.enter(key, since)` puts the
keyboard on the row "C/ts" (no key: the open row, which is how Esc in
the open thread comes back to it), `leave()`, `active()` and
`shown()`; `slk.pinnedList.snooze(key, anchor)` opens the snooze menu
for the row "C/ts" placed under `anchor`, an element outside the
sidebar (the open thread's header, P1.6), and the menu snoozes that
row's thread whatever slk opens meanwhile; the open row is slk's (`data-open` on `.pn`, `aria-current`
on the row; Go sets it from the thread panel); a notice goes through
`showPinnedNotice(gui.PinnedNotice)`, its `What` and `Title` from
`pinned.Notice`, and draws as the toast `#pn-toast`; a new frame
view goes in `slk.pinned.views`, and one that hides the conversation's
column needs its walk in `late.mjs`'s `frameViews`; the nav row New thread calls `slk.pinned.newThread()`
when P1.5 defines it; `.pn-sessions[data-slot=sessions]` is empty for
the sessions shelf.

Rejected: sorting or grouping in the script (two orders could
disagree; `pinned.mjs` fails a script that reorders); a time from the
page for a snooze (the page's clock and slk's could differ); a notice
over the list (it covered the row it was about); the frame's first
view set by a script at load (a write outside the one way to change
it; the markup sets it before any script runs); a fade under the label
for a scrolled list (with the smallest move, it faded the top of the
row the keyboard was just brought to).

Limits: the row menu opens from "…" only, not a key; the snoozed and
settled moves from the open thread's own keys, and "the same key
undoes", are P1.6's; a move refused because the thread is not pinned
is refused twice over (`refusePinnedTarget`, then `pinnedMove`), so
switching off the first leaves the moves refused by the second. The
sidebar's keyboard is the page's own state, outside the place the
keys hold on (page.js `keyboardAt`): when slk takes away the row it is
on, no row is the keyboard's and Enter, `w` and `s` act on nothing, as
in every list, but the keys do not hold; his next `j` or `k` lands on
a row he then sees (rows.mjs).

### Thread groups

The reader puts pinned threads into named groups, as T3 Code's sidebar
does with its thread groups: in the t3 look a group is a header (chevron,
icon, name, count) over its rows, indented on a hairline. Enter or a
click on the header folds it; a folded group shows the open thread's row,
as a folded shelf does, and in place of the count the word of its
loudest member with that word's shape, on that row's ground when it
needs the reader (of members equally loud, the first that needs him,
else the one with the newest activity, wherever he put its rows). `T`
on a row opens its group menu (the workspace's
other groups, New group…, Remove from group; also "Add to group…" or
"Move to group…" in the row's "…"); `T` on a header, or its "…", opens
the group's menu (Rename…, Icon…, Ungroup…, which asks first in the
menu's place, `y` / `n`). New group…, Rename… and Icon… open a one-line
field; a typed name that matches a group (case ignored) joins it. A row
of the list and a group's header drag with the mouse to a place the
reader picks ("A place given by hand" below). The slk look and the
terminal show no groups.

- **Where a group sits.** `pinned.Order` still ranks every thread;
  `pinned.Blocks` then draws each group's list members together, at its
  first member's place (its most urgent), or at the open thread's place
  when that is a member, so the row being read does not move when a
  sibling turns urgent. A grouped thread whose agent works stays in the
  list (`Order` keeps it out of the Working shelf), so a group does not
  split while it works. Snoozed and settled members stay on their
  shelves, flat, their group's icon and name on the row's top line.
- **The rules on a name and an icon** (`pinned.ThreadGroupName`,
  `ThreadGroupIcon`): a name is trimmed and cut to 80 characters, and
  one with a control character or a line or paragraph separator is
  refused, and so is a name that shows nothing (only format or default
  ignorable characters) or holds a bidi embedding, override or isolate
  control; an icon is one emoji (a keycap too) or one or two letters or
  digits, 16 characters at most, drawn in the text's ink, never a
  colour, and clipped at 28 px. slk refuses a page action that
  breaks them, and says why.
- **Store** (`internal/cache/pinnedthreadgroups_fork.go`). Additive:
  `agent_thread_marks.thread_group` (0 for none) and the table
  `pinned_thread_groups` (ids never reused). Every group write goes
  through `writePinnedThreads`, which writes first so it waits for another
  slk's write rather than fail, and moves the version once and every
  slk sharing the cache reads it at its next poll; a rename is one row.
  `SavePinnedThread` writes `thread_group` and `place_at` on an insert
  only, so a settle, a snooze or their Undo never changes a thread's
  group or place, and Undo of an unpin puts the thread back in both;
  `PlacePinnedThread` is the one write of the two. An older slk's
  statements name their columns: its upsert leaves the group, its
  insert writes 0, its unpin deletes the row and the membership. A
  group with no pinned thread is not listed, and the next write of a
  thread's place, of a new group or of an ungroup deletes it (the write
  that emptied it keeps it, for that move's Undo). That next write may
  be another slk's, and a build from before the row was kept deletes it
  with the move itself, so the Undo's own write,
  `PlacePinnedThreadBack`, carries the group as the move's record holds
  it and makes the row again when it is gone: the same id, name, icon
  and place.
- **slk** (`internal/ui/pinnedthreads_groups_fork.go`). The groups load
  and reload with the pins; a thread whose group slk does not know draws
  ungrouped. Moving a thread in or out of a group, Ungroup, a rename and
  an icon change slk's state at once, then write, then read the store
  again; a new group draws when that read lands. A thread moved in or
  out of a group, from the menu or by a drop, shows the notice the other
  moves show ("Moved to Kiosk launch", "Moved out of Kiosk launch") with
  Undo: both end in one function (`placePinnedThread`), and New group…
  shows the same notice at once, before the store names the group.
  Ungroup, a rename and an icon show none. The store's side is an
  optional interface (`PinnedThreadGroupService`), so a store without it
  refuses every group action.
- **The page** (`pinned.js`, `internal/gui/pinnedgroups.go`). Whether a
  group is folded is the page's own, kept in a cookie by workspace and
  group, as the look is. The field's keys are its own (no letter is a
  sidebar key), and the Enter that ends an input method's word saves
  nothing. A header or row slk draws in a new place is refused for
  400 ms, and a group menu or the field that closes uncovers what it
  covered. The reader's own fold is judged as the reader's shelf toggle is: the
  header now reads otherwise and the rows below it moved, so each waits
  the still time (still rule A) (`tools/pagetest/groups.mjs`).
  Ungroup has no Undo, so its question opens on "Keep the group" and a
  key on "Ungroup" within the still time of the question is refused
  (`slk.keyStill`); a key on the row or header within 400 ms of the
  field giving the keyboard back (a second Enter) is refused too.
  A member row has a row's own Snooze and Settle buttons; a header has
  none, as no move acts on a whole group. A header's words take its
  whole width and give way to its "…" only while it shows, as a row's
  title does.
- **A place given by hand** (`internal/pinned/place.go`,
  `internal/ui/pinnedthreads_place_fork.go`, `pinneddrag.js`). The reader
  drags a row of the list, or a group's header, to a slot between two
  rows; a row dropped on a group's header or between its rows joins the
  group, and one dropped outside leaves it. What is stored is one time,
  `place_at`, on the pin or on the group (Unix nanoseconds, 0 for none;
  `agent_thread_marks.place_at`, `pinned_thread_groups.place_at`), on
  the scale the list already sorts by: a row sorts at its place when it
  has one and at its newest activity when it has not
  (`pinned.ListAt`), and a placed group's rows sort together at the
  group's place, each at its own among them. A drop between two rows
  stores the time halfway between theirs, at the top of the list the
  time of the drop, at the end a second under the last row
  (`pinned.PlaceBetween`). So one drop writes one row, every row the
  reader never placed keeps flowing by activity, and with no place
  stored the order is what it was. A place lasts until the row is
  dropped again or its menu's "Put back in activity order" gives it up
  (on a group's menu too); a reply in a placed row no longer lifts it.
  The rows that need the reader stay above the list in slk's order
  whatever is stored, and a group with such a row still rises: a place
  does not bury "Waits for you". A drop there is kept for when the row
  needs him no longer, and the notice says so. One case does draw such
  a row under rows of the list, by a rule older than places: a group's
  block is drawn where the open thread's row is when that row is a
  member (`pinned.Blocks`, so the block of the thread being read keeps
  its place). So with the open thread's row dragged into a group that
  holds a row that needs him, the whole group is drawn at the open
  row's slot, among the list's rows, while that thread stays open.
  - *The page names rows, never a time.* `place-thread` carries the
    group and the keys of the rows over and under the slot;
    `place-thread-group` the same for a group. slk finds the slot in the
    list as it draws it now and refuses the drop when the two are no
    longer neighbours ("The list changed. Drag again."), so a drop aimed
    at a list that moved lands nowhere. It also refuses a slot among the
    rows that need the reader (a slot between rows: a drop on the header
    of a group that holds such a row joins the group, under its rows
    that need him, and the page gives that header no slot over or under
    it, so its whole height takes the row), a row on a shelf, a group whose every
    row is on one (its drop and its "Put back in activity order": no
    header draws to ask either from, and the notice would have no row
    to ring or to undo by), and a drop while the order is frozen after
    a socket gap.
  - *Two rows with no time between them* (under two nanoseconds apart:
    about forty drops into the same gap) still take the drop:
    `pinned.MakeRoom` gives the entries beside the slot new places that
    keep their order, and the store writes them with the drop in one
    transaction or writes nothing (`PlacePinnedThread`'s `room`). It
    moves entries the reader placed, the fewest that reach a gap with
    time to spare, under the slot or else over it, so a row he never
    placed keeps following its activity; only between two rows he never
    placed that sort at one time does it place the row under the slot.
    Undo gives each of them its place back where it still holds the one
    the drop gave it.
  - *The write rule.* The release posts from inside the press's own
    `pointerup`, an event of the reader's press act, so `slk.mayWrite`
    passes with no exception; `pointermove` only draws. slk drawing the
    list in another order while the button is down ends the drag with
    the same words and nothing sent; a draw that leaves the order as it
    was (the minute's tick) keeps it, and the release is then still the
    drop: once a press is a drag, the page's press gate judges neither
    its mouseup nor its click against the row it pressed
    (`slk.pressDrags`), so new words on the held row (its age, a reply)
    do not make the release say "The page moved. Click again." Esc, the
    window losing the focus or changing size, and the browser taking the
    pointer away (`pointercancel`) end it too. The click the browser makes of the
    release is swallowed, so a drop opens nothing; a press that moves
    under 6 px is the click it always was (T3 Code's distance). Only the
    mouse drags: a finger scrolls (`tools/pagetest/sidebar-drag.mjs`).
  - *What shows.* What is held stays in its place, dimmed in a dashed
    box (a group is one box round its header and its rows), and a chip
    with its title sits at the pointer's height, 8 px past the sidebar's
    right edge while the pointer is over the sidebar, so it covers
    nothing of the list, and 12 px to the right of the pointer past that
    edge (to its left near the window's right edge). The slot is a blue line
    with a ring at its left end, inset when it is inside a group; a
    group that would take the row has a 2 px blue box, the same open or
    folded. Where a release would do nothing the pointer is the no-drop
    sign and the chip is at half strength. Letting go among the rows
    that need the reader says why nothing moved, in the refusal's place
    and words; over a shelf or off the sidebar, and on Esc, nothing is
    said. While a row is held the key line names Esc Cancel alone (what
    it still said of an earlier move goes when the drag starts), the
    keys of the sidebar and of the columns do nothing, and no row or
    header shows its hover buttons, so every title keeps its resting
    width. After a drop into
    a folded group the ring is on the group's header, and after a
    group's own drop it is round the whole group, in the box the group
    had while it was held (the notice names the group,
    `PinnedNotice.RingGroup`). No row moves until
    slk draws the list again: rows sliding under the pointer, as T3
    Code's do, would be the page ordering rows, which is slk's alone.
  - *The open thread's row* keeps the slot the reader clicked it in, so
    its time may not be between its neighbours'. slk then takes the
    slot's time from the rows around it that the order did place, and
    after any drop holds the open row again where the order puts it now.
    A group he did not place sits where its first row sorts: a row
    dropped on its header gets a time between the block above and that
    first row, so the group does not move.
  - *Undo.* The notice of a drop ("Moved", or "Moved to ‹group›" and
    "Moved out of ‹group›", over the title and "· stays here": a placed
    row stops following its activity, and the notice is where he learns
    it; for a row that needs him "Placed for later" over the title and
    "· still needs you", for a group with such a row "· a thread needs
    you") has Undo, the same `undo-thread-move`. Its two lines are one
    line each: a long group name is cut after slk's words, and the title
    is cut for the words after it, which never are
    (`pinned.PlaceNotice`). Of Undo:
    the move's record holds the group and place from before, and
    whether the move took the last thread out of the group
    (`pinnedGroupLeft`); Undo is refused once the row changed again.
    - *A group the move emptied* may have lost its store row since: the
      store keeps the row only until the next write that drops empty
      groups (a thread's place, a new group, an ungroup, of any slk on
      the cache), and a build from before the row was kept deletes it
      with the move. Undo's write (`PlaceThreadBack`) carries the group
      as the record holds it and makes the row again: the same id,
      name, icon and place. Undo of an unpin that emptied a group makes
      it again the same way, after the save that pins the thread. It
      used to answer done and leave the thread out of the group: the
      store refused the place's write, and the unpin's Undo pinned the
      thread with the id of a group that was no longer there, which
      draws in no group.
    - *A group that kept a thread* after the move and holds none now
      went on purpose: it was ungrouped, or a later move emptied it.
      Undo is refused before anything is written ("That group is gone,
      so the move was not undone."), and makes no such group again.
      When the ungroup was another slk's and slk has not read the store
      yet, its write names the group by id alone, the store refuses it,
      and the page's Undo fails with the same sentence ("The page's
      answer waits for the write").
    - *A group slk does not know* is one that is gone, whose id a row
      still holds: Undo of an unpin writes the row as it was, and its
      group, having kept a thread, may have been ungrouped meanwhile.
      slk draws such a thread in no group, so a move of it leaves no
      group, and Undo puts it back in none, with the place it had. Undo
      used to write the gone id, which the store refuses. That holds
      only while slk's last read of the groups worked. When it failed
      (`groupsListFailed`) slk knows no group though each may be there, so
      the move's record keeps the id and Undo writes it back: the store
      puts the thread in its group again, or refuses when the group
      really went.
    - *Accepted.* A group made again can share its name with a group
      made meanwhile, as a rename can already make two of one name. It
      returns under the name it had at the move, though it was renamed
      elsewhere before it went. Its `created_at` is the time of the
      Undo; no build reads that column.

    `TestPlaceThread_UndoIntoAGroupThatIsGone`,
    `TestPlaceThread_UndoPutsTheThreadBackInAGroupAnotherSlkDeleted`,
    `TestPlaceThread_UndoDoesNotBringBackAGroupAnotherSlkUngrouped`,
    `TestPlaceThread_UndoOfADragOfAThreadWhoseRowHoldsAGoneGroup`,
    `TestPlaceThread_UndoOfADragWhileTheGroupsWereNotRead` and
    `TestUnpin_UndoPutsTheThreadBackInTheGroupTheUnpinEmptied` hold it
    for slks of this build, and `TestAcrossBinaries`'s Undo sentence
    beside each older build, for a place and for an unpin.
  - *Rejected.* A stored rank or a fractional index per row: every row
    would then hold a fixed place, and the list would stop following
    activity for rows the reader never touched, or slk would need a
    second ordering to merge the two. Refusing a drop between two rows
    with no time left between them ("Those two rows are too close for
    one between them"): it named a cause he cannot see and asked for
    something he did not want. A
    place that expires at the row's next activity: he would drop a row
    and watch the next reply undo it. Drops on or out of the shelves:
    Settle and Snooze are one click on every row, and a slip while
    reordering would settle a thread. Order among the rows that need
    him, and inside a shelf: there the order is the meaning.
- **Rejected.** T3's fixed place for groups above the ungrouped rows: it
  can bury an ungrouped "Waits for you". T3's 18 colours: colour by
  group invites red against green.
  A copy of the group's name on every member, as T3 keeps it: a rename
  would be a write per thread. Moves on a whole group (settle, snooze,
  unpin from the header): each would need one Undo for many rows.

### The picker and plain Slack (P1.5)

Owns `internal/gui/threadpreview.go` (the `thread-preview` part, the
two actions, the replies line's and the Inbox's pinned words),
`internal/gui/jumppinned.go` (Jump's "Pinned threads"),
`internal/ui/threadpage_picker_fork.go` (`threadPreviewPart`,
`pagePreviewThread`, `pagePinThread`, `refusePin`, the Slack row's
count), `picker.js`, `picker.css`, `tools/pagetest/picker.mjs` and the
fixtures in `tools/pagetest/fixture/picker/`, which
`TestPickerFixtures` (internal/gui) and `TestPickerJumpFixtures`
(internal/ui) write from slk's renderers (`-args -write-fixtures`) and
fail on when they drift.

New thread (`n`, or the sidebar's row) sets the frame's view to `pick`:
a blue-washed bar over the columns ("Pick the Slack thread to pin. ↵
pins it and opens it. Esc pins nothing."), Slack's list, the
conversation or a view in the middle, and in `#col-side` a preview of
the thread under the middle list's cursor. The sidebar gets a dashed
draft row, "New thread · Picking", titled from the preview. Enter pins
the thread and opens it (Open, if it is pinned); `f` pins it and stays
(Unpin, if it is pinned); Esc pins nothing and goes back to the view it
came from; Undo in the pin's notice unpins it and brings the picker
back on the same row. The plain Slack view is the same columns without
the bar, where Enter opens a thread as Slack does and `f` pins the
message's thread. The keyboard in the thread column is P1.6's, `f`
there too, and so is every control in `#head`.

slk decides, the script draws. The preview is rendered in Go with the
thread renderer (`gui.ThreadPreview`, `renderThreadPreview`), with its
one main button ("Pin and open ↵" or "Open ↵"), the refusal's words for
a channel the user has not joined, and "Reading here does not mark it
read." The replies line of a pinned thread ("3 replies · Last reply
9:58 AM · Waits for you · Pinned") is `pinnedRepliesWords` over
`ThreadNote.Pinned` and `ThreadNote.Word`, the sidebar row's word. The
Inbox renders both counts, `count all` and `count out`, and every
pinned row with `data-pinned`: the t3 look shows the count without the
pinned threads and hides their rows, with the line "Threads you pinned
are in your sidebar, so they are not repeated here."; the slk look
shows the Inbox as before. The Slack row's grey count is
`PinnedSidebar.SlackCount`, the Inbox's count without pinned threads.

- **The preview reads only slk's cache, and marks nothing.**
  `preview-thread` (quiet: no outcome) is sent 150 ms after the cursor
  rests on a row, and slk answers it off the update loop with
  `CachedThread`. Only when the cache holds none of the replies of a
  root that has some does slk start one `ReadThread`, and never a second
  while one is in flight; a read for a row the cursor left draws
  nothing. Nothing writes a read mark: `last_read`, the unread dot and
  the mark endpoints stay as they were
  (`TestPickerPreview_ReadsAndMarksNothing`). Not verified (V1):
  whether Slack's own `conversations.replies`, which `ReadThread`
  calls, marks anything read on Slack's side.
- **A cursor move never opens slk's thread panel.** The preview is a
  part of its own (`#col-side`), never slk's panel or a look column,
  and the only thing a cursor move sends is the preview's ask
  (`picker.mjs`, `TestPickerPreview_ReadsAndMarksNothing`).
- **`pin-thread`**, JSON the `Target` plus `{"open": bool}`, takes
  `workspaceTargets`; `do` (`pagePinThread`) refuses a channel the user
  has not joined (`Member`, decision 6) and a root slk neither shows
  (the focused pane, the thread panel, an Inbox row) nor holds from the
  preview's read (`refusePin`), then pins through `pinnedMove`, which
  refuses another workspace a second time; with `open` it opens through
  P1.4's `open-pinned-thread` path. The page never sends a time or an
  order.
- **The keyboard after slk answers.** Enter's pin, and Undo of it, move
  the keyboard only when slk has answered and the reader did nothing
  since (`slk.late('picker pin')`, `slk.late('picker undo')`, walked by
  `late.mjs`); the preview takes nothing at all (`picker preview`, which
  `late.mjs` checks is drawn with every reader and leaves the cursor,
  the text and the selection). A message slk adds keeps the cursor on
  its message, and nothing takes the cursor from a box.
- **The columns by width (spec 8)**, in the Slack and pick views: from
  1180 px all three; from 900 to 1179 px two, Slack's list and the
  middle while the keyboard is in the list or nothing is at the right,
  else the middle and the right; under 900 px the 200 px sidebar and
  one column, the keyboard's, with a back button to the column at its
  left ("‹ Slack", "‹ List"). `picker.js` sets `data-room` on the
  frame, and `columns.js` steps `h` and `l` through the preview. This
  replaces P1.4's rule under 900 px, where the sidebar gave its room to
  the channel list, so the sidebar shows at every width. A thread slk
  opens takes the one column, as it takes the channel's place in the slk
  look; a column that comes back has the scroll place it had, or its
  newest message (`keepPlaces`, `columns.js`), since a hidden column
  loses its scroll; and a change of column tells slk what is seen at
  once (`look.js`). A view in the middle column (Threads, Drafts,
  Activity, an app's Home) keeps its keys while a thread is open beside
  or over it (`views.js`, `here`): before, under 1280 px `j` there moved
  a message of the conversation the view covers, the key line named that
  conversation's keys, and narrowing the window to 760 px ended a
  question under a row of an app's Home and held the next key saying
  "slk moved on its own" (`layers-outside.mjs`, the `apphome-confirm`
  layer). Esc in the conversation moves the keyboard to the
  sidebar only when nothing on the page took it (Esc ends a search in
  the conversation first).
- **Slack's list** is the channel list, 13rem (208 px) as in the mock
  (under 900 px it fills the one column), headed "Slack", with the New
  message pencil at its right, and its filter field ("Channel or person /", which
  opens `listfilter.js`'s filter) above Inbox, Threads, the channels and
  the direct messages; the sidebar holds the workspace's name and Jump,
  so the list hides its own. With more than one workspace it keeps its
  workspace menu, the one way to switch.
- **Jump's two groups.** Outside the picker, beside the sidebar, Jump
  asks `jump?q=…&pinned=1`, and slk answers the pinned threads whose
  titles match by the channel list filter's rule (`listMatches`), in
  the sidebar's order, four with nothing typed and six for typed text,
  each with its row's word, above "Slack". Enter on one opens it as its
  row does (`slk.openPinned`, `open-pinned-thread`). In the picker Jump
  lists channels and people only. The store keeps the pinned part it
  rendered last (`keepJumpPins`), and a pinned row of another
  workspace is never listed.

Measured: `BenchmarkThreadPreviewFeed` builds and renders the preview
of a 1,000-reply thread in about 3.4 ms and skips an unchanged feed in
about 2.7 ns; `BenchmarkThreadPageCursorMove` is 817 ns with the page
open and 512 ns closed, against 824 and 539 at this package's base.

Rejected: previewing through slk's thread panel (it marks a thread read
and moves slk's focus); reading Slack for every preview (the cache
answers most, and a read per key would spend Slack's rate); an ask on
every key, with no rest (j j j would read three threads to show one);
Jump's pinned rows matched in the script (a second rule beside slk's);
keeping P1.4's rule under 900 px (decision 1, spec 8: the sidebar shows
at every width).

Limits: the picker draws no action bar on a message, as the mock, so
there the mouse pins and opens (the preview's button, a double click)
but only `f` pins and stays; Slack's list has no Search row (Ctrl+F and `/` search, as
before); Jump's empty text is slk's "Nothing matches…", not the mock's
"Nothing has "…"."; Jump in the picker still offers the Threads view,
which is a place in Slack; with more than one workspace the name shows
twice (the sidebar's, and the list's menu); the picker does not open by
itself on a first run.

### The open thread (P1.6)

Owns a new `internal/gui/threadstate.go`,
`internal/ui/threadpage_threadstate_fork.go` (`threadStatePart`),
`threadstate.js`, `threadstate.css` and `tools/pagetest/threadstate.mjs`.
Reads the open thread through `pinnedThread` and words it with
`pinned.SentenceOf(t, now, a.pinnedOptions())`; Wake, Un-settle and
Unpin send P1.4's actions, and Pin sends P1.5's `pin-thread`.
Also owns `internal/ui/thread/newline_fork.go` (`NewLineTS`), the
fixtures in `tools/pagetest/fixture/threadstate/`, which
`TestThreadStateFixtures` writes from slk's own renderers
(`-args -write-fixtures`) and fails on when they drift, and one hook
each in `agents.js` and `agents.css`.

slk decides, the script draws. The part (`gui.ThreadState`,
`SetThreadState`, `partThreadState = "thread-state"`) holds four slots
the script places: the title and the controls in the thread's header,
the sentence under it, and the line above the box; with no thread open,
the "No thread is open" text. The sentence and the sidebar row's word
come from one `pinned.Thread`, so they cannot disagree:
`TestThreadState_TheSentenceAndTheRowSayOneState` walks 6,144 states
(snooze, settled, checked, agent, verdict, mention, unread, woke,
session) and finds the sentence's word the row's word in every one (a
row that shows its time has a sentence with no word; a settled row
shows its age, its sentence "Settled"). The New line is the thread
pane's own landmark (`thread.Model.NewLineTS`, the rule
`newLineBefore` draws "── new ──" by), so the page and the terminal
mark the same reply; a read mark does not move it.

The part is fed only while a page reads, keyed on `pinnedView`'s
generation, the minute, the team, the open thread, its
`ContentVersion` and the pane's unread boundary (`LastReadTS`, which
`ContentVersion` does not count): a cursor move sends nothing
(`TestThreadState_FollowsTheOpenThreadAndNotACursorMove`). With no
pinned threads service the part is empty and the page draws nothing.

Acting on the drawn thread. The part's root names its thread
(`data-thread="C/ts"`), and the script draws it only while the thread
part names the same one (`drawn()`), so when slk opens another thread
and the parts come apart nothing of the old state is drawn over the new
thread. Every control carries the thread it was drawn for (`data-for`);
a click acts only while that thread is the open one, a key acts on the
control drawn now. `slk.runAction(a, drawnFor)` is the page's rule for
an action on a message; these act on a thread, so `data-for` is their
`drawnFor`. The snooze menu is P1.4's, opened through
`slk.pinnedList.snooze(key, anchor)` under the header's Snooze; it
snoozes the thread it was opened for whatever slk opens meanwhile.

Keys and the keyboard. In the thread view, with the keyboard in the
thread and no field or layer holding it: `e` Settle or Un-settle, `w`
Snooze (the menu) or Wake, `f` Unpin or Pin, Esc to the sidebar on the
open thread's row (`slk.pinnedList.enter()`); in the Slack view `f`
alone. They are `slk.action`s and one `slk.key`, so the page's
dispatcher keeps them from a box and from a layer: Esc closes a menu
or a question, lets go of the box, then leaves the thread, one level a
press. The key line names it ("Esc Sidebar") just before "? All keys",
as a sibling of `#keyline-right`, which stays page.js's and the
toasts' (scenes.mjs reads it whole, in every look). While the session
panel holds the keys its own hints name Esc, so "Esc Sidebar" is not
shown then, as it is not with a menu open: one Esc on the line. No move moves the
keyboard, the cursor or the selection, when it is sent or when slk
answers, early or late; a refusal says slk's reason in a toast. While
the snooze menu the header's Snooze opened is open, the Snooze shows
open (`aria-expanded`, the pressed look).

The keyboard stays where he can see it. A view of the pinned frame
hides columns: the thread view the channel list and the channel's
column, the Slack view the thread's column while no thread is open.
The keyboard used to stay in a hidden one when the view changed under
it or the window crossed besideFrom, so in the thread view with no
thread open the key line named the hidden channel's "j k Move",
"i Write" and "/ Search here", and `/` sent `search-here` for a channel
nobody could see. One rule now, in `threadstate.js`
(`keyboardShows`), run before the key line names the keys that work,
which every change of view, size and part ends with: in the thread view
a keyboard in the hidden channel list leaves it and one in the hidden
channel goes to the thread's column; in the Slack view, while no
thread is open, one in the hidden thread column goes to the channel
(with a thread open the Slack view's columns are P1.5's rooms; see
"The picker and the open thread together") (select.js already lets a
column that stopped showing give the keyboard up). Only what the views
hide: a column the full-screen zoom hides is zoom.js's, which moves the
keyboard itself, and layers-held.mjs's Inbox with a zoomed thread over
it keeps its keys as before. With no thread open that is the
thread's column with "No thread is open": the key line names `[ ]`,
`:` and Esc to the sidebar, and no key reaches the channel. Rejected: a
list of keys to switch off (the next key added would leak), and moving
the keyboard into the sidebar by itself (only the reader's act may
move it there).

The look. Messages first. The header reads the thread's title (15 px,
the one strong line) and its conversation; the controls are quiet 16 px
icons, their words in a tooltip and in the key line; Pin, on a thread
that is not pinned, is the one labelled control. The sentence is one
13 px line in the muted ink, its word in the row's colour and shape;
louder (amber, a chip for halted) only when the thread needs the user.
In the Slack view the thread keeps slk's header and gains one labelled
"Pin f" or "Unpin f", and no sentence. The New line is in the ink, not
amber. In the thread view the open thread takes the pane: its header,
sentence, messages and reply box share one centred measure (the
messages' `--content`, 696 px of text at most), so the title, the
sentence and the text start on one edge and the last control ends on
the other; a session panel beside it (stage 2) will take its own room.
Rejected: the Slack view's thread panel width (520 px, 44%) at the
left of an empty pane, which read as a mistake. In the thread view with
no thread open the thread's column shows with its text, where the
Slack view gives the channel the room. In the
t3 look a pinned thread's agent pill and strip are not drawn
(`agents.js` marks them `data-pinned`, `agents.css` hides them): the
row's word and the sentence say its state.

For stage 2: `.ts-session[data-slot="session"]` is the first child of
the header's controls, hidden while empty, where the Follow button and
the session chip go (a rule after it is drawn once it holds
something); `.ts-line[data-slot="line"]` in `.ts-linerow`, just above
the reply box, takes no room while empty ("Follow with Claude Code,
the page" fills both). Both are rendered
by `renderThreadState` and copied by `threadstate.js` with the other
slots.

Rejected: a sentence worded in the script (two wordings could
disagree); the New line from the read mark (it moves when the thread is
read, and the terminal's does not); the snooze menu copied into the
header (two menus, two sets of times); a header control that acts on
whatever thread is open when it is clicked (slk may have opened another
since it was drawn).

Limits: the sentences for session states render, but stage 1 starts no
session; `LastReadTS`, which this package reads to key the feed, says
in upstream's comment that only tests call it.

### The picker and the open thread together

P1.5 and P1.6 were built on one base and joined in one branch. The
header's "Pin f" sends P1.5's `pin-thread` with `{open: false}`, which
now pins the open thread, and the part then offers Unpin; Enter in the
picker lands in P1.6's thread view, with the header and sentence of the
thread just pinned and the keyboard in its column
(`tools/pagetest/pinflow.mjs`; in Go,
`TestPinFlow_TheHeadersPinPinsTheOpenThread` and
`TestPinFlow_EnterOpensTheThreadsStateAndUndoUnpinsIt`).

One owner for where the keyboard may be, per view:

- **The thread view**: P1.6's `keyboardShows` (out of the hidden
  channel list and channel, to the thread's column), and `columns.js`'s
  rule under besideFrom (a thread takes the channel's place).
- **The Slack and pick views**: P1.5's rooms (`picker.js`, `data-room`),
  which show the keyboard's column at every width. `columns.js` no
  longer sends the keyboard to the thread there under besideFrom
  (`keyboardColumn`), and `keyboardShows` acts there only while no
  thread is open, the case it was written for. Joined, the two old
  rules took the keyboard from where the reader put it: at 1100 and 760
  in plain Slack with a thread open, `n` then Esc left it in the thread
  instead of the conversation (P1.5's branch alone does the same), and
  at 760 `l` from the conversation did nothing, as `keyboardShows`
  judged the thread's column hidden before the room had followed the
  keyboard (the join's fault). `pinflow.mjs` walks every view at 1440,
  1100 and 760 with the keyboard in each column the view draws and
  presses h, l, Esc, q, n and Enter: the keyboard is in a drawn column
  before and after each key, and never goes back to a column it left.
  Narrowing the window moves no keyboard there either: in plain Slack at
  760 with a thread open and the keyboard in the conversation, the
  conversation stays (on P1.5's branch the keyboard went to the thread,
  through the same rule under besideFrom), with a menu, a question or
  text in a box on it as they were, and widening shows both columns
  with the keyboard where it was. The thread is `l` away, and while it
  is hidden that way leads the key line ("h l Columns" after Move),
  where the selected message's keys would cut it at 760. A thread the
  reader opens under 900 px (Enter, a click) still takes the one column
  with the keyboard, and `q` brings the conversation back where it was
  scrolled.
- **Esc to the sidebar** is one key, `threadstate.js`'s `slk.key`: from
  the open thread in the thread view (P1.6) and from plain Slack's
  conversation (P1.5, `slk.picker.escToSidebar`). The page's key handler
  takes every Esc that no action and no layer took, even when the key
  does nothing, so P1.5's own listener after it never heard one.

Under 900 px the picker's bar sentence breaks in balanced lines
(`text-wrap: balance`), so no sentence leaves its last word ("it.")
alone at the start of the next line.

### Follow with Claude Code, slk's side (P2)

Stage 2 opened a herdr pane beside the page's pane running `cd
'<folder>' && <command> '<first_message>'`, read the session's state
from what herdr saw in that pane (a 5 s poll of `agent.get`), and found
its panes again after a restart by a herdr pane token. The session
panel ("The Claude Code session panel (P3)" below) replaced all of it:
the pane, the poll, the pane tokens and `show-session`'s focus move.
What stage 2 settled and P3 keeps: `[claude_code]`
(`internal/config/config_claudecode_fork.go`) gives the command, the
folder and the first message; a start asks Slack for the thread's link
as `Y` does and goes on only if the link names the same channel and
thread; nothing the page sends reaches what runs; the session is the
pinned thread's `Session`, so `internal/pinned`'s rules give its row
cause 2 only for Waits for you, and herdr's row reports it while it
does; while it works a turn the row reads Working ("A thread and its
session show one status"). The page reads the session through:

```go
func (a *App) followConfigured() bool                   // a claude host, [claude_code] set
func (a *App) followSession(k pinned.Key) pinned.Session // State "" with no session; also in pinnedThread(k).Session
func (a *App) followSessions() []followRow               // every session, the one that needs the reader most first
func (a *App) followGen() uint64                         // moves with every change to them
type followRow struct{ Key pinned.Key; Session pinned.Session } // State, Since, Folder, StartedAt
```

Rejected in stage 2 and still: matching the thread's link in every
herdr pane's command line, which reads other panes' command lines; and
storing pane ids in slk's cache, a store change.

### Follow with Claude Code, the page (P2)

Owns `internal/ui/threadpage_followpage_fork.go` (`followControlOf`,
`pinnedSessionsFrom`), `internal/pinned/sessions.go` (`SessionsLine`,
`SessionStarted`) and `tools/pagetest/followpage.mjs` with
`fixture/follow`. Hooks: a line each in `buildThreadState` and
`buildPinned`; the `Follow`, `Session` and `Line` fields of
`gui.ThreadState` and the `Sessions` field of `gui.PinnedSidebar`,
which `renderThreadState` and `renderPinned` draw into the slots P1.4
and P1.6 left; `s` in `slk.pinned.keys`; one action in
`threadstate.js`'s key table and the line's slot copied like the
sentence; the sessions menu as a third menu of `pinned.js`'s.

- **The header's control**, on a pinned thread in the thread view
  only: with no claude host none (no session can start); with no session
  "Follow with Claude Code `s`", "Follow `s`" under 900 px; with
  `[claude_code]` not set a button with no key that reads "Set
  [claude_code] in config.toml to follow threads" and does nothing (a
  dashed edge); once a session follows the thread, a chip: the mark,
  "Claude Code" (dropped under 900 px), a rule, the session's word with
  its shape, and `s`. On a stopped session the chip starts a new
  session (`start-session`); on any other it shows or hides the
  session's panel (P3: "panel", the page's own move, which sends slk
  nothing). An unpinned thread shows Pin only.
- **One word per state, the same everywhere** (`pinned.SessionWord`):
  Following, a grey ring; Working, a blue open arc that turns; Waits
  for you, amber pause bars, and the chip takes an amber edge; Stopped,
  a grey square. Stage 2 never shows Halted. Blue against amber only,
  each colour beside its shape and word.
- **A session that waits for him**: the row is cause 2 with line three
  the session's question ("Session: May it run Bash: make build?"; in
  stage 2, when herdr said only that Claude Code was blocked, "asks you
  something in its pane."), the sentence says "Your Claude Code session
  asked you a question at <time>.", and the line above the box says
  "Your Claude Code session asks: May it run Bash: make build?" with
  Answer `s`, which shows the panel. The line shows in the thread view only, while
  the panel is hidden, and wraps rather than cuts.
- **The sessions line** at the sidebar's foot, only while a session
  exists: how many run ("1 session", "3 sessions"; stopped ones are
  counted only when none runs, "1 stopped session") and the word of the
  one that needs him most. Enter or a click opens the sessions list, a
  menu above it (`slk.layer` rank menu, rows `pinned sessions`): one
  row per session, the one that needs him most first, with its
  thread's title, its word and shape, its folder and "started 25 min
  ago"). Enter or a click on a row opens that thread with its panel
  showing (P3; stage 2 showed the herdr pane). A follow whose thread was
  unpinned is not listed. In the sidebar, `s` on a row with a session
  opens it the same way; the sidebar starts none.
- **Only his own act starts a session.** `threadstate.js` sends
  `start-session` only inside the reader's act (`slk.inAct()`), so no
  load, reload, redraw, hover or click the page made itself starts
  one. It sends the `Target` and nothing else and moves no slk place;
  slk reads no other field of it.
- **The notice wraps**: what happened is slk's own words and wraps
  whole; the thread's title takes two lines at most, cut only past the
  second; Undo stays on their right. At 760 the 200 px sidebar cut
  both to one line before.
- **Unpinning stops the session**, and its notice says so:
  "Unpinned. Its Claude Code session stopped." while the thread's
  session is Following, Working or Waits for you; plain "Unpinned"
  with a stopped session or none (P3).

Rejected: a sessions list of its own script and layer code (the
sidebar's menus already place, key and hold a menu); drawing the line
above the box in the Slack view, where `s` does not reach it; a start
from the sidebar's `s`, which would need the config's state in every
row.

### The Claude Code session panel (P3)

Beside a pinned thread, the page shows one Claude Code session that
follows it: its transcript as it streams, a box to send it a prompt,
its state, and keys to interrupt and stop it. The session runs on the
Mac, where it can act on this computer; slk runs in docker. This
replaces stage 2's herdr pane.

```
page (Chrome) --POST actions, SSE parts--> slk (docker)
slk --TCP, NDJSON--> host-bridge.py relay (Mac, 127.0.0.1)
relay --unix socket--> claude host (Mac) --stdin/stdout stream-json--> claude
```

**The claude host outlives slk.** One host per role
(`tools/claude-host/host.py`) runs every session of the role, in a
fixed folder outside what the backend container mounts:
`~/.cache/slk-sandbox/claude-host-user/`, and for the agent role one
per checkout, `claude-host-agent-<8 hex of the checkout's path>/`, so
builders in different worktrees run their own host.py. A launch's
`host-bridge.py` connects to it, or starts it detached (its own
session, adopted by launchd once the bridge exits) when none answers,
waiting up to 3 s; the folder's `host.lock`, held with `flock` for the
host's life, keeps one host when two launches start one at once. The
launch's end stops nothing there: an `slk gui` restart or
`tools/refresh-sessions.sh` ends no session, and neither does a
dropped connection (before, the host stopped every session when its
last client left, so a Docker network hiccup stopped them all).

**slk takes its sessions up again.** slk connects to the host once it
has read its session records, and says `hello`, naming for each
session what it already has: the run (a new id each time a session
starts or continues) and the count `n` of that run's events it has
seen, from the items it kept in the cache. The host answers with a
welcome naming every session it runs or ended in the last 30 min, then
sends each one's events after that count, then live ones, so nothing
is missed and nothing comes twice (slk also skips any event whose `n`
it has). The host keeps a session's last 2,000 events or 8 MB; when
more fell out, the panel says "N lines while slk was away are not
shown." After a restart, a session the welcome names is taken up where
it is (working, waiting for an answer with its ask open, or between
turns); one it does not name is ended or lost ("A session comes back
when its thread is opened" below). A session another slk started on a thread
pinned here is taken up the same way, from the welcome or from its
`started` event. A session of a workspace that was not the active one
at the hello is taken up once the reader switches to it: reading that
workspace's records, slk says hello again when the last welcome named a
session there it has not taken up. A lost connection stops nothing: the
panel foot says "Reconnecting to the claude host…" and slk dials again
every second; after 30 s it shows the sessions it ran as lost and dials
on every 10 s, and a welcome that comes later takes up those the host
still runs and decides about the rest. A Continue the host refuses because the
session already runs (slk showed it stopped while the host ran it)
takes it up instead: the panel shows it as before the press, and slk
says hello again. At every welcome slk stops each running session whose
thread is pinned nowhere and that its cache keeps a record of (the pins
and records read from the cache, after its own writes): an unpin whose
stop did not reach the host, or whose session slk showed stopped. A
session its cache has no record of belongs to another cache (a slk on
another state volume attached to the same host), whose pins this slk
does not know, so it stops none of those
(`TestWelcome_StopsNoSessionOfAnotherCache`). A host whose `host.py` changed on disk since it
started says so in its welcome (`stale`), and the foot says so while a
session runs ("The claude host runs older code; it updates once no
session runs."). What one slk does shows in every other attached to the
host: the host sends every connection a `prompt` event for each prompt
that goes in and an `answered` event for each answered ask, so an ask
answered in the app closes in a pane, and a prompt typed in one shows in
the other (each slk's own shows once, also when slk restarted before
the host's event for it came: a restored panel that ends with a prompt
takes the replay's next prompt event of the same words as that one).
Limits, written down rather than fixed: the host sends `prompt` and
`answered` after writing to claude, so claude's first line after them
can reach another slk first (two items in another order, display
only); a running copy of the same run does not take a welcome's
options, so if the options event itself fell out of the host's kept
events while this slk was reconnecting, its row keeps the old value
until the next options event; and a client that reads slowly but never
stops is not dropped. A connection that reads nothing
for 10 s while events wait for it (a frozen pane, a stalled relay) is
dropped (`SO_SNDTIMEO`) and says hello again for what it missed; before,
one stuck slk held up every session and every other slk. With no slk
attached, the host interrupts a turn whose permission ask has waited
30 min, so a session does not hold an ask forever; slk shows the
host's note ("Interrupted: nobody answered for 30 min while slk was
away."). Rejected: keying the replay by the host's id, since Continue
starts a session's count again; slk reading Claude Code's session file
to fill the gap, as for the kept items above.

The host exits by itself once no session runs and no client is
attached for 60 s, once no session runs and its `host.py` changed on
disk (the clients redial, and the next dial starts the new one), on
SIGTERM (the Mac shutting down or logging out),
and on `tools/claude-host.sh stop [user|agent]`; each way stops every
session the usual way (an interrupt, its input closed, SIGTERM to the
session's process group at 5 s, SIGKILL at 10 s). The tool's stop is
the one stop that was asked for, and the one switch that stops
sessions: each session it ended stays stopped until the reader
continues it or writes to it, where slk continues by itself a turn lost
to a host that died ("A session comes back when its thread is opened").
The host keeps which sessions an asked stop ended in `stopped.json`,
by key, until a session starts for the key again, and the next host
names them in its welcome (`stopped`), for a slk that did not see the
exits. `tools/claude-host.sh status` says what it runs: each
session's thread key, state, pid, start and session id, no text. The
role defaults to agent in an agent's session (`CLAUDECODE` set), else
user. It runs at most 8 sessions ("8 sessions run already; stop one
first."). Its folder keeps `children.json`, each claude it runs with
its pid and the process's start time: a host started after one was
killed ends the process group of each listed pid whose start time
still matches, and nothing else. `host.log` holds lifecycle lines
only (start, resume, stop, exit, key, session id, pid), never message
text or stderr; a launch that starts a host moves a log over 1 MB to
`host.log.1` first.

**A session ends when claude's process does.** The host waits on the
process (`Session.wait`), not on its output: a process claude started
inherits claude's stdout and stderr unless claude gives it others, and
holds them open after claude died. A host that waited for the output
to close kept such a session listed with a dead claude: the panel said
"Working" with no end, or "Following" while the reader's next message
was written to nobody. So the host learns of claude's exit without
reaping it (`exited`), and from then on:

- A message for the session is refused ("the session ended"), and a
  stop stops nothing: the exit keeps the cause it had, where a stop in
  that moment made a kill read "Stopped by you."
- What claude left in its process group has `OUTPUT_WAIT` (2 s) to
  write its last, or less: until the output closes. Then the group gets
  SIGKILL, as at every session's end, and only after that is claude
  reaped. While claude is not reaped its id, which is the group's too,
  is given to no other process, so that signal cannot reach a stranger;
  once it is reaped the host sends the group nothing (`Session.signal`),
  and a stop's later steps (SIGTERM at 5 s, SIGKILL at 10 s) end when
  claude's process is gone. Where the watch on claude's exit cannot be
  set (it takes a descriptor, and the host may have none left), or
  answers with an error other than "already ended", the host waits in
  the way that reaps claude, as it did before this change, and sends the
  group nothing after: what claude left in its group then runs on as a
  process outside it would.
- Every byte written to the output until then goes to slk, however slow
  a client is: each pipe is read by bytes and counted (`Output`), the
  host asks the pipe how many bytes are still in it, and the exit waits
  until that many went out. The time the host spends delivering counts
  toward no limit. (One client that reads slowly holds every client's
  events back, up to 10 s before it is dropped, and so does the replay
  to an slk that just reconnected.)
- Output that then stays open for `OUTPUT_WAIT`, with nothing of it on
  its way, is held by a process outside the group (one claude started
  in a session of its own). The host never signals such a process: it
  may be work the reader wants, and the host cannot tell. The session
  ends without it, the exit says `output_held`, and the stopped card's
  sentence ends "A process it started was still running then."
  (`stoppedWhy`): of that moment, because slk is not told when the
  process ends and keeps the sentence with the session's record. An
  end by the host itself (`by_host`) is no stopped session but a lost
  one that comes back, so it has no card and says nothing of such a
  process. A last line claude wrote with no newline goes out as it
  stands.
- What that process writes to the output from then on belongs to no
  session: the host reads it and keeps none of it, by bytes, so a
  holder that never writes a newline costs no memory. Reading on
  matters: a pipe nobody reads would end the process at its next write.
  Each output read on costs the host a thread and a pipe until its
  holder ends; the host reads on for 8 outputs at most (`HELD_MAX`),
  which is 4 sessions where a holder has both of a session's pipes, and
  one more lets go of the oldest. Letting go only closes the host's end
  of that pipe; nothing is signalled. The holder's next write to it then
  ends the holder, and one that writes nothing lives on.

So a session whose claude left nothing behind ends at once, one with a
writer in claude's group within 2 s of claude's exit plus the delivery,
and one whose output a process outside the group holds after about 4 s.

Rejected: ending whatever holds the output (the host would have to
find it by its open files, and would end work the reader may want);
closing the host's end of the pipes at the exit (the holder's next
write then ends it, SIGPIPE); one limit of 2 s from claude's exit for
all of it, built first: it also counted the host's own delivery, so
with one slow client a healthy session lost its last lines, the turn's
result among them, and the card said a process still ran; ending the
group at claude's exit, built first: a process in the group that wrote
as claude ended was cut off before a line; signalling the group after
the reaping, as before this change: the id may be another process's by
then. Limits: once the host itself exits (no session and no client for
60 s) nobody reads that output, so a holder that still writes to it is
ended by its next write; one that writes nothing lives on. Measured
with Claude Code 2.1.355: a background shell gets `/dev/null` as its
input and its task's own file as its output, so it does not hold
claude's output, and after a SIGKILL of claude both pipes closed at
once while the shell ran on. Something else claude starts would have
to inherit the output for this to happen; the tests do it with
stand-in claudes (`test_host.py`, from `test_a_claude_that_dies_…` to
`test_the_host_reads_on_…`). The exit line's fields are held to slk's
`Exit` by one file both sides test, `tools/claude-host/exit-line.json`.

**What a restart of the app did to the sessions.** `status` also says
how many slks are attached to the host (the connections that get its
events; a probe such as `status` itself is none), `status --json`
prints the host's own answer on one line, with each session's start
time as the host recorded it when it started the process
(`children.json`), and `tools/claude-host.sh changes FILE` compares
the status a file holds with the host now. It prints a line for each
session:

- "same process, untouched": the key runs under the same pid since the
  same second, and that process lives now (`ps`) with the start time
  the host recorded. The host's list alone is not enough: it keeps a
  session for some seconds after its claude ended, while what claude
  left behind writes its last and the output goes out ("A session ends
  when claude's process does", above). Such a session reads "its
  process is gone, though the host still lists it": until the host
  reaped it `ps` still lists the dead claude, with the start it had
  and the state `Z`, which counts as gone (`process_start`), and after
  that the pid is free. Nor is the start time `ps`
  gave at the first read: under a pid another process took by then,
  both reads see that process and agree.
- "its process could not be checked": `ps` failed or took over 5 s
  (only its exit 1 with nothing said means no such process), the host
  kept no start time to hold the process to, or the session has no
  process yet. Neither "untouched" nor "gone" is said without the
  process table's word.
- "lost and resumed": another process runs under the key with the same
  session id. With another session id it reads "a new session in its
  place".
- "gone": the key is missing. "new": the key was not there before.

Then one line sums them up and says how many slks are attached, or that
the host itself is another process. When fewer slks are attached than
before, it waits up to 10 s for as many, since the slk that restarted
dials the host as it starts. A host that does not answer in 5 s is not
"no host": `status` says "The claude host … did not answer.", and
`changes` says that nothing can be said about its sessions now; "No
claude host runs" is said only when the host's folder has no secret or
nothing listens at its socket. An answer that is not a host's status
(no pid, slks counted in words) reads as no answer. A file that holds no status (the read
before the restart failed, or got no answer) reads "The sessions could
not be read before the restart, so nothing can be said about each
one."

`tools/gui-refresh.sh` prints the status just before its restart, and
after it the status and those lines, also when the restart failed (the
job did not restart, the port did not come back, the launch is of
another build): that is when whoever restarted the app most needs
them. All of it only reads, and a host that cannot be asked leaves the
refresh as it was. Limits: it reads the host and the process table, so
"gone" covers both a session slk will bring back when its thread is
opened and one that is lost; a host of older code does not say how
many slks are attached, and the lines then leave that out. Not built:
a line from slk's own record of each session (what slk says it lost
and whether it continued it), which needs the new slk asked after its
restart.

A host keeps the code it started with while a session runs: a newer
checkout's launch still uses it until no session runs, when it exits
(`status` says "it runs older code"). Rejected: the bridge replacing a
host whose code differs from its own, which the review proposed: the
app's bridge runs for weeks with the code it loaded, so it and a newer
launch's bridge would each replace the other's host. Only a change of
its `PROTOCOL` number makes the bridge refuse it, and the panel says
what helps. A host from an older slk: "it updates once no session
runs. To update it now, stop it with tools/claude-host.sh stop (its
sessions stop, each until you continue it or write to it)." A host
newer than the
launch's bridge (the app's launch outlives a change to `host.py`, and
its bridge keeps the code it loaded), where stopping it only starts the
new file again: "This slk is older than the claude host on this Mac, so
it cannot use it. Restart this slk (for T3Slack, restart slk gui) to
run the new code." The stale exit's decision and a start's check of it
take the host's lock, so no start is taken by a host that then exits.
A host started with another executable
(the fake claude, the real one) is refused the same way, so an agent
role's launch with the fake never reaches a host that runs the real
claude. Rejected: handing a running session's pipes to a new host
(fd passing), more code than the rare case is worth; a launchd plist
with KeepAlive, which would start a host with no slk asking.

**Which claude.** `tools/run-docker.sh` adds the bridge role
`claude-host=<role>:<executable>` to every TUI launch. The user role passes
the `claude` found on PATH (a script sees no shell alias); with none
found, no host starts and the panel says so. The agent role passes
`tools/claude-host/fake_claude.py`, which makes no model call, unless
the launch sets `SLK_AGENT_REAL_CLAUDE=1`. Only a person sets it, or a
session that starts a try-it tab where the person's own press starts
the session; no test, check or script of this repo sets it. With the
fake, `CLAUDE_CONFIG_DIR` is `~/.cache/slk-sandbox/fake-claude-config`,
where the fake keeps its session files and the host looks for them
on Continue, never the person's `~/.claude`.

**A try launch** names the session's folder, command and first message
in the launch's environment, `SLK_CLAUDE_CODE_FOLDER`,
`SLK_CLAUDE_CODE_COMMAND` and `SLK_CLAUDE_CODE_FIRST_MESSAGE`, which
`tools/run-docker.sh` passes in only when set. slk reads them only when
config.toml sets none of `[claude_code]`'s keys: a config value always
wins, and a config that sets some keys and not others is not configured
whatever the environment says (`TestClaudeCodeOrTry`). They are for a
launch that tries the panel on a scratch folder without editing a
config.toml (the agent role's state volume is shared). The page reaches
none of them: a `start-session` carrying their names, or a
`claude_code` object, starts what a plain one starts
(`TestStartSession_FieldsOfItsOwnReachNothingItRuns`).

**The host starts only claude.** The executable is fixed when the host
starts (`--claude <path>`). A start names the thread's key, the argv,
an existing absolute folder and the first message; the host refuses an
argv whose first word is not `claude` (it then execs its own path in
that word's place), and any argument that would change the permission
mode, let tools through that auto mode would ask about, or change the
protocol: `--dangerously-skip-permissions`,
`--allow-dangerously-skip-permissions`, `--permission-mode`,
`--permission-prompts`, `--permission-prompt-tool`, `--settings` (its
JSON can carry permission rules), `--allowedTools` and
`--allowed-tools`, `--input-format`, `--output-format`, `-p`, `--print`,
`--model`, `--effort` and `--worktree` (with `-w` in any short-flag
cluster; they come only as the session's options, by name: "The
session's options" below), each also in its `=value` form,
and any short-flag cluster that holds `p` (`-cp`, `-pc`). Only
config.toml or `SLK_CLAUDE_CODE_COMMAND` can name these, never the
page, but the host holds the line by itself. Its own flags, `-p
--input-format stream-json --output-format stream-json --verbose
--permission-mode <mode> --permission-prompts host
--permission-prompt-tool stdio` and the options' `--model` and
`--effort`, come first and the configured words after them, so a
configured flag that takes a value, last in its words (`--name` alone),
has none of the host's flags to take; claude then fails on the missing
value. The host execs with no shell, so a shell
alias of `claude` never applies. The first message goes in as the first
user line on stdin, not in argv. The child gets the host's environment
without `CLAUDECODE` (so a host started from an agent's launch does not
make claude think it is nested), without the host's secret, and without
any `SLK_*` variable: the launch that started the host decides none of
it, so a session working in the slk checkout never takes the launch's
`SLK_ROLE` (the user's backend and state) or a config's
`SLK_HOST_CONFIG_*` key.

**Who reaches the host.** The bridge makes a 256-bit token per
launch and hands it to slk in its environment (`SLK_CLAUDE_HOST_TOKEN`),
never in argv or a file. Its relay listens on 127.0.0.1 and takes a
connection only once its first line is `{"token": ...}`, compared in
constant time; then it dials the host's socket and sends the host's
own secret. The host makes that secret at each start, in `secret`
(0600) in its folder (0700), which the container cannot see; slk never
holds it. The host takes a connection only from a process of its own
user (the socket's peer credentials, `LOCAL_PEERCRED`) whose first
line is `{"secret": ...}`; anything else closes it. Any process of the
reader's user can still reach the host, as it could run claude itself.

**The protocol** (newline-delimited JSON, all in `host.py`'s header):
requests `start {argv, folder, first_message, options, worktree,
session_id | resume}`, `hello {since}` (answered by the welcome, with
`stale`, and the replay above; said again on a live connection, it
replays again and sends each later event once), `status`, `shutdown`,
`send`, `interrupt`, `answer {request_id, allow, text}`, `set {option,
value}`, `stop`, each answered `{reply, ok, error}`; events, each with
the session's count `n`, `started {folder, options, worktree,
session_id, run}`, `prompt {text}` (a prompt went in, a start's first
message too), `answered {request_id, allow, text}`, `line` (one object
claude wrote, unchanged), `text` (a line that is not a JSON object),
`options` (a change claude took, in claude's words, with `names`, the
same as the host's table names it), `note` (the host's own words),
`exit {code, signal, by_stop, by_host, by_request, reason, stderr,
output_held}`
(`by_stop`: a client's stop ended it; `by_host`: the host's own end
did, which is nobody's stop; `by_request`: and that end was asked for
with `tools/claude-host.sh stop`, where a signal's was not;
`output_held`: a process claude started still held its output). A
connection gets
events from its first request other than `status` or `shutdown` on.
The host reads claude's lines only to answer what it must: a permission
ask (`control_request` `can_use_tool`) stays open until the reader
answers it or claude withdraws it (`control_cancel_request`), and an
answer to an ask that is not open is refused; any other control request
gets an error answer so claude never hangs on it. A line the host does
not know goes on to slk as it is, and no line ends the host. When
claude exits, the event carries its last 8 stderr lines (300
characters each) for the page to show. An allow answers with the ask's
own input (`updatedInput`), a deny with the reader's words, which
claude reads as the tool's answer, so a question is answered in words.

The shapes are the Agent SDK's own (its `sdk.d.ts`, 0.3.263, the newest
copy on the development Mac): `control_request` / `control_response`
with `subtype` `initialize`, `interrupt` and `can_use_tool`,
`PermissionResult` `{behavior: allow, updatedInput}` or `{behavior:
deny, message}`, user lines `{type: user, message: {role, content},
parent_tool_use_id}`. `--permission-prompt-tool` is a hidden option of
the installed CLI (2.1.347; `--permission-prompts`' help names it);
the SDK passes `--permission-prompt-tool stdio` for its `canUseTool`.
Not verified against a real session: that the CLI needs nothing more
than these lines to start, ask and stop, and what a follow skill's
background watch does between turns in `-p` mode. The first real
session is the reader's own.

**slk's side** is `internal/claudesession`. `Client` speaks the
protocol over one connection (`Dial`, then `Start`, `Send`,
`Interrupt`, `Answer`, `Stop`, each waiting for the host's reply and
returning `RefusedError` with the host's words; `Events` in order,
closed when the connection ends; its reader blocks while `Events` is
full, so whoever reads `Events` must make no request). `Transcript` is
what slk keeps of one session, built only from the host's events and
slk's own acts (`Prompted`, `Answered`): the reader's prompts, the
assistant's text, one line per tool call (its name and the one input
field that says what it acts on: a command's first line, a file, a
pattern, a URL; `mcp__server__tool` reads "server tool"), marked failed
when its result is an error, the reader's answers to asks, a line per
turn's end ("Worked for 42 s", "Interrupted after 3 s", or "Failed
after 1 s:" with claude's errors), an assistant line's `error` field,
and any line that is not a JSON object. Thinking and lines of other
types are not shown. Its state: Working while a turn runs, Waits for
you (`asks`) while a permission ask is open (the oldest open one is
the one the reader answers), Following between turns, Stopped once
claude exited; nothing changes it after that. It keeps 1,500 items at
most, dropping the oldest 100 at a time. `Session()` gives the pinned
thread's session, with the open ask as its question ("May it run Bash:
make build?").

**slk's actions** (`internal/ui/threadpage_session_fork.go`, the names
in `internal/gui/session.go`, the wiring in
`cmd/slk/claudehost_wiring.go`). slk has a claude host only when the
launch's environment names one (`SLK_CLAUDE_HOST_ADDR` and
`SLK_CLAUDE_HOST_TOKEN`, which the bridge sets); it connects once it
has read its session records, and on a request when not connected
(`internal/ui/threadpage_sessionhost_fork.go`). Every action's target must be a thread pinned in the active
workspace. Hooks: a line in `main.go` (`wireClaudeHost`), one in the
unpin move, `reduceThreadPage`'s last line, and the action rows.

- `start-session` (the `Target` only) is refused with no host, with
  `[claude_code]` unset, and while a session starts or runs on the
  thread; then slk asks Slack for the thread's link as `Y` does, goes
  on only if it names the same channel and thread, checks the
  workspace, the pin and the session again, and sends the host the
  config's words, folder and first message with `{link}` replaced.
  Nothing the page sends reaches the host. A host's refusal stops the
  session with the host's words.
- `send-to-session` (`{text}`, 20,000 characters at most, not empty),
  `interrupt-session` and `stop-session` act on a session that runs;
  slk adds the prompt to the transcript as it sends it.
- `answer-session` (`{request, allow, text}`) answers only the open
  ask: an answer whose `request` is not the oldest open ask's id is
  refused by slk ("That question is no longer open") and, if the ask
  closed on the way, by the host.
- Stage 2's `show-session` is gone: the session shows in its panel,
  the page's own (below).
- `continue-session` (the `Target` and `shown`): "A session belongs to its
  pinned thread" below.
- Unpinning a thread stops its session, whether the unpin was made here
  or arrives from another slk through the store
  (`TestUnpinFromTheStore_StopsTheThreadsSession`). The stop goes also
  when slk shows the session stopped; one that does not reach the host
  goes again at the next welcome
  (`TestUnpin_AStopThatFailedIsSentAgainAtTheWelcome`). Undo of a pin
  is an unpin too, and stops the session
  (`TestUndoOfAPin_StopsTheThreadsSession`).
- The session's state is the pinned thread's `Session`, so Waits for
  you gives the thread cause 2 and herdr's row reports it blocked
  (`TestSession_HostEventsMoveTheThreadAndHerdrsRow`).

Rejected: keeping stage 2's herdr pane beside the panel, two places
for one session.

Checks: `internal/claudesession`'s tests replay what the host sent in
six scenarios the fake played (`testdata/*.jsonl`, written by
`python3 -I tools/claude-host/record_fixtures.py
internal/claudesession/testdata`, with the folder replaced) and check
every item and every change of state; the client's run against a fake
host on a pipe. `python3 -I -m unittest discover -s tools/claude-host -p
'test_*.py'` runs the bridge's role (`test_bridge.py`: slk reaches the
host through the relay with the token and not without it, the host's
secret is in no argv or environment slk sees, a launch's end leaves
the host and its session and the next launch reaches them, two
launches at once share one host, a host that runs another executable
is not used) and the host against `tools/claude-host/fake_claude.py`,
which makes no model call and runs nothing: the flags, folder and
environment a session gets, every refusal, a permission ask answered
and an answer to another or a withdrawn ask refused, interrupt, a crash
with its stderr, unknown lines, stop, a session that ignores SIGTERM
killed at 10 s, the host's end ending every session, a client leaving
stopping nothing, the idle exit, one host per folder, the folder's
modes, another user's connection refused, status with no text, stop,
the cap of 8, a host after a crash ending only the claude processes it
left, a claude that cannot start, a hello's welcome and replay (what
slk missed and nothing twice, everything for another run, the lost
count, an open ask and an ended session named), an ask nobody
answered interrupted, a session's environment without `SLK_*`, an
answer and a prompt reaching every connection, a welcome naming the
options a set changed, a connection that reads nothing dropped while
the others go on, a host that starts nothing at its own start, a log
with no session text, a stale host's exit, the protocol refusal, and a
4 s load (three sessions taking turns, a mode set over and over,
clients saying hello and leaving) that keeps each connection's events
in order and stalls nothing.
`internal/ui/threadpage_sessionhost_fork_test.go` checks slk's side: a
lost connection that stops nothing, the redial and its 30 s, a welcome
that takes up a session after a restart, after the 30 s and one another
slk started, and the foot's words; `threadpage_sessionshared_fork_test.go`
what several slk on one host and cache do: a mode narrowed in one kept
by the other, an ask answered or a prompt sent elsewhere, a new run
taken up, an unpin's failed stop sent again, another workspace's
session, the dialing on after 30 s and a Continue refused because the
session runs; the session fixture `reconnecting` and its row in
`tools/pagetest/session.mjs`.

### A session belongs to its pinned thread

A Claude Code session is the pinned thread's, not slk's: slk keeps a
record of it per thread, and after slk quits and starts again the
panel shows what the session did. A session the reader or Claude Code
ended reads stopped, with **Continue** `c` beside **Start a new
session** `s`; Continue resumes the same Claude Code conversation, and
nothing else does: no restart, reload, pin or reconnect makes a host
call for an ended session. A session nobody ended comes back ("A
session comes back when its thread is opened" below).

**The id is slk's.** slk makes a version 4 UUID for each new session
(`claudesession.NewSessionID`) and the host passes it to claude as
`--session-id`; Continue passes it as `--resume`. slk keeps the record
before claude has said anything, so a session that dies in its first
second still has an id. Each hop takes only an id of that shape (the
page sends none: Continue names the thread alone; slk checks the
record's id, the host checks it again and refuses a start that names
both). Rejected: reading the id from claude's first `init` line, which
comes only with the first turn, after work may have started.

**The record** is a row of `pinned_thread_sessions` in the cache
(`internal/cache/claudesessions_fork.go`, one hook line in
`db_fork.go`), keyed by workspace, channel and thread: the session's
id, folder, worktree, the options it ran with (model, effort, mode,
Chrome), when it started, its last running state (working, waits for
you, following) and when that began, why it ended (slk's words, ''
while it runs or when nobody ended it), who ended it (`ended_by`), the
question it waited on, the times slk continued it by itself (the
last three, and whether the last is still open), why slk decided
not to (`halt_why`), and the session those five from `ended_by` on are
of (`end_written_for`, "A cache from before this" below). slk writes it
through `writePinnedThreads`, so the version moves and every slk reads
it again. The slk that started or continued the session writes the
whole row when the host says it started; after that every slk attached
writes only what it knows: the state when it changes (a turn starts or
ends, an ask opens or closes, it exits), and each option claude took,
from the host's `options` event, which every connection gets, by the
name slk's table has (the event's `names`; a full model name claude
reports is kept as the name asked). Rejected: each slk writing the
whole row from its own copy, as before: with the app and a pane
attached, a copy older than the other's put back a mode the reader had
narrowed in the other, and Continue then resumed wider
(`TestSharedSession_AModeNarrowedInOneSlkStaysNarrowInTheRecord`). A
new line of output writes nothing
(`TestSessionRecord_KeptAtStartAndAtEachStateNotAtEachLine`). A write
that changes nothing leaves the version. A new session on the thread
replaces the row. Each read of the records first deletes those nothing
shows any more: a thread unpinned more than an hour ago (past the
unpin's Undo) and not pinned again, and any that ended (a slk saw why)
with its state unmoved for 30 days (Claude Code deletes its own session
files after 30 days, so Continue could not resume it); a stopped session
whose row went is no longer shown
(`TestSessionRecord_AReadDeletesWhatNothingShows`). A session no slk saw
end keeps its row however old, since it may still run (between turns
for a month) and its later writes need the row: a limit, as such a row
of a pinned thread stays until the thread is unpinned. The column
`unpinned_at` is added as the cache opens when a table made by an
earlier build of this branch lacks it
(`TestSessionRecords_ATableWithoutUnpinnedAtGainsIt`).

**The panel's text: slk keeps its own copy.** With the record slk keeps
the session's last 200 items, what the panel shows, as JSON
(`{"v":1,"items":[...]}`) in the row's `items_json`, written with a
plain UPDATE that leaves the version, when the transcript comes to
rest (a turn ends, an ask opens, it stops) and at most every 10 s while
a turn runs. After a restart the panel shows them. A crash loses at
most 10 s of a turn's lines. Rejected: having
the host read Claude Code's own session file. It is complete, but its
format is internal to Claude Code and changes between versions, files
reach hundreds of MB, and it would be a second parser on the Mac.

**After a restart** a thread whose record this slk does not run shows
as the record left it until the host's welcome, which takes up a
session the host still runs. An ended one reads Stopped, and its card
says why in the words it stopped with ("Stopped by you.", Claude Code's
exit, the host's refusal). It offers Continue on any ended session with
a record, while `[claude_code]` is set. One nobody ended is lost, and
comes back (the next section).

**Continue** (page action `continue-session`, the `Target` and, as
for Start, `shown`, what the options row showed; the page's still gate
and `slk.inAct` rule as for Start, the row held still too, the key `c`
in the panel). slk refuses it with no host, with `[claude_code]` unset,
while a session starts or runs on the thread, without a record, and
when the row changed as the reader pressed. Continue runs with exactly
what the row shows, never wider: while a stopped session can be
continued, the row shows the record's options, and a choice made in it
then goes to the record too (every slk shows it) as well as to the
thread's choice; Start, pressed then, runs with the same row (where a
new session runs is the thread's choice). An option name slk no longer
offers falls back, and the card says so before the press: the
permission mode to Ask first, the narrowest, never a wider one; another
option to the default. slk then sends `start` with `resume: <id>`, the
config's words, the record's folder and worktree, those options
(claude's `-p` resume keeps the model but not the mode, so all of them
go again), and a
first message only when the session was working or waited for the
reader when it stopped: `[claude_code] continue_message`, by default
T3 Code's careful wording (the next section). A session that was
between turns, or that the reader
stopped, continues waiting for his prompt ("Continued. It waits for
your prompt."). The host refuses, and the card says why, when Claude
Code no longer has the session's file (`<config>/projects/*/<id>.jsonl`,
with `$CLAUDE_CONFIG_DIR` or `~/.claude`; the card then offers a new
session alone, "A resume the host refuses" below), when a live Claude Code
process holds it (`<config>/sessions/<pid>.json` naming the id), and
when the worktree is gone; a worktree session resumes with the
worktree as its folder, with no `--worktree`. A refusal by claude
itself ends the session with its stderr on the card, as for a start.

**Bugs fixed with it.** An unpin that arrives from another slk through
the store now stops the thread's session here too. `:agent` on a
thread while pinned threads are on is the pin and the unpin, with the
notice, its Undo and the session's stop
(`TestAgentUnmarkOfAPinnedThread_IsItsUnpin`); before, its unmark
removed the pin with none of them.

**Keys.** `c` is Continue in the panel; the options row's Chrome
moved from `c` to `b`.

Checks: `internal/claudesession/record_test.go` (the id, the kept
items, a restored and a continued transcript, the resume request),
`internal/cache`'s `TestSessionRecords_KeptPerThreadAcrossSlks`,
`TestSessionRecords_StateAndOptionWritesLeaveTheRest` and
`TestPruneSessionRecords`,
`internal/ui/threadpage_sessionrecord_fork_test.go` (the record's
writes, a restart's panel, Continue and every refusal, the two bugs),
`threadpage_sessionshared_fork_test.go` (Continue runs with what the
row shows, a mode no longer offered, the welcome's options, the
deletes),
the host's resume tests in `test_host.py` against the fake claude
(which keeps a session file under `$CLAUDE_CONFIG_DIR` and refuses a
`--resume` without one, as claude does), the session fixture `ended`,
and `tools/pagetest/session.mjs`'s Continue rows (c and a click
continue; a c the page made, a c on a card with no Continue, and a c
just as Continue appears continue nothing). At the short address,
`internal/gui/apphost_session_fork_test.go` (the panel's part, its move
on the event stream, start, Continue, a prompt and stop with the
cookie, nothing without it) and `tools/pagetest/shortaddress.mjs`'s
Continue rows.

### A session comes back when its thread is opened

A session whose process is gone and that nobody ended is lost, not
stopped. slk restarting, the claude host dying, and the Mac rebooting
all end the process with nobody asking for it. Before,
each left a Stopped card the reader had to find and press. Now the
thread shows the session as it was, and it carries on: at his next
message when it was idle, by itself when a turn was running. T3 Code
does this under "Continue threads after restarts"; the rules below are
its rules wherever slk has the same notion (file and line are T3 Code's
at commit 90b91e17, under `apps/server/src/orchestration-v2/`).

**Who ended it.** The record's `ended_by` is `reader`, `claude`, `gone`,
`host`, or '' for nobody (and `unwritten` in a row from before the
column, "A cache from before this" below). The reader ends a session with End session or an unpin,
and the record says so from the press, not from the exit, so a slk that
restarts in between brings nothing back
(`TestLost_ASessionHeEndedStaysEnded`); the unpin's own SQL writes it
too, for a slk that does not show the session
(`TestUnpinThread_EndsItsSessionAsTheReaders`), and a thread pinned
again gets nothing back
(`TestLost_AnUnpinEndsItAndPinningAgainBringsNothingBack`). Claude Code
ends one when it exits by itself, is killed, cannot start, or when the
host refuses its resume for good; `gone` is the one refusal after which
nothing can continue it (Claude Code no longer has the session). The
host's own end is nobody's: its exits carry `by_host`, and slk takes
one as a loss (`TestApply_TheHostsOwnEndLosesTheSession`).

**End session stands until the session is ended.** No failed stop
gives the press up. A stop that did not reach a host that runs the
session fails the action and keeps the press, so the loss slk then sees
is his end, and the stop is sent again when a host answers that still
runs the session: the bridge is down, the dial failed, or the bridge
itself refused (it found a host that speaks another protocol or runs
another claude executable, and answers every request in its own words;
`TestLost_AStopTheBridgeRefusedKeepsEndSession`). The failed action
says the press is kept: "… slk ends the session once the claude host
answers." The host refuses a
stop in two ways only, each with its own rule. A stop the
host has no session for ends the session as his at once
(`TestLost_EndSessionWhileSlkCannotReachTheHostStands`). A press that
lands while a continue is on its way (slk's own or his) waits for it:
when the session starts, the stop goes out; when the continue is not
taken, the session ends as his
(`TestLost_EndSessionWhileSlksContinueIsOnItsWayStands`). The press is
for the session it was pressed on: when the start or the continue it
waited for fails, nothing ran and the press ends there, and a new start
of the thread takes none over. Before this it stayed asked and stopped
the next session he started on the thread
(`TestLost_AnEndPressedOnAStartThatFailedDoesNotStopTheNextSession`,
`TestLost_AnEndPressedOnAContinueThatFailedDoesNotStopALaterRun`).

**A stop of the host that was asked for.** `tools/claude-host.sh stop`
is the one switch that stops sessions, so nothing it stopped starts
again by itself. Its exits carry `by_request` beside `by_host` (a
signal's do not: SIGTERM is also how the Mac shutting down ends the
host), and slk keeps `ended_by = 'host'` with no end sentence: the
session is still lost, so an idle one comes back at his message, and
one that was in a turn or at a question reads Halted with "slk did not
continue it by itself, because you stopped the claude host." until he
continues it or writes to it. `AfterLoss`
has the row, before every other reason
(`TestLost_AHostStoppedOnRequestContinuesNothingByItself`). slk may not
see those exits (it was not running, or its connection went first), and
while it runs its redial starts a new host within seconds. So the host
keeps what an asked stop ended in `stopped.json` and its welcome names
each (`stopped`, key and session id) until a session starts for the
key again; slk marks the ones it shows lost, with that id, before it
decides about any loss
(`TestLost_TheWelcomeNamesWhatAnAskedStopEnded`; the host's
`test_a_stop_that_was_asked_for_says_so_and_the_next_host_remembers_it`).
Only a host that died unasked (a kill, a crash, a restart of the Mac)
is a loss slk continues. An unpin ends such a session as the reader's,
as any lost one. Rejected: telling an asked stop from a death by the
exit alone (a slk that was down, or whose connection closed before the
exits, would continue what the reader had just stopped); ending those
sessions as Stopped (an idle one would get a card to press for a stop
that lost nothing of it).

**What slk shows** (`claudesession/lost.go`,
`internal/ui/threadpage_sessionlost_fork.go`). Until the host's welcome
slk cannot know whether the host still runs the session, so it draws
nothing it does not know (`TestLost_UntilTheHostSaysItShowsAsItWas`).
The session's own word reads **Connecting**, grey with the dotted ring
Checking has, on the panel, the thread's chip and the sessions line,
whatever the record says it was doing: Working there would be a claim,
and looked the same as a turn slk had continued. The panel has what slk
kept of the transcript, with no line that says slk lost it (that is
drawn once the host said it is gone), no row that says it works, no
card and no "Next session"; the box alone says "Connecting to the
claude host…" and takes nothing; and only scrolling, hiding the panel
and going back do anything, so the key line names only those and the
options show no key. This is a rule of what is drawn, not a state:
`pinned.Session.Connecting` beside the state slk last saw, read by
`SessionWord` alone. The thread's row, its sentence and its place still
go by that state, so nothing in the sidebar jumps for the few seconds
it lasts.
A session the welcome names is taken up as before. One it does not
name, and that nobody ended, is lost:

- It was between turns: the word an idle session has, no card, the box
  ready, End session beside the word.
- It was in a turn, or waited for an answer, and slk did not continue it
  (below): Halted (`pinned.StateHalted`: the amber triangle and the
  word on the row, the thread's head and the panel), a line in the
  transcript where slk lost it ("slk lost the session here. What it did
  after this is not shown.", or "slk lost the session here." at a
  question: the line marks the place, and what was lost is said once,
  on the card), and a card that says what was lost, the
  question's words, why slk did not continue it, and **Continue** `c`.
  The question is gone with the process: Claude Code does not ask again
  on a resume unless it still needs to, and the card says so.
  The card has the Stopped card's shape: the state's shape (the amber
  triangle here, the grey square there) before one bold sentence, the
  lines under it, and the buttons as its last row; the buttons carry
  their keys, so no sentence repeats them, and the card does not repeat
  the panel's word or the box's words. The line where slk lost it is
  amber only while the session is halted there; once it went on (slk or
  he continued it) the line marks the place in the quiet ink, triangle
  included, so amber stays where he must act. A to-do entry the session
  left in progress draws as one still to do while it is halted or
  stopped: nothing in a panel no process runs wears the mark of work
  going on.
- While a continued session works its box says "It is working. Your
  message waits for its turn." The box's placeholder is one line at
  every width of the field; where the field is narrower than its words
  (at 1100 px, beside Interrupt) `fitPlaceholder` in `session.js` shows
  as many of them as fit, cut at a word's end, with an ellipsis after
  them ("It is working. Your message…"), and the field's title holds
  the words whole. It cuts as the reply box's `fitPlaceholder` in
  `box.js` does, and the box contract's `placeholder` row holds both. A
  placeholder alone never makes the box taller than its least height,
  two lines (`session-comes-back`, at 760, 1100 and 1440), and its
  words stay on the first: a box's hint is one line in every box. Tried
  first and taken back: a box as tall as its placeholder's words need,
  which made an empty box taller than one with nothing to say; and
  `text-overflow: ellipsis` on the placeholder, which Chrome does not
  draw in a `textarea`, so the words were cut mid-letter with no mark.
- Internally a lost session's transcript stays `StateStopped` with
  `Transcript.Lost` set, so everything that asks "does a process run"
  answers as for a stopped one; `Session()` maps it to Following or
  Halted for what the reader sees.

**Nothing starts when the thread is opened.** An idle session's process
starts at his next message (`send-to-session`, which then carries
`shown`, the options row as he sent it; `pageWakeSession`): `claude
--resume <id>` in the record's folder or worktree, with the options the
row shows, his message as the prompt. The page sends only once the row
held still, and slk refuses a message whose `shown` is not what the row
shows now, as for Start and Continue. Opening the thread, drawing its
panel and reloading the tab ask the host nothing
(`TestLost_AnIdleSessionComesBackAtHisMessage`,
`TestLost_ThePanelShowsTheSessionOfTheOpenThread`). Rejected: starting
the process when the thread is opened. A thread is opened by moving the
cursor, an idle Claude Code process holds memory and one of the host's
8 places, and nothing is lost by waiting: the transcript is slk's own
copy and the box is ready either way.

**slk continues a lost turn by itself.** This is the one path where a
Claude Code process starts and a turn runs with nobody pressing
anything. `claudesession.AfterLoss` decides it and nothing else does;
`TestAfterLoss_EveryCombination` checks every combination of its
inputs. slk starts the session again (`--resume`, its folder, the
options its row shows) and sends `[claude_code] continue_message` only
when all of this holds:

- the process is gone: the host answered a dial or a hello and its
  welcome does not name the session. Never by an older welcome's list:
  a lost session read after a welcome gets a new hello first
  (`TestLost_ReadAfterTheWelcomeItIsDecidedThen`,
  `TestLost_ReadAfterTheWelcomeARunningOneIsTakenUp`);
- a turn was running when slk last saw it, or slk saw work of the
  session running in the background that had not ended ("What a lost
  session ran in the background" below). One that was idle with nothing
  running is not continued, there is nothing to continue: it waits for
  him. One that waited for an answer waits for the reader still, as in
  T3 Code, which does not continue a run that waits on a user request
  (`RestartContinuation.ts:67-78`, "runtime-request");
- nobody ended it (T3 Code: `:99-144`, `:227-233`);
- no slk decided to leave it waiting (`halt_why`, below);
- its claude host was not stopped on request (above);
- its thread is pinned in this slk, and neither snoozed nor settled
  (T3 Code: archived, deleted, settled, snoozed, `:55-59`);
- `continue_after_restart` is not `false` (T3 Code's
  `continueThreadsAfterServerUpdate`, on by default,
  `packages/contracts/src/settings.ts:1503-1505`);
- slk finds the loss as it starts or finds the host again, within a
  minute of the host answering its dial (`ContinueWithin`). T3 Code
  continues at its start, for every thread whose run was running, not
  when a thread is opened
  (`ProviderRuntimeRecoveryService.ts:1010-1015`,
  `RestartContinuation.ts:177-246`). slk reads the records of one
  workspace at a time, so a loss it finds when the reader switches
  workspace later waits Halted and says so
  (`TestLost_FoundLongAfterTheHostAnsweredItWaits`);
- it was not sent already for this lost turn. slk writes that it
  continues (`continued_at`, `continue_open`) before it asks the host,
  and asks only once that is written
  (`TestLost_NoContinueGoesOutBeforeItIsKept`); the session's `started`
  event clears `continue_open`. A slk that restarts in between finds it
  set and sends nothing (T3 Code keeps a message id per source run,
  `:262`, `:273-274`). A turn slk continued and that is lost again is a
  new lost turn, continued once more;
- it has not continued this session 3 times in the last 5 minutes (T3
  Code's `MAX_CONTINUATION_CHAIN` and `CONTINUATION_LOOP_WINDOW_MS`,
  `:42-43`, `:301-323`): a turn that takes the host down each time it
  runs is otherwise started for ever
  (`TestLost_NeverTwiceForTheSameLostTurnAndNotForEver`).

When one of these fails for a lost turn, the session reads Halted and
its card says which, every reason in one form: "slk did not continue it
by itself, because …" (`claudesession.NotContinued`; "slk" in lower
case there as everywhere, also at the start of a sentence;
`TestLost_WhatSlkNeverContinuesByItself`,
`TestAfterLoss_SaysWhyItWaits`). The host's cap holds: a resume it
refuses ("8 sessions run already; stop one first.") leaves the session
Halted with "… because the claude host already runs 8 sessions. Stop
one first.", and slk does not try again
(`TestLost_WhyTheHostDidNotTakeSlksContinue`). The thread's row says
the loss in the card's words, in two lines as every other row: "slk
lost its session in the middle of a turn." (`pinned.Session.HaltSentence`).

**A lost turn is decided once.** Several of the conditions change with
time or with the slk that asks: five minutes pass, a snooze ends, a slk
that starts later finds the loss "as it starts". So when slk decides to
wait it writes why to the record (`halt_why`,
`waits`), `AfterLoss` reads that first, and every slk that starts later
finds the loss decided, with the same words on the card. The session
starting again, at his Continue or his message, clears it
(`TestLost_ADecisionToWaitStandsForASlkThatStartsLater`). So does slk
finding the session running in any other way: a `started` event or a
welcome for a run another slk started, or for a continue of its own
whose reply never came. That also closes a continue of slk's own that
still read open (`decisionOver`,
`TestLost_WhatSlkKeptAboutALostTurnEndsWhenTheSessionIsFoundRunning`);
before this the reason, or the open continue, outlived the run, and the
next lost turn waited with a sentence that was no longer true. A lost
question is decided by the record's state alone and writes nothing.
The setting is not kept either: while `continue_after_restart` is off
each slk says so from its own setting, and the slk that starts after he
turns it on decides the loss anew, which continues the turns that
waited for nothing else
(`TestLost_ATurnThatWaitedForTheSettingIsDecidedAgainOnceItIsOn`).
Before this the sentence was kept as the others are, and "…because
continue_after_restart is off in config.toml." stayed on the card with
the setting on.
Before this, the decision lived in the memory of the slk that made it:
a slk started six minutes after it had stopped trying, or two days after
a loss was "found late", continued the turn. Rejected: recomputing each
condition from stored times (the cap's window, when the loss was first
seen, when the snooze ended): three more columns and the same answer.

**The cache's row decides, whichever slk asks.** Several slks share one
cache and one host (the app and the terminal panes). Each decides from
its own copy of the record, which it does not read again while it
follows the session, so its copy can be older than an End session
pressed in another slk or a decision made there. The write that
precedes slk's own continue is therefore conditional: one `UPDATE …
WHERE` the row still reads lost and undecided (`ended_why`, `ended_by`
and `halt_why` empty, `continue_open` 0), in the cache's write
transaction (`SaveSessionContinuedIfUndecided`,
`TestSessionRecords_SlksContinueIsKeptOnlyWhileTheRowIsUndecided`). When
no row changed, slk asks the host nothing and shows the session as the
cache has it from there (`decidedElsewhere`): Stopped by him where he
pressed End session in the other slk
(`TestLost_EndSessionInOneSlkStandsInAnotherOnTheSameCache`), Halted
with the other's reason where that one decided to wait
(`TestLost_ADecisionToWaitInOneSlkStandsInAnotherOnTheSameCache`), and
Halted until the session starts where the other's continue is on its
way, so two slks that find the same loss send one continue
(`TestLost_TwoSlksOnOneCacheSendOneContinueAndEndSessionStillStands`).
Before this, End session pressed in one slk while both said
"Reconnecting…" held only if that slk's stop was served before the
other's welcome: otherwise the other continued the turn from its older
copy.

**What it sends.** The message is T3 Code's (`RestartContinuation.ts:39-40`):
what the cut turn started may have finished, may still run, or may not
have happened, and only Claude Code can look, so it is told to check
before it repeats anything that changes state. In the transcript it
follows the lost line, outlined where the reader's own messages are
filled, on one line that starts "slk sent this by itself:" (T3 Code
marks its message `createdBy: "agent"`, `creationSource: "server"`,
`:347-371`). The message is six lines at the panel's width, more than
the work that follows it, so a line that cuts it is a fold, as a
background end's line is ("What the session runs in the background"):
the page measures it (`fitBySlk`), shows the chevron, and a click or
`o` opens it to the message whole. One that fits its line opens
nothing and has no chevron.

**What a lost session ran in the background.** A process started with
`claude --resume` has none of the old process's background work: no
background command, no subagent, no monitor, and no output of any
reaches it. The transcript it resumes still says in its tool results
that they run, so a session resumed with no word of it waits for a
build that will never report. And a session that waits between turns
for a background build is idle only in name: the build's end would have
started its next turn. So (`internal/claudesession/lostwork.go`):

- When slk learns the process is gone (`LoseNow`, or `HostSaid` for a
  session it restored from its cache), the work it saw running moves
  from the live tracker onto the line where slk lost the session
  (`Item.Work`, kept with the items). The panel lists it under that
  line, a row each with its kind, and the live background line shows
  none: a new process runs none of it, and shows what Claude Code then
  says it runs. A session lost between turns has no such line unless
  it ran work.
- A session lost between turns while slk saw such work is `LostWork`:
  slk continues it by itself under the same conditions as a lost turn
  (`Loss.Work`, `TestAfterLoss_EveryCombination`), and when it does not
  it reads Halted, its card and its row saying "slk lost the session
  while it ran work in the background". The record still says it was
  between turns; a slk that starts later knows it from the kept line.
  Its message, from slk or from Continue, is "Continue where you left
  off." and not `continue_message`: no turn of it was cut, the
  transcript above shows the turn ended, and `continue_message` (by
  default) tells the session its last turn was cut short
  (`continueMessage`, `threadpage_sessionlost_fork.go`).
- In the list under the line a command is set in the code face and an
  agent's task, which is words, in the list's own face.
- When slk missed lines of the session and saw no work, it cannot say
  what ran. It then does not continue a session lost between turns by
  itself, and the line says so: "slk does not know what it ran in the
  background: it missed lines of the session. So it waits for your
  message."
- Every message that resumes a lost session carries a note of slk's
  after the message's own words (`RestartNote`): slk's continue
  message, the Continue button's, and the reader's message to one that
  was idle. It says a new process continues the session, that nothing
  the old one ran in the background can be reached and none of its
  output will arrive, what slk saw running (or that it saw nothing, or
  does not know), and to check that a command is not still running
  before starting it again. The transcript keeps the note apart from
  the message (`Item.Note`) and draws it as slk's: inside the fold of a
  message slk sent, and as a fold "slk sent this by itself:" under the
  reader's own message. A session that was ended, not lost, gets no
  note.
- A session found running after all (a host that answers later, in the
  same process) has its work back in the live tracker, and the line
  goes.

Limits. A background command is not always dead. Measured with Claude
Code 2.1.355: it starts each background shell in a session and process
group of its own, so the claude host's `killpg` of claude's group never
reaches one. Claude ends its shells itself when it is told to end
(SIGTERM, which the host's stop sends 5 s after closing stdin, and
which a new host sends to the sessions a dead host left), so after a
stop, a host that went, or a restart of the Mac nothing is left. A
claude killed hard (SIGKILL alone, a crash, the out-of-memory killer)
leaves its background shells running with parent 1; the comment in
`host.py` that a shell left behind "goes with" the group is wrong on
that path, and the host is not changed here. That is why the note says
"cannot be reached" and "check that it is not still running" and never
"stopped". The continue message's own words ("Your last turn was cut
short") are also sent to a session lost between turns with work
running, where no turn was cut; the note after them says what
happened. The list is what slk saw: work that started while slk was
away, of which the host kept no line, is not on it.

**Where it runs.** The folder and the worktree of a resume are the
record's: not the page's, which names neither
(`TestContinueSession_TheRecordsIDOnAPinnedThreadOnly`), and not
`[claude_code]`'s folder as it is set now
(`TestLost_AResumeRunsInTheRecordsFolder`). Nothing checks them against
a list of allowed folders, in slk or in the host: the host takes any
absolute folder that exists (`start` in `tools/claude-host/host.py`).
So whoever can write slk's cache can name the folder a session is
resumed in. That was so for Continue before; with slk's own continue it
now happens with no press.

**The permission mode carries.** A resume runs with the options the row
shows, which for a session that comes back are the ones it ran with,
Bypass permissions included ("Bypass permissions is chosen for one
session" below; `TestLost_BypassCarriesOnTheSameSession`). slk's own
continue takes every option from the record (`recordOptions`) and
nothing the reader holds on the row: a choice of Bypass permissions he
made on a lost session's row, before the host answered, is for a start
or a continue he presses, so slk continues in the mode the session ran
in, withdraws the choice and says so in the transcript
(`TestLost_SlksOwnContinueNeverTakesAChoiceOfBypass`). Before this fix
that continue went out in Bypass permissions with no press of his.

**A resume the host refuses.** "Claude Code no longer has this session"
and "The worktree … is gone" cannot change by trying again: the session
ends, Stopped with those words. For the first, the record says `gone`
and the card ("Claude Code no longer has this session, so it cannot
continue.", the host's reason on a second line) offers Start a new
session alone, under the transcript slk kept: a Continue there could only be refused again, now and after a
restart of slk (`TestContinueSession_TheHostsRefusalShowsOnTheCard`).
A worktree can be put back, so that card keeps Continue and its record
says Claude Code ended it
(`TestContinueSession_AWorktreeThatIsGoneKeepsContinue`). "A session
already runs" means another slk continued it first: slk
says hello and takes it up, and the message went once
(`TestLost_AnotherSlkContinuedItFirst`). A message the reader typed
to it reached nobody with that refusal, so its action fails ("The
session still runs, so your message was not sent. Send it again.") and
the page puts his words back in the box
(`TestLost_HisMessageToASessionTheHostStillRunsIsGivenBack`). Any other refusal of the
reader's own message or Continue shows as a line and leaves the session
as it was (`TestLost_AResumeTheHostDoesNotTake`).

**A cache from before this.** The start that adds `ended_by` writes no
row. Several slks share the cache, built from different commits, and an
older one still running keeps the record of a session it runs: a start
that filled the old rows in (it once wrote "Stopped while slk was
away." into every row with no end sentence) ended that record under
it, and the older slk's own prune of ended records then deleted it. So
the column's default, `unwritten`, marks a row no slk that knows the
column has written: a session from before this, or one an older slk
started on a thread whose row it inserted. The word says nothing of the
session, which may run. `SessionRecords` reads such a row ended each time, without
writing that: by the reader where slk wrote "Stopped by you.", else by
Claude Code, with "Stopped while slk was away." where the row has no
sentence. So the upgrade starts nothing, and every session from before
reads as it did, with Continue. One the host still runs is taken up at
the welcome, which writes that nobody ended it
(`TestSessionRecords_ARowFromBeforeEndedByReadsEnded`,
`TestOlderSlk_AStartLeavesTheSessionItRunsAsItIs`,
`TestLost_ASessionFromBeforeStaysEndedUnlessTheHostRunsIt`). An older
slk on the same cache writes an end sentence and no `ended_by`: that
reads ended too (`TestAfterLoss_AnOlderSlksEndStaysEnded`). Rejected:
the fill of the old rows as one transaction with the column, run once
for the file. Once is still under whichever slks run then, and
`TestAcrossBinaries` holds that a start changes no row of an older
build's.

The default reaches only a row an older slk inserts. On a thread whose
row a newer slk has written, an older slk's next session updates that
row and leaves `ended_by`, `question`, `continued_at`, `continue_open`
and `halt_why` as they were written for the session before: a session
after a lost one read lost, and slk continued it by itself when its
process went. So the row names the session those five are of,
`end_written_for`, which every write of one of them sets to the
row's own session (the four in `claudesessions_fork.go` and the unpin's,
`UnpinThread`). A row that names another session than its own reads
as an `unwritten` one, with none of the five, and neither a continue of
slk's nor its decision to leave the session is kept on it. Two writes
make the row that session's, with nothing of the one before: the
welcome's write of its state, and an unpin, which ends a session with no
end sentence as the reader's
(`TestOlderSlk_ItsNextSessionReadsNothingOfTheSessionBefore`,
`TestOlderSlk_AnUnpinEndsItsNextSessionAsTheReaders`). Rejected,
not built: a table of its own for the five, keyed by the session's id.
It says the same by its key, but the slks of the builds between the two
columns write the five in this table and would go on writing them here.

Limits: '' there (no slk that knows the column has written the row) is
read as the row's own session, because a slk from between the two
columns wrote `ended_by` for it and a start fills no row
(`TestSessionRecords_ARowFromBeforeItsEndNamedItsSessionReadsAsWritten`).
So an older slk's next session on a row only such a slk wrote is still
read by the session before. And a session that a slk from between the
two columns starts on a row this build wrote reads ended, with Continue,
until the host's welcome names it; this build's write then drops what
that slk had continued of it. It can last one change of the session's
state longer: a write of the state that comes before the other slk's
row has the session's id changes nothing, and this build writes the
state again only when it changes.

**The thread's id.** The record's three key columns are the id of the
thing the session belongs to, never a Slack address: nothing in the
sessions' code opens or looks anything up by them. Which thread is open
is asked in one place, `openThread`
(`threadpage_sessionpanel_fork.go`), so a thread with no Slack thread
gets its session back by changing that function alone.

**Limits.**

- slk's record is what a slk last saw. When no slk was attached as a
  turn ended and the host then died, the record still says working, and
  slk continues a turn that had ended. The message's wording covers it:
  Claude Code is told to check, not to repeat.
- T3 Code also skips a run the user had asked to stop when the restart
  cut the stop short (`:99-144`). slk keeps End session from the press,
  but not an interrupt: a turn he interrupted in the last moment before
  the loss is continued.
- After a restart slk follows the sessions of the active workspace
  only (`sessionJoined`, `readSessionRecords`). A session of another
  workspace is taken up when he switches there; until then its events
  are dropped, so its record keeps what a slk last wrote (working, say)
  however its turn ended, and even when the session ended. What follows
  from it, once he switches there: a session the host still runs or
  remembers (30 minutes after its end) shows as the host says; one the
  host no longer names is a loss decided from that old record. Within a
  minute of the host's answer a record that says working is continued,
  though its turn may have ended; later than that it waits Halted with
  Continue, so a turn truly lost in a workspace he is not in is not
  continued by itself. Not built, because it is not a contained change.
  It takes slk following every workspace's sessions: reading and
  restoring every workspace's records at start; holding the other
  workspaces' pins (pinned, snoozed, settled), which today are in
  memory for the active one only; reading both again before each
  decision, since another slk on the same cache writes them and only
  the active workspace's version is watched; and the checks on the
  active workspace in the session code (`pinnedThread`, `sessionJoined`,
  `readSessionRecords`, `sessionRecordsRead`) moving to that lookup. Or
  the host says it instead: it keeps each session's last state beside
  `children.json`, the next host's welcome reports how the sessions the
  last host left stood, and slk decides from that, not from its record;
  this also closes the first limit above.
- An End session whose stop did not reach the host is kept in the
  memory of the slk he pressed in; the record says he ended it, but a
  record's end gives way to a host that runs the session. So when that
  slk restarts before it reaches the host, and the host still runs the
  session, the slk that starts takes it up as running and clears the
  end: the press is lost. He sees the session running and can press End
  session again. Not built: a slk that takes up a session whose record
  says the reader ended it could send the stop instead of clearing the
  end.
- A stop of the host that was asked for is known by the host's own
  word (`by_request`, `stopped.json`). A host stopped another way on
  purpose (`kill <pid>`) is a host that died, and its turns go on once
  a host answers again.

Rejected, besides the above: reading Claude Code's own session file to
learn whether the lost turn had ended (its format is internal and
changes between versions); a table of its own in the cache that one
slk claims a session in before it continues it, to hold "once" across
several slk (it would have to be cleaned after every crash; the
conditional write on the record's own row, above, needs no such table,
and the host refuses a second start for the same thread); asking
before each automatic continue (the owner chose T3 Code's behaviour:
on by default, one key to turn it off).

What Claude Code 2.1.355 does, tried with real sessions through a test
host: `--resume <id>` keeps the session's id and file, runs in the
permission mode passed with it, and does not put an open question
again; `--resume` of an id it does not have exits 1 with "No
conversation found with session ID"; a new host ends the Claude Code
processes the last host left before it accepts a connection.

Checks: `internal/claudesession/lost_test.go` (the table, the reasons,
the last three times, what a lost transcript shows),
`internal/ui/threadpage_sessionlost_fork_test.go` (`TestLost_*`: each
path above against the fake host), `internal/cache`'s
`TestSessionRecords_KeepWhoEndedItAndSlksContinues` and the migration's
test, the host's `by_host` and `by_request` tests in `test_host.py`,
the session fixtures `asleep`, `asleep-bypass`, `halted`,
`halted-asked`, `halted-why`, `halted-host-stopped`, `continued`,
`connecting`, `resume-refused` and `ended`,
and `tools/pagetest/session-comes-back.mjs`.

### The session's options

The panel's composer row, under its box as in T3 Code's composer,
shows the session's model, effort, permission mode and where it runs,
each a button with its key (`m`, `p`, `W`, `b` while the keys are in
the panel) that opens
its menu, a layer (`session-option`): j and k move, Enter or a click
chooses, Esc closes, any other key closes it and does nothing else.
While a session runs, Where and Chrome cannot change: their buttons have
no key cap, "set at start" is said once, after Where, and `W`
and `b` only say so in a toast, in the row's words ("Where is set at
start.", "Chrome is set at start."): a plain toast, since nothing was
refused and amber here is the Bypass warning's.
A session that comes back ("A session comes back when its thread is
opened" above) has Where alone set so: the words follow Where, and
Chrome, after them, keeps its key and its menu.
All keys names `m` as "Model, effort and speed", `p` as "Permission
mode", and `W` `b` as "Where it runs and Chrome, before a session
starts".

**No option key is a sidebar key.** A key that opens an option's menu
is never one that acts on a thread in the sidebar (`slk.pinned.keys`:
`e` settles, `w` snoozes), so no letter means two things a column
apart. The effort has no key: it is in the model's menu (`m`, then →).
Where it runs is `W` (it was `w`): no key of the sidebar, of the panel,
or of the page anywhere else, and capital as the panel's `X` is. In the
panel `e` and `w` now do nothing. `tools/pagetest/static.mjs` fails
when a key of the page's `optionKeys` is one of `slk.pinned.keys`, or
when slk's rows name other keys than the page's. The panel's `n` (Deny)
and the sidebar's `n` (New thread) stay as they were.

**The model and its effort are one control**, as in T3 Code's composer
(its `ComposerControlsBar` gives the model picker the effort as a
suffix of its trigger and a column of its popup). The button says the
model and then the effort ("Model Opus 5.6 High"; Claude Code's own
effort is not named), and its menu lists both side by side, Model then
Effort, in the same layer: ← → (or h l) move between the lists, ↑ ↓ (or
j k) inside one. A model chosen keeps the menu open and takes the
keyboard to the effort, as T3 Code's does; an effort chosen closes it,
where T3 Code's stays open until Esc: slk draws the chosen row again
with its check, and a row drawn again under the keyboard holds the keys
(the still rule), so the menu ends on the choice instead. The choice the
thread already has sends nothing. Left out, since one provider with
five models needs none of it: T3 Code's provider rail, search field,
favourites, "New" badges and jump keys; and → does not choose the model
it leaves, since the efforts are the same for every model here. The
mode, place and Chrome menus are as they were, one list each.

**A menu leaves no piece of a word beside it** (`drawMenu` in
`session.js`). It opens over its button, inside the box's left and right
edges. The model's menu is as wide as the box wherever the box is wider
than the menu's own 418 px, so it is one size in every state. A menu of
one list keeps its own width unless one of its sides would run through a
button of the box, the card or the options row, through "Next session",
or through a line of the card's words (`cuttable`): that side then goes
out to the box's edge, so the thing is covered whole. A side put at the
box's edge lies 3 px past it: with the panel under the thread the
thread's lines reach 2.5 px past the box, and a menu that ended at the
box left a sliver of each line it covered. The box's hint is not drawn
while a menu lies over the box: `fitPlaceholder` alone writes the hint,
and writes none then. (The menu's code wrote it too; a draw of the
panel or a change of the field's width under an open menu put the words
back, and a menu that closed left them uncut.)

**A menu ends above its button and cuts no box near its top.** Its
bottom edge is 4 px above its button at every window size, so the
options row it belongs to stays in view under it; it was put under the
button, over the row, the path line and the key line, in a window with
too little room above (960x520). It keeps 8 px from the window's top
and starts 4 px under the thread's header where the header is over it,
and a menu taller than that room scrolls inside itself, with the
keyboard's row kept in view (`reveal`). In a window up to 560 px tall
its rows are 28 px, not 32, and a list's heading has no space around
it, so the model's three lists are whole between the header and the row
at 960x520. Its top edge does not run through the thread's reply box or
along it within 3 px, and it never starts inside the card: such a box
is under the menu whole, 3 px past its edge, and the menu is the taller
for it. Chrome's menu, of two rows, started under a stopped card's first
line and left the card's border and "Stopped by you." over it, the rest
of the card cut by its edge. The height a menu gains is under its last
line (of the model's lists, under the last row of them), so every
menu's heading starts at one place under its top edge. Rejected: the
height above and under a single list's rows, half each, which put
Chrome's heading 39 px under its menu's edge over a stopped card and
70 px over a crashed one, where the Mode menu's is 17 px.
Rejected: ending the menu below the reply box, inside the panel, which
at 760x900 left a running session's model menu about 320 px for its
345 px of rows, so that every open of it scrolled; a menu that keeps its
height and lies away from its button, which shows a strip of the box
between them; and a menu over the thread's header, which hid the
thread's title in a short window. The `session-options` check looks at
every picture it takes with a menu open (`cuts`, `lies`), at each of
the row's menus over each kind of card at four window sizes, and at the
thread's lines beside the model's menu in a short window (`slivers`).
Not held: the transcript's lines and the thread's beside a menu narrower
than the box or wider than it (1200 px), text typed in the box, and the
top edge through a line of the thread or of the transcript.

**The values** are names from one fixed set per option: model
`default` (no flag: Claude Code's own), `opus`, `sonnet`, `haiku`,
`fable` (Claude Code's aliases, which follow its latest model, so the
list does not go stale; Claude Code lists its models only to a running
session); effort `default` (no flag), `low`, `medium`, `high`, `xhigh`,
`max`; permission mode `default` ("Ask first"), `acceptEdits`, `plan`,
`auto`, `bypassPermissions` ("Bypass permissions", last, and under a
rule of its own: "Bypass permissions is chosen for one session" below);
where `folder` ("In the folder") or `worktree` ("In a new
worktree"). A session with no choice starts in `auto`, in the folder,
as before.

**The models' names.** The menu and the button name the model each
alias means ("Opus 5.6", "Default · Fable 5.2"), and a running or stored
session reads as the model it said it ran on. The names are Claude
Code's own: its answer to the `initialize` request the host sends every
session lists each alias with the model id it stands for
(`models[].value` and `resolvedModel`). The host keeps what the lists
said (`models.json` in its folder), answers it in `about` and in its
welcome, and sends slk a `models` event; slk makes the name from the id
(`claudesession.ModelName`: `claude-opus-5-6` is "Opus 5.6"). An id is
kept only when it is letters, digits, dots and dashes
(`[A-Za-z0-9][A-Za-z0-9.-]{0,79}`, checked by the host and again in Go),
and it is only shown: the value sent stays the alias. Until a session
has answered once on a Mac the row reads as the plain alias ("Opus"),
and an id slk cannot name shows as it is, never with a guessed version.

One list does not say it all (Claude Code 2.1.355, read from real
sessions). Where the reader's own Claude Code settings name a model, a
session started with no `--model` runs on that model, and its list names
that model by its id in place of the alias that resolves to it (`fable`
was gone from it) and gives as `default` the account's default, which is
not what the session runs on. So the host keeps an alias a list leaves
out as the last list said it; it takes a list's `default` only while it
knows none; and a session started on Default says what Default is, in
its init line's `model`, when its list has a row for that model (the
row's `supportsFastMode` is then Default's). Only while it is still on
Default: Claude Code prints an init line at every turn, and after a
model change that line names the model set, so a set claude took changes
the model the host holds for the session (`Session.took`). Until a
session has run on Default on such a Mac, Default still reads as the
account's default. The `models` event is the host's list, not a
session's: it is sent to every slk and not kept in the session's buffer,
so a replay after a welcome never puts an older list back.
Rejected: the newest list alone (a session on Default took Fable's name
and its fast mode from the panel, and Default read "Opus 5.5" while its
sessions ran Fable 5.2); never taking `default` from a list (Default
would have no version and no fast mode until a session ran on it).

Rejected for the names: a table in slk's code (an alias moved from Opus 5.5 to 5.6
with no new Claude Code release, and Claude Code's docs and its own
catalog named different Sonnets the same day); reading Claude Code's
catalog cache (a private file format, one file per account); a claude
started only to ask, as T3 Code does (a process the reader did not ask
for). Claude Code has no command that lists models without a session.

**Fast mode.** Claude Code's fast mode is the same model answering
faster at a higher price per token, so it is off unless the reader turns
it on for a thread, and the row says so in words when it is on: the
model's button reads "Model Fable 5.2 High ⚡ Fast" (a bolt and the
word, never a colour alone), and the model's menu has a third list,
Speed, with Standard and Fast ("Faster answers, at a higher price per
token."). It has no key of its own: `m` opens the menu it is in. It is
one more name checked in the three places (`fast`: `off` or `on`), kept
per thread as the model and the effort are (the thread's row in the
cache; a thread with none is off, and config.toml has no key for it),
and kept in the session's record, so Continue resumes at the speed the
row shows.

It is set when a session starts and at no other time: the host puts
`"fastMode": true` in the session's `--settings` value, the way Claude
Code's docs give for a session started with `-p`, and `"fastMode":
false` otherwise, so that a `/fast` the reader once typed in a terminal
(Claude Code keeps it across sessions) never makes a session of slk's
fast. The host writes that one key from its own table and nothing else
of the settings changes. While a session runs the speed is not offered
(the page's `/fast` is a prompt to an interactive session, which slk's
is not); the button then says what claude last said of it
(`fast_mode_state`, in its answer to `initialize` and at the top of
every init and result line, which is where a change shows): "Fast",
"Fast paused" (its cooldown), "Fast unavailable" when it was asked for
and claude says off, "Fast pending" until claude has answered. The
model's menu keeps its Speed heading with that one row, which cannot be
chosen and says "set at start" where "chosen" goes; under the last two
a quiet line says why ("Claude Code did not turn it on.", "Claude Code
has not confirmed it yet."). A session at standard speed
on a model with fast mode says "Standard" there and nothing on the
button. A session set to a model without fast mode says off from its
next turn, and then names no speed. A continued session forgets what
claude said of the run before.

It is offered only for a model Claude Code lists with it
(`models[].supportsFastMode`, kept beside the model's id as `fast`), so
with no list yet there is no Speed list at all. Choosing a model without
it turns it off, in what the thread keeps too, and the row says "Fast
mode is off: Opus 5.6 has none." until the next choice; going back to a
model with it leaves it off. If the list stops naming the thread's model
with it, the row shows no speed and the start is at standard speed. A
start goes out only if the row still shows the speed, the model and the
effort the press named, as it does for the mode (`followLinked`,
`startChanged`, "Bypass permissions is chosen for one session" below):
a choice of any of them made while the start waits for Slack's link, or
a list come in that wait that takes fast mode from the model, refuses
the start with a sentence.
Rejected: typing `/fast` into the running session (a prompt the reader
did not write, and no answer to check); a key in config.toml (a default
that bills more for every thread); leaving `fastMode` out when off (the
reader's saved `/fast` would then decide the price of slk's sessions).

**Three allowlists, one per place.** The page is the least trusted
piece, so nothing from it becomes a command-line word. The page's
`session.js` (`offered`) sends only its names; slk's
`internal/claudesession/options.go` refuses any other in the action
(`set-session-option {option, value}`), in config.toml and in the cache,
with a sentence that does not repeat the value; the claude host's
`MODELS`, `EFFORTS` and `MODES` refuse any other in `start` and `set`,
and build each flag and control request from their own values, never
from the text they got. `TestOptionTablesAgree` holds the three
together. A value with spaces, quotes, a leading dash, a newline, 10,000
characters, or a flag inside it is refused at each of the three
(`TestCheckOption_RefusesEveryOtherValue`,
`TestSessionOptions_HostileChoicesAreRefused`,
`test_hostile_options_at_start_are_refused`,
`test_hostile_sets_are_refused_and_change_nothing`, the
`session-options` page check).

**No skip-permissions flag.** The host still refuses
`--dangerously-skip-permissions` and
`--allow-dangerously-skip-permissions` in the command, and adds neither
itself. Adding a mode later is one row in each table.

**What applies when.** At start the host adds `--permission-mode`,
`--model` and `--effort` from its table. While the session runs, each
option changes through Claude Code's own control
requests (the Agent SDK's `setPermissionMode`, `setModel`,
`applyFlagSettings`): `set_permission_mode {mode}`, `set_model {model}`
(`"default"` for default), `apply_flag_settings {settings:
{effortLevel}}` (`null` for default, which falls back to the start's
`--effort`; the host says that effort). The host waits for claude's
answer (8 s at most), and only then answers slk and sends `options`,
naming what claude says it took (a mode can differ from the one asked:
Claude Code drops auto to default on a model without it). A change
claude refuses is refused, and nothing is kept. A mode change while an
ask waits answers nothing: the ask stays open. A model change does not
wait for the next turn: sent while a turn ran a tool, the rest of that
turn's answer came from the new model (one real session, Claude Code
2.1.355; the mode and the effort were not measured inside a turn). So
the panel says nothing of when a change applies.

**What the row shows** is what the session runs with, in words, never
what was asked: the model from claude's init line and each turn's
`message.model` (a full name, `claude-opus-5-5`), the mode from the
init, `system/status` lines and the host's confirmations, the effort
from what the host started with or confirmed (claude's init does not
name it to a host). Once the session stopped, the row says "Next
session" and shows the thread's choice.

**A press, never by itself.** A choice acts only inside the reader's
own act and only on a menu item that has held still for the press's
still time (`slk.keyStill`), so a key or a click as the menu opens or
as slk draws it again changed chooses nothing (and the page holds the
keys when the keyboard's row is drawn again). The menus open only from
the panel's keys or a click on the row, never from the box, where m, e
and p are text. Nothing chooses on a redraw, a restart or another
thread's choice. The reader's own trusted event is enforced by the page
(`slk.inAct`, the event's `isTrusted`). The server accepts a pick and a
start from anything that holds the page's token and sends the right
Origin, the same boundary as sending a prompt to a session: it does not
prove a keypress.

**Where it runs** is set when a session starts, as T3 Code's
"Current checkout" or "New worktree" is: while one runs, its button
opens nothing, names the worktree ("Where Worktree slack-c1-…, set at
start"), and the foot names the folder claude says it runs in (its init
line's `cwd`). A new worktree is Claude Code's own `--worktree=<name>`,
which makes a git worktree under `<folder>/.claude/worktrees/<name>`, or
takes the one of that name made before. slk makes the name from the
thread's key alone, `slack-<channel id>-<thread ts without its dot>`,
lower case (`claudesession.WorktreeName`): the same thread gets the same
worktree every time, nothing is kept for it, and no Slack words (a
title is other people's text) go into it. The name must match
`^[a-z0-9][a-z0-9-]{0,63}$` (no dot, no slash, no leading dash, no upper
case), checked in Go and again by the host (`WORKTREE_RE`), which
refuses a name in a start that asks for the folder, and a worktree
flag in the command; a key that makes no such name refuses the start.
The page sends only `folder` or `worktree`, never a name.

**The command is the program.** `[claude_code] command` may hold
`claude` and the options' own flags (`--model`, `--effort`,
`-w`/`--worktree`, which slk takes out as defaults) and nothing else:
any other word (`--add-dir`, `--plugin-dir`, `--setting-sources`,
`--bare`, `--safe-mode`, a subcommand) could loosen what a mode means,
so `config.Load` refuses it with a sentence naming the word, and the
host takes only `["claude"]` (`command_error`). The host's own flags
come first and in one order (`test_the_hosts_flags_come_in_one_order`).

**What starts is what the row showed.** The part names the row's
options (`data-choice`), and Start sends them back: slk starts only when
they are still the thread's options as it holds them, else refuses
(`startChanged`: "The thread's options changed as it started, so
nothing was started. Look at them, then start again."). The page says
the same sentence of a start it refuses itself, because the row was
drawn again within the still time of the press, so the reader meets one
sentence for a start refused over the row; it said "The options just
changed" there, which read as another refusal. Continue sends
what the part says it resumes with (`data-continues`: the row's options,
but in Bypass permissions when the stopped session ran in it, which its
card says), checked the same way, and so does the reader's message to
a session that comes back (`pageWakeSession`). A new session beside a stopped one
takes its options before slk marks the thread as starting, so it starts
with what its row showed. A thread's
options are read before its first session (`read-session-options`,
when its panel shows) and again whenever the pins' version moves, which
every write of them moves, so another slk's change redraws the row; the
page refuses a Start while the row's buttons have not held still. A
write stores only the option that changed, and a failed one puts it
back and says so.

**One change at a time.** The host refuses a set while another for the
session waits for Claude Code's answer ("one change at a time"), tells
slk what Claude Code took from the reader of its answers, in its order,
and when the 8 s wait ends unanswered says the option is not confirmed:
the row reads "Mode not confirmed" until the answer, which still comes
through, marked late ("Claude Code took the change late"), and is kept. A folder that
is not a git repository makes Claude Code exit with "Can only use
--worktree in a git repository": the panel shows Stopped with its
words, and nothing starts in the plain folder.

What Claude Code does with a worktree (its docs, worktrees.md, read by
the docs agent; no session ran): it is made on a new branch
`worktree-<name>`, from the remote's default branch (`origin/HEAD`;
local `HEAD` only with no remote), not from the folder's checkout. A
later start with the same name reopens it, at its old tip, or resets it
to the default branch when it is clean and has no commits of its own.
Sessions run with `-p`, as slk's are, never clean their worktree up,
and leave the lock they took on it until a later session's sweep. And:
"If you remove a worktree with `git worktree remove` and later reuse
its name, Claude Code overwrites the `worktree-<name>` branch without
checking for unmerged commits." slk keeps the name a pure function of
the thread, because reopening the thread's worktree is what following a
thread again means; so before removing one, push or merge its branch.
The panel's Where menu says it in one line: "Starts from the default
branch. Kept between sessions."

**slk never deletes a worktree.** They pile up under
`<folder>/.claude/worktrees/`, one per thread followed that way, each on
its branch `worktree-<name>`; `git worktree list` in the folder shows
them. To remove one safely: push or merge its branch first, then
`git worktree remove .claude/worktrees/<name>` (`git worktree unlock`
first if git says it is locked), then `git branch -D worktree-<name>`.

A known limit: each slk's host refuses only its own second session for
a thread, so two slk processes on one Mac (two panes of one role) can
each start a session for the same thread, in the same worktree. The
session-persistence work that follows gives one host per role.

Another: "Ask first" is the main session's mode. A subagent defined in
the folder's `.claude/agents` with its own `permissionMode` runs in
that mode while the main session is in Ask first (Claude Code's
sub-agents docs: in auto or Accept edits a subagent follows the main
session, and in plan it stays in plan).

**The same tools as a terminal.** A session slk starts runs `claude
-p`, and two tool families a terminal session has were missing there
(found and measured with the stream-json `mcp_status` request, no
prompt). The Slack plugin's server: in `-p` sessions Claude Code ranks
a claude.ai connector above a plugin's server at the same URL, even a
connector not signed in, so `plugin:slack:slack` was dropped and the
`claude.ai Slack` connector sat waiting for a sign-in. The host adds, to
every start, `--settings {"deniedMcpServers":[{"serverName":"claude.ai
Slack"}]}` from its own table (`DENIED_MCP_SERVERS`, one row; a second
such duplicate is one more): it applies to that session only and writes
nothing to the reader's config, the effort change keeps it, and the
warning Claude Code prints for it ("claude.ai MCP server blocked by
enterprise policy: claude.ai Slack") is left out of the stderr the panel
shows. `--settings` from the config's command stays refused. Claude in
Chrome: the reader's `claudeInChromeDefaultEnabled` applies to the
interactive CLI only, so a `-p` session needs the flag: the fifth
option, **Chrome** (`b` in the panel; `c` is Continue), passes
`--chrome` or `--no-chrome` (a word both ways, so no setting or
inherited variable decides it), set when a session starts. Its default is on where the host finds Claude in
Chrome's native messaging host
(`~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json`;
the host answers slk's `about`, since slk in docker cannot see the
Mac), else off, and the row then says "Not available on this Mac";
`[claude_code] chrome = true|false` sets it for every thread with no
choice of the reader's. The row says "On" only when claude's init lists
the `claude-in-chrome` server, else "Asked, not offered" ("Asked"
before the init). The menu says under On what the word alone does not:
"Claude Code can use your browser for this session." Claude Code
loads the tools whether or not Chrome runs; whether a browser answers is
known only when a tool runs. Still different from a terminal, and not
forced: `mcp__claude-artifacts__*` is off in SDK sessions with no switch
found; sign-ins for claude.ai connectors happen in a terminal (`/mcp`),
and a session started here uses the ones already signed in;
`mcp__easel__chart` could not be checked without a prompt.

**What these give the agent.** With them a session, in auto mode too,
can read and search Slack and send messages as the reader through the
Slack plugin, and drive the reader's signed-in Chrome (navigate, click,
fill forms, run a page's JavaScript). Every call still passes the
permission mode's checks: in Ask first every tool call asks the reader,
but in Auto only Claude Code's own classifier stands between the
followed thread's text (other people's words) and a message posted to
Slack as the reader. To turn Chrome off for a thread, choose Chrome:
Off in its panel before its session starts; for every thread, set
`chrome = false` under `[claude_code]`.

Chrome is on by default wherever the host finds the extension, for a
thread whose other options were kept before Chrome was an option too:
the owner asked for sessions to start with Claude in Chrome. The row
says "Chrome On" before Start, so the reader sees it before anything
runs.

A limit not known: the host's `--settings` names `deniedMcpServers`.
Whether that list adds to or replaces a `deniedMcpServers` list in the
reader's own settings is not known (it needs a session to find out);
the owner's settings have none today.

**Remembered per thread.** slk keeps each pinned thread's choice in
the cache's `pinned_thread_session_options` (workspace, channel,
thread, model, effort, permission_mode, where_to_run), a table of its own beside
`agent_thread_marks` so the pins' columns stay untouched. A start reads
only its thread's row; a choice with no session running is kept at
once, one made while it runs once the host says claude took it. A
thread with none starts with `[claude_code]`'s `model`, `effort` and
`permission_mode` and `worktree` (true: a new worktree); a `--model`
or `--effort` in `command` is taken out of its words and is that
option's default unless the key is set, and a `-w` or `--worktree` is
taken out and makes a new worktree the default (its name dropped: slk
names each thread's worktree). A
value slk does not offer, from config.toml or the cache, refuses the
start with a sentence; it is never swapped for another value.
`bypassPermissions` as a default or a kept choice refuses it too (next
section).

Rejected: options as free text checked by a pattern (a pattern lets a
flag through that a fixed set never does); a restart of claude for
each change, as T3 Code does for the permission mode (the control
requests change it in place and keep the conversation); the options as
columns of `agent_thread_marks` (other changes add columns there, and a
table of its own keeps an older binary's writes untouched).

### Bypass permissions is chosen for one session

In `bypassPermissions` Claude Code asks for nothing, and the session
reads a Slack thread other people wrote. So a session runs in it only
when the reader chose it for that session, in the panel's Mode menu.
The mode is last in the menu, "Bypass permissions", with one line under
it: "Claude Code acts without asking." (`sessionBypassWarning` in
`internal/gui/sessionoptions.go`).

**The mark** is the warning triangle, amber, wherever the mode is
named: before its value on the Mode button, and in its row of the Mode
menu, in the slot the other rows leave empty (the way the bolt marks
Fast).

**The warning** is that sentence, amber, shown once for as long as
the row's mode is Bypass permissions, where the reader acts
(`sessionWarningHTML`): with its triangle in the card beside Start;
while the session runs, in words alone after the mode in the options
row, since the button beside it has the triangle. A stopped session
that ran in it has the warning for Continue alone, on a line of its
own, the card's first at every width and height (it came after why the
session stopped in a tall window and before it in a short one), starting
at the card's text edge:
"Continue resumes it in Bypass permissions: Claude Code acts without
asking." (`sessionWarningLineHTML`), two parts that never wrap inside,
so the line breaks after the colon or not at all; the same line carries
the plain sentence when the reader chose the mode on that row. A
session that comes back ("A session comes back when its thread is
opened" above) is as one that runs: its row is its own, so the warning
is after the mode there, and, when it waits Halted, with its triangle
beside Continue, the card's one button (`sessionHaltedHTML`). The
card's buttons, their
warning, the options row and the path line stay on screen in a short
window ("In a short window", below). The `session-options` page check
holds all of it on screen at 960x520 and 760x600.

**The rule, and where each part is held**
(`internal/ui/threadpage_sessionbypass_fork.go`):

- *Never where a new session's row starts.* The reader's choice of it
  is held in memory in the slk that took it (`follows.bypassNext`),
  until the start or the continue it was made for. It is never written
  to the thread's kept options (`keepChoice`), so the next session,
  another slk and a restart all start on the mode kept before it.
- *Withdrawn when it no longer stands.* Another mode chosen withdraws
  it, and so does a session this slk did not start that comes to the
  thread, whether slk takes it up or not (`sessionJoined`: one the
  host's welcome names, running or already ended, or one a `started`
  event names).
- *Never a default, and never swapped for another mode.*
  `permission_mode = "bypassPermissions"` in `[claude_code]`, or a kept
  row that names it (slk writes none), is shown in the row as what it
  says, and refuses the start with a sentence that names the key
  (`bypassRefusal`) until the reader chooses a mode for the session in
  the Mode menu. It does not fall back to another mode: a reader who
  set the key would get a session in a mode they did not ask for, with
  nothing said. The menu marks no mode as chosen there
  (`bypassToChoose`): the page sends no choice of the item marked
  chosen, and Bypass permissions is one of the modes the refusal asks
  the reader to choose from. A session that comes back in it keeps the
  mark on it, as one that runs does: the mode is the one it started
  in, by his choice.
- *Only in a start or a continue the reader pressed, with the row still
  showing it, or in the resume of a session that already ran in it.*
  The mode goes to the host in the `start` request of `start-session`
  and of `continue-session`, and in the resume of a session that comes
  back ("A session comes back when its thread is opened" above): at his
  message, which names the row as Continue does, and in slk's own
  continue of a lost turn. The last is the one place the mode reaches
  the host with nobody pressing anything at that moment. The session
  was started in it by his choice, its record holds it for that reason
  alone, its row shows it with the warning, and `AfterLoss` decides
  whether slk continues at all
  (`TestLost_BypassCarriesOnTheSameSession`). A start waits for Slack's
  link to the thread, up to 5 s; when the link comes the start goes out
  only if the row still shows the options the press named
  (`followLinked`, `startChanged`), so a choice made in that wait is
  never ignored: the session does not start in a mode the row no longer
  shows, this one or any other. A running session is never changed to
  it: slk refuses the choice with a sentence, the running session's
  menu leaves the mode out unless it is what runs, and the host refuses
  it in `set` (`START_ONLY`) and never names it as what a set took, so
  an `options` event another slk's set caused cannot carry it. A
  session that runs in it can be changed to another mode.
- *A record holds it only once the session started in it.* Continue
  resumes a session as it ran, and the card of a stopped session that
  ran in it says so in its first line. Its row, headed "Next session",
  serves "Start a new session", and a new session does not take the
  mode from the record: the row shows the mode the thread would
  otherwise have (`shownChoice`), and the new session starts in that,
  with no refusal and no step in between. (A session that comes back
  has no "Start a new session": its row is that session's, and shows
  the mode it ran in, which his message, Continue and slk's own
  continue resume it in.) The part names the two apart
  (`data-choice` for a start, `data-continues` for Continue). Chosen on
  the row of a stopped session, it is held as any choice of it is,
  shown with the warning over both buttons, and used by the Continue or
  the start the reader then presses; the record takes it when the host
  says that run started (`sessionStarted`). Until then another slk on
  the same cache, and this one after a restart, continue the session in
  the mode it ran in. A `started` event that names another session
  (another slk's start reached the host first, and the host refuses
  this one's) does not store the record slk held for its own launch.
- *The row says what was asked from the press on.* Between Start or
  Continue and the host's first event the running row names the mode
  slk asked for, with the warning.
- *Nothing the host sends sets it.* What claude and the host report
  (`started`, the init and `system/status` lines, `options`) changes
  only what the row shows of a session that already runs. A record
  written from the host's answer to a set (`sessionTook`) never takes
  this mode. A session another slk started in it is recorded as the
  host names it (`RecordOf`): the host's name for a session's mode is
  the one its start request carried, changed only by a set's answer,
  which never holds this mode.

**The command line.** The host adds `--permission-mode
bypassPermissions` and nothing else for it: Claude Code takes that as
the launch flag. Without `--allow-dangerously-skip-permissions` a
session started in another mode cannot be switched to it, which is the
rule above held by Claude Code too.

**Held by** `TestBypass_*` (internal/ui), the `bypass` tests of
`tools/claude-host/test_host.py`, and the "Bypass permissions" rows of
the `session-options` page check, on the fixtures `bypass-picked`,
`bypass-running`, `bypass-stored`, `bypass-next` and `bypass-default`
(config.toml names the mode), which
`playBypassSteps` makes by pressing the same steps on a thread whose
choice is Fable at high effort in fast mode: the widest the model's
button reads, beside the warning. Chrome is on before, during and after
the run.

Rejected: keeping the choice with the thread's other options (the next
session would start on it with no press); `bypassPermissions` as a
`[claude_code]` default (every thread's first session would); a new
session beside a stopped one taking it from the record (a mode chosen
once for one session would carry to another), and refusing that press
until the reader chose a mode (a step the row can spare by showing the
mode the new session starts in); starting every session
with `--allow-dangerously-skip-permissions` so the mode could be set
while it runs (every session could then be switched to it by one
control request, from any slk at the host); a confirm dialog on Start
(the warning beside the button says the same before the press, with no
new layer); the warning only beside the mode (it belongs where the
reader presses; when this was decided a short window also hid the
options row), and the
warning both there and in the card (the same sentence twice); Continue's
warning beside the two buttons (at some widths it sat beside "Start a
new session", which does not start in the mode); the
choice on a stopped session's row written to its record (it would
outlive the slk that took it: Continue would run with it after a
restart and in every slk on the cache, for a session that never ran in
it); a config key or kept row naming it read as no mode set (a refusal
turned into a silent start in another mode).

Not verified against Claude Code itself (no session is run in a check;
the checks use the fake): that `-p` takes the mode with no dialog
recorded before, and what it does when managed settings disable the
mode or it runs as root. Claude Code's documentation says it refuses
the mode in the last two cases; the session would then stop at start
with claude's own words in the card.

### Claude Code beside the thread (P3, the page)

Owns `internal/gui/sessionpanel.go` (the `session` part,
`gui.SessionPanel`), `internal/ui/threadpage_sessionpanel_fork.go`
(`sessionPanelOf`, the feeder), `internal/gui/assets/session.js` and
`session.css`, and `tools/pagetest/session.mjs` with
`fixture/session`, written by `TestSessionPageFixtures` from the
scenarios the fake claude played. Hooks: one row in `threadpage_fork.go`'s
parts list; `slk.keyStill` in `page.js` (the still rule for a key that
names a control); `session` after the thread in `columns.js`'s places;
the "panel" move in `threadstate.js`; `pinned.js`'s `s` and sessions list
opening the thread with its panel.

- **Where it sits.** In the thread's column (`#col-main`), so the gate
  counts its box and buttons as the thread's: beside the thread from
  1100 px, 44% of the column, half of it from 1500 px; under 1100 px
  under the thread at 47% of the column's height. It shows in the t3
  look's thread view only, while the part is drawn for the thread the
  page shows, a session follows it and the reader has not hidden it. The
  line above the thread's box gives way to it, since it says the same. While it shows, the thread's chip drops "Claude Code" (the
  panel names it), and under 1500 px the thread's header drops the
  channel's name (the open row in the sidebar has it), so the title
  keeps room in the narrower column.
- **What it shows**, all slk's words, every string escaped: the mark,
  "Claude Code", the state word with its shape (Working a blue turning
  arc, Waits for you amber pause bars, Following a grey ring, Stopped a
  grey square), Stop while it runs, Hide; the last 200 items of the
  transcript ("N earlier lines not shown." above them): the reader's
  prompts as bubbles at the right, as typed, the assistant's text as
  Markdown (next section), one muted line per tool call
  with "failed" beside an amber triangle, turn ends, errors, lines that
  were not JSON; "Working" with the arc while a turn runs. Over the box,
  the ask's card ("Waits for you", "May it run **Bash** `make
  build`?", Deny `n`, Allow `y`, and that Enter in the box denies in his
  words) or the stopped card (why, in slk's words: "Stopped by you.",
  "Claude Code exited with code 3.", "Claude Code was killed by signal
  9.", or slk's own reason; claude's last stderr lines; Start a new
  session: the card does not say its keys in a sentence, the buttons and
  the key line do). Before a session the card says "No session yet." and
  has Start. The foot names the folder, and when the session started
  while it runs: under "Next session" a start time would read as the
  next one's. The box is the page's own and
  keeps its text across slk's redraws.
- **Keys**, while the keyboard is in the panel (`l` from the thread, a
  click in it; `h` or Esc back): `j` `k` scroll, `i` or Enter the box,
  Enter sends (`send-to-session`) or, with an ask open, denies it with
  the text (`answer-session`), `x` interrupts a turn, `X` stops the
  session, `y` and `n` answer the ask, `s` hides the panel or, once the
  session stopped, starts a new one. `n` in the panel is Deny only,
  never New thread. On the thread, `s` and the chip show or hide it.
- **The gates.** `y`, `n` and `X` act only on a control that has been
  still for the still time a click needs (`slk.keyStill`, the press
  judge's `stillLeft` with no point): a key pressed as the card appears,
  as a second card replaces the first, or as the panel shows, does
  nothing and a toast says to look first. An answer names its ask's
  request, which slk and the host check against the open ask. A control
  hidden and shown again in place, by `s` or by a look switch, counts as
  new when it shows (the press judge's own rule), so the panel keeps
  its elements across a hide. Only the reader's own
  key or click starts a session (`slk.inAct`), and only on a start that
  has been still: `s` hides the panel while the session runs and starts
  one once it stopped, so an `s` that came as it stopped or crashed
  meant hide. The panel's start button is new when the session stops;
  the thread's chip, and Follow on a thread with no session, show the
  panel and never start one (a session starts only from the panel's
  Start). A key or click on Start inside the still time starts nothing
  and says so.
- **The box's button**, where T3 Code's composer has its own
  (ComposerPrimaryActions.tsx: Stop in Send's place while a turn runs
  and nothing is typed, "Queue message" or "Steer message" with text):
  while the session works and the box is empty it is **Interrupt**
  (`x`'s move, a square); with text typed while it works it is
  **Queue** (slk writes the prompt to Claude Code's input at once, and
  Claude Code takes it when its turn ends: it does not steer the turn,
  so the word is not Steer), with a small Interrupt beside it; idle it
  is **Send**, and **Deny** with an ask open. The states differ in words
  and shape. When slk changes its meaning (a turn starts or ends, an ask
  opens or closes) it is a new button, so a click aimed at the old one
  within the still time sends nothing and interrupts nothing; typing
  changes its word in place, at one width. Enter in the box sends (or
  denies the ask) and never interrupts; an Enter within the still time
  of slk's change sends nothing and keeps the text. `x` interrupts only
  while a turn runs and only with the keys in the panel, not in the box.
- **The box's height**, as T3 Code's composer's
  (ComposerPromptEditorTiptap.tsx: at least two lines, `max-h-52`,
  `overflow-y-auto`, and nothing to drag): two lines when empty,
  whatever its placeholder says; then the height of its text, a line
  more for each line and a line less for each one deleted, up to 208 px,
  past which the text scrolls inside the box. A send leaves it at two
  lines, and a refusal that gives the text back gives its height back.
  One function sizes every box he writes in (`slk.fitToText`: the reply
  and message boxes, an edit, this one), each up to its own stylesheet's
  max-height, and each box calls it after every change of its text, his
  or the page's, and of its width (this one's changes with the buttons
  beside it), so no box keeps the height of text that is gone.
  `static.mjs` holds it: a line of a script that sets an element's
  height outside that function fails unless a row of `heightWriters`
  names it with why it is no fit of its own (the message box giving
  its height back to its stylesheet, the option menu's height). Under
  the thread in a short window the panel has less room than 208 px: the
  box takes the whole lines the transcript has left and no more, so the
  options row and the foot stay in the panel, and its text scrolls
  inside from there. Where the transcript has no line to give (a window
  520 px tall) the box is one line, as it was. The transcript stays at
  its end, or at the line the reader scrolled to, while the box changes
  height. After a change of his with the caret at the text's end, the
  box shows that end: the browser shows the caret before the page hears
  of the change, and the first text in an empty box then changes the
  button, which narrows the box and wraps the text to more lines (a
  long prompt pasted into the empty box showed its middle). A box whose
  text is scrolled out of view above it fades the top line of its text
  (`slk.textAbove`, a mask with no colour of its own, asked after each
  fit and each scroll), so a box that hides text never looks like one
  that shows all it holds: this box and the reply and message boxes. A
  box that shows a single line fades its top 8 px only: a fade a line
  deep would dim the line he is typing (8 px alone, tried on every box
  first, reached only the tips of the tall letters where the hidden text
  ends at the box's top edge, and showed nothing).
  Not an edit's box, whose textarea draws its own border and background
  and would fade them too.
- **Ending the session is not interrupting a turn**: the header's
  control reads **End session** (`X`, a power shape, quiet), and ends it
  at once, with no question; a new session starts fresh, with no memory
  of the one before (no `claude --resume`). It stays in the header,
  away from the box, so it is never where the turn's Interrupt is.
- **When slk draws it again.** The feeder draws the part when its key
  (`sessionPanelFed`) moves and looks at nothing else, so the key holds
  everything the draw (`buildSessionPanel`) reads that changes while slk
  runs: the open thread, the sessions' generation, the minute (the
  ages), the pinned threads' generation (the draw asks whether the
  thread is pinned, so a thread pinned while it is open gets its Start
  in that update), whether a start of the thread waits on Slack's link
  (Continue is not offered meanwhile), and whether the host found Claude
  in Chrome. What the draw reads newly goes in the key.
- A hidden panel stays hidden for that thread until a session starts
  on it again; which threads are hidden is the page's own and is
  forgotten on a reload.
- **In a short window** (the panel under the thread, 960x520, 760x600)
  what the reader acts on stays on screen: the box, the options row,
  the path line, and the card's buttons with their warning (`fit` in
  `session.js`, run at each draw and when the column, the box or the
  row changes size). The card of a stopped session first gives up
  claude's stderr, and its bold first words ("Stopped by you.", "Claude
  Code exited with code 3.") move to the left of the buttons' row, cut
  with an ellipsis where the row is too narrow, so a short card still
  says which card it is. Its parts keep the order of the tall card (the
  warning's line, why, a note, the buttons): fewer rows, never another
  order. The box under such a card is not shown: it would say "The
  session stopped" under a card that says why. If that is not enough
  the panel takes the height it needs from the thread. The card before
  a first start is that one row at every height, "No session yet."
  beside Start: on two rows it had an empty band between them. An ask's
  card stays whole. A transcript left with
  less than one line's height is not shown, so no line is cut in half.
  It is done in the script because the nested flex boxes' automatic
  minimums cannot say "these parts first".
- **One left edge under the box**: the "Next session" label, the
  buttons' words, the row's note, the warning line and the folder icon
  start at the box's left edge (the row hangs 9 px left, the width of a
  button's padding, so a button's ground reaches past the edge and its
  word does not).
- **The menus.** The model's menu has one size in every state (two
  columns of 240 and 176 px; the Speed list under them); the other
  menus are as wide as their longest row. A menu opens at its button's
  left edge, never passes the box's right edge, and stays inside the
  window: at 1200 the box is narrower than the model's menu, which then
  ends at the box's right edge and starts left of the panel. A list in
  which any row has a shape gives every row the slot for it, so the
  rows' words start at one edge. The keyboard's row is drawn by the
  page's one rule for the row the keys are on (the selection's fill and
  the mark's bar, `haskeys.css`), with no ring of its own.
- **A hint on the key line is whole or gone.** The panel's hints go
  through the page's one key line (`slk.keyline` in `page.js`): a line
  too narrow for all of them drops hints whole from its end, never a
  hint's words alone, since a key with no words says nothing. The
  session's own acts come first and stay longest; Esc, Scroll and `o`
  go first, in that order. While a session runs the options are `m`
  `p` "Model, mode".
- **The key line names `o` while it has a fold to turn.** `o` acts on
  the newest fold whole in the transcript's view, so the line says "o
  Open", or "o Fold" when that fold is open, just before Scroll, and
  says nothing of `o` when no fold is in view. The page asks again
  after his scroll, a fold he turns, a draw and a change of the
  panel's width, and draws the line again only when the answer changed.
  (The hints once kept their keys and gave up words, which left a bare
  "Esc" at 1100 px.)

Rejected: the panel as a layer over the page (the gate's layer rules
would take every key the reader types into the box as a layer's); a
question before Stop (asked of main and declined: the gate on a still
Stop is the guard, and a second key costs every stop); a panel of its
own column beside `#col-main` (its box would be in no ground part, and
the gate would hold every key typed into it); drawing the part on every
update and letting the store keep it when its HTML differs, which no
input left out of a key could break (with a 200-item session, 13 µs to
build the panel, 31 µs to build it and compare it with the last, 210 µs
to build and render it, on every update with the thread open, a cursor
move among them, where comparing the key takes 9 ns; with no session
68 ns to build: `testing.Benchmark` over `buildSessionPanel` and
`Store.SetSessionPanel` in `tools/go.sh`'s container).

Checks: `session.mjs` shoots every state at 1600, 1200 and 800 px in
light and dark, checks where the panel sits and that nothing of it is
cut, its words, stderr shown as text, and every key and gate above;
`followpage.mjs` checks that the chip and the line's Answer send slk
nothing; `TestSessionPanel_Follows...` hold the key to a pin of the open
thread, a start that waits on Slack and the Chrome row.

### Titles of pinned threads

A pinned thread's row, the thread view's header, the tab's title and
the notices show a short title in place of the root's first line, as
T3 Code titles its threads and as slk titles a herdr tab. Owns
`internal/pinned/titles.go` (`TitleOf`, `CleanTitle`,
`TypedTitle`), `internal/cache/pinnedthreadtitles_fork.go`,
`internal/ui/pinnedthreads_titles_fork.go`,
`internal/gui/pinnedtitles.go`, `cmd/slk/pinnedtitles_wiring.go`,
`internal/gui/assets/pinnedtitle.js` and `pinnedtitle.css`, and
`tools/pagetest/pintitles.mjs` with `fixture/pintitles`, written by
`TestPinnedTitleFixtures`.

- **One generator.** The title is the herdr tab label's: the same
  `tablabel.Client.Relabel`, the same transcript (`retitleTranscript`,
  with the review-open line), the same hints, and the task id kept as
  the tab shows it ("[RENT-31] weekend refund deposit wording"). A label
  this process already made for the thread (the herdr flow) is reused
  with no second call. It needs the label model, not herdr:
  `herdr.tab_name_model` set, and a key or the host's ant login. In a
  herdr pane `wireAgentTabLabeler` installs it beside the tab label;
  with no herdr client (slk gui, a headless slk) `wirePinnedAssists`
  installs it with the agent status judge (one hook in
  `cmd/slk/main.go`). Without the model slk asks nothing and the menu
  has no Auto rename.
- **Stored once, shared.** Four additive columns on
  `agent_thread_marks` with defaults (`auto_title`, `typed_title`,
  `title_asked_at`, `title_failures`), so an older binary's statements
  still work. The
  upsert of a move (`SavePinnedThread`) never writes them; Undo of an
  unpin puts them back; unpin deletes them with the row. Titles are
  written through `writePinnedThreads`, so every slk process that
  shares the cache reloads them.
- **What shows.** `TitleOf`: the reader's typed title, else the
  model's, else the root's line. The root's line stays the row's and
  the header's tooltip. Both titles are untrusted text and keep the same
  characters: bidi embeddings, overrides and isolates (U+202A–202E,
  U+2066–2069) and line separators (U+2028, U+2029) are dropped, as the
  reader cannot see them in the field; a title with no visible character
  (spaces, zero-width characters, lone combining marks) is none, so the
  row shows the next. `CleanTitle` also keeps the model's first line,
  drops control characters and cuts it to 80 characters; `TypedTitle`
  refuses a control character or more than 80 characters. Every place
  escapes the title and shows it in its own direction
  (`unicode-bidi: plaintext`), Jump's pinned rows too.
- **Where it goes.** Everywhere the page names the thread, and herdr's
  agent sidebar entry for a pinned thread that needs the reader (its
  title, through `Facts.Title`). Never the herdr tab label: that stays
  the tab label flow's, which a typed title does not change.
- **When slk asks.** When a thread is pinned, and for a pinned thread
  with no title when its facts load, so existing pins get titles with
  no action. One request at a time per process; one with no answer
  after a minute is taken for lost. The claim rule: before asking, a
  process sets `title_asked_at` to now in one `UPDATE` that only matches
  a row with no title and a claim older than the wait; the one whose
  update changed the row asks, the others wait. The wait is an hour,
  doubled for each request after the first that ended with no title (a
  failure, an empty answer, nothing to send), up to a day: a model that
  keeps failing is asked 11 times in a week per thread, by all slk
  processes together, not 168. A failure leaves the row as it was. A
  title that lands under a typed one is kept, unseen, for when the
  reader empties his, which also clears the failures.
- **Asked by name.** The row's "…" menu: Rename… (`r`) opens a field
  over the title, Enter saves, Esc cancels, an empty title goes back to
  the model's (slk asks if there is none); Auto rename (`a`) asks again
  at once, whatever the wait, replaces a typed title, and the newest
  request wins, as `:retitle`. A thread slk has not cached is read from
  Slack first; an Auto rename that ends with no title, or with nothing
  to send, says "Auto rename failed. The title stays." in the sidebar's
  notice. For the still time after the field closes a key is not the
  row's: a second Enter does not open the thread.
- **In place.** A thread's row is applied in place (`pinned.js`,
  `holdsRows`): a title that lands changes its `.ttl` alone, the row
  keeps its element, height and place, and its label to the press judge
  is its tooltip, the root's line. A press on its way to the row still
  acts on that thread; a change of the row's meaning (its rank, its
  root) is still refused.

Rejected: slk regenerating a title by itself later (a title that
changes under the reader is worse than a slightly old one); a second
generator for the page (the tab and the row would name one thread two
ways); a title kept only in the page (other slk processes and the
terminal would not see it); one `title_typed` flag over one title
column (an empty Rename could not go back to the model's title without
another call).

### The session panel's Markdown (rendered in Go)

The assistant's text in the session panel is Markdown: CommonMark with
GitHub's tables, strikethrough, task lists and bare links. slk renders
it to HTML in Go (`internal/markdownhtml`), so the page gets plain HTML
and runs no script for it. The page must work with WebAssembly turned
off (CLAUDE.md): some managed Chromes turn the JavaScript optimizer
off, and with it WebAssembly, which is why T3 Code's own chat (a
WebAssembly Markdown parser and highlighter) renders nothing there.

- **Parser and writer.** goldmark parses; the package's own walk writes
  every element and attribute, from a fixed set (no goldmark HTML
  renderer is registered). Raw HTML in the text is shown as text. A
  link's address must be `http:`, `https:` or `mailto:` with no control,
  space or bidi character, else the link is its text; every link opens
  in a new tab with `rel="noopener noreferrer"`, as a link in a Slack
  message does, and its `title` is its address. Nothing from the text
  becomes an `id`, `name`, `class` or `style`; headings get no anchors;
  an image is never loaded (its alt text and its address, as a link).
- **Code.** A fenced block's first info word, if it is one short word
  of `[A-Za-z0-9_+#.-]`, is its label, and picks a chroma lexer by name
  or alias (`internal/ui/syntax`). chroma's tokens become six classes
  (`hl-c` comment, `hl-k` keyword, `hl-s` string, `hl-n` number,
  `hl-f` function, `hl-o` operator); `session-markdown.css` colours
  them from the page's variables, so a theme file colours them too. A
  `diff` block's lines are marked by kind: `+` on the blue wash, `-` on
  the amber wash, each keeping its sign. Blocks and tables scroll
  sideways inside themselves.
- **Caps.** 1 MB of text (the rest is cut, and a line says so; the
  transcript keeps 20,000 characters an item anyway); quotes and lists
  nest as elements 12 deep, and a line opens at most 64 markers (the
  rest is text), so the parser's nesting is bounded too; 20,000 table
  cells in a text (goldmark fills a short row out to its table's width,
  so a wide head over many one-character lines would cost a billion
  cells: past the budget the table ends and its further lines are
  text); 256 KB of link addresses; chroma highlights 64 KB a block,
  256 KB a text and 100 ms a text, the rest is plain. Measured on 23
  hostile 1 MB inputs: each renders in under 0.6 s, the output under
  8x its size (`TestRender_Bounds`).
- **Streaming.** Each prefix of a text renders as well-formed HTML of
  the fixed set, and a top-level block that a later block follows
  renders as it does in the whole text (`TestRender_EveryPrefix`). Not
  held: a reference link (`[x]`) whose definition comes later turns
  into a link then, and a list stays one open block until something
  else follows it (an item can make it loose).
- **The reader's own prompt** is shown as typed: escaped, its line
  breaks kept, no Markdown.

Rejected: a Markdown library in the page's JavaScript (every string's
safety would move to the browser, and the page loads no third-party
script); a WebAssembly parser or highlighter (what fails in the managed
Chrome); a hand-written renderer (goldmark comes through the module
proxy the repo already uses); chroma's own HTML with inline styles (the
page's CSP is `style-src 'self'`, and its class names are its own, not
the page's).

Checks: `internal/markdownhtml`'s tests (each construct, the usual XSS
corpus, every prefix, the bounds); `session-markdown.mjs` (every
construct rendered from the fake claude's `write markdown`, hostile
marks as text, a link's click and the still rule on a new one, wide
blocks scroll inside, the transcript stays at its end);
`no-wasm.mjs` (the page in a Chrome with V8's `--jitless`, which leaves
no `WebAssembly`); a `static.mjs` row fails on any asset that names
WebAssembly.

### Dividers the reader drags

In the t3 look the pinned sidebar's right edge (from 900 px) and the
edge between the open thread and the Claude Code panel (while they sit
side by side, from 1100 px) are dividers: `resize.js`, `resize.css`,
checked by `tools/pagetest/resize.mjs`. The numbers are T3 Code's where
slk's layout allows (its `threadSidebarWidth.ts`, `sidebar.tsx`,
`usePreviewPanelInlineSize.ts`):

- The sidebar is 256 px by default, from 208 px to the window less
  640 px (T3 Code's minimum, and the room it keeps for the thread).
  Dragged under a quarter of the minimum (52 px) it fades while held and
  closes on release, as T3 Code's snaps shut. Closed, a 32 px rail at
  the left holds one Open button; it, `Ctrl+B` in the thread view
  (T3 Code's Mod+B, and the view where the channel list `Ctrl+B` hides
  does not show) and `Ctrl+.` anywhere open it at the default width:
  closing forgets the width (T3 Code reopens at the stored width; the
  reader asked for the default). Under 900 px the narrow layout's 200 px
  stands and no divider shows; closed is closed at every width.
- The panel keeps today's share (44% of the column, half from 1500 px)
  until dragged; then it keeps a width in px, as T3 Code's right panel
  does, from 360 px (T3 Code's minimum; the composer row needs less) to
  the column less 420 px (the thread's messages keep about 380 px of
  text). A window resize keeps the sidebar's px and a dragged panel's px.
- A double click on a divider gives its default back (T3 Code's rail
  does the same). The keys move an edge 32 px a press (a held key acts
  once on the page): `Ctrl+,` / `Ctrl+.` the sidebar's, the narrowest
  then closed; `Ctrl+<` / `Ctrl+>` the panel's; `Ctrl+=` both defaults.
  Ctrl keys pass the sidebar's and the panel's own key handlers, where
  every plain key means something. The dividers are `role="separator"`
  with their values, and take no focus: the page keeps the cursor out of
  its chrome.

The widths, and whether the sidebar is closed, are three cookies
(`slk.page.pinned-width`, `slk.page.pinned-closed`,
`slk.page.session-width`), as the look and the theme are kept: per host,
so a page served under another host name starts from the defaults once.
A kept width that no longer fits the window is clamped by the CSS where
it is applied (`clamp()` against `100vw`), and comes back in a wider
window. The script runs before slk's first parts, so neither the
sidebar nor the panel shows at any width but the kept one.

A drag writes one custom property, on the sidebar or the panel itself
(on the root it restyled the whole page each frame), once an animation
frame, and stores on release. The divider holds the pointer
(`setPointerCapture`): nothing under it is hovered or pressed, the
release's click lands on the divider, a press on it moves no focus and
selects no text, and the page shows the resize cursor. Esc puts the
width back; a release outside the window ends it; a release the page
never got ends it at the next move with no button down. The dividers
are placed by CSS anchor positioning on the edge they move, so they
follow it in every view and width with no script; a browser without it
shows none. The still rule is unchanged: what a drag moved is new to a
press for the still time after its last frame, and the Open button,
new under the pointer that closed the sidebar, refuses a click until
it has been still. Closing moves the keyboard out of the sidebar, as
Esc there does, and a closed sidebar has no rows the keys reach; the
open thread's snooze menu, which opens from its row, says to open the
sidebar first.

`slk.onWidths` lists functions run after each change of a width or of
the sidebar's being closed (every frame of a drag), for a part placed
over the columns and for the key line, whose start is the sidebar's
edge: its hints are fitted again for the room it has, as on a resize of
the window (they were not, and the last hint stayed cut at the line's
end until the line was next drawn).

Rejected: the widths in localStorage (per port, and slk's port changes);
the divider's position kept by script (anchor positioning needs none);
a focusable divider with arrow keys (the page keeps the cursor out of
chrome; the Ctrl keys reach it from anywhere); the panel's divider below
1100 px, where the panel sits under the thread (a second, horizontal
drag nobody asked for); the Slack view's inner edges (the channel list's,
the thread panel's), left for now.

### The session panel's tool calls (T3 Code's work groups)

The panel reads as T3 Code's chat timeline does: the reader's prompt as
a bubble, the assistant's text open, and the tool calls between two
other items folded under one quiet row that says what happened.

- **A run** is two or more tool calls with nothing else between them;
  one call stays its own line. Its row counts every call by kind, in
  Claude Code's tool names: "Read 3 files, edited 1 file, ran 2
  commands, searched 1 time, fetched 1 page, searched the web 1 time,
  started 1 agent, started 1 monitor, updated the to-do list, used 1
  other tool" (Read, Edit/MultiEdit, Write and NotebookEdit count
  distinct files; any tool without words, an MCP tool among them, is
  "other", never dropped). Inside, each call is its line as before.
- **What needs the reader never folds.** The ask's card is in the dock;
  an answer or an error ends a run; a failed call shows on its folded
  row as a triangle and "N failed"; while a turn runs (or waits on the
  ask) the call at the transcript's end stays below the fold of the
  calls before it.
- **Under a call**: a command's output (Bash's tool_result text, its
  first 40 lines and 4,000 characters, folded as "Output N lines"), an
  edit's counts on its line (+2 −1, blue and amber, each with its sign)
  and its lines folded as "Changes" (a line diff of Edit's old and new
  text, MultiEdit's edits, or Write's content: 60 lines, sides past 300
  lines not compared). Output is text, never Markdown. Only the newest
  200 items keep these (`claudesession.maxRichItems`): the panel draws
  no more.
- **The to-do list** (TodoWrite) is one checklist where its newest
  update stands, each entry a shape and its words (a check done, an arc
  in progress, a ring to do) and "N of M done"; an earlier update is a
  call in its run. 50 entries of 200 characters.
- **Folds are the page's own.** Each is a `<details>` (no script needed
  to open it) keyed in `data-fold` by its first item's place in the
  whole transcript, which earlier items dropping does not move.
  session.js keeps the folds the reader opened, by thread and key, and
  opens them again on every redraw before the transcript keeps to its
  end. A click on a row opens it; `o`, with the keys in the panel, opens
  or folds the newest fold in view. The press rule is the page's: a
  press on a row that opening a fold just moved is refused.
- **The turn's end** reads as T3 Code's footer: "Worked for 42 s",
  "Interrupted after 3 s", "Failed after 1 min 2 s: …". A turn that
  ended well in under half a second has no such line: a command Claude
  Code answers itself did no work to time (`/context` in a session of
  2.1.355 run for this: `duration_ms` 317, `num_turns` 0), and "Worked
  for 0 s" said it had. The fake claude answers at once, so it says its
  turn took 12 s longer than it did (`TURN_MS`), and its recordings in
  `internal/claudesession/testdata` say the same.

A code block's Copy (in the Markdown, a text's first 100 blocks) puts
its code on the clipboard with `slk.copy`, inside the reader's press.

Not built, for want of a field the transcript does not keep: thinking
(the stream's `thinking` blocks), a command's exit code (Bash's result
carries only `is_error`), file reads' excerpts.

Checks: `internal/gui`'s `TestSessionGroups_*` and `internal/claudesession`'s
`TestTranscript_ToolFacts*`; `session-groups.mjs` on the fake claude's
`work in steps` (folds, counts, the running call, the ask, the failure,
click and `o`, open state across redraws, the press rule, the end).

### What the session runs in the background (T3 Code's background work)

A session that left a command running, or waits on three agents, looked
idle between turns. The panel now says what runs there, where T3 Code
says it and in its form: **one quiet line at the transcript's end, above
the box**.

- **The line is a rank under "Working"**: grey, regular weight, nothing
  turning. "Working" stays the one blue, turning thing in the panel. The
  line shows only while the session runs and something runs in the
  background, and goes when the last task ends.
- **It has the transcript's own two shapes, and no third.** A line that
  opens nothing is a tool call's line: the tool icon where "Bash npm run
  dev" has its icon, then the words. A line that opens is a tool fold's:
  the chevron where "Started 2 agents" has its chevron, then the words,
  and no icon on the header. The words start at one x in every form,
  under the gap the turn's "Worked for" has above it.
- **One task** is on the line by its name: "Running in the background:
  npm run dev", with "started 11 min ago" at the line's right end. The
  line does not count it. A task that is not a command has its kind
  before its name: "Running in the background: agent Write the cache
  tests" (likewise monitor, task).
- **A command is in the code face, an agent's task is words.** On the
  line, in the rows under it and on the line of work that ended, an
  agent's task is set in the line's own face (`sp-task`), as the list
  of lost work sets it, with its own spaces between its words; a
  command, a monitor and a task keep the code face. The end's item
  carries the kind of its work for that (`WorkKind`).
- **The name comes before the time.** When both do not fit, the time
  goes from the shut line and the name has the line to its end; the name
  is cut only when it still does not fit. The page finds this by
  measuring the line with both on it (session.js, `fitWork`), after each
  draw and each change of width, and marks which of the two it is.
- **A cut name ends at its last character that fits**, with no space
  before the "…", as a tool call's line does. On one line the space
  between two words has no width and the second word has a margin one
  character wide, since `text-overflow` keeps a space that fits.
- **A line that hides its time opens in place**, the words where they
  were. When the name fits the line alone, it stays on its one line and
  the time is on the next line, at the name's start. When the name is
  cut, it wraps whole under its own start and the time is at the end of
  its first line (it stands before the name in the markup and floats, so
  the name's later lines have the whole width). Where the name's first
  word and the time do not fit one line, the time is on the line after
  the name instead, at the name's start; a float there would stand alone
  above the name.
- **Too little room beside the words puts the opened name under them.**
  When the room beside the line's words holds fewer than 28 of the
  name's characters (the panel beside the thread in a window about 1100
  wide holds 14 to 19), the opened name has its own lines under the
  words, from the words' start to the line's end, and the time is on the
  line after it at the same x. The same for an opened end, and for a row
  of the list, whose first line keeps its icon, kind and time. Beside
  the words the name was a tower of a dozen short lines there. 28 is
  under what the panel holds at 1440 and at 760 wide (34 and up), so
  those keep the name beside the words. `fitWork` measures the room and
  the name's characters; no width is written down.
- **More than one** are counted by kind in a fixed order, "Running in
  the background: 2 commands, 1 agent, 1 monitor" (any other kind is a
  task), and fold under the line. Counts that do not fit wrap under the
  words' start, between counts only (a no-break space holds each
  together). The most slk tracks, 64 tasks with every kind in two
  digits, is one line in the panel at 1440 and at 760 wide.
- **A row** is in the tool calls' grammar: Command, Agent, Monitor or
  Task, what it is, when it started. Rows follow the line's order, the
  oldest first in a kind. A name that does not fit its row's line wraps
  under its own start (`fitWork` marks the row, as it marks the lines),
  and the start time stays at the right of its first line.
- **A name wraps between its words only.** Each word is its own span
  (`sessionWorkWhatHTML`), an inline block where the name wraps, since a
  browser left to itself breaks a command after a hyphen or a slash
  ("--line-" / "buffered"). A word wider than the line breaks where it
  must, and what follows it starts a new line.
- **`r` shows what the line folds**: it opens it and brings it into view
  from anywhere in the transcript (its line at the top of the view when
  the list is taller than the view), and folds it when its line was in
  view and open. A click on the line opens and folds it; `o` leaves it
  alone.
- **An end is a line of the transcript** that starts the turn Claude
  Code reports it in: "Background command finished:", "Background agent
  failed:", "Background monitor stopped:", then what it was, the colon
  as the background line has one. It has the same two shapes, so its
  words start where the background line's do: the tool icon in the
  icon's slot, or for a failure the failure's triangle there, in amber,
  with its words and colon in amber. An end whose name the line cuts is
  a fold: the chevron takes the slot (a failure's chevron is amber too,
  shut and open, so a failed end always has an amber mark there), and a
  click or `o` opens it to the name whole under its own start. The page
  finds this by measuring, as for one task (`fitWork`); the fold is
  keyed by the item's place in the transcript.
- **An opened line's first line stays in view.** A line of background
  work opened by `r`, a click or `o` with the transcript at its end
  keeps the transcript there, unless its first line would then be above
  the view: that line goes to the view's top, and the transcript stops
  keeping to its end, so the next draw does not push the line out.
  Folding it brings the transcript back to its end (`turnWork`).
- **"Running in the background: not known, slk missed lines"** when the
  host dropped lines slk never saw. Its icon is a question mark in a
  circle, where the tool icon would read as one running command. It
  stays until Claude Code next sends the whole set. The reason stays on
  the line: the transcript's own "N lines while slk was away are not
  shown." scrolls away with the next turn while the line can stay.
- **An agent's row looks as the transcript's own Agent call does**: the
  same icon and the code face for its description, since the tool
  calls' line has one icon and one face for every tool.
- **The session's text is text only.** A command or description is its
  first line, cut to 160 characters and escaped; it is never a tag, an
  attribute, a selector or an address. slk tracks 64 tasks a session.

Only background work is here. A command or an agent the turn itself
waits for is its tool call's line, as before.

**Where the facts come from.** Claude Code writes `system` lines about
its tasks, and the host passes every line on unchanged:

- `background_tasks_changed` carries `tasks`, the whole set of what
  runs in the background, at every change of membership (Claude Code
  2.1.203 and later). From 2.1.355 an entry has its `start_time`.
- `task_started` names one task: `task_id`, `tool_use_id`, `task_type`,
  `description`, `is_backgrounded`.
- `task_updated` (`patch.status`: completed, failed, killed) and
  `task_notification` (`status`: completed, failed, stopped) end one.

The kind is the `task_type`: `local_bash` is a command, or a monitor
when the Monitor tool started it; `local_agent`, `remote_agent` and
`in_process_teammate` are agents; `monitor_mcp` and `monitor_ws` are
monitors; anything else is a task. A task
marked `ambient` never shows. What it is comes from the tool call's own
line when slk has it, else from `description`.

These shapes, and their order, are read from T3 Code's recorded
transcripts of real sessions (Claude Code 2.1.111 to 2.1.282), the
Agent SDK's reference, and two sessions of Claude Code 2.1.355 run
through slk's host (`testdata/real-background.jsonl` and
`real-interrupted.jsonl`: every line in its order, a task line whole,
any other cut to the fields slk reads, the folder and the session's id
replaced). The two sessions show:

- A command sent to the background: the set names it, then
  `task_started` with `is_backgrounded: true`, then the tool's result.
- Its end: `task_updated`, `task_notification`, then the set without
  it. The fake's recordings play 2.1.281's order, the set first. The
  first end line writes the end and forgets the task, so either order
  reads the same.
- An interrupt while the turn waits for a second command: that command
  started with `is_backgrounded: false` and is in no set; its
  `task_notification` says `stopped`, no set comes, and the background
  command runs on to its own end.

**No recording holds a failed task**: `failed` is from the
documentation alone. Agents and monitors are in T3 Code's recordings
only, not in the two sessions.

**It cannot say "running" forever.** `workLine`
(`internal/claudesession/work.go`) replaces what it held with every
set, so the next change corrects an end that was lost. Beyond that:

- The host counts the lines it dropped (`lost`). With any lost, slk
  forgets what it held and says "not known" until the next set.
- A new process, the process's exit and a stopped session show none:
  background work ends with its process.
- A session slk lost (one that comes back, asleep or halted) shows none
  on this line either, and never "not known": its process is gone, and
  what it ran is on the line where slk lost it ("What a lost session
  ran in the background"). "Not known" is only for a session that runs
  on and whose lines slk missed. Continuing it starts a new process,
  which shows what Claude Code then says it runs.
- A task the set stops listing no longer shows, even before its end
  line comes.
- The start time is the set's `start_time` for the task where it has
  one (2.1.355; a time ahead of slk's clock is now), else the moment
  slk saw the task start. Without the field, a task slk first hears of
  in a replay, or in the first set after lost lines, has no time rather
  than a wrong one.

What remains: Claude Code itself failing to send a set or an end. A
version before 2.1.203 sends no sets, so slk then goes by the starts
that say `is_backgrounded` and their ends, and after lost lines "not
known" stays until the process ends.

The work is kept with the session's items (`EncodeItems`), so a
restarted slk shows it again and the host's replay ends what ended
meanwhile.

Not shown, and why:

- **A way to stop a task.** The stream has one (the SDK's
  `Query.stopTask`, the control request `stop_task`); T3 Code's Stop
  interrupts the whole thread instead. Left for the reader to decide: it
  needs a host request and the control frame's shape from a real
  session.
- **A subagent's progress and a command's live output.** `task_progress`
  is not read. An agent's messages still show in the transcript, as
  before.
- **"Waiting" beside "Running".** T3 Code says it for work its own MCP
  tool marked as awaited; the stream has no such mark.
- **Ticking seconds.** The age is in the footer's words ("started 11
  min ago") and moves each minute.
- **The word "command" before one command.** A command reads as one;
  an agent's, a monitor's or a task's name does not say what it is, so
  those have their kind before it.
- **A count in the sidebar**, pull request watches, scheduled wakeups
  and the thread's goal: T3 Code's own, not in Claude Code's stream.

Rejected:

- **Tracking foreground agents and commands too.** They are already
  the turn's tool lines, and they are in no set, so a lost end would
  have nothing to correct it.
- **Pairing starts with ends alone.** One lost end shows a task as
  running until the process ends, which is the failure this design
  exists to avoid. They are the fallback only where no set comes.
- **Asking Claude Code for the set at a reconnect** (a repeated
  `initialize` is answered with one). It would make the host speak for
  the client, and "not known" until the next change is honest and
  costs nothing.
- **A dialog for the details**, as T3 Code has: the panel's folds
  already do it, with a key.

Checks: `internal/claudesession`'s `TestWork_*`, `internal/gui`'s
`TestSessionWork*`, `internal/ui`'s `TestSessionWorkFixtures_ShowTheirStates`,
`TestRestart_TheBackgroundWorkComesBackAndTheReplayEndsWhatEnded` and
`TestHostBack_WithLinesLostTheBackgroundWorkIsNotKnown`; the host's
`test_background_work_*` and `test_a_client_back_in_the_middle_*` on the
fake claude's `run in background`, `background fails`, `two agents` and
`work in background`; `session-work.mjs` (one, several, counts, names,
the two shapes against the transcript's own lines, the name before the
time, where a name is cut, the line that opens in place for its time and
for its name, no start time, every age, counts wider than the panel, the
fold by click and `r` and from out of view, a task ending with the list
open and with it shut, the last task ending with its line open, the
rows' order and wrapping between words, the ends, their colon and their
shapes, baseline and gaps, an end that opens and stays in view through a
redraw, which fold `o` opens with an end below tool calls and with tool
calls below an end, failed in words and by an amber mark for a command,
an agent and a monitor, not known and its icon, both keys under All
keys, a hostile command as text, nine tasks at 760 wide, and in the
narrowest panel the opened name, end and rows under their words).

### A thread with no Slack thread

A pinned thread is one of two things under one key (`pinned.Key`): a
Slack thread, named by its workspace, channel and root, or a thread
with no Slack thread, named by its workspace and an id slk makes, `t-`
and twelve lower-case letters and digits, with no channel
(`pinned.IsThreadID`, `Key.HasSlack`). It is for a Claude Code session
that follows no Slack thread. Everything that takes a pinned thread
takes either: the rules and the order (`internal/pinned`), the moves
and their Undo, groups, titles, the session's record and options.

Built so far is the store and the rules. Nothing on the page makes such
a thread yet, and nothing starts a session on one (`start-session` is
refused for it), so a pinned Slack thread behaves as before.

**The store.** Its rows are in the pinned threads' own four tables
(`agent_thread_marks`, `pinned_thread_sessions`,
`pinned_thread_session_options`, and `pinned_thread_groups` for its
group), with `t3:` + its workspace's id as `workspace_id`, an empty
`channel_id` and its id as `thread_ts`
(`internal/cache/threadworkspace_fork.go`). Every store function that
takes a thread's key stores under `threadWorkspace` (one line each, in
the functions the service calls); every one that lists a workspace's
threads asks for both values and takes each kind only under its own
(`workspaceThreads`), so a row with no channel under Slack's id, or
with a channel under `t3:`, is no thread. `pinned_thread_groups` keeps
Slack's id, because a group holds both kinds. The one schema change is
a column, `agent_thread_marks.first_prompt` (text, default empty): the
first prompt's line, the thread's title where a Slack thread has its
root. A save fills it only while it is empty, as titles are kept.

**Why the store is shaped this way: older slks on the same cache.**
Several slks share one `cache.db` and one claude host, and after a
merge some of them still run the binary from before it until their
panes restart. An older slk must never see, change, stop or delete a
thread with no Slack thread or its session, and the newer one must
never break an older one's pins. The `t3:` value does that without the
older slk knowing anything:

- Every statement main runs on these tables at `b1fd950b`, and ever
  ran in the 17 commits of the store's files up to it (40 distinct
  statements), names one workspace id, Slack's, except two. So an older slk
  lists no such thread, reads Slack for none, restores no session of
  one as stopped, and no write of its by a thread's key lands on one.
- The two that name no workspace are the prune of session records and
  a one-time `UPDATE` that gives a row with no `pinned_at` its
  `marked_at`, which no such row is.
- What an older slk can still do is two things. Its prune
  (`PruneSessionRecords`) deletes the record of a session that ended
  30 days ago, or whose thread was removed over an hour ago, by the
  same two rules this binary's prune has. And any group write of its
  deletes a group whose only members are threads with no Slack thread,
  because the group is under Slack's id and the older slk counts only
  Slack threads as members: their rows keep the id, which is never
  used again, so they draw ungrouped until the reader groups them
  again.
- The host names the thread's session `<team>//<id>`. main's
  `keyOfSession` wants a channel, so an older slk drops that key in
  each of its four callers: it does not take the session up, show it or
  stop it as one "pinned nowhere". Were it to get that far, its cache
  shows it no record of the session, and it stops only sessions it has
  a record of.
- The migration adds one column with a default. That an older slk
  starts on the file afterwards, and lists and writes as it did, is
  `TestAcrossBinaries`'s to hold, for this migration as for any
  ("Several builds of slk on one cache").

**No Slack step.** slk reads nothing for such a thread: the load skips
its cached thread, the round of reads and a new pin's read skip it,
and a pin another slk made is taken without one (one `HasSlack` line
each in the pinned threads' files). It is drawn from its pin and its
session alone (`noSlackThreadOf`,
`internal/ui/pinnedthreads_noslack_fork.go`): never "Checking", titled
by the typed title, else the model's, else the first prompt. No message
of it ever arrives, so it has no track, and `judgePinned` asks no
verdict for one whatever its track holds. The model's title is asked
only for a thread whose root slk has read.
The three actions that read Slack by the thread's key are refused for
it with "That thread has no Slack thread, so nothing was done."
(`pinnedSlackTargets`): opening it in slk's thread panel, starting a
session with its link, Auto rename. `cmd/slk`'s service refuses both
reads of such a key before the cache or Slack is asked
(`errNoSlackThread`); without that, a caller that forgot `HasSlack`
would send `conversations.replies` with no channel.

**Rejected.**

- *Tables of its own for the new kind.* A pinned Slack thread's state
  has to stay in `agent_thread_marks` while older slks write it, so the
  move would not replace the four tables but double them, and every
  column a branch adds to a pinned thread (a place in the order, a
  session's resume state) would be added twice and every list read
  twice and merged.
- *The same tables under Slack's workspace id, told apart by the empty
  channel.* An older slk would list the thread as a pin: read Slack for
  channel `''` every round, show a row it cannot open, and restore its
  session's record as a stopped session.
- *A kind column.* An older slk does not read it, so it hides nothing
  from one.

**Checks.** The older slk in the tests is main's own store code:
`internal/cache/olderslk_b1fd950b_fork_test.go` is the functions of the
four tables as `b1fd950b` has them, copied by
`internal/cache/testdata/olderslk.py` with only the receiver's type and
clashing names changed (run it and `git diff` shows nothing), on a
database the newer binary wrote. `TestOlderSlk_NeverSeesAThreadWithNoSlackThread`,
`TestOlderSlk_ItsWritesLeaveAThreadWithNoSlackThreadAsItWas` and
`TestOlderSlk_WhatItCanStillDo` fail with the rows under Slack's id.
`TestMigrateNoSlackThreads_FromMainsSchema` starts from
`testdata/schema-main-b1fd950b.sql`, the schema main's `cache.New`
makes. `TestNoSlackThread_KeptAsAPinnedSlackThreadIs` (cache) and
`TestPinnedService_AThreadWithNoSlackThreadIsKeptAndNeverRead`
(`cmd/slk`, on the fake Slack) keep one through the same functions;
`internal/ui`'s `TestNoSlackThread_*` make the page's moves on one
beside a Slack thread and record every step toward Slack;
`TestKeyOfSession_AThreadWithNoSlackThread` holds main's `keyOfSession`
verbatim.

**Limits.** A statement a later change adds on these tables by a
thread's key needs the `threadWorkspace` line, and a list needs
`workspaceThreads`: without it the statement misses these threads, it
does not harm them. The `:agent` mark and the verdict claim have no
such line, and need none: `:agent` marks the thread slk's thread panel
shows, which is a Slack thread, and `judgePinned` asks no verdict for a
thread with no Slack thread. The prune needs none: it matches a record
to its thread by the row's own values.

## Theme files for the thread page

A reader adds a theme to the page by dropping a T3 Code theme file into
slk's `page-themes` folder; a file written for T3 Code works unchanged.
Ctrl+Y steps through Light, Dark, then the files in name order, and the
key line names the theme it lands on. The colours apply in both looks;
the t3 and slk looks keep their own faces, sizes and shapes. A file's
`css` keeps only its decorations: a picture on the thread's reply box
("A theme's css", below).

**The folder.** `SLK_PAGE_THEMES`, else `page-themes` in slk's config
folder (`$XDG_CONFIG_HOME/slk`, else `~/.config/slk`). `themes` in that
folder is the terminal's own theme folder, hence the other name. slk
reads the folder each time the page asks (`GET <token>/themes`,
`pagethemes.go`), so a new or changed file shows after a page reload,
with no restart. A missing folder is no error.

In docker (`tools/run-docker.sh`) the backend mounts no host config
folder, and a new mount would recreate the backends. So each launch
copies the host's folder (`$HOME/.config/slk/page-themes`, or
`SLK_PAGE_THEMES` on the host) into its own directory under the launch
folder the backend already mounts, and passes `SLK_PAGE_THEMES` pointing
at the copy. The cost: in docker a file added or changed shows only once
slk starts again. The copy takes the first 33 `*.json` entries, copies a
link as a link (never following it, so slk skips it), copies a file up
to one byte past slk's cap (so slk names it as too large), and leaves
anything else out.

**The file.** T3 Code's format (`EnvironmentThemeFile` at
pingdotgg/t3code 90b91e17), both forms:

- the full form: `version` (optional, 1), `name`, `appearance`
  (`"light"` or `"dark"`) and `colors`, a role name to a colour for
  each role it sets;
- the short form: `canvas` and `accent` seeds (`#rgb` or `#rrggbb`)
  with or without a few `colors`.

The id is the file name without `.json`, `[a-z0-9][a-z0-9-]{0,47}`, and
none of T3 Code's own ids (`light`, `dark`, `system`, its built-ins).
Keys match exactly; a key neither T3 Code nor slk knows is ignored.
T3 Code's caps hold: 32 files examined, 616,384 bytes a file, 2 MiB in
all, a name of 1 to 48 characters once trimmed, 64 characters a colour,
100,000 a `css` field. A link, a folder or a device is skipped, and an
empty file is skipped without a word.

**Untrusted.** Every string in a file is untrusted. A colour reaches the
page only when it matches `colourPattern`: hex (`#rgb`, `#rgba`,
`#rrggbb`, `#rrggbbaa`) or `rgb()`, `rgba()`, `hsl()`, `hsla()` and
`oklch()` of plain numbers, with `%` or `deg`, in ASCII only: the
function name in lower case and plain spaces as the only blank. Nothing that matches can
end a declaration or load anything. The page sets each value with the
CSSOM (`style.setProperty`), never as style text, and only after
`CSS.supports` takes it; the page's CSP still allows no inline style
element. The name shows as text (the key line's `textContent`). The
`css` goes to the page as text, refused when it holds a control
character other than tab or newline.

**A broken file.** One file that breaks a rule is skipped, and the
others load. The page names every skipped file and why in the key line,
once each load ("Theme file skipped. broken.json: Its JSON does not
parse."): the first three, each name cut to 40 characters, then "And N
more.". slk answers with the 32 files it reads and one line for the
files past them, so neither the answer nor the line grows with the
folder. T3 Code only logs a warning; a reader of the page has no log
to read.

**Roles to the page.** `themeVars` in `pagethemes.go` maps T3 Code's
roles onto the page's colour variables (`page.css`, `look-t3.css`,
`pinned.css`). Each variable takes the first role of its list that the
file gives; the seeds count as `canvas` and `accent`:

| Variable | Roles |
|---|---|
| `--ground` | canvas |
| `--sunk` | sidebar, canvas |
| `--card` | surface, canvas |
| `--float` | surfaceOverlay, surface |
| `--well` | codeBackground, surface |
| `--raised` | accentSurface, secondary, muted |
| `--soft` | muted, secondary |
| `--line`, `--composer-edge` | border |
| `--line-strong` | input, border |
| `--ink-bold`, `--ink-name` | text |
| `--ink` | text at 88% over canvas |
| `--ink-quote`, `--ink-muted` | textMuted, mutedForeground |
| `--blue` | accent |
| `--blue-wash` | accent at 12% |
| `--primary` | messageAction, accent |
| `--on-primary` | messageActionForeground, accentForeground |
| `--amber`, `--amber-on-wash`, `--pn-amber` | warningForeground, warning |
| `--amber-dot` | warning |
| `--amber-wash`, `--pn-amber-wash` | warningSurface |
| `--amber-edge`, `--pn-amber-edge` | warning at 45%, 50% |
| `--pn-amber-row` | warningSurface at 60% over sidebar (else canvas) |
| `--sel` | accentSurface, sidebarRowHover |
| `--hover` | toolbarControlHover, sidebarRowHover |
| `--sb-hover` | sidebarRowHover |
| `--sb-open`, `--pn-open` | sidebarRowSelected, sidebarRowActive |
| `--kbd` | toolbarControl, secondary |
| `--kbd-edge` | toolbarBorder, border |
| `--inline-code` | text at 10% |

Ignored: chrome, toolbar, toolbarForeground, toolbarControlForeground,
surfaceRaised, focus, secondaryForeground, placeholder, secondaryLabel,
iconMuted, the error, update and searchMatch roles,
accentSurfaceForeground, messageSurface, messageForeground,
messageActionHover, codeForeground, sidebarForeground,
sidebarMutedForeground, sidebarControlSurface, sidebarBorder and the
terminal roles. The page has no place that would show them.

`accent` is also the colour of the mark for the part that has the keys;
an `accent` under 3:1 against the header's ground gives way to `text`
there ("One mark for the part that has the keys").

**Gaps.** A variable no role of the file gives takes the t3 look's
built-in value for the file's appearance, in either look (`themes.js`
reads it from a hidden element the t3 tokens apply to). So a light file
over the slk look, whose own palette is dark, leaves no dark gap. The
root's `data-theme` is the file's appearance, and `color-scheme` with it.

**Choosing.** The choice is kept by id in the `slk.page.theme` cookie,
as the look is (a cookie because slk's port changes at every start); a
built-in equal to the system's setting is stored as no choice, so the
page follows the system. An id no file has any more shows the system's
built-in, and the cookie stays, so the file shows again if it comes
back. Without a cookie the choice holds for the visit.

**A theme's css.** A file's `css` may draw a picture in a band on the
thread's reply box's top edge and animate it, as a T3 Code theme can on
its composer, and nothing else: it cannot hide, move, resize, restyle or
cover with a click a real control or real text, cannot draw outside the
band, and cannot load anything. `themes.js` parses it into a sheet of
its own (`new CSSStyleSheet`, `replaceSync`), cuts it down with the
CSSOM, measures its images, and only then puts it in
`document.adoptedStyleSheets`, while the theme is chosen; another theme
takes it out, and a sheet checked after its theme was left is dropped.
The colours apply at once. None of its text goes into the document,
and the CSP keeps `style-src 'self'`. What stays:

- A style rule whose every selector ends in `::before` or `::after` of
  the decoration's host, `[data-chat-composer-form]`, named in the
  selector's last compound outside any function (`:has()` and the like
  may read the page). No `::` may come before the last one (so no
  `::part(x)::before` or `::details-content::before`), and the rest of
  the selector must be one `querySelector` takes. A rule nested in it
  goes.
- On each such rule the page forces `position: absolute`,
  `pointer-events: none`, `max-width: 128px` and `max-height: 64px`
  (the band's tallest), all `!important`: out of the flow (nothing
  moves) and never takes a press.
- In it and in a keyframe, only `content`, `top`, `right`, `bottom`,
  `left`, `width`, `height`, `opacity`, `image-rendering`,
  `transform-origin`, `translate`, `rotate`, `scale` (at most 1 each
  way, so `-1 1` mirrors), `background-*` and `animation-*`. Every
  other property goes, among them `transform`, `zoom`, `box-shadow`,
  `outline`, `border`, `padding`, `min-*`, `z-index`, `display`,
  `cursor`, `mask*` and custom properties.
- A value goes when it holds a `url(` other than a `data:` PNG, GIF,
  WebP or JPEG image, or `image-set(`, `image(`, `src(`, `element(`,
  `paint(`, `cross-fade(`, `var(`, `env(` or `attr(`, or reads empty (a
  shorthand waiting on a variable), or holds a backslash (an escape a
  url could hide behind), or lists more than 16 items at its
  top level (49,900 animation names froze the page for minutes; a
  picture needs a few). `data:image/svg+xml` goes: an SVG can hold
  references of its own.
- A declaration goes when an image it names is over 1024 px either way,
  does not load, or is past the theme's first 8 different images: a
  lossless WebP of 67 characters decodes to 16383 x 16383 pixels (1.5
  GB). Each image is measured by its header (an `Image`'s natural
  size, under `img-src data:`), never drawn, before the sheet is
  adopted. The measure fails closed: the filter and the measure read
  urls through one scan (`urlsOf`), which takes only the CSSOM's own
  form, `url("…")` with no quote or backslash inside, and a
  declaration goes unless every `url(` in it was read, measured and
  passed. (A quote in a data URL's parameters once hid an image from a
  second, looser reader, and the 1.5 GB image was kept unmeasured.)
- `content` stays only as `""`, `none` or `normal`: a theme draws no
  words, so it cannot write a false message, label or button over the
  page.
- `@keyframes`, unless the page's own sheets define or use its name (a
  theme's `pn-spin` would animate the page's spinners).
- `@media` and `@supports` whose condition names no `url(` and none of
  the functions above, cut down the same way inside.

Everything else goes: `@import`, `@font-face`, `@namespace`,
`@property`, `@layer`, `@page`, `@container`, `@scope` and any rule on
a real element.

**The band and its lane.** The host is not the box: a picture on the
box could be moved by `top`, `left` or `translate` over any control on
the page (the session's Allow and Deny, a pinned row, Send), and a
click on it acted on the control under it. So the thread's box
(`#box-shell`) holds a band (`.decor` in `index.html` and `page.css`):
the box's width with its 1 px border, as tall as the chosen theme's
picture stands (the room, below: 64 px at most), standing on the box's
top edge, `overflow: clip` and `pointer-events: none`. Nothing drawn in
it shows outside it or makes any box scrollable (`clip-path` was
tried: it left the overflow, and a picture 5000 px off made the frame
scrollable). The host is the band's empty child, the lane: the box's
width and no height, on the box's top edge, so T3 Code's
`bottom: 100%` (or `calc(100% - 0px)`) puts a picture on the edge and
`right: 24px` measures from the box's right. 64 px is the cap: the
dock has no empty zone of 48 px or more above the box to use (its
padding and fade are about 16 px). The channel's box, a copy of the
thread's, drops the band, so there is one picture, in the Slack view
and the thread view, in both looks. The page draws nothing of its own
in the band, so a theme restyles nothing of the page's; `#box-shell`
is `position: relative`, which moves nothing (`theme-css.mjs` measures
the page with and without it). T3 Code's own host rule
(`[data-chat-composer-form]{position:relative}`) goes with every other
rule on a real element.

**The reserve.** A picture in the band could lie over the newest
message (an app's Approve and Hold buttons sat under it at the thread's
end), and a press went through to the button under a picture that read
otherwise. So the box keeps the band's height clear above itself: the
band's height and `#box-shell`'s top margin are one number, the room
(`--decor-room` on the root). The band lies over that empty room, never
the thread, and never what slk puts above the box (the draft preview,
Ctrl+R; a waiting session's line), at any scroll, width, look and view.
(The dock's padding was tried first: the preview and the line then sat
inside the band.)

The room is how far the chosen theme's picture stands over the box's
top edge as it rests, 64 px at most: 48 px for a 48 px sprite, and none
for Light, Dark, a theme without css, or one whose css draws nothing on
the box. `keepRoom` in `themes.js` measures it when a theme's sheet is
adopted: the used `top` of the lane's `::before` and `::after`, the
taller of the two, and nothing for one with no `content` (it makes no
box). (A fixed 64 px came first: under a 48 px sprite it left an empty
strip taller than the sprite.) Because the band is as tall as the room,
what a theme lifts above its picture's rest (a `translate` up in an
animation, a taller picture for a state of the page) is clipped there
and never lies over a message. Rejected: the measured room under a band
left 64 px tall (a lifted picture then lies over the thread), and
reading the height from the sheet's rules (`bottom`, `height` and `top`
may sit in different rules, under `@media` and `:has()`, and only the
cascade says which hold). The measure needs the box laid out, so
`keepRoom` runs again whenever the box changes size (a
`ResizeObserver`): a theme applied before the box first shows gets its
room when it does. A theme checked earlier in the load gets its room in
the same step as its colours, and one chosen for the first time once
its images are measured, a moment later; the thread moves once either
way, and twice from one decorated theme to another not yet checked (the
room goes, then comes). The cost: the picture's height of thread while
a decorated theme is chosen. A reader at the thread's end
stays there when the reserve comes or goes, and the press rule takes
the rows it moved as moved (a press on them waits out the still time).
A reader scrolled up keeps his place by the page's rule for any change
of the stream's height (the box growing as he writes, the Claude Code
panel): what sat at the view's bottom edge stays there, so the top
message moves up by the room. Keeping the top instead would
fight that rule's observer in `page.js` (`notePlaces` and
`givePlacesBack` were tried: the observer moves the stream again after
them); it happens only on a theme change, so it is left.

T3 Code's hooks on this page:

| T3 Code | slk |
|---|---|
| `[data-chat-composer-form]` | the lane on the thread's reply box's top edge |
| `[data-timeline-row-kind]` | each message row of the open thread (`message`) |
| `button[aria-label='Stop generation']`, `button[aria-label='Steer message']` | rewritten to `[data-agent-working]`, which an empty element in the lane carries while slk words the open thread Working or its Claude Code session works on a turn (the state `x` interrupts) |

slk draws no false Stop or Steer button; the rewrite table sits in one
place in `themes.js`. The mark is never on a control: on the box's
field it changed the field's identity for the press rule, so a click
on the reply box was refused for about 350 ms each time the thread went
Working or back, for every reader, with no theme. A pseudo-element is no element, so the press
rule's measures do not see the picture move, and an animated picture
makes no press on the box wait.

The CSP is `img-src 'self' data:` for the picture: a data image makes
no request, and nothing slk renders from Slack has a `data:` source
(every image of a message is `img/<id>`, slk's own route).

`parseTheme` in Go, and `themes.js` again before `replaceSync`, refuse
a css holding more than 2,000 `{`, more than 2,000 `(` or more than
2,000 `[` characters, each counted raw, with no regard for strings,
comments or escapes. Chrome's parsers kill the page's renderer on
6,000 nested `&{` (an 18,000-character css) and, with one or two `{`,
on 12,000 nested `:is(` in a selector or 40,000 `(` in an `@supports`
or `@media` condition, and again at every load while the cookie holds
the choice; 4,000 nested blocks is safe; a rich real theme holds about
250 `{` and a dozen `(`. A counter that read
strings and `url(` as Chrome might (tried) was fooled: a newline ends a
string for Chrome and not for it, a quote in an unquoted `url(` starts
none for Chrome and one for it, and it refused a valid url holding
braces. Not parsing like Chrome is the rule; the page checks too, so it
does not die from what any server hands it. A skipped file is no theme, so the cookie's id then names nothing and the
page shows the system's built-in (the cookie stays, as for any file
that is gone, and the file shows again once fixed). A css may hold tab,
newline and carriage return (a file saved on Windows), no other control
character.

Left open: a picture up to 128 x 64 px in the band, over the dock's
empty room, may be a drawing of words. Its selector
may read the page's state (`body:has(.sp-ask)`), so a picture can
change with it; with no request possible that tells nothing to anyone. Rejected: a `<style>` element (the CSP refuses it, and it
would be the whole untrusted text); applying the css whole (it is
written for another page and could hide or cover any control, or load
from anywhere).

**Limits.**

- `variants` (a palette for the other appearance) is ignored: a file is
  one theme of one appearance.
- A named colour (`red`), and any function but the five above, drops its
  role.
- A short-form file's gaps come from the page's built-in, not T3 Code's
  generator (`createVividThemeColors`, about 150 lines of oklch maths
  that tints every surface from the seeds), so a short-form file looks
  plainer here than in T3 Code. A file that lists its colours looks the
  same.
- A theme's colours are the file author's, including the ones that
  carry meaning. The page keeps every shape and word beside them.
- The page reads the folder on load, not live: a reload shows a new file.
- A process that swaps a theme file for a FIFO between the reader's
  Lstat and its Open can hang that one `GET themes` request: it needs a
  live process racing inside the reader's own theme folder. A FIFO that
  lies still is skipped.

**Rejected.** A docker mount of the host folder (it changes the
backend's arguments, which recreates the backends other sessions share);
the host bridge serving the folder (a second server and secret for a
read the copy does); porting T3 Code's generator (a large piece of colour
maths to keep in step, for short-form files only); a picker or any other new control (Ctrl+Y and the key
line's name do it).

Checks: `pagethemes_test.go` (both forms, a bad colour, a too-large file,
a name with markup, broken JSON, a missing folder, T3 Code's caps, the
route reading the folder each time, the css sent and its control
characters refused, a carriage return taken, more than 2,000 `{`
refused, four ways of hiding 6,000 nested blocks, more than 2,000 `(`
or `[` refused,
the CSP); `themes.mjs` (in both looks: Ctrl+Y
reaches each file, the computed colours are the file's, the name shows,
the choice survives a reload, a file taken away falls back, a skipped
file is named); `theme-css.mjs` (in both looks: the picture on the
thread's box and not the channel's, gone with the next theme, the
Working and session hooks, an empty thread, no layout change, no wait
on a press, and one attack row per refused thing, each with no request
made; a picture aimed by `translate` at each of 15 controls draws
nothing over it, a 48 px sprite shows at 0, 100 and 200 px of walk in
both views, a press in the band acts as with no theme, a picture 5000
px off grows no scroller, the working mark makes no press on the field
wait, and the caps on lists, images and pseudo-elements; the reserve:
at 800, 1440 and 1600 px, both looks and views, the thread at its end
and 10, 30, 60 px up, nothing of the thread under the band, the end
kept and the move seen by the press rule, a reader scrolled up keeping
his place; the draft preview and the session's line clear of the band;
the room: none, 48 and 64 px for a picture of no height, 48 px, and 64
px or more, a picture placed or lifted higher cut at the band, the room
of a theme chosen before the box shows, and the fade's one height at
both boxes;
quoted images dropped; css of nested blocks, selectors and conditions
refused on the page).

## One mark for the part that has the keys

The page has several parts side by side, and one of them takes the
keys: `j` and `k` move there and nowhere else. Before, each part said so
its own way (a bar on a row, and only the Claude Code panel a line on
the part itself), and a part the keys had left kept marks that looked
the same, so two or three cursors showed at once. Now one mark says it,
the same in every part and both looks.

**The class.** `haskeys.js` puts the class `has-keys` on exactly one
element: the open top layer's own element (a menu, a picker, a panel, a
question), else the ground part the keys are in. The ground parts are
the places of `columns.js` (`slk.columns.at()`): the sidebar of threads
(`#pinned`), Slack's channel list (`#list`), the conversation's column
(`#col-chan > .colbody`: a conversation, a view or the Inbox), the
thread (`#col-main > .colbody`), the picker's preview (`#col-side`) and
the Claude Code panel (`#session`). A box with the cursor is in its
part. A layer that draws nothing (the wait for a mark letter) leaves the
class on the part. The class follows every draw of the key line and
every batch of parts. No other script writes it and `haskeys.css` alone
draws by it (`tools/pagetest/static.mjs`); the frame's older classes
(`pinned-keys`, `list-keys`, `view-keys`, `inbox-keys`, `session-keys`)
still say which rows take keys, and draw no part's mark.

**What it draws** (`haskeys.css`):

- **The part.** A 2 px line in the mark's colour on the bottom edge of
  the part's header, so 52 px under the part's top in every part of the
  t3 look but one: the picker's preview has a second row in its header,
  which ends in the header's divider, and its line is on that divider,
  the part's whole width. The channel list scrolls its header away with
  its rows, so its line is the list's own, held at that height; a list
  with no header (the slk look's) has it on its top edge. Under 1280 px
  the Claude Code panel sits under the thread, and its line stays under
  its own header. In a view, the first row's buttons stand 4 px under
  the header, clear of the line.
- **The name.** The key line starts with the name of what has the keys,
  in bold: "Sidebar", "Channels", the conversation's or view's title as
  its header gives it ("#kiosk-app", "Threads", "Inbox"), "Thread",
  "Preview", "Claude Code"; a layer by its own label without the article
  ("Jump", "Emoji picker", "Question"), every menu as "Menu". It is the
  one word that sits in the same place whatever has the keys, and it
  backs the colour with a label. The hints fit beside it: the line still
  drops them from its end. Under 900 px the name is out of the line,
  whole, and the hints are those the line showed before it had a name
  (at 760 px it holds five and the name took one); from 900 px up the
  name stays. Rejected: the name out wherever it costs a hint, since
  with a message selected the list is longer than the line at every
  width and the name would come and go with the selection. The command
  line is the key line's own start and has no name before it. The line names Esc once: the hint "Esc
  Sidebar" at its right (`threadstate.js`) stands down while what has
  the keys names an Esc of its own (a message box, the Claude Code
  panel), which is the one a press runs.
- **The row.** The row the keys are on has the selection's fill
  (`--keys-fill`, the theme's `--sel`) and a 3 px bar in the mark's
  colour, in a list, a conversation, a view and a layer alike: a menu's
  row and a result of Jump have the same fill and bar as a message. A
  row selected where the keys are not (a message, a view's row) keeps
  half of that fill (`--keys-quiet`), with no bar and no buttons but
  under the pointer. The open conversation's row, the open thread's
  card and the open view's row ("Slack", the picker's "New thread")
  keep a fill, as Slack's do: the same half, and no outline, unless the
  keys are on them. So the row with the keys is the strongest in every
  list, in both looks and in light as in dark, where an open row used
  to be a white outlined card. Half is by measure: at 70% the dark
  sidebar showed five filled blocks that only the bar told apart.
- **The amber cards.** A sidebar card that needs the reader keeps its
  amber ground with the keys on it and while it is the open one; the
  open one and a halted one have a 1 px amber outline, the same on all
  four sides, and the bar stands inside it. No card has a thick left
  edge of its own: a halted card had one, 3 px of amber, which read as
  the cursor's bar.
- **A layer.** A 1 px edge in the mark's colour all round, the same for
  every layer, and the part under it has no line: one mark on the page.
  The message a layer was opened for (`keys-target`) keeps its buttons,
  which the layer hangs from. The command line's edge is its field's.
- **A box.** With the cursor in it, its edge is the mark's colour, in
  every part alike, and its part has the line.

Nothing takes room or moves: every rule is a colour, a shadow, an
outline or a mark out of the flow, and nothing animates.

**The colour.** The mark is the theme's blue (`--blue`, a theme file's
`accent`), the colour the Claude Code panel's line and the t3 look's
focus rings already had. A mark that is not text needs 3:1 against its
ground. `haskeys.js` measures the blue against the ground of every
header on the page whenever the theme, the look or the headers change,
and where it falls short the mark takes the theme's brightest text
(`--ink-bold`, a file's `text`) instead (`data-keys-mark="ink"` on the
root). So a theme author needs to know one thing: `accent` is the
colour of the mark, and an `accent` under 3:1 against `canvas`,
`sidebar` or `surface` is replaced by `text` for the mark alone. The
blue of "Working" and of links is a word or a dot beside a word, the
amber "New" rule is 1 px inside the messages, and the amber outline of a
row that needs the reader goes round a row: none is a line across a
part's header.

**Checked** by `tools/pagetest/haskeys.mjs`: for each part and for every
layer, one element has the class and it is the right one, one line is on
the page (none under a layer, which has the edge), the key line names
it and names Esc once at most, one row has the bar (a layer's own row
with it and with the selection's fill), every open row that is not the
cursor's has half the fill and no outline; an amber card keeps its
ground and the bar stands inside a halted card's outline; every part,
header and row is where it was and as big when the keys move; and the
line stands at 3:1 in the built-in themes, the fixture's theme files,
and themes whose blue is nearly their ground.

**Rejected**, both built and shot beside this one for every part in both
themes:

- **Dimming the other parts** (their text stepped down to the muted
  colour, selected rows as outlines). It put five texts under 4.5:1 in
  the light theme where there were none, and dimmed the thread while
  the reader writes to Claude Code beside it, which is the common case.
- **A blue title and a small bar in the header.** A blue title reads as
  a link, the headers differ (a logo, a `#`, an icon) so the mark did
  not look the same from part to part, and a menu has no header to put
  it on.

A view opens with no row selected and its first `j` puts the cursor on
its first row, as a conversation and a thread do: the line and the name
say where the keys are until then.

## Behaviour tests: slk in a sealed container against a fake Slack

`tools/behavior-test.sh` runs the real slk binary with nothing real behind
it and looks only at slk's interfaces: the terminal's screen and keys, the
page `slk gui` serves, and what slk says to Slack (`behavior/README.md`).
The tests read no Go, so they hold across a rewrite of slk.

Each test makes a world of its own in docker (`behavior/harness/world.mjs`):

- one network made with `--internal` and with no gateway address
  (`com.docker.network.bridge.gateway_mode_ipv4=isolated`, docker 28 or
  later), and on it two containers and no other (three when a test asks
  for a second slk container on the same volume). None has a route out,
  none publishes a port or holds a capability, and each has a limit on
  its memory and processes;
- the fake Slack's container (`behavior/harness/fake-slack/main.mjs`),
  which answers on that network to the seven host names slk speaks to.
  The test speaks to it through `docker run -i`'s input and output;
- the slk container: the test binary mounted read-only, a volume made for
  this test that holds an invented token, and one trusted certificate
  authority, made for this run.

The page's port exists only in a page test: the test's own process listens
on the Mac's loopback and passes each connection into the slk container
with `docker exec`. `slk gui` runs there in the agent role, so nothing of
a test answers at the user role's name, where the reader's browser would
send its cookie; a test cannot name another role. Chrome, which runs on
the Mac, is sent to that page and nowhere else, whatever address slk
gave.

The test's process itself runs on the Mac. The runner starts it with an
emptied environment, and a world refuses a process that holds a variable
the runner does not name. What a writer adds runs there as the reader: a
test file, and a mutant of the fake. The seals are slk's, not theirs.
`behavior/harness/static-check.mjs` holds a test to four files of the
harness and both to no `fetch`, `WebSocket`, `process`, `globalThis` or
`require`, which catches a mistake and not an attempt.

The doctor (`behavior/harness/doctor.mjs`) proves each barrier for every
container before slk starts, and refuses to start it otherwise. Its lines
on what the run's containers are run again at the end of every test, and a
line that fails there fails the test.

**What stands in for the rest lives inside the slk container.** A world
that asks for it holds a claude host (`tools/claude-host/host.py`) that
starts the repo's stand-in for claude (`tools/claude-host/fake_claude.py`),
behind a relay of the harness's own that checks the launch's token as the
launch's relay does (`behavior/harness/claude-host-relay.py`), and a
stand-in for herdr that decides nothing and asks the test for each answer
(`behavior/harness/fake-herdr.mjs`). The files are copied into the
container, so no mount is added, and each listens on the container's
loopback alone. A host a test names beside Slack's
(`api.anthropic.com`) resolves to the fake Slack, which answers there only
what the test says.

**The tests are the catalogue.** A test is declared under its catalogue
entry's id and sentence (`behavior/harness/behavior.mjs`), as plain
strings, so `tools/behavior-test.sh --list` lists every test without
running one and `--missing <catalogue file>` names the entries with no
test; the catalogue itself stays out of the repo. An area's tests live in
its own folder and state Slack's answers themselves; the fake's standard
answers are one file a method (`behavior/harness/fake-slack/methods/`), so
writers of different areas edit no file in common.

**Every test is seen failing.** `tools/behavior-test.sh --mutants <area>`
runs the area's tests on slk as it is, then under each mutant of
`behavior/mutants/<area>/`: a small change to slk's source, applied to a
copy inside a build container with no network and no capability and
built there on the shared Go caches, a change to the claude host's
`host.py` or `claude-host.sh` (those two and no other file outside slk's
Go source, `behavior/harness/mutant-file.mjs`), which a world with a
claude host then holds in the checkout's place and its doctor holds it
to, or a change to what the fake Slack says. Each mutant names the
tests that must fail and the words the failure must say, and the command
fails on a mutant that survives, a failure for another reason, and a test
no mutant kills (`behavior/harness/mutants.mjs`).

**At most 12 worlds at once on the machine**, on the page checks' queue
code (`tools/pagetest/slots.mjs`) in a folder of its own.

**A killed run is reaped by the next one.** A run removes what it made by
its ledgers, also after an interrupt; a runner killed outright removes
nothing, and each world it left holds one of the machine's docker
networks. The runner writes its pid and that process's start time into
its folder, and a run's first act is to remove what the ledgers of a
folder beside its own name, and the folder, once the process in its
record no longer runs (`behavior/harness/docker.mjs`, `begin`). Only
`ps` ending with status 1 and no word says so: a `ps` that could not
answer, on a machine where many runs press on the process table, leaves
the folder to a later run.

**No seam in slk.** slk builds Slack's production addresses and sends them
through Go's default resolver and transport, so names on the network and
`SSL_CERT_FILE` are enough: the unchanged binary booted against the fake
on the first run past the doctor. A variable that names Slack's address
would be a seam every test goes through and the shipped slk never does.

Measured (2026-12-22, this Mac, OrbStack): a world is up and past the
doctor in 1.4 to 1.7 s; a terminal test takes 2.6 to 3.1 s from nothing;
the thirty-nine tests of the harness itself take 24 s on four lanes,
nearly all of it the test that breaks each barrier in turn. A mutant's
build takes 1 to 3 s, and the twelve mutants of `slack-wire` with their
ten tests 1 min 48 s, 58 s of it the tests as slk is. Under other load, 48 terminal
tests took 46 s at 4 worlds at once, 36 s at 12 and 34 s at 16; at 24 the
doctor's scan timed out in 4 of 48 worlds, and at 32 docker ran out of
network addresses.

Rejected:

- **The fake Slack in the test's process on the Mac**, behind a relay
  container on two networks. It worked (the first shape built), but the
  relay needed a route out to reach the Mac, and a world took 1.3 to
  4.8 s.
- **A relay on a bridge without masquerade**
  (`com.docker.network.bridge.enable_ip_masquerade=false`). From it
  `1.1.1.1:443` and `8.8.8.8:53` are closed, and so is the Mac.
- **A network with a gateway address** (docker's default). A port that
  any other container on the machine publishes on all addresses answered
  at the gateway address, from both containers of a run.
- **A container that publishes a port, to measure that hole in every
  world.** It sat on a network with a route out and its port was open on
  every address of the Mac for a second or two. The doctor now asks every
  address of the run's network on a closed port and takes a refusal from
  any but the two containers as a gateway; one that drops would not show.
- **A port published by docker for the page.** It needs a container on a
  network with a route out.
- **The shared backends and the launcher.** Their volumes are signed in to
  real Slack. `behavior/harness/static-check.mjs` fails the run if a file
  of the harness names one.
- **One file of fake answers and one of fake data for every test.** Two
  writers adding a method, or a channel a test needs, met in the same
  file. An answer one test needs is now said in that test (`answer`,
  `adjust`), and the fake asks the test's process for it over its pipe.
- **A mutant applied to the checkout.** A run interrupted between the
  change and its undo would leave slk broken where the reader builds it.
- **A mutant applied to a copy in the run's folder, mounted into the
  build.** A file rewritten on the Mac is read in a container at its old
  size or with its old bytes for a while (7 of 15 rewrites, OrbStack):
  three of twelve mutants built half a file, and a build could as well
  have held the mutant before it. The copy lives in the build container's
  own files.
- **The claude host's folder mounted into the slk container.** The
  doctor's mounts line (the binary and the run's volume, nothing else)
  would no longer hold as written; three files copied in keep it.
- **Removing at a run's start whatever docker holds under the harness's
  name or label.** Other runs are up at the same moment, from other
  checkouts too. Only a folder's own record says its runner is gone.
- **The runner's pid alone as that record.** A pid is given to a later
  process, and the folder of a run killed long ago would then stand for
  as long as that process does; the start time tells the two apart.
- **More worlds at once than 12.** Past it the machine makes and removes
  worlds no faster (about 1.3 tests a second), and at 24 the doctor's own
  probes start to time out.

## The editor starts once the stopped renderer is gone

`Edit` (`internal/editor`) starts $EDITOR through `execProcess`
(`editor_fork.go`), which is `tea.ExecProcess` with one wait added: the
process starts only when no goroutine is left in the function bubbletea's
renderer runs in. `TestEdit_ScreenIsDrawnAgainAfterAnEditorThatEndsAtOnce`
holds it with a real program and a real process, 400 editors in a row.

The wait gives up after 100 ms (`rendererStopWait`) and the editor starts
all the same, because the wait must never keep an editor from opening.
slk has one program per process, so the goroutine left in that function
is the one just stopped and the wait ends on its own: 0.43 ms at the
median, 18.5 ms at most in a process of 3000 goroutines. But the
goroutine is found by its function, and with a second program alive in
the process its renderer stays there: without the bound the editor had
not started 5 s after it was asked for, with the terminal released
(`TestEdit_EditorStartsWhileAnotherRendererRunsInTheProcess`). An editor
that starts at the deadline can lose the screen the old way.

Why: bubbletea v2.0.6 keeps one ticker for every run of its renderer. To
run a process it stops the renderer, and the stopped goroutine stops the
ticker after it has taken the stop signal, with nothing waiting for it.
The event loop goes from that signal through the process to the next
start without yielding, so the stopped goroutine did not run meanwhile:
after an editor that ended within a millisecond its `Stop` came after the
next start's `Reset`. No tick came again, only the tick writes a frame,
and slk drew nothing until the next editor. With a copy of the module
that counts them, 115 of 1000 editors that ended at once were followed by
a late `Stop`, and those 115 were the 115 with nothing drawn; the `Stop`
ran 0.5 to 1.8 ms after its signal. With the wait, 0 of 1000 of either.

bubbletea v2.1.2 gives each run of the renderer its own ticker. When
`go.mod` names that version or a later one, `editor_fork.go` goes and
`Edit` calls `tea.ExecProcess` again; the test stays.

Rejected:

- **A redraw asked for when the editor's message arrives.** Nothing but
  the tick writes a frame, so with the ticker stopped a redraw is never
  written.
- **Yielding once before the process** (`runtime.Gosched`). It lets the
  stopped goroutine run in every case measured, but the event loop can
  go on on another thread at once, and then nothing says the `Stop` came
  first.
- **Reaching the program's ticker** (an unexported field) to start it
  again after the editor. The late `Stop` can still come after that.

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
