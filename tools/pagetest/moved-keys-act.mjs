// After slk moves anything with no press of his, the page says nothing
// about it and holds no key: his next key does what that key does in the
// place the keyboard is (page.js, admit and choice.follows). Each kind of
// move slk makes by no one's request (holdwalk/table.mjs, changes: a view
// over the conversation, another conversation, another workspace, a
// thread opened, closed and changed, the window narrowed, every part
// drawn again), from each place his keys can be (a channel message, a
// thread message, the reply box and the channel box, both with text
// typed), and then: a form slk opens and closes, a layer of his with the
// conversation changed under it, the message his keys are on taken out, a
// key in slk's terminal, the page loaded again after slk moved, slk
// started again, and a request of his that crossed slk's move (slk
// refuses it, its sender says slk's words, and his next key acts).
//
// "Says nothing": the words the page once held his keys with ("Keys
// held", "slk moved on its own", "The page moved", "Go on") are nowhere
// on the page, and no send is refused. "His next key acts": in a field,
// a letter goes into that field; with a layer on top, Esc closes it; on
// a message, j or k moves the selection; in a view, Ctrl+P opens Jump.
// Invented content.
//
//   node tools/pagetest/moved-keys-act.mjs   (tools/page-test.sh runs every check)
import crypto from 'node:crypto';
import { check, page, reset, caughtUp, reload, changes, said, nextKey } from './holdwalk/table.mjs';
import { state, s, js, until, isOpen, sel, P, partNames, openForm } from './layers/setup.mjs';
import { done, sleep } from './lib.mjs';

// The places his keys can be before slk moves.
const starts = [
  { name: 'on a channel message', enter: () => sel('c-5.0') },
  { name: 'on a thread message', thread: true, enter: () => sel(`m-${P}`) },
  { name: 'in the reply box, typing', thread: true, enter: async () => { await page.click('#box'); await page.type('on it'); } },
  { name: 'in the channel box, typing', enter: async () => { await page.click('#col-chan textarea'); await page.type('on it'); } },
];
// one walks one cell: the start, slk's move, what the page says, his key.
async function one(start, move, probe) {
  const from = s.posts.length;
  await start.enter();
  await sleep(150);
  await move();
  await caughtUp();
  await sleep(300);
  const words = await said();
  const key = await nextKey(probe);
  await sleep(150);
  const after = await said();
  const refused = s.refusedStale.filter((b) => s.posts.indexOf(b) >= from).map((b) => b.type);
  return { ok: !words.length && !after.length && key.acted && !refused.length, words, after, refused, key: key.key, at: key.at, now: key.now };
}

// ---------- Every move slk makes by no one's request ----------
for (const change of changes.filter((c) => !c.about)) {
  const cells = [];
  for (const start of starts) {
    if (change.start && change.start.thread === false && start.thread) continue;
    await reset(change.start || {});
    const got = await one(start, () => change.run({}), change.view ? 'jump' : '');
    cells.push({ start: start.name, ...got });
    console.log(`INFO ${change.name}, his keys ${start.name}: ${got.words.length || got.after.length ? `the page says ${JSON.stringify([...got.words, ...got.after])}` : 'nothing said'}; his next key ${got.key} ${got.ok ? 'acts' : 'DOES NOT ACT'} (${got.at.field ? `in the field ${got.at.field}` : got.at.layers.length ? `in the layer ${got.at.layers.at(-1)}` : `on ${got.at.selected || 'no message'}`})`);
  }
  check(`${change.name}, his keys ${cells.map((c) => c.start).join('; ')}: the page says nothing of it, and his next key acts where the keyboard is`,
    cells.length > 0 && cells.every((c) => c.ok), cells.filter((c) => !c.ok));
}
await reset();

// ---------- A layer slk opens, and closes ----------
{
  await reset();
  const opened = await one(starts[0], async () => openForm());
  check('slk opens an app\'s form by itself, his keys on a channel message: the page says nothing of it, and his next key acts where the keyboard is', opened.ok, opened);
  await reset();
  openForm();
  await caughtUp();
  await sleep(300);
  const closed = await one({ enter: async () => {} }, async () => { state.form = ''; s.push('form'); });
  check('slk closes the form it had opened: the page says nothing of it, and his next key acts where the keyboard is', closed.ok, closed);
}
// A form slk opens while he types in a box. The form's own toast says
// it is open and that his next key goes to it (forms.js); the page says
// nothing of slk moving. His next letter puts the cursor in the form's
// first field and is typed in neither the box nor the form, and his Esc
// then closes the form: the page is not left with a layer on top that
// his cursor is outside of and his Esc does not close.
{
  await reset();
  await starts[2].enter();
  await sleep(150);
  openForm();
  await caughtUp();
  await sleep(300);
  const state0 = () => js(`(() => { const a = document.activeElement; const top = slk.top(); return { top: top?.name || '', cursor: a?.id === 'box' ? 'the reply box' : top?.el?.()?.contains(a) ? 'the ' + top.name : a?.tagName || '', box: document.getElementById('box').value, field: top?.el?.()?.contains(a) ? a.value ?? '' : null, toasts: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.textContent) }; })()`);
  const words = await said();
  const before = await state0();
  await page.key('z');
  await sleep(150);
  const after = await state0();
  await page.key('Escape');
  await sleep(300);
  const closed = await state0();
  console.log(`INFO slk opens a form while he types in the reply box: ${JSON.stringify({ words, before, after, closed })}`);
  check('slk opens an app\'s form while he types in the reply box: the page says nothing of slk moving, the form\'s own toast says his next key goes to it, his next letter puts the cursor in the form and is typed in neither the box nor the form, and his Esc then closes the form',
    !words.length && !(await said()).length && before.top === 'form' && before.cursor === 'the reply box' && before.toasts.some((t) => /is open\. Your next key goes to it; Esc closes it\.$/.test(t))
    && after.top === 'form' && after.cursor === 'the form' && after.box === 'on it' && after.field === '' && closed.top === '' && closed.box === 'on it', { words, before, after, closed });
}
// ---------- A layer of his, the conversation changed under it ----------
{
  await reset();
  const got = await one({ enter: async () => { await sel('c-5.0'); await page.key('?'); await until(() => isOpen('all-keys')); } }, async () => {
    Object.assign(state, { conv: 'C2', view: '' });
    s.push('channel-head', 'channel', 'channel-box');
  });
  check('All keys open, slk switches the conversation under it: the page says nothing of it, and his Esc closes All keys', got.ok && got.key === 'Esc', got);
  const then = await nextKey();
  check('and his key after that acts in the conversation slk switched to', then.acted, then);
}
// ---------- The message his keys are on, taken out ----------
{
  await reset();
  const got = await one(starts[0], async () => { state.drop.add('c-5.0'); s.push('channel'); });
  check('slk no longer shows the message his keys are on: the page says nothing of it, and his next key acts where the keyboard is', got.ok, got);
}
// ---------- A key in slk's terminal ----------
{
  await reset();
  await page.click('#box');
  await page.type('on it');
  const got = await one({ enter: async () => {} }, async () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() - 5000 }); });
  check('a key in slk\'s terminal, from before he typed in the page, shows another thread as he types: the page says nothing of it, and his next letter goes into the box', got.ok && got.key === 'z', got);
}
// ---------- The page loaded again after slk moved ----------
{
  await reset();
  await sel(`m-${P}`);
  state.th = 'other';
  s.push('head', 'thread', 'box');
  await caughtUp();
  await reload();
  await caughtUp();
  const words = await said();
  const key = await nextKey();
  check('slk shows another thread and the page is loaded again: the new page says nothing of it, and his first key acts', !words.length && key.acted, { words, key });
}
// ---------- slk started again ----------
{
  await reset();
  await sel('c-5.0');
  for (const n of Object.keys(s.versions)) delete s.versions[n];
  s.process = crypto.randomBytes(8).toString('hex');
  s.place = 0;
  s.commits = [];
  s.version = 0;
  state.th = 'other';
  s.push(...partNames, { by: '' });
  await until(() => js(`(document.querySelector('#thread .msgs')?.dataset.thread || '') === 'C1/1796299000.000100'`), 4000);
  await sleep(300);
  const words = await said();
  const key = await nextKey();
  check('slk starts again and shows another thread: the page says nothing of it, and his next key acts', !words.length && key.acted, { words, key });
}
// ---------- His request crossed slk's move ----------
{
  await reset();
  await sel('c-5.0');
  const from = s.posts.length;
  // slk moves, and the page hears of it 900 ms later: his key in between
  // names the place slk has left.
  s.slowCommits = 900;
  state.th = 'other';
  s.push('head', 'thread', 'box');
  await page.key('U');
  s.slowCommits = 0;
  await caughtUp();
  await sleep(1200);
  const stale = s.refusedStale.filter((b) => s.posts.indexOf(b) >= from).map((b) => b.type);
  const words = await said();
  const key = await nextKey();
  console.log(`INFO his request crossed slk's move: slk refused ${JSON.stringify(stale)}; the page says ${JSON.stringify(words)}`);
  check('his key crosses slk\'s move and slk refuses its request as it does: the request\'s sender says slk\'s words, once, the page says nothing else, and his next key acts',
    stale.length === 1 && words.length === 1 && /^slk moved; nothing was sent\.$/.test(words[0]) && key.acted, { stale, words, key });
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
