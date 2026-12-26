## slk's marks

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
- **slk moving under the wait or the marks list says nothing**, as
  under any layer. m on a list row names the conversation it marks
  ("Prompt for a mark letter for #kiosk-app"), and a mark's letter
  jumps from the wait as from the list: the jump's own landing puts
  his keys at the mark (`mark-prompts.mjs`).
- **The marks list** (`marks-list`, a panel in Jump's look; also
  "Marks…" in the ⋯ menu, slk's `:marks`): each mark's letter, where,
  who and how the message began, from slk's snapshot (`marksRows`'s
  words). A letter or Enter jumps, `'` goes back, Backspace or a row's ×
  deletes (`delete-mark`), as slk's list does, without asking. The delete names the
  place the row showed and slk refuses it when the letter now names
  another (the terminal set it again since). j and k are letters there,
  as in slk: ↑ ↓ move. Its key line names Esc last, as every layer's
  does (`layers-keys.mjs` holds each layer to it); before, Esc sat
  third of six. The line reads "a–z A–Z Jump to that mark, ↑ ↓ Move, ↵
  Jump, ⌫ Delete, ' Back, Esc Close": a line too narrow for all six
  keeps Esc and drops the hints before it (above, "A hint's place is its
  rank"), so Back and Delete go before Enter's jump, the list's main
  act (`marks.mjs`, at 760 px).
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
