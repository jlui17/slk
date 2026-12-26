### A commit sends the lines that changed

A piece of a reply changes one line of the transcript, and slk sent the
whole part for it: up to twenty times a second the page took in and
parsed 800 KB in a long session. slk draws the part with a comment
(`PartLine`) before, between and after the transcript's lines, each
whole HTML by itself: a message with its turn's line and the work folded
under it, a text, a run of calls. A commit of the session's part goes
out as its lines, each its HTML or, where the part before it had it, its
place there, and the part's HTML around them (`changedLines` in
`gui/partlines.go`). The page keeps each line's parsed nodes and puts the
new ones among them (`partContent` in `assets/page.js`), so the panel's
code gets what a parse of the whole part gives, as before.

What keeps it right:

- **What it is a change from** is named: the commit that last set the part
  (`from`). A page that has not taken that commit cannot tell from the
  lines themselves that one is missing, and each later change would build
  on the wrong ones until slk sent the part whole. So it applies nothing
  of it and asks for a snapshot (`missed` in `pull`), as it does for a
  commit that names a line it does not have (`lacksFor`). No way for a page to
  lack one is known: it applies every commit in order, and one too far
  behind, or of another slk, gets a snapshot. The count of the lines was
  not enough to name: a line that changed leaves it as it was.
- **A snapshot** sends every line, by the same form. One that is as the
  page has it stays the nodes it was, so a fold he opened and words he
  selected stay through it too.
- **A commit taken twice** gives the same: the page asks again for a
  commit whose apply failed, so it takes a commit's lines for those the
  next one names only once the commit is applied (`taken`).
- **A page loaded from an older slk** stays open when slk is updated, and
  knows no lines or another form of them. So a page says which form it
  reads (`lines=2`), and one that says another (`lines=1` was the first,
  which said how many lines stay at the start and the end) or none gets
  every part whole, from this slk and from an older one. A change of the
  form takes a new number.
  Until it is reloaded, a tab from before the page wrote the time shows
  a running turn's line as "Working for" with no time: the figure was in
  the line. It says "slk was updated" with a button that reloads it, and
  everything else in the part is right (`older-page.mjs`, the page of a
  commit from git on this slk).
- **Only the session's part is cut**, by slk, and the page looks for the
  comment in no part. A text of his or claude's that says the comment is
  escaped as every `<` in it is.

What it does and does not save, for a part of 580 KB in 200 lines:

- A piece of a reply is 5 KB, not 580, and slk takes 0.65 ms to work it
  out (it keeps each commit's parts whole in its log and does so as it
  answers, off the app's loop) where sending it whole took 0.43. With an
  800 KB transcript the page takes 14.6 to 17.1 ms for it where it took
  22.1 to 24.4, its longest task 7.9 to 9.7 where it was 10.9 to 16.1.
- **A running turn with work under its line is one line**: it is sent
  again with each call, 288 KB as JSON for a part of 250. The text that
  comes at the turn's end is a line of its own, 2.5 KB there. How long
  the turn has run is not in the line ("The page writes the time",
  the session panel's turns).
- Over five turns of the real slk with short replies, 1.84 MB went out as
  lines where the parts whole were 3.10: 41% less, not 99.
- A whole part of 800 KB (a snapshot, a thread opened) costs the page 8.1
  to 8.6 ms to parse line by line, where one parse of it takes 7.6 to 7.7.

Rejected: sending how many lines at the start and the end stay. At the
most items the panel shows (200) the first leaves as each new one comes,
so all between were sent, parsed and drawn again. Rejected by argument and
not measured: a change by characters, which leaves the page the whole text
to parse; and the page finding what changed by itself in the whole text,
which needs the same comments and still has slk send it all.

The fixtures (`fixture/session`) leave the comments out, and the page
tests' stub cuts a transcript at its elements and sends it as slk does.
Two things hold slk and the page together: `fixture/wire/lines.json` is
what slk itself sends, step by step, which `TestChangedLines_*` writes and
`session-lines.mjs` has the page take; and
`views/session-panel-same-after-reload` runs the real slk, a claude host
and the real page through turns whose replies come piece by piece, and
wants the panel to show the same once the page is loaded again.

Checks: `internal/gui`'s `TestChangedLines_*`, `TestSessionPanelLines_*`
and `TestServerSendsTheChangedLinesToAPageThatTakesThem`;
`session-lines.mjs`; `behavior/tests/views/page.test.mjs`.
