// A form slk opens of its own accord takes the cursor when he ends its
// hold (page.js, holdTarget); when slk closes it, the cursor goes back to
// where it was before the form opened (giveFocusBack), as if the form had
// never had it. Two ways in: the form opens over his reply box, and the
// form opens while another hold already has the cursor on its banner.
// Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js } from './layers/setup.mjs';
import { done, sleep, fixture } from './lib.mjs';
import fs from 'node:fs';

const formHTML = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const here = () => js("(() => { const a = document.activeElement; return JSON.stringify({ on: a === document.body ? 'the body' : a.id || a.className, top: slk.top()?.name || '', inTop: !!slk.top()?.el?.()?.contains(a), keys: JSON.parse(slk.keysIn()?.focus || '{}').field || '' }); })()").then(JSON.parse);
const slkSends = async (...parts) => {
  s.push(...parts, { by: '' });
  await caughtUp();
  await sleep(200);
};
const endHolds = async () => {
  for (let i = 0; i < 4 && (await js('slk.holding()')); i++) await page.endHold();
};

const cells = [
  ['the form opens over his reply box', async () => {}],
  ['the form opens while slk\'s move of the channel holds his keys', async () => {
    state.conv = 'C2';
    await slkSends('channel-head', 'channel', 'channel-box');
  }],
];
for (const [name, before] of cells) {
  await reset({ thread: true });
  await page.click('#box');
  await sleep(150);
  await before();
  state.form = formHTML;
  await slkSends('form');
  await endHolds();
  const inForm = await here();
  state.form = '';
  await slkSends('form');
  await endHolds();
  const after = await here();
  check(`${name}: after its hold the cursor is in the form, and once slk closes it the cursor and his keys are in the reply box again`, inForm.top === 'form' && inForm.inTop && after.on === 'box' && after.keys.startsWith('box|') && !after.top, { inForm, after });
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
