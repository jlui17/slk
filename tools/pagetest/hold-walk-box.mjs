// The hold walk's boxes (holdwalk/table.mjs): the channel box, by a click
// and by i, and the thread box, each with every last act the reader can
// leave in it crossed with the changes that take a box away (cross), and
// after typing with every other change. Invented content.
import { fieldRows, fieldLasts, changes, cell, summary, check, page } from './holdwalk/table.mjs';
import { done } from './lib.mjs';

const typed = Object.entries(fieldLasts)[0];
for (const row of fieldRows.filter((r) => r.box)) {
  for (const last of Object.entries(fieldLasts)) {
    for (const change of changes.filter((c) => c.cross)) await cell(row, last, change);
  }
  for (const change of changes.filter((c) => !c.cross)) await cell(row, typed, change);
}
summary('the boxes');
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
