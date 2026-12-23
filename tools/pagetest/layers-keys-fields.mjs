// In every field, no page key acts or takes the cursor out: after each
// key nothing may have been posted (but the page's housekeeping: a draft,
// a completion or Jump list) and no other layer may be open. The fields
// are layers/setup.mjs's (layers/keys.mjs says why this is apart from
// layers-keys).
//
//   node tools/pagetest/layers-keys-fields.mjs   (tools/page-test.sh runs every check)
import { check, done } from './lib.mjs';
import { page, js, openLayers, press, pageKeys, closeAll, fields } from './layers/setup.mjs';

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
