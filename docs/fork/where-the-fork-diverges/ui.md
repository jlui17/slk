## Where the fork diverges in place: internal/ui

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
- `internal/ui/reducer_threads.go` — a fetched thread is marked through
  `markFetchedThreadRead`.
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
