// His press into a view slk showed under him gets in once he has seen
// it: his keys in the thread, slk shows the Drafts view (or an app's
// Home) over the channel's column, and he ends that hold. His press on a
// row of the view holds ("The page stops again when your keys go
// there"); he ends that hold and presses the row again, which acts: his
// keys are in the view and nothing holds. Before, every press held again
// with the same banner, his keys still in the thread, so he could get in
// only by a key (keysToColumn took nothing for a column a view covers).
// Every part, target and pointer: pressinto/walk.mjs (run by
// press-into-columns.mjs, press-into-views.mjs and
// press-into-other-parts.mjs). Invented
// content, the stub of layers/setup.mjs.
import { reset, caughtUp } from './holdwalk/table.mjs';
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { page, js, state, sel, R, showView } from './layers/setup.mjs';

deadlineIn(300_000);
state.refuse = () => false;
const VIEWS = [
  { name: 'the Drafts view', view: 'drafts', row: '.vin .vrow[data-key="Dr1"] .body p' },
  { name: "an app's Home", view: 'apphome', row: '.vin .hrow[data-key="acts/close-all"]' },
];
const NOW = "(() => ({ held: slk.holding(), keys: keyboardAt().focus.part, banner: (document.getElementById('held')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 200) }))()";
const rows = [];
for (const v of VIEWS) {
  Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
  await showView('');
  await reset({ thread: true, w: 1440 });
  await page.endHold();
  await sel(`m-${R}`);
  await showView(v.view);
  const r = { view: v.name, presses: [] };
  for (let i = 0; i < 2; i++) {
    let refused = '';
    try {
      await page.click(v.row, { scroll: true });
    } catch (e) {
      refused = String(e.message).slice(0, 100);
    }
    await sleep(300);
    await caughtUp();
    r.presses.push({ refused, ...(await js(NOW)) });
    if (!refused) break;
    await page.endHold();
  }
  console.log('INFO', JSON.stringify(r));
  rows.push(r);
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  await page.key('Escape');
}
for (const r of rows) {
  const last = r.presses[r.presses.length - 1];
  check(`${r.view}: slk shows it under his keys in the thread and he ends that hold; his press on its row, after at most one more hold he ends, acts: his keys in the view, nothing held`,
    !last.refused && !last.held, r);
}
done();
