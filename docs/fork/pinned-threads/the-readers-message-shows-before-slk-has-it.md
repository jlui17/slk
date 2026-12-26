### The reader's message shows before slk has it

A prompt sent from the panel's box is drawn at once, by the page, where
slk will draw it: his bubble as an outline, in the quiet ink, with a
dotted ring at its left, outside the bubble's box (session.js,
`showSent`). A filled bubble is a message slk has; the outline is drawn
inside the box, so the two are the same size, and the quiet ink on the
filled ground measured 4.47:1 in the light theme. The ring is
the one Connecting has, grey and still: slk has not said yet, and the
one thing that turns in the transcript stays the line of what runs
now. slk
records a prompt when the request reaches it and draws the session
then, so the page's bubble stands for the time between his press and
that draw; before, nothing showed for that long.

- **slk's own draw takes its place.** The page's bubble is slk's
  markup and box, so the bubble slk draws stands at the same left, top,
  width and height, and no line moves. (A message sent while a turn
  works ends the stretch above it: that work folds as slk draws the
  message, and the bubble is that much higher; see the fold.) slk counts the reader's prompts
  in the whole transcript (`Transcript.Prompts`, the part's
  `data-prompts`), and the page takes its own bubble away when that
  count has passed what it was at his press, or at slk's first draw
  after it said it took the message.
- **Its place is the one it keeps.** It stands at the transcript's end
  above the background line and the line that says what runs now. A
  prompt sent while a call runs is kept before that call in the
  transcript (`Transcript.Prompted`): the call is the last line while
  it runs, so the prompt does not move when the call is done.
- **A message that was not sent says so, and why, under its bubble.**
  When slk refuses the request (no host, no session, too long), slk
  recorded nothing: the ring goes, and a line comes under the bubble,
  ending at its right edge: a triangle, "Not sent." in amber, then slk's
  reason in the quiet ink, on as many lines as the transcript's column
  gives it (the mark's title and label hold both too). The bubble keeps
  its box (`.sp-unsent`: the outline is then on its words, and `.sp-you`
  holds the bubble and the line), no line over it moves, and those
  under it go down by that line. The words go back into the box
  (`submit`'s `giveBack`), and the key line's toast says the reason too,
  beside what he pressed. Before, "Not sent" stood at the bubble's left
  where the ring was, with the reason in the toast and the mark's title
  alone: at 760 px the toast is cut to its first words ("That thread
  is…") and goes after a while, so a refused first message said nowhere
  why, and in the narrowest panel (1100 px) the mark was wider than the
  room left of the bubble and stood up to 10 px into the transcript's
  margin. The
  message keeps its place as the session's lines come under it, and
  goes at his next message on the thread. When the host does not take
  a prompt slk had recorded, slk's own transcript has the bubble and
  its "Not sent: …" line, and the page's bubble has gone by the count.
- **It never waits for good.** When slk says nothing of the request
  for 30 s (`sendWaitMs`), the message settles as not sent, with the
  words back in the box. slk gives the host 10 s to answer
  (`sessionHostTimeout`), so that long without a word is a slk that
  started again and will not name the request.

Measured and rejected: telling that slk drew the message by counting
his bubbles in the panel. The panel shows the transcript's newest 200
items, so his oldest message leaves it as the new one comes, slk draws
as many of his bubbles as before, and the page's bubble stood beside
slk's.

Judged and rejected: the reason as a line under the bubble, which said
it a second time beside the toast and moved every line that came after.

Checks: `internal/claudesession`'s `TestPrompted_*` and
`TestPrompts_*`; `session-sent.mjs` (drawn before slk answers, the ring,
slk's bubble at the same box at 1440, 1100 and 760, sent while a call
runs and while the turn thinks, his oldest message leaving the panel, a
refusal, a failure, slk refusing the request itself, no answer in time,
the next message).
