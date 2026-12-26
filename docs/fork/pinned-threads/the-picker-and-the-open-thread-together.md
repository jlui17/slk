### The picker and the open thread together

P1.5 and P1.6 were built on one base and joined in one branch. The
header's "Pin f" sends `pin-thread-in-place`, which
now pins the open thread, and the part then offers Unpin; Enter in the
picker lands in P1.6's thread view, with the header and sentence of the
thread just pinned and the keyboard in its column
(`tools/pagetest/pinflow.mjs`; in Go,
`TestPinFlow_TheHeadersPinPinsTheOpenThread` and
`TestPinFlow_EnterOpensTheThreadsStateAndUndoUnpinsIt`).

One owner for where the keyboard may be, per view:

- **The thread view**: P1.6's `keyboardShows` (out of the hidden
  channel list and channel, to the thread's column), and `columns.js`'s
  rule under besideFrom (a thread takes the channel's place).
- **The Slack and pick views**: P1.5's rooms (`picker.js`, `data-room`),
  which show the keyboard's column at every width. `columns.js` no
  longer sends the keyboard to the thread there under besideFrom
  (`keyboardColumn`), and `keyboardShows` acts there only while no
  thread is open, the case it was written for. Joined, the two old
  rules took the keyboard from where the reader put it: at 1100 and 760
  in plain Slack with a thread open, `n` then Esc left it in the thread
  instead of the conversation (P1.5's branch alone does the same), and
  at 760 `l` from the conversation did nothing, as `keyboardShows`
  judged the thread's column hidden before the room had followed the
  keyboard (the join's fault). `pinflow.mjs` walks every view at 1440,
  1100 and 760 with the keyboard in each column the view draws and
  presses h, l, Esc, q, n and Enter: the keyboard is in a drawn column
  before and after each key, and never goes back to a column it left.
  Narrowing the window moves no keyboard there either: in plain Slack at
  760 with a thread open and the keyboard in the conversation, the
  conversation stays (on P1.5's branch the keyboard went to the thread,
  through the same rule under besideFrom), with a menu, a question or
  text in a box on it as they were, and widening shows both columns
  with the keyboard where it was. The thread is `l` away, and while it
  is hidden that way leads the key line ("h l Columns" after Move),
  where the selected message's keys would cut it at 760. A thread the
  reader opens under 900 px (Enter, a click) still takes the one column
  with the keyboard, and `q` brings the conversation back where it was
  scrolled.
- **Esc to the sidebar** is one key, `threadstate.js`'s `slk.key`: from
  the open thread in the thread view (P1.6) and from plain Slack's
  conversation (P1.5, `slk.picker.escToSidebar`). The page's key handler
  takes every Esc that no action and no layer took, even when the key
  does nothing, so P1.5's own listener after it never heard one.

Under 900 px the picker's bar sentence breaks in balanced lines
(`text-wrap: balance`), so no sentence leaves its last word ("it.")
alone at the start of the next line.
