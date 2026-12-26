// His press into a view slk showed under him acts at the first try: his
// keys in the thread, slk shows the Drafts view (or an app's Home) over
// the channel's column; the page says nothing of slk moving, and his
// press on a row of the view acts: his keys are in the view (on an
// app's Home, in the question its button asks). Before, the page held
// that press under a notice until he had looked at the view. Every
// part and target: pressinto/walk.mjs (run by press-into.mjs). Invented
// content, the stub of layers/setup.mjs.
import { reset, caughtUp } from './holdwalk/table.mjs';
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { page, js, state, sel, R, showView } from './layers/setup.mjs';

deadlineIn(300_000);
state.refuse = () => false;
const VIEWS = [
  { name: 'the Drafts view', view: 'drafts', row: '.vin .vrow[data-key="Dr1"] .body p', keys: 'channel' },
  { name: "an app's Home", view: 'apphome', row: '.vin .hrow[data-key="acts/close-all"]', keys: 'layer apphome-confirm' },
];
const NOW = "(() => ({ keys: keyboardAt().focus.part, said: document.body.innerText.match(/Keys held|on its own/g) || [] }))()";
const rows = [];
for (const v of VIEWS) {
  Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
  await showView('');
  await reset({ thread: true, w: 1440 });
  await sel(`m-${R}`);
  await showView(v.view);
  const r = { view: v.name, keys: v.keys, refused: '' };
  try {
    await page.click(v.row, { scroll: true });
  } catch (e) {
    r.refused = String(e.message).slice(0, 100);
  }
  await sleep(300);
  await caughtUp();
  Object.assign(r, { now: await js(NOW) });
  console.log('INFO', JSON.stringify(r));
  rows.push(r);
  await page.key('Escape');
}
for (const r of rows) {
  check(`${r.view}: slk shows it under his keys in the thread; the page says nothing of slk moving, and his first press on its row acts: his keys are in ${r.keys === 'channel' ? 'the view' : 'the question the row asks'}`,
    !r.refused && !r.now.said.length && r.now.keys === r.keys, r);
}
done();
// page-test: gate areas=hold-press
