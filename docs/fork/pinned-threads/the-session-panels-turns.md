### The session panel's turns (T3 Code's "Working for 12s")

Each of the reader's messages has one line of work under it, as T3 Code
has its "Working for 12s" header: "Working for 12 s" while the work
runs, counted on each second, standing still at how long it had worked
while it waits on an ask (the header's word and the ask's card say that
it waits; a third "Waits for you" in one view said nothing more), and
at the same place once it ended "Worked for 12 s", "Interrupted after
3 s" or "Failed after 1 min 2 s: …". The line is there from the first
moment, so the end of the work adds no line.

- **A line belongs to a stretch of work** (`sessionTurnsOf`,
  threadpage_sessionitems_fork.go): what the session did between one of
  his messages and his next, or the turn's end. A message he sends
  while a turn runs ends the stretch above it and starts one, so no
  message of his is followed by two lines, and none of the work stands
  under no line. A line that says background work ended ("Background
  command finished: …") starts a stretch as his message does: the turn
  Claude Code starts for it stands under that line, and the line itself
  is in no fold. Where slk lost the session a stretch ends too.
- **What a line says once its stretch ended**: a turn of one stretch
  says what Claude Code said of the turn ("Worked for 12 s", how it
  ended and why); a stretch his next message ended says the time
  between the two messages; a turn's last of several says the time
  from his message to the turn's end, with how the turn ended
  (`claudesession.TurnEndAfter`); one whose end slk never saw (its
  process went, or slk was away) says "Worked" and no time.
- **The transcript keeps where the turn began** (`claudesession`,
  turn.go): a turn runs while the session works or waits on an ask,
  from the act or event that set it working (the reader's prompt, or
  claude's first line of a turn it starts by itself) to its result. It
  keeps the turn's first item and when it started (`Turn`), and the
  turn's end keeps how far back that item is (`Item.Span`). That is
  how a line knows that the stretch under his message is in a turn
  that began earlier, and where a turn with no message begins.
- **A turn slk did not see start** (a session taken up after a
  restart, a turn the host's replay tells of) says "Working", with no
  time: the host's events carry no time of their own, and a replay
  comes all at once when slk is back. It goes on under the line of the
  stretch slk kept: his message still has one line.
- **A turn that failed says why once, in words.** Its line has the
  failure's mark, as a failed call has: a triangle and the words in
  amber (`claudesession.TurnFailed`), cut at the line's end and whole
  in its title. T3 Code writes it in red; here no meaning is on red,
  and none on colour alone. The reason is claude's own sentences when
  the result has them, else what the result's kind means, else the
  error claude reported in the turn, each said as a person would
  (`errorWords`: "the rate limit was reached", never `rate_limit`).
  The line keeps its reason open and shut, so its width does not
  change, and an error under it that says no more than that reason is
  not drawn (`sessionSaidByLine`: the error's words after its colon
  are the line's reason); an error that says anything else is drawn,
  and so is every error while the turn runs, whose line gives no
  reason yet. A failed stretch that is that one error is its line
  alone, with no chevron.
  No recorded real session has a failed turn; the shapes are Claude
  Code's own types (an error's code on the assistant line, a result of
  the kind "success" with `is_error`, or a kind such as
  `error_max_turns`).
- **The time has a space before its unit** ("12 s", "1 min 5 s"), as
  every age T3Slack writes has ("12 min", "18 h"), where T3 Code writes
  "12s": one spelling within the page.
- **The page writes the time, slk's clock ruling.** The line carries
  when the stretch started (`data-since`, Unix seconds) and the
  transcript's box when slk drew it (`data-now`). session.js writes how
  long that is, each second and after each draw, in slk's words
  (`claudesession.Took`: "12 s", "1 min 5 s"), by its own clock when that
  agreed with slk's to within 90 s as the drawing came: a page whose
  clock is elsewhere shows how long it was at slk's drawing, and slk
  draws again at each of the session's lines. The line had slk's clock
  and figure in it, so the first piece of a reply in each new second
  sent it again with the whole turn's work, which is one line with it.
  With 250 calls in the turn that piece now has the page parse 7.6 KB
  and copy 2 elements, where it parsed 143 KB and copied 2,507.
  The time is no part of what the click guard knows the line by
  (`slk.identity`): with it in, the line moved once a second, and a click
  on it in the next 400 ms was answered "The page moved. Click again."
  The line's other words are part of it: it moves once when the turn
  starts to wait for him, and once when it ends, as a press folds it then.
- A turn that ended well in under half a second did no work to time (a
  command Claude Code answers itself: `/context` in a session of
  2.1.355 run for this, `duration_ms` 317, `num_turns` 0), and "Worked
  for 0 s" said it had: its line says "Worked". The fake claude answers
  at once, so it says its turn took 12 s longer than it did
  (`TURN_MS`), and its recordings in `internal/claudesession/testdata`
  say the same.
- **slk's own words on the session are no line of work**
  (`SessionItemInfo`: "40 lines while slk was away are not shown."):
  the line's quiet words with no rule. The rule is the mark of a line
  of work.

Limits: what comes outside a turn with nothing that started it (a
background agent's lines between turns) has no line, and stands open.
While slk waits for the host's word on a session it restored, the work
it kept is folded under "Worked"; it opens again when the host says
the session runs.

Measured and rejected: one line for a whole turn (the work after his
message in the middle of a turn then stood under no line and never
folded, and with two messages the line counted under the first while
the work came under the second); the time as a line after the turn's
reply (it came only at the end, and a running turn said "Working" with
no time); and a figure counted by the page alone from its own clock (a
page on another machine, or one whose clock is off, would count a
wrong time with nothing to say so).

Checks: `internal/claudesession`'s `TestTurn_*` and
`TestTranscript_AFailedTurnsReasonIsTheErrorClaudeReported`;
`internal/ui`'s `TestSessionPanelOf_EachStretchOfWorkHasItsLineUnderHisMessage`
and its neighbours; `internal/gui`'s `TestSessionTurns_*`;
`session-stream.mjs` (the line's place and words in every frame, an
ended, an interrupted and a failed turn, his message in the middle of
a turn, the count on a page whose clock is slk's and on one whose
clock is not).
