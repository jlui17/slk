// still-anchor: the browser's scroll anchoring in a scroller other than a
// stream is not his scroll. The list holds 60 more channels and is
// scrolled into their middle; his pointer rests on a row; his wheel tick
// scrolls the list; <ms> later slk's commit changes rows above the view,
// and the browser anchors the rows in view (it scrolls the list by what
// changed above them):
//   anchor-swap-<ms>: a row above the view goes, and a new row comes in
//     above the row over his, so the rows from there down move one row
//     down and the row over his comes under the pointer (the browser
//     scrolls the list up by the row that went); his click 150 ms after
//     does nothing and says why.
//   anchor-grow-<ms>: three rows come in above the view; the rows in view
//     stay where they are, the row his wheel brought under the pointer
//     with them, and his click 150 ms after opens it.
// The list's header (the workspace picker, the new-message button) is
// sticky: his wheel's scroll leaves it where it stands.
//   pinned-row: slk changes the page in the frame of his wheel tick (a
//     measure is due at its scroll); the row his wheel brought under the
//     pointer opens to a click 150 ms after, with no wait.
//   pinned-pick: his tick comes as 2 scroll events, the pointer on the
//     picker; a click 150 ms after the last opens the menu, with no wait.
//   pinned-swap: slk draws the picker anew for another workspace right
//     after his wheel's scroll; a click 150 ms after it came does nothing
//     and says why.
//   pinned-unstuck-filter: slk's own case. The filter's field, sticky at
//     the list's foot above the presence foot, comes unstuck in the
//     list's last 66 px of scroll and moves with his wheel's scroll under
//     the pointer; the page left its record in place, so the click 150 ms
//     after does nothing and says why.
//   pinned-unstuck-whole: a sticky row of the test's own that never
//     sticks moves with his wheel's scroll by the whole distance; the
//     click 150 ms after does nothing and says why (it acted before the
//     pin: the pin's cost, on the safe side).
//   stream-pass: 20 wheel events over the stream with the pointer on
//     messages (the action bar follows it, so a measure is due at each
//     scroll): the pass takes every scroll as his.
// Each cell asserts the order it needs on the page's clock, or says the
// test missed its moment and tries again (up to 4 times). AN_REPS (5)
// each, AN_CELLS picks cells.
import fs from 'node:fs';
import { setup, state, sleep, check } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const h = await setup('still-anchor');
const { js, page } = h;
const REPS = +(process.env.AN_REPS || 5);
const SAID = 'The page moved. Click again.';
const ev = (type, [x, y], o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse', ...o });
const untilFast = async (expr, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) if (await js(expr)) return true;
  return false;
};
const missed = (why) => new Error(`the test missed its moment: ${why}`);
const row = (i) => `<button type="button" class="lrow" tabindex="-1" data-id="C${100 + i}"><span class="g" aria-hidden="true">#</span><span class="nm">dock-${100 + i}</span></button>`;
const rows = (order) => order.map(row).join('');
// The list's scroll events (with whether a measure was due at each, read
// before the page's own listener), his wheel events and pointerdowns
// (from a listener before the page's), and the toasts.
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__an = { downs: [], wheels: [], scrolls: [], toasts: [] }; addEventListener('pointerdown', (e) => e.isTrusted && window.__an.downs.push(performance.now()), true); addEventListener('wheel', (e) => e.isTrusted && window.__an.wheels.push(performance.now()), true); addEventListener('scroll', (e) => e.target.id === 'list' && window.__an.scrolls.push([performance.now(), e.target.scrollTop, measureDue]), true)" });
const TOASTS = "(() => { if (!window.__anToast) { window.__anToast = 1; const t = slk.toast; slk.toast = (x, k) => (window.__an.toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()";
const reset = () => js("(Object.assign(window.__an, { downs: [], wheels: [], scrolls: [], toasts: [] }), 0)");
// under: the list row at xy, by its id.
const under = (xy) => js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('#list .lrow')?.dataset.id || null`);
// view: the ids of the rows wholly in the list's view, top to bottom.
const view = () => js("(() => { const l = document.getElementById('list').getBoundingClientRect(); return [...document.querySelectorAll('#list .lrow')].filter((r) => { const b = r.getBoundingClientRect(); return b.top >= l.top && b.bottom <= l.bottom; }).map((r) => r.dataset.id); })()");

async function cell(r, kind, ms) {
  const order = [...Array(60).keys()];
  await page.cdp('Page.reload', {});
  await sleep(1200);
  await h.reset({ width: 1440, thread: true });
  await js(TOASTS);
  state.listRows = rows(order);
  h.s.push('list');
  if (!(await untilFast("!!document.querySelector('#list [data-id=\"C159\"]')", 3000))) throw new Error('the rows did not come in');
  // Into the middle of the 60 rows, a while before.
  await js("(() => { const l = document.getElementById('list'); const b = l.querySelector('[data-id=\"C130\"]'); l.scrollTop += b.getBoundingClientRect().top - l.getBoundingClientRect().top - 120; return 0; })()");
  await sleep(700);
  const v0 = await view();
  const mid = v0[Math.floor(v0.length / 2)];
  const xy = await js(`(() => { const b = document.querySelector('#list [data-id="${mid}"]').getBoundingClientRect(); return [Math.round(b.left + 40), Math.round((b.top + b.bottom) / 2)]; })()`);
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  await reset();
  // His wheel tick: the list scrolls 120 px down.
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: xy[0], y: xy[1], deltaX: 0, deltaY: 120, pointerType: 'mouse' });
  if (!(await untilFast('window.__an.scrolls.length > 0 && window.__an.wheels.length > 0', 2000))) throw new Error('his wheel scrolled nothing');
  await sleep(60);
  const was = await under(xy);
  const v1 = await view();
  const wheelAt = await js('window.__an.wheels[0]');
  const since = await js('performance.now()') - wheelAt;
  if (ms - since > 0) await sleep(ms - since);
  // slk's change above the view.
  const top = +v1[0].slice(1) - 100;
  if (top < 6) throw new Error(`the view starts too high: ${v1[0]}`);
  const next = order.filter((i) => i !== top - 3);
  let comes = was;
  if (kind === 'swap') {
    // The row above his comes down onto the pointer: a new row before it.
    const above = +was.slice(1) - 100 - 1;
    next.splice(next.indexOf(above), 0, 60);
    comes = `C${100 + above}`;
  } else next.splice(top - 6, 0, 60, 61, 62, top - 3);
  const n0 = await js('window.__an.scrolls.length');
  const slkAt = await js('performance.now()');
  state.listRows = rows(next);
  h.s.push('list');
  r.slkAfterWheel = Math.round(slkAt - wheelAt);
  // The row that comes under the pointer, and the list's anchoring scroll.
  if (!(await untilFast(kind === 'swap' ?`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('#list .lrow')?.dataset.id === '${comes}'` : "!!document.querySelector('#list [data-id=\"C160\"]')", 3000))) throw missed(`${comes} did not come under the pointer (${await under(xy)})`);
  if (!(await untilFast(`window.__an.scrolls.length > ${n0}`, 1000))) throw missed('the list made no anchoring scroll');
  const so = await js('window.__an');
  const s = so.scrolls[n0][0];
  r.anchorBy = so.scrolls[n0][1] - so.scrolls[n0 - 1][1];
  r.anchorAfterWheel = Math.round(s - wheelAt);
  r.under = await under(xy);
  if (r.under !== comes) throw missed(`${r.under} under the pointer, not ${comes}`);
  const at = s + 150;
  const wait = at - (await js('performance.now()'));
  if (wait < 0) throw missed(`the click came ${Math.round(-wait)} ms late`);
  await sleep(wait);
  r.rec = await js(`(() => { const c = pressOn(document.elementFromPoint(${xy[0]}, ${xy[1]})); const k = c && records.get(c); if (!k) return null; const b = c.getBoundingClientRect(); const at = k.moved.at; return { off: Math.round(b.top - k.box[1]), movedAgo: Number.isFinite(at) ? Math.round(performance.now() - at) : String(at), inStill: k.still ? inBox(k.still, ${xy[0]}, ${xy[1]}) : null }; })()`);
  r.clickWaits = await js(`slk.clickWaits(${xy[0]}, ${xy[1]})`);
  const p0 = h.s.posts.length;
  page.refusedPress(`still-anchor (${r.cell}): a click on the row under the pointer after slk's change above the list's view`);
  await ev('mousePressed', xy, { buttons: 1 });
  await sleep(30);
  await ev('mouseReleased', xy);
  await sleep(400);
  const opened = h.s.posts.slice(p0).filter((p) => p.type === 'open-conversation').map((p) => p.channel);
  const refused = (await js('window.__an.toasts')).includes(SAID);
  r.opened = opened;
  r.out = refused && !opened.length ? 'refused' : opened.length && !refused ? 'acted' : refused ? 'both' : 'neither';
}

// The list with 60 more rows (extra in among them, after the 40th),
// scrolled into their middle.
async function listUp(extra = '') {
  await page.cdp('Page.reload', {});
  await sleep(1200);
  await h.reset({ width: 1440, thread: true });
  await js(TOASTS);
  const order = [...Array(60).keys()];
  state.listRows = rows(order.slice(0, 40)) + extra + rows(order.slice(40));
  h.s.push('list');
  if (!(await untilFast("!!document.querySelector('#list [data-id=\"C159\"]')", 3000))) throw new Error('the rows did not come in');
  await js("(() => { const l = document.getElementById('list'); const b = l.querySelector('[data-id=\"C130\"]'); l.scrollTop += b.getBoundingClientRect().top - l.getBoundingClientRect().top - 120; return 0; })()");
  await sleep(700);
}
const centreOf = (sel) => js(`(() => { const b = document.querySelector('${sel}')?.getBoundingClientRect(); return b ? [Math.round(b.left + Math.min(40, b.width / 2)), Math.round((b.top + b.bottom) / 2)] : null; })()`);
const wheel = (xy, dy) => page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: xy[0], y: xy[1], deltaX: 0, deltaY: dy, pointerType: 'mouse' });
// slk changes the page in the frame of his next wheel event: a listener of
// the test's, before the page's, changes an attribute (the page's
// MutationObserver makes a measure due before the wheel's scroll event).
const changeOnWheel = () => js("(addEventListener('wheel', () => { document.body.dataset.anWheel = String(performance.now()); }, { capture: true, once: true }), 0)");
// press clicks xy at the page's time at (ms), and says what came of it:
// acted when acts() holds after it, refused when it said why.
async function press(r, xy, at, acts, why) {
  const wait = at - (await js('performance.now()'));
  if (wait < 0) throw missed(`the click came ${Math.round(-wait)} ms late`);
  await sleep(wait);
  r.clickWaits = Math.round(await js(`slk.clickWaits(${xy[0]}, ${xy[1]})`));
  const p0 = h.s.posts.length;
  page.refusedPress(`still-anchor (${r.cell}): ${why}`);
  await ev('mousePressed', xy, { buttons: 1 });
  await sleep(30);
  await ev('mouseReleased', xy);
  await sleep(400);
  const did = await acts(p0);
  const refused = (await js('window.__an.toasts')).includes(SAID);
  r.out = refused && !did ? 'refused' : did && !refused ? 'acted' : refused ? 'both' : 'neither';
}
const opens = (id) => async (p0) => h.s.posts.slice(p0).some((p) => p.type === 'open-conversation' && p.channel === id);
const menuOpen = async () => js("!document.querySelector('.ws-menu').hidden");

// pinned-row: a measure is due at his wheel's scroll; the row it brings
// under the pointer opens to a click 150 ms after.
async function pinnedRow(r) {
  await listUp();
  const v0 = await view();
  const xy = await centreOf(`#list [data-id="${v0[Math.floor(v0.length / 2)]}"]`);
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  await reset();
  await changeOnWheel();
  await wheel(xy, 120);
  if (!(await untilFast('window.__an.scrolls.length > 0', 2000))) throw new Error('his wheel scrolled nothing');
  await sleep(60);
  const so = await js('window.__an');
  if (so.scrolls.length !== 1) throw missed(`his tick came as ${so.scrolls.length} scroll events`);
  if (so.scrolls[0][2] !== true) throw missed('no measure was due at his scroll');
  r.under = await under(xy);
  await press(r, xy, so.scrolls[0][0] + 150, opens(r.under), 'a click on the row his wheel brought under the pointer');
}
// pinned-pick: his tick comes as 2 scroll events (two wheel events, the
// second after the first one's scroll), the pointer on the picker; a
// click 150 ms after the last opens the workspace menu.
async function pinnedPick(r) {
  await listUp();
  const xy = await centreOf('#list .ws-pick');
  if (!xy) throw new Error('no workspace picker');
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  await reset();
  await wheel(xy, 60);
  if (!(await untilFast('window.__an.scrolls.length > 0', 2000))) throw new Error('his wheel scrolled nothing');
  await wheel(xy, 60);
  if (!(await untilFast('window.__an.scrolls.length > 1', 2000))) throw missed('his second wheel event made no scroll');
  await sleep(100);
  const so = await js('window.__an');
  if (so.scrolls.length !== 2) throw missed(`his tick came as ${so.scrolls.length} scroll events`);
  r.under = await js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('.ws-pick') ? 'picker' : null`);
  if (r.under !== 'picker') throw missed('the picker is not under the pointer');
  await press(r, xy, so.scrolls[1][0] + 150, menuOpen, 'a click on the picker after his wheel');
}
// pinned-swap: slk draws the picker anew, for another workspace's name,
// right after his wheel's scroll; a click on it 150 ms after it came does
// nothing and says why.
async function pinnedSwap(r) {
  await listUp();
  const xy = await centreOf('#list .ws-pick');
  if (!xy) throw new Error('no workspace picker');
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  await reset();
  await wheel(xy, 120);
  if (!(await untilFast('window.__an.scrolls.length > 0', 2000))) throw new Error('his wheel scrolled nothing');
  state.listName = 'Harbor Rowing Club';
  h.s.push('list');
  if (!(await untilFast(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('.ws-pick')?.textContent.includes('Harbor')`, 3000))) throw missed('the new picker did not come under the pointer');
  const came = await js('performance.now()');
  r.swapAfterScroll = Math.round(came - (await js('window.__an.scrolls[0][0]')));
  if (r.swapAfterScroll > 600) throw missed(`the swap came ${r.swapAfterScroll} ms after his scroll`);
  await press(r, xy, came + 150, menuOpen, 'a click on the picker slk drew anew during his wheel');
}
// pinned-unstuck-whole: a sticky row of the test's own (a box of the
// header's sticky class that holds nothing else, so it never sticks)
// moves with his wheel's scroll by the whole distance and comes under the
// pointer; the page left its record in place, so the click 150 ms after
// does nothing and says why. Before the pin, his scroll carried its
// record along and the click acted: the cost of the pin, on the safe
// side, for a control slk does not draw.
async function pinnedUnstuckWhole(r) {
  // With pinned threads the t3 look's Slack view lays the list's header
  // out unstuck (picker.css): a reader with none, as in the slk look.
  state.pinned = '';
  h.s.push('pinned');
  try {
    await unstuckWhole(r);
  } finally {
    state.pinned = undefined;
    h.s.push('pinned');
  }
}
async function unstuckWhole(r) {
  await listUp('<div class="ls"><h2 class="ws"><button type="button" class="lrow" tabindex="-1" data-id="C190"><span class="g" aria-hidden="true">#</span><span class="nm">dock-190</span></button></h2></div>');
  const c0 = await centreOf('#list [data-id="C190"]');
  if (!c0) throw new Error('no sticky row');
  const xy = [c0[0], c0[1] - 120];
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  r.pin = await js("getComputedStyle(document.querySelector('#list [data-id=\"C190\"]').parentElement).position");
  await reset();
  await wheel(xy, 120);
  if (!(await untilFast('window.__an.scrolls.length > 0', 2000))) throw new Error('his wheel scrolled nothing');
  await sleep(100);
  const so = await js('window.__an');
  r.under = await under(xy);
  if (r.under !== 'C190') throw missed(`${r.under} under the pointer, not C190`);
  await press(r, xy, so.scrolls[so.scrolls.length - 1][0] + 150, opens('C190'), 'a click on the sticky row his wheel moved under the pointer');
}
// pinned-unstuck-filter: the filter's field (/) is sticky at the list's foot,
// above the presence foot, and comes unstuck in the list's last stretch
// of scroll as tall as that foot (66 px), where it moves with the rows.
// His wheel scrolls the list from
// 100 px above its end to its end, bringing the field up under his
// resting pointer; the page left its record where it was, so a click 150
// ms after does nothing and says why.
const FIELD = '#list .lfilter';
async function pinnedUnstuckFilter(r) {
  await page.cdp('Page.reload', {});
  await sleep(1200);
  await h.reset({ width: 1440, thread: true });
  await js(TOASTS);
  state.listRows = rows([...Array(60).keys()]);
  state.presence = fs.readFileSync(fixture('presence', 'active.html'), 'utf8');
  h.s.push('presence', 'list');
  if (!(await untilFast("!!document.querySelector('#list [data-id=\"C159\"]') && !!document.querySelector('#list .me-foot')", 3000))) throw new Error('the rows or the presence foot did not come in');
  await page.key('h');
  await page.key('/');
  if (!(await untilFast(`!!document.querySelector('${FIELD}')`, 2000))) throw new Error('the filter did not open');
  // slk's next batch puts the presence foot back last, under the field.
  h.s.push('list');
  if (!(await untilFast("document.getElementById('list').lastElementChild?.classList.contains('me-foot')", 3000))) throw new Error('the presence foot did not go back under the field');
  await page.asReader("(() => { const l = document.getElementById('list'); l.scrollTop = l.scrollHeight - l.clientHeight - 100; return 0; })()");
  await sleep(700);
  const f0 = await js(`(() => { const b = document.querySelector('${FIELD}').getBoundingClientRect(); return [Math.round(b.left + 40), Math.round(b.top), Math.round(b.height), Math.round(document.querySelector('#list .me-foot').getBoundingClientRect().height)]; })()`);
  // The middle of where the field ends: the foot's height above where it
  // stands now.
  const xy = [f0[0], f0[1] - f0[3] + Math.round(f0[2] / 2)];
  if (await js(`!!document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('${FIELD}')`)) throw new Error('the field is under the pointer before his wheel');
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  await reset();
  await wheel(xy, 120);
  if (!(await untilFast('window.__an.scrolls.length > 0', 2000))) throw new Error('his wheel scrolled nothing');
  await sleep(100);
  const so = await js('window.__an');
  r.fieldMoved = (await js(`Math.round(document.querySelector('${FIELD}').getBoundingClientRect().top)`)) - f0[1];
  r.under = await js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('${FIELD}') ? 'field' : null`);
  if (r.under !== 'field') throw missed(`the field is not under the pointer (it moved ${r.fieldMoved} px)`);
  await press(r, xy, so.scrolls[so.scrolls.length - 1][0] + 150, async () => false, "a click on the filter's field his wheel moved under the pointer");
}
// stream-pass: 20 wheel events over the stream, the pointer on its
// messages: the action bar follows the pointer, so a measure is due at
// each scroll, and the pass (movedWithScroll, counted through a wrapper of
// the test's) says his scroll moved every box with it.
async function streamPass(r) {
  await page.cdp('Page.reload', {});
  await sleep(1200);
  await h.reset({ width: 1440, thread: true });
  const xy = await centreOf('#chan-stream');
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
  r.wrapped = await js("(() => { if (typeof movedWithScroll !== 'function') return false; window.__anPass = { yes: 0, no: 0 }; const f = movedWithScroll; movedWithScroll = function (...a) { const ok = f.apply(this, a); __anPass[ok ? 'yes' : 'no']++; return ok; }; window.__anStream = 0; document.getElementById('chan-stream').addEventListener('scroll', () => __anStream++); return true; })()");
  for (let i = 0; i < 20; i++) {
    await wheel(xy, -100);
    await sleep(16);
  }
  await sleep(400);
  Object.assign(r, await js('({ scrolls: window.__anStream, ...(window.__anPass || {}) })'));
  if (r.scrolls < 10) throw missed(`the stream scrolled ${r.scrolls} times`);
  r.out = r.wrapped && !r.no && r.yes >= 10 ? 'his' : 'not his';
}

const cells = {};
for (const ms of [100, 300, 600, 1200]) {
  cells[`anchor-swap-${ms}`] = (r) => cell(r, 'swap', ms);
  cells[`anchor-grow-${ms}`] = (r) => cell(r, 'grow', ms);
}
cells['pinned-row'] = pinnedRow;
cells['pinned-pick'] = pinnedPick;
cells['pinned-swap'] = pinnedSwap;
cells['pinned-unstuck-filter'] = pinnedUnstuckFilter;
cells['pinned-unstuck-whole'] = pinnedUnstuckWhole;
cells['stream-pass'] = streamPass;
const expected = { 'pinned-row': 'acted', 'pinned-pick': 'acted', 'pinned-swap': 'refused', 'pinned-unstuck-filter': 'refused', 'pinned-unstuck-whole': 'refused', 'stream-pass': 'his' };
const said = {
  'pinned-row': "slk changes the page in the frame of his wheel tick in the list, whose sticky header stays where it is; the row his wheel brought under his pointer opens to a click 150 ms after, with no wait",
  'pinned-pick': "his wheel tick in the list comes as 2 scroll events, his pointer on the workspace picker in the sticky header; a click 150 ms after opens the menu, with no wait",
  'pinned-swap': "slk draws the workspace picker anew for another workspace during his wheel tick; a click on it 150 ms after it came does nothing and says why",
  'pinned-unstuck-filter': "the filter's field, sticky above the presence foot, comes unstuck at the list's end and moves with his wheel's scroll under his pointer; a click 150 ms after does nothing and says why (the safe side of leaving sticky records in place)",
  'pinned-unstuck-whole': "a sticky row that never sticks moves with his wheel's scroll by the whole distance and comes under his pointer; a click 150 ms after does nothing and says why (the pin's cost, on the safe side)",
  'stream-pass': "20 wheel events over the stream with the pointer on messages (a measure due at each scroll): the pass takes every scroll as his",
};
// The t3 look's Slack view puts the filter at the list's top, never
// sticky at its foot (picker.css): the case is the slk look's alone.
const t3 = (await js('document.documentElement.dataset.look')) === 't3';
if (t3) delete cells['pinned-unstuck-filter'];
const out = [];
for (const name of (process.env.AN_CELLS || Object.keys(cells).join(' ')).split(' ').filter((n) => cells[n])) {
  for (let rep = 1; rep <= REPS; rep++) {
    let r;
    const missedWhy = [];
    for (let tries = 1; tries <= 4; tries++) {
      r = { cell: name, rep };
      try {
        await cells[name](r);
      } catch (e) {
        r.error = String(e).slice(0, 300);
      }
      if (!r.error?.includes('missed its moment')) break;
      missedWhy.push(r.error.slice(0, 120));
    }
    if (missedWhy.length) r.missed = missedWhy;
    out.push(r);
    console.log('INFO', JSON.stringify(r));
  }
}
for (const name of new Set(out.map((r) => r.cell))) {
  const of = out.filter((r) => r.cell === name);
  if (expected[name]) check(`${name}: ${said[name]}`, of.every((r) => !r.error && r.out === expected[name] && (expected[name] !== 'acted' || r.clickWaits === 0)), of);
  else if (name.startsWith('anchor-swap')) check(`${name}: slk takes a row out above the list's view and puts a new one in it, so the row above his comes under his resting pointer, after his wheel; a click 150 ms after does nothing and says why`, of.every((r) => !r.error && r.out === 'refused'), of);
  else check(`${name}: slk adds rows above the list's view after his wheel; the row his wheel brought under his pointer stays, and a click 150 ms after opens it`, of.every((r) => !r.error && r.out === 'acted'), of);
}
done();
