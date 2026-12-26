// Over every layer of the conversation and its messages, no page key
// posts or opens another layer, and over every layer of the page Cmd
// with C, A or Enter is the browser's. Each layer is opened again
// whenever a key closed it. After each key nothing may have been posted
// (but the page's housekeeping: a draft, a completion or Jump list) and
// no other layer may be open. The layers are layers/setup.mjs's; one the
// page registers that the keys checks do not walk fails here. The views'
// questions are layers-keys-views', the pinned sidebar's and a session's
// layers layers-keys-pinned's, the fields layers-keys-fields'
// (layers/keys.mjs says why they are four).
//
//   node tools/pagetest/layers-keys.mjs   (tools/page-test.sh runs every check)
import { check, done, sleep, deadlineIn } from './lib.mjs';
import { P, page, js, until, isOpen, sel, press, pageKeys, layers, closeAll, t3, pinnedOnly } from './layers/setup.mjs';
import { keysOver, layersOf, placeOf } from './layers/keys.mjs';

// 1,200 s, where the split gave it 900: the walk took 804 s at a load
// of 21 to 25 with Settings' two layers in it (about 555 s before them,
// with every slot of the machine held), too near 900 for a busier machine.
deadlineIn(1_200_000);

check('the page names its keys to press', pageKeys.length > 40 && ['j', 'D', '1', 'Ctrl+P', '?', ':', 'Ctrl+E', ','].every((k) => pageKeys.includes(k)), pageKeys);

// A key with Cmd (Meta) is the browser's in every layer: Cmd+C copies.
await js(`(() => {
  window.metaPrevented = [];
  const p = Event.prototype.preventDefault;
  Event.prototype.preventDefault = function () {
    if (this.metaKey) metaPrevented.push(this.key);
    return p.call(this);
  };
})()`);
// Every layer the page registers is walked by one of the keys checks
// (the forward picker's question below).
const walked = new Set([...layers.map((l) => l.name), 'forward-ask']);
// The slk look draws no pinned sidebar, so its menus cannot open there.
if (!t3) {
  check('the slk look draws no pinned sidebar, so its menus cannot open', !(await js('slk.pinnedList.shown()')));
  for (const n of pinnedOnly) walked.add(n);
}
const unwalked = (await js('slk.layers.map((l) => l.name)')).filter((n) => !walked.has(n));
check('every layer the page registers is walked by one of the keys checks', !unwalked.length && layers.every((L) => ['conversation', 'views', 'pinned'].includes(placeOf(L))), unwalked);
for (const L of layers) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  await js('metaPrevented.length = 0');
  for (const k of ['c', 'a', 'Enter']) await page.key(k, { meta: true });
  const prevented = await js('metaPrevented.slice()');
  check(`over ${L.name}, Cmd+C, Cmd+A and Cmd+Enter are the browser's`, (await isOpen(L.name)) && !prevented.length, { open: await isOpen(L.name), prevented });
  // Every layer's key line ends with the key that leaves it.
  const line = await js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
  check(`over ${L.name}, the key line names Esc, last`, /^↵?Esc /.test(line.at(-1) || ''), line);
  // The Join question opens with the cursor on Cancel: Enter and Esc both
  // cancel, and the line says it once.
  if (L.name === 'join') check('over join, the key line names Cancel once, under Enter and Esc', JSON.stringify(line) === JSON.stringify(['Tab Join', '↵Esc Cancel']), line);
  if (L.name === 'viewer') check('over viewer, the key line names the arrows that step, with h and l', line[0] === '←→hl Previous, next', line);
}
// The forward picker's question too.
await closeAll();
await sel(`m-${P}`);
await press('F');
await until(() => js("document.querySelectorAll('.forward-shade .jump-row').length > 0"));
await page.key('Enter');
await until(() => js("!!document.querySelector('.forward-ask')"));
await js('metaPrevented.length = 0');
for (const k of ['c', 'a']) await page.key(k, { meta: true });
check("over the forward picker's question, Cmd+C and Cmd+A are the browser's", (await js("!!document.querySelector('.forward-ask')")) && !(await js('metaPrevented.slice()')).length, await js('metaPrevented.slice()'));

for (const L of layersOf('conversation')) await keysOver(L);
await closeAll();

// Under a layer that says lettersArriveLater (page.js, samePlace), a key the
// layer does not claim does nothing: the layer stays, nothing is sent,
// and the keys' place is the same. So a letter that arrives later takes a
// key that did nothing before, and the place need not hold for it. A key
// the layer claims is one of its caps, one the key line names while it is
// open, or one of its own (layers/setup.mjs).
const coming = await js('slk.layers.filter((l) => l.lettersArriveLater).map((l) => l.name)');
for (const L of layers.filter((x) => coming.includes(x.name))) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  const [caps, named] = await js(`(() => {
    const el = slk.top().el?.();
    return [el ? [...el.querySelectorAll('kbd')].filter((k) => slk.acting(k)).map((k) => k.textContent) : [], [...document.querySelectorAll('#keyline kbd')].map((k) => k.textContent)];
  })()`);
  const keys = (t) => (/^[a-z]{1,3}$/i.test(t) ? [...t] : [t]);
  const claimed = new Set([...caps, ...named].flatMap(keys).concat(L.own));
  const leaks = [];
  for (const k of [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].filter((x) => !claimed.has(x))) {
    if (!(await isOpen(L.name))) {
      await closeAll();
      await L.open();
      await until(() => isOpen(L.name));
    }
    await js('sent.length = 0');
    const before = await js('slk.keyboardAt()');
    await page.key(k);
    await sleep(10);
    const [sent, open, after] = await js(`[sent.slice(), ${JSON.stringify(L.name)} === slk.top()?.name, slk.keyboardAt()]`);
    if (sent.length || !open || after !== before) leaks.push({ key: k, sent, open, moved: after !== before });
  }
  check(`under ${L.name}, whose lettered controls arrive later, a key it does not claim does nothing: it stays, sends nothing and moves no key`, !leaks.length, leaks);
}
check('every layer that says lettersArriveLater is walked', coming.length >= 1 && coming.every((n) => layers.some((l) => l.name === n)), coming);
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
