## Where the fork diverges in place: the other packages

- `internal/core/types.go`, `ports.go`, `adapters.go` — `Attachment`'s
  `OriginalW/H`, `MessageService.Preview`, and
  the `Preview` member of `MessageServiceFuncs`; the adapter method and
  `TableBlock` live in `adapters_fork.go` and `blocks/blocks_fork.go`.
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
- `internal/avatar/avatar.go` — `preloadInner` fetches at the fork's
  `decodeTarget` (`avatar_fork.go`), which bounds the kitty decode where
  upstream decodes the source at full size.
- `internal/cache/messages.go` — `UpsertMessage`'s statement is the
  const `upsertMessageSQL`, which the fork's batched `UpsertMessages`
  (`messages_fork.go`) runs too, so a rule upstream adds to it reaches
  the batch: upstream's keeping of a huddle's stored room on a rewrite
  without one was missing from the batch, which is how history, replies
  and the boot write messages.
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
- `internal/bubbles/entrylist/plain.go` — `buildPlainLine` maps runs of
  ASCII through `plainASCIIRun` (`plain_fork.go`) and asks uniseg only
  from the byte before a non-ASCII one.
- `internal/cache/db.go` — one-line hooks into fork helpers
  (`migrateFork`, `removeThreadSweepLocks`).
- `internal/cache/custom_emoji.go`, `edge_sync.go` — `DeleteCustomEmoji`
  with no names and `ApplyMembership` with an answer that changes no row
  (`writesNone`, `edge_sync_fork.go`) return before they begin a
  transaction (Many slks, one cache).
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
