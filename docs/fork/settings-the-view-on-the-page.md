## Settings: the view on the page

`,` on the page, or the Settings row at the foot of the t3 look's pinned
sidebar, opens one panel over the page (`settings.js`, `settings.css`,
`look-t3-settings.css`; the row says it is open with `aria-expanded`,
from the act that opens or closes the panel, and has no fill of its own
behind it): every setting of the list above as one sheet,
under its section's name (Appearance, General, Messages), with no list of
sections beside it. It replaced Ctrl+Y, which stepped through the
themes one at a time.

The list of actions (Ctrl+K) has two rows for it under Everywhere:
"Open Settings", with the comma, and "Choose a theme…", which opens the
same panel, where the keyboard starts on the chosen theme's tile. The
list finds a row by the words of its label and its part, so the second
row is what typing "theme" finds. It ends in "…" because the tiles are
a list to choose from, and it is a row of its own for the day Settings
has a section that opens somewhere else (`TILES` in `palette.mjs` holds
it to the panel it opens).

**The sheet.**

- The panel has a fixed greatest height and scrolls inside; its head,
  with Close, stays. It is the same at every width: the theme picker's
  Built-in group stands over Custom, three tiles across.
- The first row is the Mode (System, Light, Dark), a segmented control
  as every row of choices has. Under it is the theme picker ("Theme
  files for the thread page"). A tile is a small picture of the page in
  the theme's colours (the sidebar with its open row and its waiting
  row, a name, a line of text, a link, the box and its Send in the
  theme's accent), and the theme's name with "Chosen" at the right of
  that line. A theme with one appearance has a second line: "Always
  dark" or "Always light" (a built-in and a file in the same words),
  then a red or a green among its state colours, then, where slk only
  reads the file, "from" and its folder's path. The line wraps, so the
  path shows whole, and the tiles of one row are as tall as its
  tallest; a long name is cut on its line and whole in its title.
- A picture shows the appearance the Mode gives its theme: one, under
  Light or Dark and for a theme with one appearance; both under System,
  light over dark. The picture keeps a clear band across its middle
  (the sidebar's waiting row and the thread's link line sit at its
  bottom), so the line between the halves cuts no word and no bar.
  Side by side, as it was first, the line ran through "9:41".
- Add theme is a button on the Custom label's line (`a`), with one line
  under the label that says what Add takes and names each folder slk
  reads by its path. An empty group reads "No custom themes yet.".
  Remove is a control on the custom tile the cursor is on (the pointer
  brings the cursor with it), at the right of the tile's second line:
  off the picture, where it covered the sample text, and off the name's
  line, which holds "Chosen". It asks first, under the tiles ("Remove
  <name>? This deletes its file:" and the file's whole path, which
  breaks after a "/" and nowhere else), says when the theme is the
  chosen one, and while the question is open the tile's own Remove is
  gone, so the question's answers are the only ones. A broken file's
  Remove asks the same way, under the broken files ("Remove
  too-big.json? This deletes the file:"). That a file was removed is a
  confirmation ("Removed Harbor Night."), said as every confirmation is
  (`toasts.js`): a toast in the window's corner beside the panel, or in
  the key line where the panel reaches that corner and in the slk look.
- Every button that has a key shows it: "Add theme a", "Close Esc",
  "Remove D", "Reset r". Reset and Remove show theirs on the cursor's
  row only, where the key acts.
- Every other row is a segmented control of the setting's values. Enter
  or Space gives the row its next value, a click its own; a theme
  applies on Enter or a click. Each takes effect at once: there is no
  Save.
- **A value that is not the default says why**: a restart still due
  ("Restart slk to show <value>.", only while the saved value differs
  from the one slk started with); `config.toml` ("Set in config.toml. A
  choice here replaces it.", with the value in a reader's words where
  Settings has no choice for it, and no choice filled). The reader's own
  change shows "Changed" and Reset on the label's line; so does a saved
  value that is gone, which Reset takes away.
- **What went wrong is one kind of line, in the panel, where it
  happened**: "!" in an amber circle, then the words in the page's ink,
  whole at every width, and scrolled into view when it comes. Under a
  row: a saved value that is gone ("<X> is not available. Showing
  <Y>."; while it is, no tile says Chosen, since the page shows Default
  and he did not choose it), and a write slk refused or could not make,
  which also puts the old value back. Under the Custom hint: a file Add
  or Remove was refused for. At the top: a cache that did not answer.
  What is said of a write or a file goes at his next key; the rest
  stays while it is true. Before, a refused write was a toast in the
  key line, which 760 px cut to "slk could not…", and a refused Add was
  a line under the whole picker, out of view.
- The key line names only what works where the cursor is. It reads as
  every part's line does: the part's name (from 900 px up, the page's
  rule for every part), then `h j k l` or `j k` to move, then what the
  cursor's stop does: Enter with what it would do (Choose, Show; on a
  row "Change" where the control shows both of its two values, and
  "Change to Light" where it has more: never the value bare, which reads
  as what the setting is), `r Reset` on a row with something to reset,
  `D Remove`, then `a Add theme` in the theme row, then `Esc Close`,
  last as in every layer's line. Short of room the line drops Move
  first (a hint may say `dropFirst`, `slk.keyline`) and then the hint
  before Esc, Add theme: the panel shows both anyway, and the cursor's
  own key and Esc stay.
- The cursor on the first or the last stop takes the sheet to its true
  end: the section's heading over the first row, and under the last the
  sheet's own bottom padding, which is its side padding. Scrolled only
  until the row showed, the last row sat flush on the sheet's edge.
- The cursor follows the page's one mark ("One mark for the part that
  has the keys"). The panel has the keys while it is open, so it has
  the layer's edge and the key line starts with "Settings". A row, a
  broken file's line and the fold have the selection's fill and
  the bar in the mark's colour, as every layer's row (`haskeys.css`);
  while the Remove question has the keys, the line it asks about keeps
  half the fill. A tile is no row: it has the fill and a ring in the
  muted ink, the chosen tile included. The bar and the ring read at 3:1
  or more on what they stand on in light and in dark; the fill alone
  does not in dark.
- The panel's small buttons (Reset, Add theme, Remove) take their
  outline from the muted ink, not from the theme's line colour: T3
  Chat's dark line colour sits too near its panel's fill, and Reset
  read there as plain text.
- Past about twelve rows the sheet gets a list of its sections as a jump
  list on the same sheet (not built: there are five rows).

**The wire.** `GET <token>/settings` answers every setting as it is now
(`PageSettings`: key, section, label, help, choices, value, source, the
saved value that is gone, the started value, the value in words, and
`failed` when the cache did not answer); `GET <token>/themes` the
themes, the two folders and the size a file may have. Both are computed as the request arrives and are no part of
the page's stream: nothing in slk changes them on its own, and another
slk's write shows when the page asks again, which it does after each of
its own writes, when its window gets the focus and when Settings opens.
An answer with `failed` lists what a reset gives, so the page says
slk's sentence at the top of Settings and leaves its root as it is, for
every setting the root holds, in its list too: a read slk could not
make changes nothing the page does (`settings.js`, `refresh`), but
that Enter starts a line then ("what Enter does in a message box",
above: when slk cannot say what Enter does, Enter does not send).
The writes are four of the page's requests, each checked in Go:
`set-setting {key, value}` and `reset-setting {key}` against the list,
`add-theme {file, text}` and `remove-theme {file}` against the theme
files' rules. They are about no place of slk's (no conversation, no
message), so they are never stale. slk writes the Mode, the theme and
the look on the root element as it serves the page (`withSettings`).
Each write's done outcome carries what it made (`Outcome.Made`,
`data-made` in the outcomes part): `add-theme` the theme, the three
others the setting's row as `GET settings` gives it now.

**A write slk never answers.** slk takes a write (202) and says how it
went in a later commit, from memory. A slk that starts again in between
never says, and the page waited for ever: the row read no more, Add
stayed busy. The page now settles what it sent to another slk process
when it learns of one (`slk.process`, the process of the commit being
applied, else of the last one applied; `settings.js`, `sent` and
`settleLost`):
the row says "slk restarted before it answered. This is what it kept."
and the page reads again, since the write may have been made. Settings
does this as it draws its marks in the commit that tells of the other
slk, and stops tracking the write: the page's rule for every request
(`page.js`, `settleLost`), which runs after the marks, would settle it
as failed with words that cannot say what slk kept.

**What it follows of the page's rules for keys and presses.** A key is
held when the place the keys go to changed with no act of the reader's
(`page.js`, `keyboardAt`): the place is the top layer, the row under
its cursor and every control in it that shows a key cap. Settings draws
things after slk answers, so:

- It opens only once slk has sent the settings (else "slk has not sent
  the settings yet. Press , again."): rows that arrived after it opened
  would hold his next key.
- A stop of the cursor is named by the theme, the file or the setting
  (`role="group"` with an `aria-label`), never by its words, which
  change with the value; a tile does not say it is current.
- Reset and Remove carry their key cap (`r`, `D`) on the cursor's row
  only: two controls with one letter are two places for one key. They
  come and go as slk answers, so a cap must come with his own act. The
  answer to his write carries the row as it is now (`Outcome.Made`), so
  "Changed" and "Reset r" come in the commit that settles his request,
  which the page counts as his. One that comes with another slk's
  change is a letter arriving later: the layer says
  `lettersArriveLater`, which holds because Settings swallows every
  key it does not claim (`layers-keys` walks it), so the new `r` takes
  a key that did nothing. One that goes with another slk's change
  says nothing: his next key does what that key does in the place as
  it is then.
- What a request of his changes is drawn in the commit that settles the
  request (`slk.track`), which the page counts as his: a removed
  theme's tile goes and the cursor takes the stop in its place; an
  added theme's tile comes and the cursor lands on it, not chosen. For
  that, `add-theme`'s done outcome carries the theme (`Outcome.Made`,
  `data-made` in the outcomes part: the theme as `GET themes` gives it,
  without its `css`); a read after the outcome would draw it a moment
  later, outside his act.
- A row whose value came with no act of his (slk's answer to a reset,
  another slk's write) takes no Enter for 400 ms, the time a press
  waits on a control that moved: Enter gives the value after the one
  shown, and he has not seen the one shown ("<Label> just changed.
  Look, then press Enter again."). A click names its own value and
  waits by the page's press rule.
- "Changed" and Reset show once slk has answered a choice, not at the
  key: whether a value is a change (it is none when it is what Reset
  gives) is slk's to say, and the page is sent no fallback to compare
  with. They show in the commit of that answer, from the row it
  carries.
- What slk says to a read that began before the last of his writes was
  answered is dropped, and each write reads again once slk answered
  it. `GET settings` is asked at the window's focus, as Settings opens
  and after each write, so an answer can be older than his last
  change; shown, it put the older look back for a moment after Ctrl+E
  pressed twice, with no act of his behind it.
- A look that changes has the page's marks drawn again at once
  (`slk.redrawMarks`), inside his act when the change is his. The slk
  look draws no Claude Code panel, and a panel that goes with his keys
  in it holds them unless his own act took it (`session.js`, `draw`).
  A write is answered by a commit, where the cookie's Ctrl+E caused
  none, so without this the answer to Ctrl+E held his keys as slk's
  doing (`session.mjs`, "y after a look switch").
- The page's first read of the settings waits until every file of the
  page has run. The files run in the order of their names, `themes.js`
  after `settings.js`, and what a read shows asks the themes: slk's
  answer could be there before `themes.js` was, and threw
  (`settings.mjs`, "a page whose themes.js arrives after its other
  files").
- A redraw that follows slk's answer leaves the sheet where he
  scrolled it. Only his key, his click, Add and Remove bring the cursor
  into view: the sheet once went back to the cursor as the read made on
  opening was answered, and a click then met another tile.

**Not settings.** What may never be one is listed above. The session's
options of the Claude Code panel are not on the sheet yet; of them only
a default model and a default effort may ever be.

Rejected: T3 Code's layout carried over, a list of sections beside the
rows (four rows fill no second column, and at 760 px it left the tiles
two across); the themes in a menu of names (the reader chooses a look,
and a name shows none); a Save button (one more press, and a state
between chosen and kept to explain); a pushed part for the settings
(the page's stream then carries what only a reader's own act changes);
the page drawing "Changed" from a fallback sent with each setting (two
places that decide what a change is).

Checked by `tools/pagetest/settings.mjs` (the ways in, the keys and the
key line, the Mode over the system and over a palette, a theme chosen
by Enter and by a click, a reload, Reset, each reason a value is not
the default, a missing theme with no tile chosen, a cache that did not
answer, another slk's change, a refused write said under its row and
scrolled into view, Add and Remove, a refused Add under the Custom
hint, a file over the size, broken files and their fold, a wheel and
then a click, a read answered with no act of his, a write slk never
answers, an answer older than his change, the old cookies left to
slk), `settings-states.mjs` (each state in light and dark at 1440 and
760 px: the panel in the window, three tiles across, the cursor's
ring or bar at 3:1, every text at 4.5:1, what the state says whole and
in view, the key line holding the cursor's own key and Esc and naming
Enter by no bare value, and the sheet at its true end under the last
row), the
layer walks (`layers-keys`,
`layers-held`, `hold-walk-layers`, `haskeys`: rows `settings` and
`settings-remove`), `internal/gui/settings_test.go` and
`internal/ui/threadpage_settings_fork_test.go`.
