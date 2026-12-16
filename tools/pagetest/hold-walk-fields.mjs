// The hold walk's other fields (holdwalk/table.mjs): every field of a
// layer, an edit and a cover, each with every last act and the first
// change that moves it, and with every change after typing (one view of
// the four, which are alike to the hold). Invented
// content.
import { fieldRows, fieldLasts, changes, cell, moves, summary, check, page } from './holdwalk/table.mjs';
import { done, deadlineIn } from './lib.mjs';

// Alone it takes about 550 s, past lib's 480 s, as the other walks do.
deadlineIn(1_200_000);

const typed = Object.entries(fieldLasts)[0];
for (const row of fieldRows.filter((r) => !r.box)) {
  const one = changes.find((c) => moves(row, c) && !c.about) || changes.at(-1);
  for (const last of Object.entries(fieldLasts)) await cell(row, last, one);
  for (const change of changes.filter((c) => c !== one && !c.alike)) await cell(row, typed, change);
}
summary('the fields');
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
