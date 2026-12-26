// A form slk opens of its own accord takes the cursor at his next key
// (forms.js says so in its own toast; the key is typed nowhere); when slk
// closes it, the cursor goes back to where it was before the form opened
// (giveFocusBack), as if the form had never had it. Two ways in: the form
// opens over his reply box, and the form opens just after slk moved the
// channel on its own.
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

const cells = [
  ['the form opens over his reply box', async () => {}],
  ['the form opens just after slk moved the channel on its own', async () => {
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
  await page.key('k');
  await sleep(150);
  const inForm = await here();
  state.form = '';
  await slkSends('form');
  const after = await here();
  const box = await js("document.getElementById('box').value");
  check(`${name}: his next key puts the cursor in the form and is typed nowhere, and once slk closes it the cursor and his keys are in the reply box again`, inForm.top === 'form' && inForm.inTop && after.on === 'box' && after.keys.startsWith('box|') && !after.top && box === '', { inForm, after, box });
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press
