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
- **The check** (`tools/pagetest/box-contract.mjs`, and
  `box-contract-looks.mjs` for the rows about height and looks, which
  run in the full pass and not in a landing's gate). Each rule is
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
