### The picker and plain Slack (P1.5)

Owns `internal/gui/threadpreview.go` (the `thread-preview` part, the
two actions, the replies line's and the Inbox's pinned words),
`internal/gui/jumppinned.go` (Jump's "Pinned threads"),
`internal/ui/threadpage_picker_fork.go` (`threadPreviewPart`,
`pagePreviewThread`, `pagePinThread`, `refusePin`, the Slack row's
count), `picker.js`, `picker.css`, `tools/pagetest/picker.mjs` and the
fixtures in `tools/pagetest/fixture/picker/`, which
`TestPickerFixtures` (internal/gui) and `TestPickerJumpFixtures`
(internal/ui) write from slk's renderers (`-args -write-fixtures`) and
fail on when they drift.

New thread (`n`, or the sidebar's row) sets the frame's view to `pick`:
a blue-washed bar over the columns ("Pick the Slack thread to pin. ↵
pins it and opens it. Esc pins nothing."), Slack's list, the
conversation or a view in the middle, and in `#col-side` a preview of
the thread under the middle list's cursor. The sidebar gets a dashed
draft row, "New thread · Picking", titled from the preview. Enter pins
the thread and opens it (Open, if it is pinned); `f` pins it and stays
(Unpin, if it is pinned); Esc pins nothing and goes back to the view it
came from; Undo in the pin's notice unpins it and brings the picker
back on the same row. While the picker is open, a press of New thread
(a click or Enter on the sidebar's row, or `n` with the keyboard in the
sidebar) puts the keyboard back in the picker's list, and the
sidebar's key line offers neither "↵ Open" on that row nor "n New
thread": before, both were offered and neither did anything. With the
keyboard in the sidebar while picking, Enter opens the sidebar's row
and Esc goes back to the picker, as the key line says, so the bar reads
only "Pick the Slack thread to pin.", and its Cancel button and the
preview's main button show no key cap (both buttons stay, for a click):
a key the screen names twice with two effects reads as one. All of it
comes back with the keyboard in the picker. Under 900 px, where the
bar's words wrap, what the bar drops keeps its room unseen, so the bar
keeps its height: a bar that lost a line moved the conversation under
it off its newest message. The plain Slack view is the same columns without
the bar, where Enter opens a thread as Slack does and `f` pins the
message's thread. The keyboard in the thread column is P1.6's, `f`
there too, and so is every control in `#head`.

slk decides, the script draws. The preview is rendered in Go with the
thread renderer (`gui.ThreadPreview`, `renderThreadPreview`), with its
one main button ("Pin and open ↵" or "Open ↵"), the refusal's words for
a channel the user has not joined, and "Reading here does not mark it
read." The replies line of a pinned thread ("3 replies · Last reply
9:58 AM · Waits for you · Pinned") is `pinnedRepliesWords` over
`ThreadNote.Pinned` and `ThreadNote.Word`, the sidebar row's word. The
Inbox renders both counts, `count all` and `count out`, and every
pinned row with `data-pinned`: the t3 look shows the count without the
pinned threads and hides their rows, with the line "Threads you pinned
are in your sidebar, so they are not repeated here."; the slk look
shows the Inbox as before. The Slack row's grey count is
`PinnedSidebar.SlackCount`, the Inbox's count without pinned threads.

- **The preview reads only slk's cache, and marks nothing.**
  `preview-thread` (quiet: no outcome) is sent 150 ms after the cursor
  rests on a row, and slk answers it off the update loop with
  `CachedThread`. Only when the cache holds none of the replies of a
  root that has some does slk start one `ReadThread`, and never a second
  while one is in flight; a read for a row the cursor left draws
  nothing. Nothing writes a read mark: `last_read`, the unread dot and
  the mark endpoints stay as they were
  (`TestPickerPreview_ReadsAndMarksNothing`). Not verified (V1):
  whether Slack's own `conversations.replies`, which `ReadThread`
  calls, marks anything read on Slack's side.
- **A cursor move never opens slk's thread panel.** The preview is a
  part of its own (`#col-side`), never slk's panel or a look column,
  and the only thing a cursor move sends is the preview's ask
  (`picker.mjs`, `TestPickerPreview_ReadsAndMarksNothing`).
- **`pin-thread`** and **`pin-thread-in-place`**, JSON the `Target`
  alone, take `workspaceTargets`. Both refuse a channel the user has not
  joined (`Member`, decision 6) and a root slk neither shows (the
  focused pane, the thread panel, an Inbox row) nor holds from the
  preview's read (`refusePin`), then pin through `pinnedMove`, which
  refuses another workspace a second time. `pin-thread` (`pagePinThread`)
  then opens the thread through P1.4's `open-pinned-thread` path: it
  moves slk's place, so the page's keys wait for its answer.
  `pin-thread-in-place` (`pagePinThreadInPlace`) moves nothing and holds
  no key: `f` in the picker, in a thread's head and on a "Not pinned"
  row, the row's Pin, and a shell's `t3slack` pin. With no key waiting,
  the press shows on the page itself: a sidebar row that moves at once,
  drawn as waiting (`moveEarly`), or, where the thread has no row to
  move (the picker, plain Slack, a thread open with no row), the page's
  sign on what `f` was pressed on, which the sender names (`slk.post`'s
  `on`: the message, the view's row, the header's Pin). A click on a
  message's own Pin button signs that button, the control he clicked.
  While that sign shows, `f` or the click again sends nothing more
  (`slk.awaits`): slk would answer a second one "pinned already". A
  refusal, and no answer, is said under the message, and the next pin
  pressed on that message takes those words away as it is pressed.
  They were one action
  with an `open` field; as one action the pin that stays was a request
  that may move slk's place, so `i` after `f` waited for slk and a
  shell's pin could hold his keys. A tab loaded before the split still
  sends `pin-thread` with `"open": false` for `f`, and slk takes that as
  the pin that stays (`TestPinThread_AnOldPagesFPinsAndStays`). A limit
  that stands until he reloads that tab: its sidebar script reads the
  Pin of a "Not pinned" row by the old name, so a press on it runs
  Close thread, with Undo. The page never sends a time or an
  order.
- **The keyboard after slk answers.** Enter's pin, and Undo of it, move
  the keyboard only when slk has answered and the reader did nothing
  since (`slk.late('picker pin')`, `slk.late('picker undo')`, walked by
  `late.mjs`); the preview takes nothing at all (`picker preview`, which
  `late.mjs` checks is drawn with every reader and leaves the cursor,
  the text and the selection). A message slk adds keeps the cursor on
  its message, and nothing takes the cursor from a box.
- **The columns by width (spec 8)**, in the Slack and pick views: from
  1180 px all three; from 900 to 1179 px two, Slack's list and the
  middle while the keyboard is in the list or nothing is at the right,
  else the middle and the right; under 900 px the 200 px sidebar and
  one column, the keyboard's, with a back button to the column at its
  left ("‹ Slack", "‹ List"). `picker.js` sets `data-room` on the
  frame, and `columns.js` steps `h` and `l` through the preview. This
  replaces P1.4's rule under 900 px, where the sidebar gave its room to
  the channel list, so the sidebar shows at every width. A thread slk
  opens takes the one column, as it takes the channel's place in the slk
  look; a column that comes back has the scroll place it had, or its
  newest message (`keepPlaces`, `columns.js`), since a hidden column
  loses its scroll; and a change of column tells slk what is seen at
  once (`look.js`). A view in the middle column (Threads, Drafts,
  Activity, an app's Home) keeps its keys while a thread is open beside
  or over it (`views.js`, `here`): before, under 1280 px `j` there moved
  a message of the conversation the view covers, the key line named that
  conversation's keys, and narrowing the window to 760 px ended a
  question under a row of an app's Home (`layers-outside.mjs`, the
  `apphome-confirm` layer). Esc in the conversation moves the
  keyboard to the
  sidebar only when nothing on the page took it (Esc ends a search in
  the conversation first).
- **Slack's list** is the channel list, 13rem (208 px) as in the mock
  (under 900 px it fills the one column), headed "Slack", with the New
  message pencil at its right, and its filter field ("Channel or person /", which
  opens `listfilter.js`'s filter) above Inbox, Threads, the channels and
  the direct messages; the sidebar holds the workspace's name and Jump,
  so the list hides its own. With more than one workspace it keeps its
  workspace menu, the one way to switch.
- **Jump's two groups.** Outside the picker, beside the sidebar, Jump
  asks `jump?q=…&pinned=1`, and slk answers the pinned threads whose
  titles match by the channel list filter's rule (`listMatches`), in
  the sidebar's order, four with nothing typed and six for typed text,
  each with its row's word, above "Slack". Enter on one opens it as its
  row does (`slk.openPinned`, `open-pinned-thread`). In the picker Jump
  lists channels and people only. The store keeps the pinned part it
  rendered last (`keepJumpPins`), and a pinned row of another
  workspace is never listed.

Measured: `BenchmarkThreadPreviewFeed` builds and renders the preview
of a 1,000-reply thread in about 3.4 ms and skips an unchanged feed in
about 2.7 ns; `BenchmarkThreadPageCursorMove` is 817 ns with the page
open and 512 ns closed, against 824 and 539 at this package's base.

The frame carries the class `has-pinned` while the sidebar is drawn:
`pinned.js`'s `draw`, the one writer of `#pinned`, sets it in the same
step that fills or empties the slot, and `picker.css` styles Slack's
list by it, `resize.css` the sidebar's divider and its rail. It was `.frame:has(#pinned .pn)`, and while a message was
under the pointer every message that arrived restyled the whole frame,
about 4,430 elements on a stream of 1,000 messages (8 to 10 ms of the
page thread in `arrival-restyle.mjs`, 20 to 70 ms with Chrome's
invalidation tracking on); with the class an arrival restyles about 94
in under 1 ms. `tools/pagetest/arrival-restyle.mjs` holds it: an
arrival after a quiet moment and the next one each restyle fewer than
500 elements, counted from a `devtools.timeline` trace. `resize.css`
had `.frame:has(> #pinned > *)` for the divider and the rail. It cost
an arrival little once picker.css's rule was gone, but a :has() whose
subject is the frame puts the frame in every :has() invalidation, and
Chrome then restyles every element that any :has() rule of the page
styles below its subject (the buttons, `.nm`, `.ttl` and the rest):
on 1,000 messages j restyled about 1,390 of the page's 10,100
elements, a letter typed 514, a reaction arriving 1,642, a thread
opening 776, a pinned row's state 496, a line in the Claude Code panel
481. With the class, 120, 122, 160, 211, 122 and 159.
`tools/pagetest/gesture-restyle.mjs` holds those, and the pointer onto
the next message (58), each under 300 elements, the median of 3. A
:has() stays fine where its subject is small (a message, a menu row)
and the rule's last step names a class or a tag: an element that can
hold the whole page makes every change under it a restyle of the page,
and a last step that names nothing makes every change the :has() could
hold for a restyle of all below that step. `session.css` hid the field
of a box that takes nothing by `.sp-cardslot:has(> .sp-short) +
.sp-boxrow:has(.sp-field:disabled) > :not(.sp-boxfoot)`, true only in a
short window under a stopped session, and each letter typed in the
panel's box restyled about 250 elements for it; with a class `fit`
writes (`sp-nofield`, `session.js`) a letter restyles about 45. With
all 56 :has() rules of the page taken out, 13 other gestures restyled
at most 74 elements fewer, so the rest stay. The same check refuses
that shape in every stylesheet.

Rejected: previewing through slk's thread panel (it marks a thread read
and moves slk's focus); reading Slack for every preview (the cache
answers most, and a read per key would spend Slack's rate); an ask on
every key, with no rest (j j j would read three threads to show one);
Jump's pinned rows matched in the script (a second rule beside slk's);
keeping P1.4's rule under 900 px (decision 1, spec 8: the sidebar shows
at every width).

Limits: the picker draws no action bar on a message, as the mock, so
there the mouse pins and opens (the preview's button, a double click)
but only `f` pins and stays; Slack's list has no Search row (Ctrl+F and `/` search, as
before); Jump's empty text is slk's "Nothing matches…", not the mock's
"Nothing has "…"."; Jump in the picker still offers the Threads view,
which is a place in Slack; with more than one workspace the name shows
twice (the sidebar's, and the list's menu); the picker does not open by
itself on a first run.
