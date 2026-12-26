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
  "Claude Code `s`", "Claude `s`" under 900 px, which shows the panel
  and starts nothing ("A session starts on his first message", below;
  it read "Follow with Claude Code" while the panel's one start was a
  follow); with `[claude_code]`'s folder or command not set a button
  with no key that reads "Set [claude_code] in config.toml to follow
  threads" and does nothing (a dashed edge); once the thread has a
  session, a chip: the mark, "Claude Code" (dropped under 900 px), a
  rule, the session's word with its shape, and `s`. The chip shows or
  hides the session's panel in every state, a stopped session's too
  (P3: "panel", the page's own move, which sends slk nothing). An
  unpinned thread shows Pin only.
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
