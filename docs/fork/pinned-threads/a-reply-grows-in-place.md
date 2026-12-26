### A reply grows in place (T3 Code's streaming text, the page)

slk draws the text that is still coming again at each of its pieces
(the two sections above), and the page put what slk drew in the place
of what it showed: a new element for the whole text, up to twenty times
a second. Words he had selected in the reply were dropped at the next
piece, a code block he had scrolled sideways went back to its start,
and a paragraph that had just started looked like one that had stood
there for seconds. The text now grows in place, as T3 Code's streaming
reply does.

**The page makes the text it shows what slk drew** (`grow` in
`assets/session.js`; `slk.keyed` hands it a text whose HTML changed,
where it would put the new element in). It walks the two node by node:
a node both have stays the node it was, a run of characters takes the
characters that came, a node of another kind takes the old one's place,
and what is new is put in after the last. So every block above the one
that grows is the element it was, where it stood, and the block that
grows is the element it was too. A selection in the text, a code block
scrolled sideways and a block's Copy button are his through every draw.
The text's whole line takes its place the same way: when it says the
text as it came, the one change is that the element no longer says it
is coming.

**A block that starts fades in, once**: opacity alone from nothing to
whole, 600 ms, easing out, as T3 Code's does, and in one step with
reduced motion set. That is a block put in after the text's last, and
each block of a text that starts in a draw. Words that join a block do
not fade, nor a list item or a table row that joins one, nor a block
that takes another's place ("1" is a paragraph until the next piece
makes it a list): nothing he has seen goes dark. A text the panel
first draws with words in it (a thread he opens, a reload) fades
nothing. There is no caret at the text's end; T3 Code has none.

**A table is drawn once it is a table** (`comingShown` in
`gui/sessioncoming.go`). A table is two lines before it is one: its
head, a line of bars, and the rule row under it. Drawn as they came, the
head stood as a line of bars in the text's ink until the rule row was
whole, and then jumped into a table, its words moved and in bold.
While a text comes, slk draws it without its
last line when that starts with a bar and may be a table's head, and
without the rule row under that head while the row is being written.
The table is then there in one step, with its head, as a block that
starts, and fades in like every other. What is held shows as the text
it is at the first character that makes it no table (a line under the
head that is no rule row, a blank line) and when the text ends or its
turn is interrupted there. A row of a table that stands is not held,
nor a bar in a code block (a block ends at a fence of the character
that opened it, at least as long), and a text whose lines end in CRLF
is held as one whose lines end in LF. A text that starts with a table
has no element until the table is there. The line of what runs now
says "Writing" through all of it. The kept HTML of "The session panel
renders a text once" is by the text as it is drawn, so a draw while a
head is held renders nothing.

Nothing else is held back: not a backtick, not two asterisks. This is
in Go, where the text is rendered, and the page knows nothing of it.

**A code block that is still being written has no Copy.** The button
shows once the text has gone on past the block or the text is whole.
The style sheet alone says which block that is, while the text comes:
a code block that is the last element of what it is in, with each thing
it is in (an item of a list, a list, a quote) the last element of what
that is in, up to the text. So a block being written in a quote or in
an inner list has no Copy, and a finished one in a list's first item
has it once a second item follows.

**The line of what runs now says "Writing" while a text comes**, and
"Thinking" between texts (`sessionNowHTML`): the same line, the word
alone changes. "Thinking" under words that arrive said the wrong thing.
While Claude Code's Write tool runs the line says "Writing" and the
file after it, as every tool's line names what it acts on: the word
alone is a text.

The fold and the button to the transcript's end are those of "A turn's
work folds under its line". The text that comes stands after the fold
from its first piece. A call after it leaves it there; when a second
text starts, the first is work and stands in the fold above the call's
line, at the place it had. To a reader who scrolled up, the text that
grows is one new line however many pieces it takes.

The fake has two prompt words for this: "write slowly" writes a reply
of every kind of block over seconds, a wait before each piece, and an
interrupt ends it in the middle as a real session's did; "write between
calls" writes a text, a call and a second text.

Measured and rejected: T3 Code's way, the block that changed drawn
again at each piece and the blocks above it kept. Run through the same
check it fails 4 of its 23 rows: a selection in the block that is being
written is gone at the next piece, a code block scrolled sideways while
it is written is back at its start at the next piece, and the block is
a new element at every piece. Keeping its nodes is one function.

Limits.

- Marks that are half written, but for a table's, show as they are
  until the piece that closes them. Measured at a real reply's piece
  sizes: when two asterisks close, the word they mark moves 12.9 px to
  the left in its line (the asterisks go) and turns bold; when a
  backtick closes, its word moves 3.8 px left and 2 px down; "1" is a
  paragraph for a piece before "1. " makes it a list, which stands
  4 px higher. The words before the mark and every other line do not
  move. In the captured session's 30 pieces (its sizes; no asterisks
  and no table in it) a backtick stood open after 4, never more than 2
  in a row: one or two draws.
- A table written with no bar at the start of its lines is not held,
  nor a table in a quote: its head stands as text until the rule row is
  whole, and then jumps into the table. A line of bars that is no table
  shows a line late, when the line under it has shown that. A line of
  prose that starts with a bar ("|x| is the absolute value of x") is
  off the page for as long as that line is being written, which for a
  paragraph written as one line is the whole paragraph; "Writing"
  stands meanwhile.
- A table that stands is laid out again as its rows come: a wider cell
  moves its columns by a few px.
- In a list's item written with no blank lines, words written after a
  code block are no element, so the block is still the item's last and
  has no Copy until the list goes on or the text is whole.
- When a second text starts after a call, the page pairs the
  transcript's lines by their place: the element that was the first
  text becomes the second, and the first is drawn new inside the fold.
  It looks the same and stands where it stood, but at that one draw a
  selection in the first text is dropped and a code block of it that
  he scrolled sideways is back at its start.

Checks: `tools/pagetest/session-coming.mjs` replays a reply piece by
piece from frames `internal/ui` writes
(`TestSessionComingFixtures_ShowTheirStates`): the elements' identity
and place at every draw, a selection through twenty-one draws, a
sideways scroll through ten, that each text after a draw is node for
node the frame built whole (the first text in order, then every state
to every other in a shuffled order), the fades as started and at set
times, no fade with reduced motion or after a reload, Copy at the
text's top, in an inner list and in a quote, the word and the place of the line of what runs now, a text then a call then a text,
the transcript's end and its button, a turn interrupted in the middle
of a text, no line of bars in any draw and the table as a block that
starts, a block that takes another's place, and where the words stand
before and after a mark closes. `internal/gui`'s
`TestRenderSessionPanel_TheLineOfWhatRunsNowSaysWritingWhileATextComes`,
`TestRenderSessionPanel_ATableThatComesIsHeldUntilItsRuleRowIsWhole`
(at every character of a reply),
`TestRenderSessionPanel_ATableWhoseLinesEndInCRLFIsHeld`,
`TestRenderSessionPanel_ALineOfBarsThatIsNoTableIsDrawnAsText` (the
fences among its cases) and
`TestSessionTexts_ADrawWithAHeldTableEqualsAFullBuild`;
`tools/claude-host/test_host.py` for the fake's two words.
