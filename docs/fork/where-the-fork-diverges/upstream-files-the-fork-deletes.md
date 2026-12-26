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
