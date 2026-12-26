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
