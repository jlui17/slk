## Keys across the columns

Keys across the columns (`columns.js`, `list.js`):

- **The keyboard is in one place at a time**: the channel list, the
  channel or the thread, left to right as the frame shows them. `h` (or
  ←) and `l` (or →) move it as slk's `h` and `l` move between its panes:
  `l` goes right, and from the last place round to the first; `h` goes
  left and stops at the list, as slk's stops at the sidebar. With no
  list, both go round, as slk's do with its sidebar hidden. A column the
  frame does not show (the channel, while a thread takes its place under
  `besideFrom`) is not a stop. A click in a place moves the keyboard
  there, and the cursor going into a field takes it out.
- **The key line names them as one pair** (`hl Columns`; All keys
  says `h l Move between columns`) and leaves out a key with nowhere to
  go. Naming where each goes read `h List`, `l List` whenever both went
  to the list.
- **In a column**, `j`/`k` move that column's selection, Enter opens the
  selected message's thread, `i` writes in that column's box, and `q`
  closes the thread. A thread that opens takes the keyboard; one that
  closes gives it back to the channel, whose place and selection were
  kept. A thread opened by a link in a message (`open-link`) does not:
  slk keeps its focus for a link the page opened (`threadPage.linkNav`),
  so the keyboard stays in the conversation while both columns show. A
  link button on an app's Home (`apphome-press`) opens its thread with
  slk's focus on it, and the keyboard goes there too
  (`tools/pagetest/split-moves.mjs`).
- **In the list**, `j`/`k`, the arrows, `g g` and `G` move its row (which
  it keeps, as slk's sidebar keeps its cursor), Enter opens the row's
  conversation, Ctrl+B hides the list, and the key line names the list's
  keys; the selected message keeps its fill and loses its bar. The list
  takes its keys ahead of the page (a capture listener), so `j` never
  moves a message selection while the keyboard is in the list. Tab is
  left to the browser, where slk's Tab cycles panels.
