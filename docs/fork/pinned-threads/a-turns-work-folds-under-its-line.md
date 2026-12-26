### A turn's work folds under its line (T3 Code's "Worked for 12s")

When a stretch of work ends, all of it but its reply folds under its
line, as T3 Code folds a finished turn under "Worked for 12s": the
transcript then reads as his message, "Worked for 12 s" and the reply.
A click on the line, or `o`, opens the work under it, every line where
it stood while the work ran. A line with nothing under it goes.

- **slk draws the fold** (`sessionTurnsAt`, `sessionTurnFoldHTML`,
  sessionturns.go): the line is the `summary` of a `details` whose
  body (`.sp-turnwork`) holds the stretch's lines. The text after its
  last call is the reply and stays out, from the moment it arrives, so
  the reply is one element while the work runs and after it (a text
  that a call then follows goes into the fold, as a new element at the
  same place: a selection in it is lost). The line that says what runs
  now is the transcript's last line, after the reply, and the line of
  what runs in the background is after that: both are outside the fold.
- **Calls that failed under a shut line are a count on the line**:
  "Worked for 12 s", then a triangle and "1 failed" in amber, then the
  chevron, the mark a row of calls has for the same thing. The call is
  in its own row when the line is open. A failed turn's line counts
  none: it is the failure's amber already, and what failed is under it.
- **While the stretch runs the fold is open and does not fold**
  (`data-live`): its line has no chevron and takes no click. A line
  that takes no press takes no keyboard: a running line and a line
  drawn gone are no Tab stop (`tabindex="-1"`, which goes in the draw
  that makes the line one that opens), and a click on one leaves the
  keyboard off it (session.js), so the ring is never on a line while
  the key line says `o` opens another. A turn he
  interrupted is drawn open while it is the newest (`data-stopped`):
  what it was doing when he stopped it is what he looks for. He can
  fold it.
- **An ended stretch's line shows its chevron at rest**, right after
  what it says, as T3 Code's "Worked for 12s" line does: the shut line
  is all there is of the work, so it says that it opens. A call's line
  shows its chevron under the pointer, under the keys and while open.
- **The line's box is a call's**: its words and chevron, 4 px wider at
  the left and 6 px at the right, so the focus ring has one shape on
  every line that opens and stops before the rule. The rule is the
  fold's own ground across the line's middle, and the line's box
  covers it with the panel's ground to 5 px past its right edge
  (session.css).
- **The page folds the work when the stretch ends** (`settleTurns`,
  `foldTurn`, session.js). The fold's element and the box of its work
  are kept through a draw (`slk.keyed`'s deep keys), so the page sees a
  fold that was running and now is not, and closes it itself. slk's
  HTML says only that the stretch ended.
- **The fold is a motion.** The `details` closes from its foot over
  180 ms while its work fades, to the height it has shut (its line,
  18 px), which the page measures first by shutting and opening it
  before anything is painted. What follows the fold rides up with it
  and rests where the motion brought it. The box of the work closes to
  nothing with the fold, the gap over it with it, and cuts what is
  under its own foot; the fold itself cuts nothing. The ring of a line the keyboard is on stands
  3 px out of the fold's top edge, and `overflow-y: clip` on the fold
  cut the ring's top edge for the 180 ms. Rejected, both measured:
  `overflow-clip-margin` on the fold (it does nothing when one axis
  alone is clipped), and a `clip-path` in the clip's place (what it
  hides still counts as the transcript's height, so at a tall
  transcript's end the reply rode up 96 px in the motion and came
  back). With
  `prefers-reduced-motion: reduce`, and when the work is out of view,
  it folds in one step.
- **A line with nothing under it goes when its stretch ends.** A
  reply that needed no work has the line "Working for 4 s" under his
  message while it comes (the line is there from the first moment, so
  no line comes in above a sentence he is reading). At the end slk
  draws that fold gone (`data-gone`, shown only while open), and the
  page folds the line away by the fold's own rules: the same 180 ms,
  the line fading as the fold closes to nothing, one step with reduced
  motion, waiting while it is in his view when he has scrolled up. The
  reply rides up by the line's room, 26 px: the line's 18 px and 8 px
  of gap that stood between it and the reply. The fold closes to 1 px
  and its foot's margin takes the rest (to -9 px), because a box with
  no height lets the gaps on its two sides fall into one, which put
  the reply 8 px too high until the motion ended. A stretch with no
  work whose turn failed or was interrupted keeps its line, with no
  chevron: it says how the turn ended.
- **In a transcript taller than the panel, at its end, the reply stays
  where it stood**: the browser holds the transcript at its end as it
  gets shorter, and what is above the fold comes down. Measured through
  the motion the reply is within half a pixel of its place (the
  scroll is whole pixels, the fold's height is not) and in it at rest.
  The top trim's 4 px of slack does not scroll while a fold moves.
  When the transcript is taller than the panel before the fold and
  shorter after, the reply stays for as long as what is left is taller
  than the panel and then rides up; no rule of its own holds it.
- **The transcript ends with the room of the line that says what runs
  now**, whether it has that line or not (session-tools.css): that
  line goes when the turn ends, and at a tall transcript's end the
  reply came down 23 px with it. It is the transcript's last line,
  under the line of the background work (`sessionItemsHTML` hands it to
  the panel apart from the lines, and the panel draws it after
  `sessionWorkHTML`): the turn's end takes the last line away and puts
  its room there, so the background line stays where it stood, at the
  draw and at rest (0 px in a short transcript and at a tall one's
  end). Rejected: that line above the background line, which read as
  the turn and then what goes on beside it, and which the turn's end
  moved up by the room (30 px) in the draw before the fold's motion.
- **The fold waits while he reads the work.** It stays open at the
  stretch's end while a line of the work is open, the keyboard or a
  selection is in the work, or he has scrolled up and the work is in
  his view. It folds when none of these holds any more (he shut the
  line and the keyboard left, the selection went, he scrolled back to
  the end), and when his next message begins a stretch. The pointer
  resting over the work does not hold it: it rests somewhere all day.
- **His message in the middle of a turn ends the stretch above it.**
  As slk draws the message, the new stretch's line comes under it, so
  the line that says what runs now stands lower by the line's room
  (21 px under a bubble the page had drawn already, as it does under
  any new line), and the work above the message folds as an ended
  stretch does: in a transcript shorter than the panel his message and
  what is under it ride up by what the fold lost (106 px in the check's
  turn); at a tall transcript's end the line that says what runs now
  stays where it stood and what is above comes down.
- **Scrolled up, with the work above his view**, the fold shuts in one
  step and the page scrolls the transcript by what the fold lost
  (`turnTo`, through `slk.ownScroll`): the line at the top of his view
  stays where it is.
- **A fold he turned keeps his choice** (`turns`, by thread and fold):
  one he opened stays open through every draw; an interrupted one he
  folded stays folded.
- **`o` turns one line** (`foldOfO`): the line the keyboard is on (its
  ring: a line he clicked or went to with Tab), or else the newest line
  in view that opens. The key line says what `o` does to that line,
  "Open" or "Fold". A line that runs and a line that is going are not
  `o`'s.

Rejected: a failed call drawn a second time under the shut line (a
failure was said twice, and `o` had to be routed round the copy); a
line that comes only with the stretch's first piece of work (it would
come in above a sentence he is reading in the middle of a reply); slk
drawing an ended fold shut, with nothing done by the page (the reply
jumps in one step, and a line he had open closes under him); boxes
that keep their children's margins in (`display: flow-root` on the
work), which would put a line up to 13 px from where it stood before
(a line's margins no longer meet its neighbour's), where plain blocks
leave an open fold's lines exactly where the flat transcript had them
(session-stream.mjs compares each frame); the line's words as text
straight in the `summary` (`slk.keyed` keeps a deep element's child
elements, not its text: "Worked for 12 s" went blank).

Checks: `internal/gui`'s `TestSessionTurnFold_*` (what is in the fold,
what stays out, the count, the gone line); `session-stream.mjs` (the
fold at the turn's end and by click and `o`, the key line's word for
`o`, the motion at set times, reduced motion, a tall transcript at its
end, one taller before and shorter after, each way the fold waits, his
next message, his message in the middle of a turn, both scrolled-up
cases, a turn with work in the background, and the line with nothing
under it in each of those); `session-sent.mjs` (his own bubble as slk
draws his message in the middle of a turn).
