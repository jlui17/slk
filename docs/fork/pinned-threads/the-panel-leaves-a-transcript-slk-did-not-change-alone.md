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
Check: `panel-draw-unchanged.mjs`.
