// Every opener the running page has, pressed or clicked from each place
// his keys can be: every key of the page (the All keys table and the
// actions) from a thread message, a channel message and the channel
// list, and its Ctrl keys from the reply box and the message box (a
// plain key there types); every button on the page that opens a layer,
// clicked from the reply box and the message box. After each one:
// - where a layer opened, the ground he last put his keys in (keysIn) is
//   as it was, or the ground place of the control he pressed, which the
//   layer gives the cursor back to, or, for a control on a message, that
//   message: a place in the middle of the act moves nothing;
// - his keys off the ground means the place has a layer part;
// - with no layer opened, keysIn changes only to the part and target his
//   keys are in when the act is over, never to a third place;
// - when his cursor is in a ground box, slk's keyboard is in that box's
//   column;
// - a layer that opened, closed again with his Esc, holds nothing: closing
//   it puts his keys back where they were, which is no change of slk's;
// - every layer that opened, by his key, his click or a script's click on
//   the same buttons, has a ground part for its origin (page.js, originOf),
//   the part an item pressed in it acts in.
// slk refuses every request (holdwalk/table.mjs), so nothing moves under
// him. Invented content.
import { check, page, reset } from './holdwalk/table.mjs';
import { js, until, sel, press, blur, pageKeys, P, splitBox } from './layers/setup.mjs';
import { done, sleep, deadlineIn } from './lib.mjs';

// Every key and opener from every start: about five minutes alone, more
// beside other checks.
deadlineIn(1_200_000);

const places = {
  'the reply box': { box: true, enter: () => page.click('#box') },
  'the message box': { box: true, enter: () => page.click('#col-chan textarea') },
  'a thread message': { enter: () => sel(`m-${P}`) },
  'a channel message': { enter: () => sel('c-5.0') },
  'the channel list': { enter: async () => { await blur(); await page.asReader('slk.list.enter()'); } },
};
const groundParts = ['list', 'channel', 'thread', 'cover'];
// cursorGround is the ground place of the control or field of the ground
// his act left the cursor on, or, in a layer, the one the layer gives it
// back to (page.js, cursorBack: the control his press opened it from),
// which his act declares; else null.
const state = () => js(`JSON.stringify({ keysIn: slk.keysIn(), at: JSON.parse(slk.keyboardAt()), open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(),
  cursorGround: (() => { const a = cursorBack(); return a && a !== document.body && !slk.layers.some((l) => l.open() && l.el?.()?.contains(a)) ? groundOf(keyboardAt(a, { under: true })) : null; })() })`).then(JSON.parse);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const why = [];
let presses = 0;
const opened = new Set();
// The key t leaves the thread zoomed, over the message box, and the
// reset keeps that: he takes the zoom off first.
const unzoom = async () => {
  if (!(await js("document.getElementById('frame').classList.contains('thread-zoom')"))) return;
  await page.click('#head button.zoom');
  await sleep(150);
  await page.endHold();
};
// A button that opens a link (Open in Slack) opens it in a tab of its
// own, which hides the page: no frame is drawn there, so no hold's line
// is ever painted and his Esc ends none. The page comes to the front again.
const tabbed = new Set();
const front = async (what) => {
  if ((await js('document.visibilityState')) !== 'hidden') return;
  tabbed.add(what);
  await page.cdp('Page.bringToFront');
  await sleep(100);
};
// msg is the message a clicked control is on, or '': a click on a
// message's control selects that message first (select.js), as a click
// on the message does, so his keys are on it.
// A script's click (byScript) is no act of his: what it opens is checked
// for its origin only, as his next key there meets slk's change.
async function one(placeName, what, act, msg = '', byScript = false) {
  await reset({ thread: true });
  await unzoom();
  await places[placeName].enter();
  await sleep(100);
  await page.endHold();
  const was = await state();
  if (was.open.length || !was.keysIn) return;
  await act();
  await sleep(250);
  await front(what);
  const now = await state();
  presses++;
  const step = `${what} from ${placeName}`;
  const split = await splitBox();
  if (split) why.push(`${step}: his cursor is in the ${split[0]}'s box, and slk's keyboard is in the ${split[1]}`);
  const [parts, focus] = now.at;
  const layer = now.open.find((n) => !was.open.includes(n));
  if (layer) {
    opened.add(layer);
    const origin = await js(`originOf(slk.layers.find((l) => l.name === ${JSON.stringify(layer)}))`);
    origins.add(`${layer}: ${origin}`);
    if (!groundParts.includes(origin)) why.push(`${step}: the ${layer} opened with the origin ${JSON.stringify(origin)}, no ground part`);
    if (byScript) return;
    const onMsg = msg && JSON.parse(now.keysIn?.focus || '{}').at?.startsWith(`msg ${msg} `);
    if (!same(now.keysIn, was.keysIn) && !(now.cursorGround && same(now.keysIn, now.cursorGround)) && !onMsg) why.push(`${step}: the ${layer} opened, and keysIn moved from ${JSON.stringify(was.keysIn)} to ${JSON.stringify(now.keysIn)}, not where the cursor is under it`);
  } else if (!same(now.keysIn, was.keysIn) && !(now.keysIn?.part === focus.part && now.keysIn?.target === (parts[focus.part] || ''))) {
    why.push(`${step}: no layer opened, and keysIn moved to ${JSON.stringify(now.keysIn)}, where his keys are in the ${focus.part} (${parts[focus.part] || 'nothing'})`);
  }
  if (!groundParts.includes(focus.part) && !focus.part.startsWith('layer ')) why.push(`${step}: his keys are off the ground, in ${JSON.stringify(focus)}, and the place has no layer part`);
  // Nothing moved under him: a hold says why, and names the part of what
  // his keys are on where it is.
  if (now.held) {
    const said = JSON.stringify((await page.banner())?.text || '');
    holds.push(`${step}: ${said}`);
    const under = (await page.banner())?.part || '';
    // Ending the hold puts the cursor back on what his keys are on.
    await page.endHold();
    const at = await js("(() => { const t = document.activeElement; return t && t !== document.body ? (t.closest('#col-main') ? 'thread' : t.closest('#col-chan') ? 'channel' : t.closest('#list') ? 'list' : '') : ''; })()");
    if (at && ['thread', 'channel', 'list'].includes(under) && at !== under) why.push(`${step}: the banner puts his keys in the ${under}, where what they are on is in the ${at}`);
    if (tabs.includes(what)) why.push(`${step}: his own ${what.slice(8)} inside the ${was.keysIn.part} holds: ${said}`);
    return;
  }
  if (!layer) return;
  for (let i = 0; i < 3 && (await state()).open.includes(layer); i++) {
    await page.key('Escape');
    await sleep(250);
  }
  const after = await state();
  closed++;
  if (after.open.includes(layer)) why.push(`${step}: three presses of Esc left the ${layer} open`);
  if (after.held) why.push(`${step}, then Esc until the ${layer} closed: holds ${JSON.stringify((await page.banner())?.text || '')}`);
}
let closed = 0;
const holds = [];
const origins = new Set();
const tabs = ['the key Tab', 'the key Shift+Tab'];

const keysFrom = (placeName) => pageKeys.filter((k) => !places[placeName].box || k.startsWith('Ctrl+'));
for (const placeName of Object.keys(places)) {
  for (const k of keysFrom(placeName)) await one(placeName, `the key ${k}`, () => press(k));
  // Tab and Shift+Tab move the cursor inside the part his keys are in.
  if (places[placeName].box) for (const k of ['Tab', 'Shift+Tab']) await one(placeName, `the key ${k}`, () => page.key('Tab', { shift: k === 'Shift+Tab' }));
}

// The buttons that open a layer: each visible button (by its block, its
// class and its words), clicked from the message box; the ones a layer
// opened on are clicked from both boxes.
const describe = "(b) => (b.closest('[id]')?.id || '') + ' ' + b.className + ' ' + (b.getAttribute('aria-label') || b.textContent.trim().slice(0, 40))";
const visible = "(b) => !!b.getClientRects().length && !b.closest('[hidden]') && b.getBoundingClientRect().top >= 0 && b.getBoundingClientRect().bottom <= innerHeight";
const where = (d) => js(`(() => { const b = [...document.querySelectorAll('button')].filter(${visible}).find((b) => (${describe})(b) === ${JSON.stringify(d)}); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const clickOn = async (d) => { const r = await where(d); if (r) await page.mouse(r[0], r[1], true); };
await reset({ thread: true });
const all = [...new Set(await js(`[...document.querySelectorAll('button')].filter(${visible}).map(${describe})`))];
const openers = [];
for (const d of all) {
  await reset({ thread: true });
  await unzoom();
  // A commit of slk's that came after the reset holds his click into the
  // box before it acts (page.js, holdUnapprovedPress): he ends that hold
  // and clicks again.
  for (let i = 0; i < 2 && !(await js("document.activeElement === document.querySelector('#col-chan textarea')")); i++) {
    await places['the message box'].enter();
    await page.endHold();
  }
  // Each button is clicked from the message box.
  if (!(await js("document.activeElement === document.querySelector('#col-chan textarea')"))) throw new Error(`his click did not put the cursor in the message box, before ${d}`);
  const before = (await state()).open;
  if (!(await where(d))) continue;
  await clickOn(d);
  await sleep(250);
  await front(`a click on ${JSON.stringify(d)}`);
  if ((await state()).open.some((n) => !before.includes(n))) openers.push(d);
}
for (const placeName of ['the reply box', 'the message box']) {
  for (const d of openers) await one(placeName, `a click on ${JSON.stringify(d)}`, () => clickOn(d), /^[cm]-\d/.test(d) ? d.split(' ')[0] : '');
}
// The same buttons clicked by a script, which is no act of his, from
// every place (from a message or the list the cursor is on nothing, so
// only what opened the layer can give its origin): what opens still has
// an origin.
const scriptClick = (d) => js(`(() => { const b = [...document.querySelectorAll('button')].filter(${visible}).find((b) => (${describe})(b) === ${JSON.stringify(d)}); b?.click(); return 0; })()`);
for (const placeName of Object.keys(places)) {
  for (const d of openers) await one(placeName, `a script's click on ${JSON.stringify(d)}`, () => scriptClick(d), /^[cm]-\d/.test(d) ? d.split(' ')[0] : '', true);
}
check(`every opener leaves keysIn where he put his keys, his keys off the ground are in a layer, and each layer closed with Esc holds nothing: ${presses} presses and clicks, ${closed} layers closed, layers opened: ${[...opened].sort().join(', ')}; buttons that open one: ${openers.length} of ${all.length}`,
  !why.length && opened.size >= 12 && openers.length >= 3, why);
console.log('INFO', JSON.stringify({ presses, opened: [...opened].sort(), openers, holds, tabbed: [...tabbed], origins: [...origins].sort() }));
done();
