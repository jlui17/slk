### A commit sends the lines that changed

A piece of a reply changes one line of the transcript, and slk sent the
whole part for it: up to twenty times a second the page took in and
parsed 800 KB in a long session. slk draws the part with a comment
(`PartLine`) before, between and after the transcript's lines, each
whole HTML by itself: a message with its turn's line and the work folded
under it, a text, a run of calls. A commit of the session's part goes
out as the lines that are not those of the part before it, with how many
before and after them are, and the part's HTML around them
(`changedLines` in `gui/partlines.go`). The page keeps each line's parsed
nodes and puts the new ones among them (`partContent` in
`assets/page.js`), so the panel's code gets what a parse of the whole
part gives, as before.

What keeps it right:

- **What it is a change from** is named: the commit that last set the part
  (`from`). A page that has not taken that commit cannot tell from the
  lines themselves that one is missing, and each later change would build
  on the wrong ones until slk sent the part whole. So it applies nothing
  of it and asks for a snapshot (`missed` in `pull`). No way for a page to
  lack one is known: it applies every commit in order, and one too far
  behind, or of another slk, gets a snapshot. The count of the lines was
  not enough to name: a line that changed leaves it as it was.
- **A snapshot** sends every line, by the same form.
- **A commit taken twice** gives the same: a line before or after those
  that changed is the same line in the part before and after it. The page
  asks again for a commit whose apply failed.
- **A page loaded from an older slk** stays open when slk is updated and
  knows no lines. So a page asks for them (`lines=1`), and one that does
  not gets every part whole.
- **Only the session's part is cut**, by slk, and the page looks for the
  comment in no part. A text of his or claude's that says the comment is
  escaped as every `<` in it is.

What it does and does not save, for a part of 580 KB in 200 lines:

- A piece of a reply is 5 KB, not 580, and slk takes 0.65 ms to work it
  out (it keeps each commit's parts whole in its log and does so as it
  answers, off the app's loop) where sending it whole took 0.43. With an
  800 KB transcript the page takes 14.6 to 17.1 ms for it where it took
  22.1 to 24.4, its longest task 7.9 to 9.7 where it was 10.9 to 16.1.
- **A running turn with work under its line is one line**, which says how
  long the turn has run: it is sent again each second and with each call,
  288 KB as JSON for a part of 250. The text that comes at the turn's end
  is a line of its own, 2.5 KB there, and only the first piece of it in
  each new second has the turn's line with it.
- **At the most items the panel shows (200)**, the first leaves as one
  comes, and no line is where it was: each new item sends them all, once.
- Over five turns of the real slk with short replies, 1.84 MB went out as
  lines where the parts whole were 3.10: 41% less, not 99.
- A whole part of 800 KB (a snapshot, a thread opened) costs the page 8.1
  to 8.6 ms to parse line by line, where one parse of it takes 7.6 to 7.7.

Rejected, both by argument and neither measured: a change by characters,
which leaves the page the whole text to parse; and the page finding what
changed by itself in the whole text, which needs the same comments and
still has slk send it all.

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
