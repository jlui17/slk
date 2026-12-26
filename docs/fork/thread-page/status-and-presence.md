## Your status and presence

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
