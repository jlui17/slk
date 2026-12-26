## Reacting from the page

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
