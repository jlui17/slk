## One sign for a press slk has not answered

Every request the reader's own key or click sends puts one sign on what he
pressed, in the same frame, and takes it off when slk says how the request
ended (`internal/gui/assets/pending.js`, the rule in `CLAUDE.md`: "Every
press shows at once that it was taken"). The sign is `aria-busy="true"` and
the class `taken` on the thing, and it has two parts, both drawn in the
press's own frame.

The pressed fill is one token for every pressed thing (`--taken`, the
ink at 15% over whatever the thing has: a row, a reaction, a link, the
replies line, a header's control, and for a key on a message the
message's card), strong enough to read with no focus ring: a click draws
the page's ring on a button, a key on a message draws none. An app's
primary button keeps its own colour, thinner (64%).

The turning arc the page draws for "Working" takes the place of
something that is there already, so nothing gets wider. An icon, and a
list row's "#" or lock, give it their place at once. Where there is no
icon, what the arc will replace is drawn dim at once (a reaction's emoji,
a message's time, a button's label, the words of a link, a mention or a
name), and the arc comes after 150 ms, so an answer that comes at once
flashes nothing: in the middle of the emoji's, the time's or the label's
room, and for words in the place of their first glyph (a link's "#"), the
rest staying dim.

It is one arc everywhere. Its stroke is 1.5 px on the screen whatever
its size. Its middle is on the middle of what it replaces, and it is as
wide as that is, 13 px at most: an icon's or a glyph column's box, a
time's or a label's words, and for an emoji or a first glyph the ink
itself, which `pending.js` finds by drawing the glyph on a canvas (an
emoji's ink stands left of the middle of its room, and a "#" has air on
both sides, which is its gap to the next letter: an arc as wide as the
room touched the letter after it). Where the first glyph's ink is
narrower than 8 px (an "i") the arc takes the next one or two with it.
Every arc is the muted grey, but on a primary button, where it has the
label's colour.

In a pressed message's card the outlines of what is in it (a button, the
APP badge, a reaction) are drawn stronger, so they keep 1.2 to 1 against
the card's fill, the bar the fill itself is held to, and a button or a
reaction in it takes the fill with the card, where a dark button on the
lighter pressed card read as pressed in.

A control that carries the sign takes no second press, and `slk.act`
sends the same action on the same message once, where slk itself would
refuse the second: an action identical to one that still waits for Slack
(`threadpage_samechange_fork.go`). Those are slk's rows that can wait
for Slack and are not marked `again` (`onceTypes` in `page.js`, which
`static.mjs` holds to slk's table: a message marked unread, a copy, an
edit, a star). The page holds back nothing slk takes:

- a type slk marks `again` (reply, send, attach, react). A reaction
  clicked again while Slack has not answered goes off again, as in the
  Slack app.
- a type slk does in its own step (a conversation or a thread opened, a
  thread closed). A double click on a row of the channel list sends two
  requests and slk opens the conversation twice, as before the sign.
  Once the keys wait for such a request, a later press is held back by
  that wait, as it always was (`admit` in `page.js`); the sign adds no
  lock of its own. `pointer.mjs` holds it ("a double click on a
  conversation in the list: both clicks act").
- a control whose next press is another request. A message box's Send
  sends the words the box holds by then, and the Claude Code panel's box
  button turns from Queue to Interrupt: both post with `on: null`, so the
  sign is not on them, and each says its wait in its own way (the message
  he sent stands in the column marked Sending, or Send reads "Sending",
  and the box empties; the panel's box empties and its button turns). An
  edit's save posts with `on: null` too: the editor closes at the save
  and the message stands marked Saving, the one sign of that wait
  (`edit.mjs`: "the message carries no second sign of the wait"). A
  delete posts with `on: null` as well: the message stands marked
  Deleting (`delete.js`), and `edit.mjs` holds that it is the one sign.
  The
  search bar's Older and Newer and a form's buttons already take one
  request at a time by their own rule (`stepping`, `sent`), which the
  sign's lock is no wider than.

Every wait has an end. A request that moves the keys ends on Esc or a
click on "Esc Stop waiting". Any other ends when slk answers, when its
outcome comes or is lost, and, where slk never answers the request at
all, after 10 s (`answerWithin` in `pending.js`, the bound an app's
button has): the sign goes, what was pressed takes a press again, and
words say so beside it ("slk did not answer. Check the message before
you press U again.", under the message; in a toast for a control outside
one).

A thing takes off only its own sign: a message a key signed (U, r) leaves
the arc of an app's button in it that still waits, where the card's sign
took every arc in the card with it and the button showed a clear label
and nothing else. `slk.track` hands an outcome to each that tracks it
though one before throws.

The sign stays on the control he pressed across slk's draws. slk draws a
control again as it takes a press, with another state and label (a
reaction becomes his and counts one more, a replies line counts a reply
more), so the page finds it again by what it is: its `slk.identity`
without its state and its label (`whatOf` in `pending.js`), when exactly
one control on the page is that. The message takes the sign only when the
control is gone. A reaction pressed twice showed its second wait on the
message's card and in the place of its time once slk drew the first, and
read as a press that was lost. An app's button is found by its block and
action ids (`press.js`), as before.

What he pressed is found without the sender: `slk.post` hands every request
to its watchers with the reader's open act, and the sign goes to the
control the press landed on (the one with the cursor, for Enter or Space),
else the row the keys are on, else the message the request names. A sender
whose press lands somewhere else names the thing (`slk.post`'s `on`), and
one that says the wait in its own words passes `on: null`. A request that
moves the keys also names its wait in the key line 150 ms after the press
("Opening…", "Closing…", "Switching…": `waitWords` in `page.js`), where it
used to be named only once a second key came. The keys are not taken
while the page waits (only Esc is, as on main), so the line shows the
wait and Esc in place of keys that would do nothing; a click on its
"Esc Stop waiting" stops the wait as Esc does.

The sign ends through `slk.track`, which now lets more than one listener
hear a request: slk refusing it or not answering, its outcome done, refused
or failed, and its outcome lost (`settleLost`), so a sign cannot outlive
what it waits for.

An app's button waits for the app, not for slk: slk saying done only means
Slack took the press. So `press.js` posts with `on: null` and draws the
same sign itself (`slk.sign.on` and `off`) until the app draws the message
again, slk refuses, or ten seconds pass (`answerWithin` in `press.js`,
10 000 ms: the time slk takes a form as the answer to a press). The word
"Sending" stays in the button for a reader who cannot see the arc and
takes no room, where it made the button wider and pushed the buttons
beside it for as long as the wait lasted.

A second press on that button, where the Slack app would take it: until
slk has said that Slack took the first press, the button takes no second
one (`aria-disabled`; this is the time slk needs to reach Slack, and
`answerWithin` bounds it at 10 s). Once slk has said so the button still
carries the sign, until the app draws the message again or the 10 s are
over, and it takes a press again, as Slack's app does.

When the 10 s are over the sign goes. If slk said Slack took the press
and the app has not drawn the message again, a quiet line under the
message says so in the muted ink ("Slack took Approve. Refund Desk has
not answered yet."), or he would be back at a button that looks
untouched; it goes when the app draws the message again or he presses
again. If slk never said where the press stands, the words are those of
any request slk did not answer ("slk did not answer. Check the message
before you press Approve again."). `feedback.mjs` holds that for every row (`still`): what was
pressed and everything beside it are drawn where they were before the
press, after it, with the arc, and after the answer.

What happened is said in words beside what was pressed: under the message,
under the thread's header, and for a row of the channel list under the
row (`list.js`, `placeNote`), where it used to stand under the whole
list. With no answer the words go by the kind of act: one that opens,
closes or moves says "slk did not answer. Press <what> again.", naming
the key and the control where there are both ("Press ↵ or the row
again."), and one that changes something in Slack says "slk did not
answer. Check … before you … again." (`again` in `feedback.mjs`). A sentence that wraps goes on
under its words, its mark on the middle of the first line.

Why one place: about forty actions showed nothing between the press and
slk's commit, and the eight that did each drew the wait their own way.
Forty senders are spread over files that other work changes; the request
path is one function.

Rejected:

- The arc over the middle of a link's dim words. It crosses the letters
  it sits on, and neither reads. In the first glyph's place it reads as
  the link's own mark, as it does on a list row.
- Words not painted while the arc turns. The pressed link was an empty
  box, and what he pressed was gone from the sentence.
- The arc as wide as the room of the glyph it replaces. A glyph's room
  holds its gap to the next letter, so the arc touched the "k" after a
  link's "#", and stood 3 px right of an emoji's ink.
- Nothing said when Slack took a press and the app drew nothing in 10 s.
  The sign went and he was back at an untouched button, with no word of
  whether to press again.
- A word beside the thing ("Sending", as an app's button had). It makes the
  thing wider, which moves what is beside it, and a click on a neighbour
  that moved is refused by the still rule. The arc takes a place that is
  there already.
- A `data-` attribute for the sign. `slk.identity` names a control by its
  `data-` attributes, so the click guard would see another control. A
  class and `aria-busy` are no part of the name.
- Each sender naming what was pressed. The act already knows: the press's
  aim and the keyboard's row are what the gate judges a click by.

Not done: `tools/pagetest/feedback/table.mjs` lists every action type with
the press that sends it, and `feedback.mjs` presses the ones it has a
scene for. The types under `undriven` are not held to the rule yet, and a
press that shows nothing in its first frame (a letter key that acts on no
message) is marked `owes`. The no-answer words of the senders the table
does not press still say "Look at slk, then try again.".
