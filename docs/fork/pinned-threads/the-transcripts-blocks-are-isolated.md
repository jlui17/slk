### The transcript's blocks are isolated

While a mark turns, Chrome walks every element that shares its stacking
context before each frame it draws. The spinner in the panel's head
shared one with the whole transcript: with 13,000 elements in it the walk
took 3 ms of every frame, 5 to 9 frames for one letter typed, for as long
as claude worked. An idle page draws no frame for the spinner, so there it
cost nothing. Each block of the transcript has a stacking context of its
own (`session.css`, `.sp-scroll > *`), as each message of a stream has
(`page.css`), and the walk takes 0.06 ms. `panel-spinner-walk.mjs` holds
it.

Rejected, each measured twice on the same page beside an untouched
baseline: the isolation, `contain: paint` or `will-change` on the
transcript, the head or the spinner (no change, 2.7 to 3.7 ms), and
`contain: paint` on the blocks (0.06 ms, but it cuts what stands outside a
block, as the ring beside a message of his being sent does).

Text near a table or code block that scrolls sideways is antialiased by a
hair differently than before (at most 14 levels of 255, most by one): it
now matches the text of a transcript with nothing that scrolls sideways.
