## One mark for the part that has the keys

The page has several parts side by side, and one of them takes the
keys: `j` and `k` move there and nowhere else. Before, each part said so
its own way (a bar on a row, and only the Claude Code panel a line on
the part itself), and a part the keys had left kept marks that looked
the same, so two or three cursors showed at once. Now one mark says it,
the same in every part and both looks.

**The class.** `haskeys.js` puts the class `has-keys` on exactly one
element: the open top layer's own element (a menu, a picker, a panel, a
question), else the ground part the keys are in. The ground parts are
the places of `columns.js` (`slk.columns.at()`): the sidebar of threads
(`#pinned`), Slack's channel list (`#list`), the conversation's column
(`#col-chan > .colbody`: a conversation, a view or the Inbox), the
thread (`#col-main > .colbody`), the picker's preview (`#col-side`) and
the Claude Code panel (`#session`). A box with the cursor is in its
part. While the mouse holds a row of the sidebar the sidebar is the
part: the drag takes every key (Esc cancels it, no other acts), wherever
the keyboard was and goes back to at the release. A layer that draws
nothing (the wait for a mark letter) leaves the class on the part. The class follows every draw of the key line and
every batch of parts. No other script writes it and `haskeys.css` alone
draws by it (`tools/pagetest/static.mjs`); the frame's older classes
(`pinned-keys`, `list-keys`, `view-keys`, `inbox-keys`, `session-keys`)
still say which rows take keys, and draw no part's mark.

**What it draws** (`haskeys.css`):

- **The part.** A 2 px line in the mark's colour on the bottom edge of
  the part's header, so 52 px under the part's top in every part of the
  t3 look but one: the picker's preview has a second row in its header,
  which ends in the header's divider, and its line is on that divider,
  the part's whole width. The channel list scrolls its header away with
  its rows, so its line is the list's own, held at that height; a list
  with no header (the slk look's) has it on its top edge. Under 1280 px
  the Claude Code panel sits under the thread, and its line stays under
  its own header. In a view, the first row's buttons stand 4 px under
  the header, clear of the line.
- **The name.** The key line starts with the name of what has the keys,
  in bold: "Sidebar", "Channels", the conversation's or view's title as
  its header gives it ("#kiosk-app", "Threads", "Inbox"), "Thread",
  "Preview", "Claude Code"; a layer by its own label without the article
  ("Jump", "Emoji picker", "Question"), every menu as "Menu". It is the
  one word that sits in the same place whatever has the keys, and it
  backs the colour with a label. The hints fit beside it: the line still
  drops them from its end, as "A hint's place is its rank" says, which
  has the whole order of what gives way. Under 900 px the name is out of the line,
  whole, and the hints are those the line showed before it had a name
  (at 760 px it holds five and the name took one); from 900 px up the
  name stays. Rejected: the name out wherever it costs a hint, since
  with a message selected the list is longer than the line at every
  width and the name would come and go with the selection. The command
  line is the key line's own start and has no name before it. The line names Esc once: the hint "Esc
  Sidebar" at its right (`threadstate.js`) stands down while what has
  the keys names an Esc of its own (a message box, the Claude Code
  panel), which is the one a press runs.
- **The row.** The row the keys are on has the selection's fill
  (`--keys-fill`, the theme's `--sel`) and a 3 px bar in the mark's
  colour, in a list, a conversation, a view and a layer alike: a menu's
  row and a result of Jump have the same fill and bar as a message. A
  row selected where the keys are not (a message, a view's row) keeps
  half of that fill (`--keys-quiet`), with no bar and no buttons but
  under the pointer. The open conversation's row, the open thread's
  card and the open view's row ("Slack", the picker's "New thread")
  keep a fill, as Slack's do: the same half, and no outline, unless the
  keys are on them. So the row with the keys is the strongest in every
  list, in both looks and in light as in dark, where an open row used
  to be a white outlined card. Half is by measure: at 70% the dark
  sidebar showed five filled blocks that only the bar told apart.
- **The amber cards.** A sidebar card that needs the reader keeps its
  amber ground with the keys on it. The open thread's card is drawn as
  any open row whatever its state: half of the fill, no outline, and a
  card that needs the reader keeps its amber word. With the keys on it,
  it takes its amber ground back, with a 1 px amber outline. Amber is
  for a row that needs him, and "open" looks the same on every card
  (the owner's pick in the audit): before, an open card that needed him
  and a halted card were both amber with an amber outline, and the chip
  alone told them apart. A halted card has a 1 px amber outline, the
  same on all four sides, and the bar stands inside an outline. No card
  has a thick left edge of its own: a halted card had one, 3 px of
  amber, which read as the cursor's bar.
- **A layer.** A 1 px edge in the mark's colour all round, the same for
  every layer, and the part under it has no line: one mark on the page.
  The message a layer was opened for (`keys-target`) keeps its buttons,
  which the layer hangs from. The command line's edge is its field's,
  and so are All keys' and the model's picker's while the cursor is in
  its search field: the layer takes `j` as a move and the field as a
  letter, so the edge says which of the two has the keys.
- **A box.** With the cursor in it, its edge is the mark's colour, in
  every part alike, and its part has the line. The box a message is
  edited in has it too, on its textarea, which is its frame (it had the
  resting edge; the box contract's `edge` row holds all four).

Nothing takes room or moves: every rule is a colour, a shadow, an
outline or a mark out of the flow, and nothing animates.

**The colour.** The mark is the theme's blue (`--blue`, a theme file's
`accent`), the colour the Claude Code panel's line and the t3 look's
focus rings already had. A mark that is not text needs 3:1 against its
ground. `haskeys.js` measures the blue against the ground of every
header on the page whenever the theme, the look or the headers change,
and where it falls short the mark takes the theme's brightest text
(`--ink-bold`, a file's `text`) instead (`data-keys-mark="ink"` on the
root). So a theme author needs to know one thing: `accent` is the
colour of the mark, and an `accent` under 3:1 against `canvas`,
`sidebar` or `surface` is replaced by `text` for the mark alone. The
blue of "Working" and of links is a word or a dot beside a word, the
amber "New" rule is 1 px inside the messages, and the amber outline of a
row that needs the reader goes round a row: none is a line across a
part's header.

**Checked** by `tools/pagetest/haskeys.mjs`: for each part and for every
layer, one element has the class and it is the right one, one line is on
the page (none under a layer, which has the edge), the key line names
it and names Esc once at most, one row has the bar (a layer's own row
with it and with the selection's fill), every open row that is not the
cursor's has half the fill and no outline, the open thread's card that
needs the reader among them, which keeps its amber word; an amber card
keeps its ground under the keys and the bar stands inside a halted
card's outline; every part,
header and row is where it was and as big when the keys move; and the
line stands at 3:1 in the built-in themes, the fixture's theme files,
and themes whose blue is nearly their ground.

**Rejected**, both built and shot beside this one for every part in both
themes:

- **Dimming the other parts** (their text stepped down to the muted
  colour, selected rows as outlines). It put five texts under 4.5:1 in
  the light theme where there were none, and dimmed the thread while
  the reader writes to Claude Code beside it, which is the common case.
- **A blue title and a small bar in the header.** A blue title reads as
  a link, the headers differ (a logo, a `#`, an icon) so the mark did
  not look the same from part to part, and a menu has no header to put
  it on.

A view opens with no row selected and its first `j` puts the cursor on
its first row, as a conversation and a thread do: the line and the name
say where the keys are until then.
