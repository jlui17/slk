## Whole or gone at every screenshot

One rule of the page is that what is on screen is whole or gone: a hint
of the key line with its key and its label inside the line, a button or
a field inside the window and every box that clips it, a toast likewise
and never over the selected message's bar of actions, an open layer
inside the window.
Faults of this kind were found one at a time, by eye, each in the one
size and state someone happened to look at.

`lib.mjs` now reads the page for that rule each time a check takes a
screenshot (`b.shot`, `WHOLE`): the checks already stop at the states
worth a picture, so the rule rides on them and needs no Chrome of its
own. It costs a few milliseconds a screenshot (the tally is the INFO
line "whole or gone" at the end of each check). A box that scrolls cuts
nothing, since what it hides is a scroll away; a box with overflow
hidden or clip does. A breach is worded by what is cut and what cuts
it, by id or first class and never by a message's id or its text, so
one fault reads the same in every check.

A breach fails the check that took the screenshot, unless a row of
`tools/pagetest/whole/known.mjs` names it at that screenshot of that
check, with what the reader sees and the branch that fixes it. The
same breach at any other screenshot fails, so a known fault hides no
new one of its kind. Once the screenshot no longer has the breach the
check fails and says to take the row out, as `sendWalkKnown` does; a
row whose breach does not show every run says why (`sometimes`), and
its absence fails nothing.
`PAGE_TEST_WHOLE=record` judges nothing and writes every screenshot's
breaches to `whole.jsonl` beside the screenshots, which is how the list
is made. Only the default look is judged: the list is made in it.

When the pass was written it read 781 screenshots of 65 checks and
found two faults, each at one screenshot: a hint of the key line cut at
the line's end after the pinned sidebar's edge was dragged wider
(`resize`), and "? All keys" pushed past the window's edge at 760 px by
the toast of a refused copy (`copy`). The second went with a landing
that changed the key line while this one waited. The first showed in
some runs only (a drag of the edge did not fit the hints again, and a
toast that came after it did), which is what a row's `sometimes` is
for; it is fixed (the key line listens on `slk.onWidths`), so the list
starts empty.

A toast is the pinned move's, the key line's word or a card in the
corner. It may lie over the selected message's lines under the bar,
where `place` in `toasts.js` puts it ("Confirmations are toasts" below,
"What it covers"). The rule first said "never over the selected
message" and read the first two only: that failed the pinned move's
toast in the very place the cards have by design (`notice-toast`), and
keeping it would have made a toast's place depend on the height of the
selected message. `toasts` checks the rule itself: a stand-in for each
of the three fails over the bar and passes 4 px under it.

Not covered: the control the reader pressed with the pointer, which a
toast also keeps clear of (`toasts.js` keeps it to itself;
`confirmations` checks it); a state no check takes a picture of; text
cut inside its own box (an ellipsis is meant, a clipped line is not,
and the geometry does not tell them apart); the clipped pictures three
checks capture themselves (`groups`, `row-actions`, `theme-css`)
instead of through `b.shot`. Rejected: a check of its own that walks
the states again, which is a second Chrome for pictures the first
already stops at; and a pass after every key and press, as the layer
rule runs, because a menu half way through opening is cut for a frame
and that is no fault.
