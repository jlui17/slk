## The frame

The frame (`index.html`, `page.css`, `page.js`):

- **Slots, empty until a part fills them.** A channel list (`#list`), a
  column (`#col-main`: the header, the messages, the box), a second
  column (`#col-side`) and the key line at the bottom. An empty slot
  takes no space (`:empty`), so the list and the second column cost
  nothing until a part draws them.
- **Width rules.** Inside a column the type and the time column follow
  the column's own width (container queries at 660px and 420px). The
  three layout choices are one line each: `slk.layout.besideFrom`
  (1280: a thread sits beside its channel from there, and takes its
  place under it) and `slk.layout.listNarrowUnder` (1000: the list
  narrows under it) set the frame's `wide` and `narrow` classes; the box
  is fixed at the column's bottom (`.dock`, a flex row that never
  scrolls); Ctrl+B hides the list when there is one.
- **The key line** names the keys that work now, read from the
  registries: the active mode's hints (writing in a box: Send, New
  line, Stop writing; in the list: the list's keys), else Move first
  and then the actions that apply, in their `order`: the selected
  message's, Close thread, and `h` and `l` named for where each goes.
  An action whose place on the line is not its place on the bar says
  so with `line`: More's is right after Reply. The order is the same in
  every column. A hint with an action is a button too.
- **A hint's place is its rank.** A narrow line drops hints from its
  end until the rest fit, so the order puts first what has no other way
  in: a mode's Esc before the box's Mention and Emoji, which the box has
  buttons for, and More before the actions its menu lists (Mark unread,
  the files' keys, Copy link). At 760 px wide, with the list shown, the
  line holds four or five hints (`scenes.mjs` checks it with a
  message selected and in a box).
  What a line gives up for room, in order: under 900 px the name in
  front of the hints, whole ("The name", below, `haskeys.css`); then the
  hints from the end, whole. The line's first hint never goes (`keyline()`
  in `page.js`): it is the cursor's own action where it has one ("↵ Send
  report" on a form's button, "↵ Emoji" on a box's). The never-drop rule
  for Esc is for a line whose Esc closes something that is open over the
  page: an open layer (`slk.top()`; every layer's line ends with Esc,
  `layers-keys.mjs`) and the line of a message box's buttons, by a flag
  on that mode (`keepsEsc`); there the hints before the Esc give way
  first. A mode's line (the Claude Code panel, the typing line) drops
  from the end, its Esc too, which is why a mode puts first what must
  stay ("A hint on the key line is whole or gone", below:
  `session-options.mjs` holds the panel's narrow line to the first hints
  of its full line). Why: Esc last reads the same in every layer, and
  dropped from the end it was the first hint a narrow line lost (the
  marks list at 760 px ended at "↵ Jump" and named no way out;
  `marks.mjs` holds it to "Esc Close", `composer.mjs` a box's button
  line to its first hint and Esc).
  Where Enter and the closing Esc do the same thing, the line says it
  once, in Esc's place: "Tab Join, ↵ Esc Cancel" on the Join question,
  which opens on Cancel, "Tab Next field, ↵ Esc Cancel" on a form's
  Cancel, "y Delete, ↵ Esc Keep" on the delete question's Keep (one
  place, `saidOnce` in `page.js`, for every line; `apps.mjs`,
  `edit.mjs`, `layers-keys.mjs`). Before, the line named the one action
  twice ("↵ Cancel, Tab Join, Esc Cancel"). The hint's maker says its ↵
  is the dismissal (`dismisses`; `ask.js`, `forms.js`): the line never
  goes by the words, since an app may give its confirming button and its
  dismissal the same text, and "↵ Esc Ship" on the button that ships
  would be false (`button.mjs`, `apps.mjs`).
- **Layers take the keys.** A question under a message (a Block Kit
  button's confirmation too), a menu, a
  picker, Jump, All keys and the image viewer each register with
  `slk.layer({name, rank, open(), mode})`. While one is open, the keys
  go to the open layer of the highest rank (`slk.top()`: viewer, then
  All keys, then Jump and the forward picker, then the menus and the
  emoji picker, then the questions) and to nothing under it: each
  layer's keydown listener starts with `slk.top() !== layer`, and the
  page's own keys, the list's, a view's and search's do nothing while
  any layer is open. A menu closes on a key it does not use and the
  key does nothing else; a picker or panel whose field lost the cursor
  takes it back on any key, and Esc closes it (`slk.keepField`). The
  top layer's `mode` is the key line. A key with Cmd (Meta) is the
  browser's in every layer, so Cmd+C copies. While a field has the
  cursor no page key acts. A menu or the emoji picker follows its message or
  button when the window's size changes, and closes when the new width
  hides it (a column the frame drops under 1280 px); before, the More
  menu stayed open, unseen, and Enter copied from a message nobody could
  see. `tools/pagetest/layers-keys.mjs` opens every layer and
  presses every page key over it, with `layers-keys-views.mjs` and
  `layers-keys-pinned.mjs` for the layers of a view and of the pinned
  sidebar, and `layers-keys-fields.mjs` does the same in every field
  (the `layers-*.mjs` checks share `layers/setup.mjs`: the stub, every
  layer and how it opens, every field; the keys checks are four
  because most keys close the layer under them and each reopen costs
  a third of a second or more, `layers/keys.mjs`).
  Before this, a click on an image opened the viewer over a delete
  question and Enter on the viewer's Close deleted the message, and
  the workspace menu switched workspace on a digit typed in the box.
- **One key, one meaning where the keyboard is, and it is the
  terminal's.** A key may mean different things in different places,
  as slk's do, but never two things in one, and the key line names the
  one it has there. `/` filters the list in the list, searches the
  conversation in the conversation's column ("/ Search here"), does
  nothing in the thread's column (slk's `/` searches only its messages
  pane), filters the pins view in it, and lists slash commands at the
  start of an empty box. Ctrl+R previews the draft in a box and reloads
  elsewhere, as Insert and Normal mode split it in slk. `m` marks,
  except over an app's messages or Home, where it switches the app's
  tabs, as in slk. Where a page key met a terminal key of another
  meaning, the terminal's wins.
