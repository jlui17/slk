## Notes, and where a stream stands

- **A note never sits in the key line.** What slk says about an action
  shows where the user acted, each kind in its own place: under the
  message (`notes`, and the questions before a join, a
  preview's removal or a load), under the box (the box's own note, and
  the files' note after it), under a column's header (Close thread's,
  then the commands', then the moves', each in its own line), and just
  above the box the typing line, which sits over the messages and moves
  nothing. Only slk's own toasts sit there (slk's toasts, below), as
  slk's status bar shows them. A note under a message comes through one
  function (`note`, page.js; `static.mjs` fails on any other write),
  which scrolls it into view when its message is on screen, once what
  drew it is done: the edit's "Press E to go on editing." at the foot
  of a column was drawn under the box below the fold, and nothing
  showed it; it stops above the fade the box lays over the messages'
  foot (`.note`'s scroll margin, page.css), where it read washed out
  (`late.mjs` checks it seen, under nothing and above the fade, at
  1440x900, 1440x560 and 760x560).
- **The stream keeps its bottom edge** when its height changes (the box
  growing with its text): the messages at the bottom stay and the ones
  at the top give way. A stream at its newest message stays there when
  the page's width changes and rewraps it, as Slack's does; one the
  reader scrolled up keeps its place. When the stream grows, the
  browser holds its scroll in range during layout, before the observer
  runs; that clamp is not the reader's place. The observer keeps the
  scroll top that the reader's last scroll at the old height left
  (scroll events at another height are skipped), and reads a scroll top
  at the end of the range and short of that one as the clamp. A scroll
  the page made in the same layout (keepPlace) stands. Before, the clamp
  read as "at its newest", so hiding the Claude Code panel under the
  thread (below 1100 px) from 120 px above the newest message took the
  thread to its newest message, and it stayed there when the panel
  showed again. Rejected: reading `top` in every case. That undid the
  scroll keepPlace makes in the same layout as a look switch rewraps a
  stream, and in the slk look at 1100 px Enter then opened no thread
  (pinflow, 2 of 2 runs).
- **A batch of parts and marks leaves each stream where it was.** Each
  commit takes the marks off and puts them back (`slk.marksOff`,
  `slk.marksOn`), and the thread's marks are partly outside the
  messages: the state sentence under the header, the header's title and
  controls, the line above the box, the New line. A layout read in
  between (columns.js's `keepPlaces` is the first) lays the stream out
  without them, taller or with its content shorter, and the browser
  pulls its scroll back into that range. By the next frame the sizes are
  back, so neither observer above sees a change, and the pull stays: a
  reader at the end of the thread, after any commit (a typing line, the
  header's reply count, the sentence going from "1 new" to "Working"),
  was left 57 px short of it in the t3 thread view, 22 px in the Slack
  view's thread and 38 px in the slk look, the last message's foot under
  the box. The page notes each shown stream's place before the batch
  (`notePlaces`, at the commit's start and at `marksOff`), "at its end"
  or its scroll top, takes the scrolls the page itself makes in the
  batch as the new place (`slk.ownScroll`), and at `marksOn` puts back
  through `keepScroll` each stream the browser moved (`givePlacesBack`).
  When nothing else moved, the put-back lands where the stream already
  stood on screen, so no row moves under the pointer and no press is
  refused for it. `stay-at-end.mjs` checks 18 changes with the reader at
  the end in the three views at 1440 and 760, and 6 of them 60 and
  800 px of wheel above the end, where the last message in view keeps
  its distance from the stream's bottom edge. Not taken, and not
  measured: holding the streams' sizes with inline styles through the
  batch (a style write on every commit, which the click guard's watch
  takes as a change), and leaving the rows in place in threadstate.js's
  mark (the header's `.x` comes off in columns.js's mark too, and any
  mark added later that takes room would bring the pull back).
- **Whether a stream follows its end is kept, not read off the layout.**
  Each stream of messages has one answer (`follows`, page.js): true once
  it is put at its end (another conversation or thread opens in it, a
  scroll of the page's or the reader's ends within 4 px of it), false
  once a scroll ends anywhere else. Only a scroll changes it: the page's
  is judged as it is made (`slk.ownScroll`, `slk.keepScroll`), any other
  at its scroll event, or before that by the first keeper that asks. The
  browser holding the scroll in range (the content got shorter, the box
  taller) is nobody's scroll and changes nothing, and a batch leaves the
  answer it noted at its start. Nor is anything judged while a stream's
  height is another than its observer last saw (`slk.heightDue`): a
  view that gets taller and a little shorter again in one task (a box
  closing as another row comes in) leaves the pulled scroll short of
  the range's end, which read as a scroll of his away from the newest
  message, and the stream was kept 60 px short of it (`channel.mjs`,
  "the view growing and getting a little shorter again"). The content's keep, the box's keep, the
  batch and the new-messages button all ask it. Before, each keeper had
  its own memory, read off the layout at its own moment (`keepPlace`'s
  noted place, a variable of the box's observer that scroll events set,
  the batch's `streamPlace`), and a layout read after the content grew
  or the box shrank says "not at the end" of a reader who never left
  it: a thread opened from one he had scrolled up in, its stream's box
  changing size in the same frame, landed 33 px short of its end at
  1440 px and 442 px at 760 (the Claude Code panel under the thread),
  and nothing that came in was followed from there. Rejected: putting a
  stream that follows its end back there at every scroll event that was
  not the reader's (a scroll the browser makes for him with no input the
  page hears, its own find in page, reads the same and would be undone);
  a scroll to the end on a timer after a change (it moves a reader who
  left in between, and the cut-off frame still shows).
- **Measuring a box's text leaves each stream where it was.**
  `slk.fitToText` reads the height of a box's text with the box at its
  least height, which is the same pull: for that layout the stream over
  the box is taller (the stream an edit is in, shorter). Each key typed
  into a box of two lines or more left a reader at the newest message a
  line more short of it, 68 px at four lines, and the message then sent
  landed wholly under the box. It showed only when a frame was drawn
  between two keys, as between any two a person types: a check's keys
  come faster, and the pull then shared a frame with a line's growth,
  which the height observer undoes. `fitToText` notes the streams'
  places before the measure and gives them back after it (the batch's
  `notePlaces` and `givePlacesBack`; inside a batch the batch gives
  them back). `box-contract-looks.mjs` holds every message box to it (its
  stream rows: typing, deleting, a box the page fills). Not taken, and
  not measured: a copy of the box off the
  page to measure in (a second box to keep in step with the first's
  width, font and text), and working the least height out from the
  stylesheet so that the layout never changes (the page would repeat
  the browser's own sum). The place it notes of a stream of messages
  is the kept answer above (`follows`), so a reader at the end stays
  there and one above it is not taken to it. A second routine that
  held the places round the reply box's own measure
  (`slk.holdPlaces`, written for the same fault before this one
  landed) is gone: every box measures through `fitToText`, so one
  routine holds them all. The reply box changes its height nowhere
  but inside it: `fit` (box.js) gave the height back to the stylesheet
  before the call, the note then read a layout with the stream
  already taller, and a reader 30 px above the end with four lines in
  the box was left 68 px above it at the next key, what he read 38 px
  lower (`follows-latest.mjs`, "a reader 30 px above the end").
- **The keys to the newest message reach the end.** G, and j onto the
  newest message, select it and put the column at its end
  (`slk.newest` and `move`, select.js). Before, they scrolled the
  message into view by the smallest scroll, which stopped 28 px short
  of the end (the stream's bottom padding): the message's last line
  under the fade above the box, and the column not at its end. A j
  onto a newest message taller than the column shows keeps the
  message's top in view, as before, to read it from there; G goes to
  the end whatever its height. Rejected: a wider margin for "at its
  end" than 4 px, which would leave the line under the fade and move a
  reader who stopped just above the end.
- **A message the keys select is whole.** `select` scrolls the message
  into view by the smallest scroll, which stops its bottom on the
  stream's bottom edge, and the box's fade (`--fade`, 12 px) lies over
  that edge: j down to a message left the last line of its text 8 px
  under the fade and the selection's fill 17 px under it. A message has
  a `scroll-margin-bottom` of the typing line's height (19 px, live.css)
  and the fill's reach under the message (7 px, 5 px in the t3 look), so
  the same scroll stops with all of it above what stands over the
  column's foot, in every theme: a theme's picture stands in room the
  box keeps, under the fade, and covers no message. The typing line
  stands over the fade while it shows and is 7 px taller: a margin of
  the fade left the fill 7 px under that line. The margin is the same
  whether the line shows or not, so a line that comes up after the
  selection covers nothing either. At the column's top the margin is
  the bar's reach over the message (17 px; the t3 look had its 20 px):
  in the slk look k up to a message left its bar 17 px over the
  stream's top edge, cut by the header. `selected-whole.mjs` reads it:
  the selected message's text, box, fill and bar against the first
  thing over the column's foot (the stream's edge, the box, the fade,
  the typing line, the new-messages button, a toast), for the last
  message and the one before it, by G and by j, in both columns, at
  four sizes, with each kind of message, with and without a theme's
  picture. A last message taller than the column shows its start.
- **His own message takes its column to the end.** As slk takes a send
  from the reply box or the conversation's box, the box's column goes
  to its end and follows again, however far up he had read, as
  Slack's does (`slk.toEnd`, called from `send` in box.js): his
  message, and what comes after it, come in there in view. An edit he
  saves from above the end moves nothing.
- **A reader above the end is told what came in.** While a column does
  not follow its end, what comes in below moves nothing he reads, and a
  button just over the column's box counts what came in since he left
  the end, his own and one still sending left out: a down arrow, "2 new
  replies" in a thread and "2 new messages" in a conversation, and G's
  cap while G would go there (the keyboard in that column: not in a
  box, the sidebar or the Claude Code panel) (toend.js). A press on it
  is G in that column; pressed by Enter with the cursor on it, the
  cursor leaves it in the press, since a button that went from under
  the cursor would read as a move that is not his. The count drops
  as his own scroll brings each
  new message's last line into view, and the button goes when the
  column is at its end, however he got there: the button, G, his own
  scroll, his own message sent. It comes and goes with no animation.
  Its holder has no height and is the first thing in the dock's
  column, above the box and the band a theme's picture stands in, so
  its bottom edge is 8 px above whichever is there and it is centred
  on the box at every width, with no count of either's height; while
  the typing line shows it is 8 px above that line (toend.css names
  the line's 19 px, and the check measures against the line itself).
  It is opaque, on the ground each look raises over the page, with a
  1 px edge and a small shadow, and with the cursor on it it has the
  ring each look gives a button. In the t3 look a card's ground is one
  shade from the page's, and in the Claude Code panel lines of text run
  under the button, so there its ground and its edge are each a step
  toward the ink (9% and 30%): it reads as a solid thing over the
  lines, where it read as a gap in them. While it shows, the stream
  fades out above it (toend.css, a mask on the stream): nothing of the
  stream from the button's top edge and 2 to 4 px of air down, and an
  eased ramp over the 16 px above that, so no line shows beside or
  behind the button, where a line cut by the box stood on both sides
  of it and another ran behind its upper half. A mask changes no
  layout: the stream has the same height and scroll, and nothing moves
  when the fade comes and goes with the button. Rejected: a fade of
  24 px from the stream's foot (the button stands from 4 to 32 px over
  the foot, so a line still showed behind its upper half); a fade
  whenever he is above the end (it is there for the button, and comes
  and goes with it: toend.js sets the stream's `has-to-end` class in the
  same step that shows or hides the button, and live.js its
  `has-live-line`); `.colbody:has(.dock .to-end:not([hidden])) > .stream`
  in the classes' place (every message that came in restyled the whole
  stream, about 4,100 elements on 1,000 messages, where it restyles 94,
  and a thread opening about 530, where it restyles about 210:
  `arrival-restyle.mjs` and `gesture-restyle.mjs` hold both); a
  gradient of the ground's colour laid over the stream (it has to span
  the stream from a holder as wide as the box, and to know each place's
  ground). It shows only when something came in:
  shown whenever he is above the end, as T3 Code's "Scroll to end" is,
  its appearing would say nothing. Rejected: a holder on the stream's
  bottom edge with the button a fixed count above it, which sat inside
  the messages and off the box's axis in the slk look.
  The Claude Code panel's transcript has the same button, from the same
  code: a place tells toend.js the stream it scrolls, what it calls what
  comes in, how many came in, what a press does and when G is its key
  (session.js, `slk.session.end`). There it says "2 new lines", stands
  over the panel's box, and G in the panel puts the transcript at its
  end. A line is one as he reads the transcript: a text, a call, a row
  of calls, his answer to an ask, an end of background work. slk draws
  a line again as it changes (a row takes the next call, the tasks row
  moves on), so a line counts when it is new or says other words than
  when he saw it, and a row that grew below him is one line. The turn's
  line, the line that says what runs now, the background lines and his
  own messages are not counted, nor what a shut turn holds, nor the
  work of an ended turn he opens from above the end, which came in
  long ago. Rejected
  for the transcript: the column's count, the messages after the last
  one he saw, which has nothing to count when a row of calls grows in
  place. `session-stream.mjs` checks the panel's: no button at the end
  or when only the line that says what runs now changes, the count and
  its drop, the cap with the keys in the panel and out of it, its place,
  that it is made and styled as the thread's, that it is solid, the
  fade above it at 1440 and 760 and that the fade moves nothing, G and
  the press.
  `follows-latest.mjs` checks all of the columns': 18 changes with the reader at the end by his wheel
  in the thread view (the Claude Code panel beside the thread and under
  it) and the Slack view, three of them after each other way to the
  end; the button's count, cap, place (both looks, the typing line, a
  theme's band, a taller box), the fade above it (both looks, the
  typing line), ring and ways out in both columns; his
  own message and edit; and a key typed in a tall box by a reader just
  above the end.
