## The selection

The selection (`select.js`):

- **The selected message is the page's own**, one in each column.
  `j`/`k` (or the arrows), `g g`, `G` and a click move it; slk's cursor
  in its thread panel stays where it is, and the page never moves slk's
  mode or focus. An action names its target (and its message, when it
  acts on one) instead, and slk checks it. Keys follow slk's: `g` then
  any other key cancels the chord and the key acts alone. With nothing
  selected, `j` or `k` starts at the newest, and `g g` goes to the
  first message, as the terminal's does (`channel.mjs`; before, the
  first `g g` in a conversation slk had moved to selected the newest).
- **It survives a swap of any part**, by message ts, and is let go when
  its message leaves its column. Marks (the selection, the bars, notes
  under a message) come off before a thread swap, so a message compares
  as slk drew it, and go back after every batch.
- **Looks**: the selected message has a fill, a bar at its left while
  the keyboard is on the messages (no field has the cursor), and the
  buttons of the actions that apply at its top right. One message has
  the buttons at a time: while a menu of a message is open (More, the
  emoji picker), that message; else the message under the mouse; else
  the selected one in the keyboard's column. Before, the selected and
  the hovered message both showed theirs. The bar's colour, and the
  quieter fill where the keys are not: "One mark for the part that has
  the keys". A message slk is still
  sending has none.
