// In every field, no page key acts or takes the cursor out: after each
// key nothing may have been posted (but the page's housekeeping: a draft,
// a completion or Jump list) and no other layer may be open. The fields
// are layers/setup.mjs's (layers/keys.mjs says why this is apart from
// layers-keys).
//
//   node tools/pagetest/layers-keys-fields.mjs   (tools/page-test.sh runs every check)
import { check, done } from './lib.mjs';
import { M, page, js, openLayers, press, pageKeys, closeAll, fields, sel } from './layers/setup.mjs';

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

// A button of a message box is in the box, which has the keys (box.js):
// with a message selected under it, no page key acts on that message or
// anywhere, and the cursor stays on the button. Tab, Enter, Space and Esc
// are the box's own there (composer.mjs, channel.mjs).
for (const b of [
  { name: 'the thread box', msg: `m-${M}`, area: "document.getElementById('box')" },
  { name: 'the channel box', msg: 'c-7.0', area: "document.querySelector('#col-chan textarea')" },
]) {
  await closeAll();
  await sel(b.msg);
  await page.asReader(`${b.area}.focus()`);
  await press('Tab');
  const at = () => js(`(() => { const a = document.activeElement; return { button: a?.matches('.box .tool') && a.closest('.box').contains(${b.area}) ? a.dataset.list || 'tool' : '', sel: document.querySelector('.msg.sel.act')?.id || '' }; })()`);
  const before = await at();
  const leaks = [];
  for (const k of pageKeys.filter((x) => x.length === 1 && x !== ' ')) {
    await js('sent.length = 0');
    await press(k);
    const [sent, open, now] = [...(await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]')), await at()];
    if (!sent.length && !open.length && now.button === before.button && now.sel === before.sel) continue;
    leaks.push({ key: k, sent, open, ...now });
    await closeAll();
    await sel(b.msg);
    await page.asReader(`${b.area}.focus()`);
    await press('Tab');
  }
  check(`on a button of ${b.name}, over a selected message, no page key posts, opens a layer, moves the selection or takes the cursor out`, before.button === 'emoji' && before.sel === b.msg && !leaks.length, before.button ? leaks : before);
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value && el.getClientRects().length) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
}
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
