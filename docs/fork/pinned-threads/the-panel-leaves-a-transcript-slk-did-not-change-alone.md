### The panel leaves a transcript slk did not change alone

The panel draws after every batch of parts slk sends, whatever they are
of: a letter typed in the thread's box asks slk how it will read, and
the answer is a batch. Each draw copied the whole transcript out of the
part and compared it, line by line, with what shows. `draw` in
`assets/session.js` now passes the transcript by while what shows is
this very drawing of slk's (`talkOf`) with nothing of his in it.

What makes it draw the transcript again, and nothing else does: slk sent
the part again (a new element, `slk.part('session')`), the panel shows
another thread, a new session's transcript in place of the stopped
one's, or shows again after it was closed, or a message of his
that slk has not drawn yet is in the transcript (`sent`), at every draw
until it has gone. What the page changes in the transcript itself (a fold
he turned, a turn that folds as it ends, a line's cut words) it changes
where it stands, so a draw had nothing to put back.

Rejected: comparing the part with the last one by its text. A piece of a
reply changes it each time, so it would cost most when it helps least.

When slk did change the transcript, the draw copies only the lines slk
sent anew ("A commit sends the lines that changed"). The panel
knows which of slk's lines each line it shows was drawn from (`lineOf`),
and one slk did not send again stays the element it is, with the fold he
opened, the words he selected and a code block's scroll, wherever it now
stands: `slk.keyed` takes an element that already stands in its box as
it is. It matched lines without a key by their place, so in a session
longer than the panel shows, where the first line leaves as a new one
comes, every line was rewritten to the next one's text and what he had
selected went to another line. A thread the panel comes to is drawn
whole (`fresh`).
With an 800 KB transcript in 190 lines, a line that comes as the first
leaves parses 7.5 KB where it parsed 791 (both ends on the page tests'
stub), and the page takes 21.0 to 25.1 ms for it where it took 33.7 to
36.2, its longest task 9.5 to 14.0 where it was 18.4 to 21.2.
Check: `panel-draw-unchanged.mjs`.
