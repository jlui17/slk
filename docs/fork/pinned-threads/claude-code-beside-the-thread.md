### Claude Code beside the thread (P3, the page)

Owns `internal/gui/sessionpanel.go` (the `session` part,
`gui.SessionPanel`), `internal/ui/threadpage_sessionpanel_fork.go`
(`sessionPanelOf`, the feeder), `internal/gui/assets/session.js` and
`session.css`, and `tools/pagetest/session.mjs` with
`fixture/session`, written by `TestSessionPageFixtures` from the
scenarios the fake claude played. Hooks: one row in `threadpage_fork.go`'s
parts list; `slk.keyStill` in `page.js` (the still rule for a key that
names a control); `session` after the thread in `columns.js`'s places;
the "panel" move in `threadstate.js`; `pinned.js`'s `s` and sessions list
opening the thread with its panel.

- **Where it sits.** In the thread's column (`#col-main`), so the gate
  counts its box and buttons as the thread's: beside the thread from
  1100 px, 44% of the column, half of it from 1500 px; under 1100 px
  under the thread at 47% of the column's height. It shows in the t3
  look's thread view only, while the part is drawn for the thread the
  page shows, a session follows it and the reader has not hidden it. The
  line above the thread's box gives way to it, since it says the same. While it shows, the thread's chip drops "Claude Code" (the
  panel names it), and under 1500 px the thread's header drops the
  channel's name (the open row in the sidebar has it), so the title
  keeps room in the narrower column.
- **What it shows**, all slk's words, every string escaped: the mark,
  "Claude Code", the state word with its shape (Working a blue turning
  arc, Waits for you amber pause bars, Following a grey ring, Stopped a
  grey square), Stop while it runs, Hide; the last 200 items of the
  transcript ("N earlier lines not shown." above them): the reader's
  prompts as bubbles at the right, as typed, the assistant's text as
  Markdown (next section), one muted line per tool call
  with "failed" beside an amber triangle, turn ends, errors, lines that
  were not JSON; "Working" with the arc while a turn runs. Over the box,
  the ask's card ("Waits for you", "May it run **Bash** `make
  build`?", Deny `n`, Allow `y`, and that Enter in the box denies in his
  words) or the card of a session that stopped by itself (why, in
  slk's words: "Claude Code exited with code 3.", "Claude Code was
  killed by signal 9.", or slk's own reason; claude's last stderr
  lines; Continue where slk can continue it: the card does not say its
  keys in a sentence, the button and the key line do). A session he
  ended has no card ("A session he ended has no card", below). Before a session there is no card, and no word about
  a session: an empty transcript and the box, with "Follow this thread"
  over it where a follow can start ("A session starts on his first
  message", below). The foot names the folder, and when the session started
  while it runs: under "Next session" a start time would read as the
  next one's. The box is the page's own and
  keeps its text across slk's redraws.
- **Keys**, while the keyboard is in the panel (`l` from the thread, a
  click in it; `h` or Esc back): `j` `k` scroll, `i` or Enter the box,
  Enter sends (`send-to-session`) or, with an ask open, denies it with
  the text (`answer-session`), or ⌘ Enter does where the reader set
  Enter to start a new line, `x` interrupts a turn, `X` stops the
  session, `y` and `n` answer the ask, `s` hides the panel, `c`
  continues a stopped session. `n` in the panel is Deny only,
  never New thread. On the thread, `s` and the chip show or hide it;
  shown with no process running a session, the cursor is in the box.
- **The gates.** `y`, `n` and `X` act only on a control that has been
  still for the still time a click needs (`slk.keyStill`, the press
  judge's `stillLeft` with no point): a key pressed as the card appears,
  as a second card replaces the first, or as the panel shows, does
  nothing and a toast says to look first. An answer names its ask's
  request, which slk and the host check against the open ask. A control
  hidden and shown again in place, by `s` or by a look switch, counts as
  new when it shows (the press judge's own rule), so the panel keeps
  its elements across a hide. Only the reader's own
  key or click starts a session (`slk.inAct`), and only on a control
  that has been still: Enter in the box as slk changed what it sends
  (the session stopped, another thread's words came: `primarySlkAt`)
  sends nothing and keeps the words; a click on Send, on "Start a new
  session" or on "Follow this thread" inside the still time starts
  nothing and says so; and a first message, or one that resumes a
  stopped session, waits for the options' row to have held still too.
  `s` never starts one. The card's buttons are new when the session
  stops; the thread's chip, and the header's button on a thread with no
  session, show the panel and never start one.
- **The box's button**, where T3 Code's composer has its own and in
  its form (ComposerPrimaryActions.tsx: one round button, 32 px, at the
  foot row's right end, a shape in it and no word; Stop in Send's place
  while a turn runs and nothing is typed, "Queue message" or "Steer
  message" with text): while the session works and the box is empty it
  is **Interrupt** (`x`'s move: a filled square, on the foreground's
  fill where Send has the accent's; no red, the shape says it); with
  text typed while it works it is **Queue** (a list with a plus; slk
  writes the prompt to Claude Code's input at once, and Claude Code
  takes it when its turn ends: it does not steer the turn, so the word
  is not Steer), with a second Interrupt beside it, the same size and
  round, outlined; idle it is **Send** (an arrow up), and **Deny** with
  an ask open (Send's arrow: the words go to the question). With
  nothing to send it is dim. The word is the button's aria-label, and
  its title says the word and the key ("Send (↵)", "Queue: Claude Code
  takes it when its turn ends (↵)", "Interrupt its turn (x)"), as the
  key line does; no word and no key cap is drawn in it. An interrupt on
  its way shows on the button at once: the page's dotted ring in the
  square's place, the button dimmer, until the turn ends or slk refuses
  it, and a second press of it sends nothing. The states differ in
  shape and fill, never in colour alone. When slk changes
  its meaning (a turn starts or ends, an ask
  opens or closes) it is a new button, so a click aimed at the old one
  within the still time sends nothing and interrupts nothing; typing
  changes its shape in place, at one size. Enter in the box sends (or
  denies the ask) and never interrupts; an Enter within the still time
  of slk's change sends nothing and keeps the text. `x` interrupts only
  while a turn runs and only with the keys in the panel, not in the box.
- **The box's height**, as T3 Code's composer's
  (ComposerPromptEditorTiptap.tsx: at least two lines, `max-h-52`,
  `overflow-y-auto`, and nothing to drag): two lines when empty,
  whatever its placeholder says; then the height of its text, a line
  more for each line and a line less for each one deleted, up to 208 px,
  past which the text scrolls inside the box. A send leaves it at two
  lines, and a refusal that gives the text back gives its height back.
  One function sizes every box he writes in (`slk.fitToText`: the reply
  and message boxes, an edit, this one), each up to its own stylesheet's
  max-height, and each box calls it after every change of its text, his
  or the page's, and of its width, so no box keeps the height of text
  that is gone. (This one's field is the box's width whatever its foot
  row holds: a button that comes or goes there wraps no text anew.)
  `static.mjs` holds it: a line of a script that sets an element's
  height outside that function fails unless a row of `heightWriters`
  names it with why it is no fit of its own (the message box giving
  its height back to its stylesheet, the layer a box draws its text
  on). Under
  the thread in a short window the panel has less room than 208 px: the
  box takes the whole lines the transcript has left and no more, so the
  box's foot row and the foot stay in the panel, and its text scrolls
  inside from there. Where the transcript has no line to give (a window
  520 px tall) the box is one line, as it was. The transcript stays at
  its end, or at the line the reader scrolled to, while the box changes
  height. After a change of his with the caret at the text's end, the
  box shows that end: the browser shows the caret before the page hears
  of the change (a long prompt pasted into the empty box showed its
  middle). A box whose
  text is scrolled out of view above it fades the top line of its text
  (`slk.textAbove`, a mask with no colour of its own, asked after each
  fit and each scroll), so a box that hides text never looks like one
  that shows all it holds: this box and the reply and message boxes. A
  box that shows a single line fades its top 8 px only: a fade a line
  deep would dim the line he is typing (8 px alone, tried on every box
  first, reached only the tips of the tall letters where the hidden text
  ends at the box's top edge, and showed nothing).
  Not an edit's box, whose textarea draws its own border and background
  and would fade them too.
- **Ending the session is not interrupting a turn**: the header's
  control reads **End session** (`X`, a power shape, quiet), and ends it
  at once, with no question; a new session starts fresh, with no memory
  of the one before (no `claude --resume`). It stays in the header,
  away from the box, so it is never where the turn's Interrupt is.
- **The box keeps what he typed until he sends it**, by workspace and
  thread (`typed`, session.js): the panel hidden and shown again, slk
  drawing the panel again, another thread's panel and back, and a
  reload (the page's sessionStorage, where the browser lets it) lose
  none of it. Only a send empties the box. A send slk refuses gives the
  words back to the thread they were sent on: into its box while it
  shows, and into that thread's kept words when another thread's panel
  shows by then, so the box that shows keeps its own words or none and
  a press there never sends the first thread's. They go under whatever
  is there by then, on a new line: words he wrote on that thread since
  the send stay where they are with his caret in them, and two sends
  refused one after the other both come back, in the order he sent
  them. Nothing he typed or sent is thrown away, with one exception: a
  refusal that arrives after a reload gives nothing back and shows no
  note, because the new page does not know the send (`slk.track` is the
  page's own, and the words left the box when he sent them).
  After a send or a refusal the box's button says at once what a press
  does with the box as it is then (Interrupt over an empty box while a
  turn runs, Queue with words in it), where it waited for slk to draw
  the panel again. It does not draw at once when the same commit
  changed what slk says of the session (a refusal that comes with a
  question): `draw` follows in that commit with a new button and its
  still time, which the refusal's own draw would have taken from it,
  and Enter would have denied the question with the refused words.
  Words the page puts in the box start the still time (`primarySlkAt`)
  for every press on the box (Enter, a click on its button, a click on
  Interrupt): another thread's kept words, and a refusal's words coming
  back, which may come under words he is about to send. The button is
  the same one over another thread's words, so its own still record
  says nothing of them; a click that came as his own request's answer
  showed that thread would send words he had not read, or interrupt a
  turn he had not seen. The still time counts from the frame that shows
  the change (`slk.shownStamp`, the stamp the page's own still records
  take), not from the draw: a page that paints the words 450 ms late
  still gives him the whole still time to see them. A click on Queue
  starts it too: the send empties the box, which turns the button into
  Interrupt under his pointer, and the page's rule keeps a control his
  own click changed in place as his aim, so the second click of a
  double click would have interrupted the turn. Enter starts none by a
  send: held down, its repeats find the box empty and send nothing, and
  a message typed and sent right after another is not refused.
  A panel he hid draws nothing: the box keeps the words of the thread
  it last showed and no press reaches it, and when `s` shows the panel
  the same draw swaps in the open thread's words and starts the still
  time. A refusal that comes while the panel is hidden leaves the
  button as it is when slk's state changed meanwhile, so the draw that
  shows the panel finds the change and starts the still time. A write
  the browser's storage refuses removes the stored copy, so a reload
  brings back nothing older than what the page holds; the page keeps
  every thread's words until then. A new or resumed session on a thread
  gets the words typed for the session before it. Words typed as a
  message and found again once the session asked a question are sent
  by Enter as a denial with those words, as the button's word and the
  key line say then.
- **A press as another thread's panel comes does nothing.** slk draws
  the part again in place when the open thread changes, so the panel's
  controls are the same elements with the same words over another
  thread's session. The panel names its thread for the page's identity
  rule (`data-of`, as a layer names the message it was opened for:
  `slk.identity`), so each control there is one that just came: a click
  on it, or a key that acts through it (X, y, n, s as a start, c, by
  `slk.keyStill`), waits the still time, and a press that began on one
  thread's panel and ends on another's is refused. s as Hide waits
  nothing: it hides the panel that came and sends nothing. Before, a
  click on End session that came as his own request's answer showed
  another thread ended that thread's session. Enter on a focused End
  session is a click the browser makes with no pointer press, so the
  page's still rule never judges it: the panel's own check of the
  button refuses it. The key x presses no control: it takes the box's
  still time (`primarySlkAt`), which starts when another thread's panel
  comes, when a turn begins or ends, when an ask opens or closes, when
  a refusal puts words back in the box and after his own click's send
  turned the button; before, it interrupted a turn he had not seen. The
  options menu lies outside the panel, so its rows do not name the
  thread: it closes when the panel shows another thread, the same
  thread's name in another workspace included (`fresh` in `draw`
  compared the thread alone, and Enter in the open menu set the option
  on the workspace that had just come).
- **When slk draws it again.** The feeder draws the part when its key
  (`sessionPanelFed`) moves and looks at nothing else, so the key holds
  everything the draw (`buildSessionPanel`) reads that changes while slk
  runs: the open thread, the sessions' generation, the minute (the
  ages), the pinned threads' generation (the draw asks whether the
  thread is pinned, so a thread pinned while it is open gets its box
  in that update), whether a start of the thread waits on Slack's link
  (Continue is not offered meanwhile), and whether the host found Claude
  in Chrome. What the draw reads newly goes in the key.
- A hidden panel stays hidden for that thread until a session starts
  on it again; which threads are hidden is the page's own and is
  forgotten on a reload.
- **In a short window** (the panel under the thread, 960x520, 760x600)
  what the reader acts on stays on screen: the box with its foot row,
  the path line, and the card's buttons with their warning (`fit` in
  `session.js`, run at each draw and when the column, the box or the
  row changes size). The card of a stopped session first gives up
  claude's stderr (a failure's card keeps it: it is the reason), and
  its bold first words ("Claude Code exited with code 3.") move to the
  left of the button's row, cut with an ellipsis where the row is too
  narrow, so a short card still says which card it is. Its parts keep
  the order of the tall card (why, a note, the warning and the button):
  fewer rows, never another order. The box's field under such a card is not shown where the box
  takes nothing, nor the box's edge: it would say "The session stopped"
  under a card that says why. Where the box takes his message (it
  continues the session, or starts one) the field stays, since the box
  is then what he acts on. Its foot row stays, "Next session" and the
  chips. If that is not enough the panel takes the height it needs from
  the thread. An ask's card stays whole. A transcript left with
  less than one line's height is not shown, so no line is cut in half.
  It is done in the script because the nested flex boxes' automatic
  minimums cannot say "these parts first".
- **The transcript's top edge slices no line while slk holds it at its
  end.** The transcript keeps to its newest line, so its top edge falls
  wherever the heights under it put it, and in most windows it ran
  through a line of text (the panel under the thread at 760 wide showed
  the lower half of a sentence, or of a turn's "Worked for 12 s"). At
  its end the page takes that line off whole: it clips the transcript
  from its top to the foot of the line the edge runs through
  (`trimTop`, a `clip-path`), so every line shows whole or not at all.
  Nothing moves, and the end stays at the box, with one exception: a
  line that stands above the edge by no more than the 4 px within which
  the transcript already counts as at its end is made whole by resting
  the transcript that much short of its end. The line a fold opened to
  the view's top is such a line; without this the next draw pushed its
  top above the view and the clip took the list's own line off. A box
  left with none of
  its lines under the edge and less than a line of itself (the foot of
  the reader's own message, of a code block) goes with them; a box that
  still has lines to show is cut as before. Once the reader scrolls
  away from the end the transcript is his to place and its edge is any
  scroller's; back at its end the line goes again.
  Rejected: a fade over the top line (the message boxes' way), which
  still shows half a line; moving the transcript to the nearest whole
  line, which lifts its end off the box; and taking lines off while he
  scrolls, where they would blink out under his hand.
- **One left edge in the box and under it**: the box's text, what its
  foot row says ("Next session", the row's note, the warning) and the
  folder icon under the box start at one edge. The chips are at the
  other end, with Send.
- **The menus** ("A menu is a popover over its chip", above). The
  model's picker has one size in every state; the other menus are as
  wide as their longest row. A list in which any row has a shape gives
  every row the slot for it, so the rows' words start at one edge. The keyboard's row is drawn by the
  page's one rule for the row the keys are on (the selection's fill and
  the mark's bar, `haskeys.css`), with no ring of its own.
- **A hint on the key line is whole or gone.** The panel's hints go
  through the page's one key line (`slk.keyline` in `page.js`): a line
  too narrow for all of them drops hints whole from its end, never a
  hint's words alone, since a key with no words says nothing. The
  session's own acts come first and stay longest; Esc, Scroll and `o`
  go first, in that order. While a session runs the options are `m`
  `p` "Model, mode".
- **The key line names `o` while it has a fold to turn.** `o` acts on
  the newest fold whole in the transcript's view, so the line says "o
  Open", or "o Fold" when that fold is open, just before Scroll, and
  says nothing of `o` when no fold is in view. The page asks again
  after his scroll, a fold he turns, a draw and a change of the
  panel's width, and draws the line again only when the answer changed.
  (The hints once kept their keys and gave up words, which left a bare
  "Esc" at 1100 px.)

Rejected: the panel as a layer over the page (the gate's layer rules
would take every key the reader types into the box as a layer's); a
question before Stop (asked of main and declined: the gate on a still
Stop is the guard, and a second key costs every stop); a panel of its
own column beside `#col-main` (its box would be in no ground part, and
the gate would hold every key typed into it); drawing the part on every
update and letting the store keep it when its HTML differs, which no
input left out of a key could break (with a 200-item session, 13 µs to
build the panel, 31 µs to build it and compare it with the last, 210 µs
to build and render it, on every update with the thread open, a cursor
move among them, where comparing the key takes 9 ns; with no session
68 ns to build: `testing.Benchmark` over `buildSessionPanel` and
`Store.SetSessionPanel` in `tools/go.sh`'s container).

Checks: `session.mjs` shoots every state at 1600, 1200 and 800 px in
light and dark, checks where the panel sits and that nothing of it is
cut, its words, stderr shown as text, and every key and gate above;
`followpage.mjs` checks that the chip and the line's Answer send slk
nothing; `TestSessionPanel_Follows...` hold the key to a pin of the open
thread, a start that waits on Slack and the Chrome row.
