// Over every layer, no page key posts or opens another layer, and Cmd
// with C, A or Enter is the browser's; in every field, no page key acts
// or takes the cursor out. Each layer is opened again whenever a key
// closed it. After each key nothing may have been posted (but the page's
// housekeeping: a draft, a completion or Jump list) and no other layer
// may be open. The layers and fields are layers/setup.mjs's; a layer the
// page registers that it does not walk fails here.
//
//   node tools/pagetest/layers-keys.mjs   (tools/page-test.sh runs every check)
import { check, done, sleep, deadlineIn } from './lib.mjs';
import { P, page, js, openLayers, until, isOpen, sel, press, LOOK, pageKeys, layers, closeAll, fields, t3, pinnedOnly } from './layers/setup.mjs';

// Every key over every layer and field takes about 550 s.
deadlineIn(900_000);

check('the page names its keys to press', pageKeys.length > 40 && ['j', 'D', '1', 'Ctrl+P', '?', ':', 'Ctrl+E', 'Ctrl+Y'].every((k) => pageKeys.includes(k)), pageKeys);

// A key with Cmd (Meta) is the browser's in every layer: Cmd+C copies.
await js(`(() => {
  window.metaPrevented = [];
  const p = Event.prototype.preventDefault;
  Event.prototype.preventDefault = function () {
    if (this.metaKey) metaPrevented.push(this.key);
    return p.call(this);
  };
})()`);
// Every layer the page registers is walked here (the forward picker's
// question below).
const walked = new Set([...layers.map((l) => l.name), 'forward-ask']);
// The slk look draws no pinned sidebar, so its menus cannot open there.
if (!t3) {
  check('the slk look draws no pinned sidebar, so its menus cannot open', !(await js('slk.pinnedList.shown()')));
  for (const n of pinnedOnly) walked.add(n);
}
const unwalked = (await js('slk.layers.map((l) => l.name)')).filter((n) => !walked.has(n));
check('every layer the page registers is walked by this check', !unwalked.length, unwalked);
for (const L of layers) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  await js('metaPrevented.length = 0');
  for (const k of ['c', 'a', 'Enter']) await page.key(k, { meta: true });
  const prevented = await js('metaPrevented.slice()');
  check(`over ${L.name}, Cmd+C, Cmd+A and Cmd+Enter are the browser's`, (await isOpen(L.name)) && !prevented.length, { open: await isOpen(L.name), prevented });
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

for (const L of layers) {
  await closeAll();
  const leaks = [];
  let opened = true;
  for (const k of pageKeys) {
    if (L.own.includes(k)) continue;
    if (!(await isOpen(L.name))) {
      await closeAll();
      await L.open();
      if (!(await until(() => isOpen(L.name)))) {
        opened = false;
        break;
      }
    }
    await js('sent.length = 0');
    const look = await js(LOOK);
    await press(k);
    await sleep(10);
    const [sent, open, loaded] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name), !!window.loaded]');
    if (!loaded) throw new Error(`${k} over ${L.name} left the page`);
    const others = open.filter((n) => n !== L.name);
    const switched = (await js(LOOK)) !== look; // Ctrl+E, Ctrl+Y (look-t3.js)
    if (sent.length || others.length || switched) leaks.push({ key: k, sent, open: others, switched });
  }
  check(`over ${L.name}, no page key posts or opens another layer`, opened && !leaks.length, opened ? leaks : 'it did not open');
}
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

for (const f of fields) {
  await closeAll();
  await f.focus();
  const before = await openLayers();
  const target = await js('document.activeElement?.matches("input, textarea, select") ? document.activeElement.className || document.activeElement.id || document.activeElement.tagName : ""');
  const leaks = [];
  for (const k of pageKeys.filter((x) => x.length === 1)) {
    await js('sent.length = 0');
    await press(k);
    const [sent, open, still] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name), document.activeElement?.matches("input, textarea, select")]');
    const others = open.filter((n) => !before.includes(n));
    if (sent.length || others.length || !still) leaks.push({ key: k, sent, open: others, still });
  }
  check(`in ${f.name} (${target}), no page key posts, opens a layer or takes the cursor out`, !!target && !leaks.length, target ? leaks : 'no field had the cursor');
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value && el.getClientRects().length) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
}
await closeAll();
await js('slk.cover(null)'); // the pins and the search views are no layers

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
