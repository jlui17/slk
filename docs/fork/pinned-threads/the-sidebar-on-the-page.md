### The sidebar on the page (P1.4)

Owns `internal/gui/pinned.go` (the view types, `SetPinned`,
`renderPinned`, the seven actions on a pinned thread),
`internal/ui/threadpage_pinned_fork.go` (`pagePinned`, `pinnedPart`,
`buildPinned`, `refusePinnedTarget`, `showPinnedNotice` and the seven
`do` funcs), `pinned.js`, `pinned.css`, `tools/pagetest/pinned.mjs` and
the fixtures in `tools/pagetest/fixture/pinned/`, which
`TestPinnedSidebarFixtures` writes from slk's own rules
(`-args -write-fixtures`) and fails on when they drift.

slk decides, the script draws. Go orders the rows (`pinned.Order`),
words them (`WordOf`, `ThirdLineOf`), ranks them (`data-rank`: needs,
news, quiet, shelf), groups the shelves, cuts Settled into chunks of 10
then 25, names the snooze menu's items and their times, the tab titles
and the notice. The script keeps only what is the reader's: which shelf
is open (one at a time), how much of Settled shows, where the keyboard
is, and the menus. A rank reads without colour: a needs row is bold on
a ground of its own with a shape beside its word, news is bold, quiet
is regular, a shelf's row is smaller and grey.

The part is fed only while a page reads, keyed on `pinnedView`'s third
value, the minute, the team, the open thread, the notice, the inbox
count and whether slk is offline: a cursor move in slk sends nothing (`TestPinnedSidebar_APinnedReplyFeedsThePartACursorMoveDoesNot`).
`BenchmarkPinnedSidebarFeed` builds and renders 50 pins.

Safety. `pinnedTargets` refuses a thread of another workspace or one
not pinned before a `do` runs; `open-pinned-thread` is refused while
the terminal is busy where the open would undo something
(`pageThreadBusy`) and keeps slk's focus; `undo-thread-move` acts only
for the thread its notice named and only while the row is as the move
left it (`undoPinnedMove`). The page never sends a time: a snooze names
the menu's item (`1h`, `3h`, ...) and slk turns it into a time.

Keys and the frame. The frame is born in the Slack view, so the sidebar
shows from the first paint, with the keyboard where it was before
(`pinned-at-load-<width>.png`). `h` at the channel list's left edge
(`columns.js`) stops at the sidebar and puts the keyboard on the open
thread's row. Under 900 px the sidebar shows beside one column, the
keyboard's (P1.5, which replaced this package's rule that gave the
sidebar's room to the channel list there). A
thread zoomed full screen keeps the sidebar and fills the room right of
it (`zoom.js`). The tab's title follows
`pinned.TabTitle` for the view at any width. A column's own keys
(the Inbox, search, pins, a view, the App Home tabs) are off while the
keyboard is in the sidebar, as while it is in the channel list. In the
sidebar: `g g`, `j`/`k`,
`G`, Enter (open, or fold a shelf), `e` settle, `w` snooze (its menu)
or wake, `f` unpin, `[`/`]` previous and next thread, Esc back to the
thread. `[` and `]` are also actions in the thread view. `e` is free in
slk's terminal; the other keys are under "Key collisions kept on the
fork's side".

A hovered row, and the keyboard's row, shows two buttons of its own
left of its "…", as T3 Code's sidebar shows Snooze and Settle on a
hovered thread: Snooze (Wake on a snoozed row), which opens the snooze
menu at the button, and Settle (Un-settle on a settled row), one click.
Go draws them from the row's menu items (`pinnedRowActsHTML`), and a
click runs the path of the key the menu item names (`w`, `e`), so
Undo, the notice and slk's refusals are the same; it opens no thread.
Unpin stays in the menu and on `f`: it is the move that loses
something. Each is named with its key ("Settle (e)") in its aria-label
and title, and takes no Tab stop. The three buttons (the two and the
"…") are 24 px square, 4 px apart, in the right corner of the row's
first line and centred on it, as T3 Code has them, so the title keeps
its whole line (it was cut to make them room: at 760 px the keyboard's
row read "Kiosk 4 c…"). They stand where the row's slot stood, and the
rule is that no part of a state is drawn: while a row shows its buttons
its slot (word, time or count) is hidden whole and the conversation's
name ends in an ellipsis 6 px before them. A word that asks for the
reader (the amber ones: Halted, Waits for you, Mentioned you) and
"Naming…" keep their icon alone, as large and in the colour it rests
in, 6 px left of Snooze, with the words as its tooltip
(`pinnedRowSlotHTML`, class `keep`); the halted chip keeps its triangle
without the pill. A snoozed row's wake time goes into its Wake button's
name ("Wake (w) · snoozed until 1:02 PM", `pinnedWakeTip`). The cost is
the word of the row under the keys, which shows its buttons all the
time: its ground and weight still say its rank, the icon says a state
that asks for him, and the word shows again when the keys move on.
Like the "…"
they are in the page all along, unseen and not
pressable until shown, so the still rule treats them as it treats the
"…": a click at once after the hover acts, and one on a button slk
moved under the pointer (a reorder, the row above leaving after a
settle) is refused for the still time (`row-actions.mjs`). Rejected:
the buttons over the word and the end of the name, which faded under
them by a mask on the line (built and dropped: the fade left parts of a
state beside the buttons, "(⚠", "@ M", two pause bars); the buttons
left of the word, each row's by its word's width, so the
word stays readable (built and dropped: they stand in the middle of the
line, at a place that changes from row to row, and a click on the
middle of a row met Snooze or Settle where it meant to open the
thread); the buttons on the title's line, as before (they took 78 px of
the title); buttons put in the page on hover (each would be a new
control to the still rule).

The menus (Snooze until, a row's "…", the sessions list, a thread's
group menu, a group's menu) are `slk.layer`s of rank menu
drawn in `body`, placed by `placePinnedMenu(el, anchor)` in
`pinned.js`. Each is named in full where it registers (`pinned-snooze`,
`pinned-row`, `pinned-sessions`, `pinned-groups`, `pinned-group`) and
has its row in `outsidePress` (`page.js`): a click outside one closes it
and does nothing else, as for every menu. `placePinnedMenu` is one
of the placers still to fold into `slk.placeLayer({ beside })`
(`tools/pagetest/placers/table.mjs`). A menu taller than the window fits it, 8 px clear of both
edges, and scrolls inside. A thread's group menu, the one that grows
with the workspace, scrolls its groups alone (`.pn-mlist`): its label
at the top, and "New group…" and "Remove from group" at the end, stay
where they are, each behind a 1 px line, so the two moves that need no
group to exist are never scrolled away. The groups that scroll end half
way down a row (`halfRow`, `pinned.js`), so the row the edge cuts says
more groups are beyond it: a part that ended on a whole row read as all
the groups there are. The cut row fades over 12 px as the pinned list's
cut rows do (`markCut`), and the keyboard's group is shown clear of it.

The notice of a move (settle, snooze, wake, unpin, pin) is a toast in
the window's top right corner, 12 px under the column headers and the
open thread's line under its header (`place` in `toasts.js`, each
frame while a toast shows: that line holds Un-settle or Wake at its
right), 16 px in,
at most 360 px wide, where T3 Code shows its toasts, drawn
by `pinned.js` from the part's hidden `.pn-notice` into the stack every
toast shows in (`#toasts`, "Confirmations are toasts" below); the
sidebar shows none, so its rows never move for one. It stays 5 s from
its first showing, twice a plain toast's time since its Undo is to be
read and reached, held while the pointer is on the stack (T3 Code's
toasts pause on hover), goes at once by its close button or its Undo,
and a newer notice takes its place (slk keeps one notice, the newest
move's); one there when the page loads does not show. It rings its row (or the
folded shelf's header) for 2.4 s. It is two lines, the same for every
move (`pinned.Notice`): what happened, ending where the thread is now,
in the strong ink ("Back in your list", "Snoozed until Tomorrow",
"Unpinned"), over the thread's title, muted and cut past two lines.
Undo names its key, `u`, which works wherever the keyboard is but a
field or a layer, while a toast with Undo shows. It takes no Tab stop
and never the cursor. The still rule treats it as it does every toast:
`measure` counts what it covered as just uncovered when it goes, its
Undo (a new control, its `data-move` its notice's) is refused for the
still time after it shows or another notice takes its place, and `u`
then says "The notice just changed" (`slk.keyStill`), so neither ever
undoes a move the reader did not read (`notice-toast.mjs`). It only
fades in: a slide would move its Undo and hold it for the slide's
length too. Its corner: the top right below the headers holds message
text, the Claude Code panel's talk or the thread's day line, and none
of the controls that matter (the header's, the thread line's
Un-settle, the panel's Stop, Allow and Deny, the box's Send, the "slk
stopped" notice at the top middle), measured at 1440, 1100 and 760, in
both views. At a fixed 64 px it covered the thread line's Un-settle.
Rejected: the notice in the sidebar's foot (it read as one more row and
moved the list); the bottom right corner (Allow, Deny and Send sit
there); a second notice with Undo beside the first (slk keeps one
notice, and Undo of an older move from a toast under a newer one is a
press on the wrong move).

**Confirmations are toasts** (`toasts.js`, `toasts.css`,
`confirmations.mjs`, `toasts.mjs`). What an action did ("Copied the
link to this message", "Marked as a", "Forwarded to #launches", "Sent
to Fixit", "Theme: Dark", what slk's command line and header commands
answer, what slk says in its status bar about the page's action) is
said one way: `slk.toast(text, 'done')` shows a toast in the stack the
pinned move's notice shows in, with its look. Before, each showed where
its script put it (a grey line under the message for 2.5 or 4 s, a line
under the header or the list for 6 s, the profile card's own line, the
key line for 4 s), small and easy to miss, and a line under a message
moved what stood below it when it came and when its timer took it
away. Now nothing in the page moves for a confirmation, and no script
clears a note by a timer.

- **One life.** 2.5 s, held while the pointer or the keyboard is on the
  stack, and each has a close button ("Dismiss", inside its box). Two
  kinds stay longer, each for a reason: the pinned move's, 5 s, for its
  Undo, and slk's own words, 4 s, since some are failures. No key
  closes a toast: `u` is Undo's, and a toast takes no Tab stop and
  never the cursor. The pointer holds the stack only once the reader
  moves it there (`slk.pointerMoved`, `.pointer-on`): a toast that
  comes under a pointer at rest would otherwise stay until he moved
  the pointer away.
- **One at a time.** A later confirmation takes the place of the one
  that shows, with its own time: the corner never says what a later
  action made untrue ("Copied the link" after the text was copied
  since), and a run of actions never grows a pile over the messages.
  The same words said again while they show start that toast's time
  again. The still rule knows a toast by its box (`measure`,
  `page.js`), so what one uncovered by going or by moving counts as
  just uncovered.
- **A failure is never replaced by a confirmation.** The page cannot
  tell which of slk's own words are failures (the toasts part carries
  no kind; `ToastMsg` is text only), so each is held as one: slk's
  word has a card of its own kind, which only a later word of slk's
  replaces, and a confirmation goes under it. In the key line a
  confirmation waits for a word that is a refusal, a failure (its
  kind) or slk's own to go, then shows.
- **Two toasts at most**, the later under the earlier, 8 px apart: of
  the pinned move's toast, slk's word and a confirmation, the
  confirmation gives way. One that would come as the third is said in
  the key line; one that shows when the third comes is taken away
  (the reader has seen it).
- **The words.** The first sentence is the title, in the strong ink,
  without its full stop (slk's words end in one, the page's own do
  not); what follows sits under it, muted, as the thread's title sits
  under a pinned move's words. A key the words name is a key cap, as
  in "Undo `u`" beside it: `slk.toast` takes words, or a list of words
  and key caps (`slk.keyCap`), so "Marked as `a`" does not read as a
  sentence cut short. The key line, in the slk look, says the same
  words plain.
- **What it covers.** The corner holds none of the controls that
  matter (above). A message's bar is the exception: in a thread that
  reaches the corner, the first message's bar sits there. So where a
  bar (the selected message's, or that of the message under the
  pointer: one shows at a time) or the control the reader pressed with
  the pointer stands in the stack's place, the stack starts 4 px under
  it (`place`, each frame while a toast shows): its top edge then falls
  between the message's name and its first line of text, and it hides
  whole lines instead of slicing one. Its place is where those stand
  now: it steps down for a bar that opens under it and back when that
  bar goes, never while the pointer is on it.
- **Never where a menu or a dialog is open.** A toast of these and an
  open layer (`slk.layers`) are never in the same place: a toast there
  covers a row of what the reader opened and takes his press on it. A
  layer he opens where a toast shows takes the toast away (`watch`,
  each frame); a confirmation or a word of slk's that comes where one
  stands is said in the key line instead, as the slk look says it, for
  the key line's time. So "Copied the email" shows as a toast beside the
  profile card it came from where the two do not meet (a 1440 px
  window), and in the key line where they would. The pinned move's
  toast is not taken away, since its Undo would go with it: it is out
  of sight while the layer stands where it is (`.under-layer`, its
  place kept) and back when the layer goes, for what is left of its
  5 s. `u` undoes nothing while a layer is open, as before: the layer
  has the keys. Its return counts as newly shown for the still rule.
- **Read aloud once.** The stack is one polite live region
  ("Notifications"); no toast in it is a live region of its own.
- **What stays where it was.** A refusal or a failure stays where the
  reader acted (under the message, the header or the list, in the menu)
  or in the key line (`slk.toast(text, 'refused')`), which mirrors slk's
  status bar and covers no control. What lasts while something is so
  ("Getting the link from Slack…", "Saving the thread…", a draft's
  state) stays in place, and so does "Saved <file>. Download" under the
  thread's header: it holds the file's link for 30 s. The slk look
  draws no toasts in the corner (it has no pinned sidebar and no
  notice either): there a confirmation shows in the key line.

Rejected: a toast kept over a layer that was open when it came (built
first: slk's "Marked unread." covered the key of the More menu's first
row); a stack of confirmations, one under another, three at most
(built first: the third covered the bar of the message just acted on,
and the upper ones went on saying what was no longer so); T3 Code's
deck (toasts collapsed behind the newest, opened on hover), since a
confirmation gone in 2.5 s is read at once or not at all; a stack that
keeps the place it stepped down to (not built: each bar the pointer
then crossed would push it one message further down the thread); 12 px
under a bar (built first: its edge cut a line of text through the
middle); a toast beside the
control that was pressed, as T3 Code shows its "Copied" (most
confirmations here come from a key, with no control to stand beside);
`u` undoing the move while a menu is open, the key line saying so (not
built: an open layer has the keys, so `u` would need a way past every
layer, and a menu may give `u` to a row of its own; the toast coming
back is one class).

The list scrolls only to bring a row into view, by the smallest move
(`reveal`), so a row that shows never moves it; slk drawing the part
again keeps the reader's scroll. A row the list's top or bottom edge
cuts fades out over 12 px, as messages fade above the box, and so does
one an open shelf's edge cuts: a mask on the scroller, on the edges
that have rows beyond them (`markCut`, after each draw, fold, scroll
and resize), so a list with nothing to scroll to fades nowhere. A row
the keyboard or an open goes to is brought 12 px clear of such an
edge, so the fade is never over it. A shelf's first row stands 4 px
under its header. With a shelf open the list keeps a third of the
window, 240 px at most, less the 44 px the Settings row stands on
under the foot: the open shelf gives way under that, and the row's
room would else come out of the shelf, which at 600 px tall then
showed two cut rows and no whole one. Before, the scrolled list drew a hairline under the
"Pinned" label and cut the row there, and cut rows at its bottom edge
and in an open shelf with no mark at all: at 600 px tall a half row
read as a row that ended there.

For P1.5 and P1.6: `slk.pinnedList.enter(key, since)` puts the
keyboard on the row "C/ts" (no key: the open row, which is how Esc in
the open thread comes back to it), `leave()`, `active()` and
`shown()`; `slk.pinnedList.snooze(key, anchor)` opens the snooze menu
for the row "C/ts" placed under `anchor`, an element outside the
sidebar (the open thread's header, P1.6), and the menu snoozes that
row's thread whatever slk opens meanwhile, whether or not the row
shows; the open row is slk's (`data-open` on `.pn`, `aria-current`
on the row; Go sets it from the thread panel); a notice goes through
`showPinnedNotice(gui.PinnedNotice)`, its `What` and `Title` from
`pinned.Notice`, and draws as the toast `#pn-toast`; a new frame
view goes in `slk.pinned.views`, and one that hides the conversation's
column needs its walk in `late.mjs`'s `frameViews`; the nav row New thread calls `slk.pinned.newThread()`
when P1.5 defines it; `.pn-sessions[data-slot=sessions]` is empty for
the sessions shelf.

Rejected: sorting or grouping in the script (two orders could
disagree; `pinned.mjs` fails a script that reorders); a time from the
page for a snooze (the page's clock and slk's could differ); a notice
over the list (it covered the row it was about); the frame's first
view set by a script at load (a write outside the one way to change
it; the markup sets it before any script runs); a fade at the list's
edge with the smallest move left as it was (it faded the top of the
row the keyboard was just brought to: the move now stops 12 px clear).

Limits: the row menu opens from "…" only, not a key; the snoozed and
settled moves from the open thread's own keys, and "the same key
undoes", are P1.6's; a move refused because the thread is not pinned
is refused twice over (`refusePinnedTarget`, then `pinnedMove`), so
switching off the first leaves the moves refused by the second. The
sidebar's keyboard is the page's own state, outside the place the
reader's choice names (page.js `keyboardAt`): when slk takes away the
row it is on, no row is the keyboard's and Enter, `w` and `s` act on
nothing, as in every list; his next `j` or `k` lands on a row he then
sees (rows.mjs).
