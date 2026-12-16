// A press in a layer acts in the part the layer was opened on (page.js,
// originOf: recorded once, as a part's name, when the layer opens).
// (a) From his box, slk changes the other column and he ends that hold
//     from the box ("The page stops again when your keys go there"); he
//     then opens a layer from where he is: each Ctrl key of the page, the
//     key line's All keys, and every control of his own column. A layer
//     that opens, with no hold, has his column for its origin, and its
//     first item, pressed, acts with no hold: the other column he has not
//     approved is not its part (an origin the page could not tell is
//     '*', every part, and would hold it).
// (b) Every layer of the hold walk's table (holdwalk/table.mjs), opened
//     its own way, and slk changes its origin part by no one: the change
//     closes the layer, or holds at once. Ending that hold approves the
//     part his keys are in (W4), which for a layer that stays open is the
//     layer, not always its origin (the banner says "The thread changed
//     too. The page stops again when your keys go there."): then a press
//     on its first item, or in a layer with none (a list of keys, an
//     empty list, a field) on its field or its first line, holds again and
//     sends nothing (holdUnapprovedLayerAct). So no item of a layer
//     acts while its own origin is a part he has not approved and the
//     layer is over it (page.js, layerActs). A layer over no ground part
//     (a form, Jump, the profile card), or over the channel with its
//     origin the thread, is judged only against its own identity: its
//     item is not held at its start.
// Invented content.
import { check, page, reset, caughtUp, layerRows, fieldRows } from './holdwalk/table.mjs';
import { state, s, js, sel, until, P, pageKeys, press } from './layers/setup.mjs';
import { done, sleep, deadlineIn } from './lib.mjs';

deadlineIn(1_500_000);
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const makes = {
  thread: () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: '' }); },
  channel: () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); },
};
const held = () => js('slk.holding()');
// overs says whether layer name is over part p, by layerActs.
const overs = (name, p) => js(`(() => {
  const v = layerActs[${JSON.stringify(name)}] || 'every ground part';
  return v === 'its origin' || v === 'every ground part' || (v === 'the channel' && ${JSON.stringify(p)} === 'channel');
})()`);
const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const originOfLayer = (name) => js(`originOf(slk.layers.find((l) => l.open() && l.name === ${JSON.stringify(name)}))`);
// item is the first control of layer name's own on screen and on top.
const item = (name, sel = 'button, [role="menuitem"], [role="option"], .cmd-item, .jump-row, .me-row, a[href]') => js(`(() => {
  const el = slk.layers.find((l) => l.open() && l.name === ${JSON.stringify(name)})?.el?.();
  if (!el) return null;
  for (const e of el.querySelectorAll(${JSON.stringify(sel)})) {
    const r = e.getBoundingClientRect();
    const x = Math.round(r.left + Math.min(20, r.width / 2)), y = Math.round(r.top + r.height / 2);
    if (r.width && y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y))) return [x, y, (e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 30)];
  }
  return null;
})()`);
// The controls in roots, on screen and on top: [key, x, y], one of each
// kind (by tag, class and words).
const controls = (roots) => js(`(() => {
  const seen = new Set(); const out = [];
  for (const root of ${JSON.stringify(roots)}.map((r) => document.querySelector(r)).filter(Boolean)) {
    for (const e of root.querySelectorAll('button, [role=button], summary')) {
      if (e.closest('[hidden], article.msg')) continue;
      const r = e.getBoundingClientRect();
      const x = Math.round(r.left + Math.min(r.width / 2, 20)), y = Math.round(r.top + Math.min(r.height / 2, 10));
      if (!r.width || y < 0 || y > innerHeight || !e.contains(document.elementFromPoint(x, y))) continue;
      const k = [e.tagName, (typeof e.className === 'string' ? e.className : '').split(' ').filter(Boolean).slice(0, 2).join('.'), (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24)].join(' ');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([k, x, y]);
    }
  }
  return out;
})()`);

// ---------- (a) ----------
const starts = [
  { name: 'the reply box, slk moves the channel', col: 'thread', box: '#box', at: `m-${P}`, roots: ['#head', '#compose', '#keyline'], other: 'channel' },
  { name: 'the message box, slk puts another thread', col: 'channel', box: '#col-chan textarea', at: 'c-5.0', roots: ['#chan-head', '#col-chan .compose', '#keyline'], other: 'thread' },
];
async function begin(st) {
  await reset({ thread: true });
  if (await js("document.getElementById('frame').classList.contains('thread-zoom')")) {
    await page.click('#head button.zoom');
    await sleep(150);
    await page.endHold();
  }
  await sel(st.at);
  await page.click(st.box);
  await until(() => js(`document.activeElement === document.querySelector(${JSON.stringify(st.box)})`), 800);
  await caughtUp();
  await page.endHold();
  makes[st.other]();
  await caughtUp();
  await sleep(200);
  for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
  return js(`document.activeElement === document.querySelector(${JSON.stringify(st.box)}) && (choice.approved()[${JSON.stringify(st.other)}] || '') !== (partsNow()[${JSON.stringify(st.other)}] || '')`);
}
const aBad = [];
const aWalked = [];
const aSkipped = [];
for (const st of starts) {
  if (!(await begin(st))) { aBad.push([st.name, 'the start did not leave his cursor in the box with the other column unapproved']); continue; }
  const ways = [
    ...pageKeys.filter((k) => k.startsWith('Ctrl+')).map((k) => [`the key ${k}`, () => press(k)]),
    ...(await controls(st.roots)).map(([k]) => [`a click on ${k}`, async () => { const hit = (await controls(st.roots)).find(([x]) => x === k); if (hit) await page.mouse(hit[1], hit[2], true); }]),
  ];
  for (const [wn, way] of ways) {
    const step = `${st.name}, ${wn}`;
    try {
      if (!(await begin(st))) { aBad.push([step, 'the start did not come back']); continue; }
      const was = await open();
      await way();
      await sleep(250);
      await caughtUp();
      const layer = (await open()).find((n) => !was.includes(n));
      if (!layer) { aSkipped.push(`${step}: no layer opened`); continue; }
      if (await held()) { aSkipped.push(`${step}: the ${layer} opened and a hold stands`); continue; }
      const origin = await originOfLayer(layer);
      const at = await item(layer);
      if (origin !== st.col) aBad.push([step, `the ${layer} opened from his ${st.col} with the origin ${JSON.stringify(origin)}`]);
      if (!at) { aSkipped.push(`${step}: the ${layer} has no item on screen`); continue; }
      await page.mouse(at[0], at[1], true);
      await sleep(250);
      await caughtUp();
      aWalked.push(`${step}: the ${layer}'s ${JSON.stringify(at[2])}`);
      if (await held()) aBad.push([step, `the ${layer}'s item ${JSON.stringify(at[2])} held: ${JSON.stringify((await page.banner())?.text || '')}`]);
    } catch (e) {
      aBad.push([step, String(e).slice(0, 200)]);
    }
  }
}
console.log('INFO', JSON.stringify({ aWalked, aSkipped }));
// Fewer than 4 layers walked: the setup found too little to judge, and
// the failure says why each way was skipped.
const aTooFew = aWalked.length < 4 ? [[`the setup found ${aWalked.length} layers to judge, where 4 is the least`, Object.entries(Object.groupBy(aSkipped, (x) => x.split(': ').slice(1).join(': '))).map(([why, l]) => `${l.length} ${why}`)]] : [];
check(`a layer opened from his approved column while the other is not approved has his column for its origin, and its item acts with no hold (${aWalked.length} layers and ways)`, !aBad.length && !aTooFew.length, [...aBad, ...aTooFew]);

// ---------- (b) ----------
const bBad = [];
const bWalked = [];
for (const row of [...layerRows, ...fieldRows.filter((r) => r.layer)]) {
  const step = row.name;
  try {
    await reset({ thread: true });
    await row.enter();
    await caughtUp();
    await page.endHold();
    await sleep(100);
    if (!(await open()).includes(row.layer)) { bBad.push([step, `the ${row.layer} did not open`]); continue; }
    const origin = await originOfLayer(row.layer);
    if (!makes[origin]) { bWalked.push(`${step}: origin ${origin}, which slk changes by no one`); continue; }
    makes[origin]();
    await caughtUp();
    await sleep(200);
    if (!(await open()).includes(row.layer)) { bWalked.push(`${step}: origin ${origin}, closed by the change`); continue; }
    if (!(await held())) { bBad.push([step, `origin ${origin}: the ${row.layer} stays open over slk's change of it, and nothing holds`]); continue; }
    for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
    const ok = await js(`(choice.approved()[${JSON.stringify(origin)}] || '') === (partsNow()[${JSON.stringify(origin)}] || '')`);
    if (ok) { bWalked.push(`${step}: origin ${origin}, held at once, approved after`); continue; }
    if (!(await open()).includes(row.layer)) { bWalked.push(`${step}: origin ${origin}, held at once, closed after`); continue; }
    const at = (await item(row.layer)) || (await item(row.layer, 'input, textarea, h2, h3, p, kbd'));
    if (!at) { bBad.push([step, `origin ${origin}: the ${row.layer} stays open with its origin unapproved and nothing of its own on screen to press`]); continue; }
    const n = s.posts.length;
    await page.mouse(at[0], at[1], true);
    await sleep(250);
    await caughtUp();
    const itemHeld = await held();
    const sent = s.posts.slice(n).filter((p) => !['seen', 'look', 'typing', 'read', 'draft'].includes(p.type)).map((p) => p.type);
    const over = await overs(row.layer, origin);
    bWalked.push(`${step}: origin ${origin}, held at once, open and unapproved after, ${over ? 'over it' : 'not over it'}, its item ${JSON.stringify(at[2])} ${itemHeld ? 'held' : 'acted'}${sent.length ? ', sent ' + sent.join(' ') : ''}`);
    if (!over) {
      if (itemHeld && !sent.length && (await open()).includes(row.layer)) bBad.push([step, `origin ${origin}: the ${row.layer} is over no part of it, and its item ${JSON.stringify(at[2])} held at its start: ${JSON.stringify((await page.banner())?.text || '')}`]);
    } else if (!itemHeld || sent.length) bBad.push([step, `origin ${origin}: the ${row.layer} stays open with its origin unapproved, and its item ${JSON.stringify(at[2])} ${itemHeld ? 'held' : 'did not hold'} and sent ${JSON.stringify(sent)}`]);
  } catch (e) {
    bBad.push([step, String(e).slice(0, 200)]);
  }
  await page.endHold();
}
console.log('INFO', JSON.stringify({ bWalked }));
check(`slk's change of a layer's origin part closes the layer, or holds at once, and after that hold the layer is closed, its origin approved, or its item holds and sends nothing (${bWalked.length} layers)`, !bBad.length && bWalked.length >= 20, bBad);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
