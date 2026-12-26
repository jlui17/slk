// A move under a resting pointer during an act of his that is still open
// (a 1 px move of the pointer starts a hover act that stays open for
// actBackstop, 100 ms): the page's measure in that act takes the move as
// his (measure(): `if (his && r.moved === t)`), so a click at once acts.
// Each case is run SB_REPS times (1); every press is at once (refusedPress).
//   A   a page script moves the twin under the pointer right after a 1 px move
//   A0  the same move 200 ms after the 1 px move (the hover act has ended)
//   A1  the same move with no move of the pointer before it
//   B   slk's commit moves Ship under the pointer right after a 1 px move
//   B0  slk's commit with no move of the pointer before it
import { setup, state, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('still-bless');
const { js, page } = h;
const SAID = 'The page moved. Click again.';
const REPS = +(process.env.SB_REPS || 1);
const toastNow = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
const clearToast = () => js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
const centre = (expr) => js(`(() => { const r = (${expr})?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null; })()`);
const move = (x, y) => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
const press = async (p) => {
  page.refusedPress('a click at once on what moved under the pointer (the still rule under test)');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};
// The time of his last mousemove and of the change, in the page's clock.
await js("(window.__sb || (window.__sb = true, addEventListener('mousemove', (e) => (window.lastMove = e.timeStamp), true)), 0)");

const bt = (action, label) => `<button type="button" data-action="${action}">${label}</button>`;
const probe = async (html) => {
  await js(`(() => {
    document.getElementById('probe')?.remove();
    window.hits = [];
    const p = document.createElement('div');
    p.id = 'probe';
    p.style.cssText = 'position: fixed; left: 300px; top: 200px; z-index: 50; background: #222; padding: 8px; display: flex; flex-direction: column; gap: 8px; width: 320px';
    p.innerHTML = ${JSON.stringify(html)};
    document.body.append(p);
    p.addEventListener('mousedown', (e) => e.preventDefault());
    p.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) hits.push(b.dataset.twin); });
  })()`);
  await sleep(600);
};

const tally = {};
const note = (k, r) => {
  const t = (tally[k] ||= { reps: 0, acted: 0, refusedWithToast: 0, other: 0, gaps: [] });
  t.reps++;
  if (r.acted) t.acted++;
  else if (r.toast === SAID) t.refusedWithToast++;
  else t.other++;
  t.gaps.push(r.gap);
  console.log('INFO', k, JSON.stringify(r));
};

await h.reset({ width: 1440, thread: true });
for (const k of ['A', 'A0', 'A1']) {
  for (let i = 0; i < REPS; i++) {
    await probe(`<div class="twins"><button type="button" data-twin="0">Approve</button><button type="button" data-twin="1">Approve</button></div>`);
    const p = await centre("document.querySelector('#probe button')");
    await move(p.x - 1, p.y);
    await sleep(600); // still long past 400 ms
    if (k !== 'A1') await move(p.x, p.y); // his 1 px move: a hover act opens
    if (k === 'A0') await sleep(200);
    const gap = await js("(() => { document.querySelector('#probe .twins button').remove(); return Math.round(performance.now() - window.lastMove); })()");
    await h.frame();
    await clearToast();
    await press(p);
    await sleep(120);
    const got = await js('window.hits.slice()');
    note(k, { gap, acted: got.length > 0, hit: got, toast: await toastNow() });
    await sleep(500);
  }
}
await js("document.getElementById('probe')?.remove()");

const GROW = ['Stand 4 is clear now.', 'The forklift is back on its charger.', 'Bay 2 still needs a sweep before the 2 PM truck.', 'I left the count sheet on the desk.'].map((t) => `<p>${t}</p>`).join('');
const grown = "!!document.getElementById('c-6.0')?.textContent.includes('Stand 4')";
const ship = "[...document.querySelectorAll('[id=\"c-7.0\"] button')].find((b) => b.textContent.trim().startsWith('Ship'))";
const start = async () => {
  await h.reset({ width: 1440, thread: true });
  state.drop.clear();
  state.grow = '';
  h.s.push('channel');
  await h.until(() => js("!!document.getElementById('c-5.0') && !!document.getElementById('c-7.0')"), 4000);
  await h.sel('c-6.0');
  await h.frame();
};
await start();
state.grow = GROW;
h.s.push('channel');
await h.until(() => js(grown), 3000);
await h.frame();
const lands = await centre(ship);
for (const k of ['B', 'B0']) {
  for (let i = 0; i < REPS; i++) {
    await start();
    await move(lands.x - 1, lands.y);
    await sleep(600);
    const before = await js(`document.elementFromPoint(${lands.x}, ${lands.y})?.textContent.trim().slice(0, 20) || ''`);
    await js("(window.grewAt = 0, new MutationObserver((l, o) => { if (" + grown + ") { window.grewAt = performance.now(); o.disconnect(); } }).observe(document.getElementById('channel'), { subtree: true, childList: true, characterData: true }), 0)");
    if (k === 'B') await move(lands.x, lands.y);
    state.grow = GROW;
    h.s.push('channel');
    await h.until(() => js(grown), 3000);
    await h.frame();
    const under = await js(`slk.acting(document.elementFromPoint(${lands.x}, ${lands.y}))?.textContent.trim() || ''`);
    const gap = await js('Math.round(window.grewAt - window.lastMove)');
    await clearToast();
    const n1 = h.s.posts.length;
    await press(lands);
    await sleep(200);
    const posts = h.s.posts.slice(n1).map((x) => x.type).filter((t) => !['look', 'draft'].includes(t));
    note(k, { gap, before, under, acted: posts.length > 0, posts, toast: await toastNow() });
    state.grow = '';
  }
}
console.log('INFO tally', JSON.stringify(tally));
check('(listed for reading) a move under the resting pointer during and outside a hover act of his: a click at once', true, tally);
check('A: a script moves a control under the resting pointer within his 1 px move\'s act: a click at once does nothing and says why', tally.A.refusedWithToast === tally.A.reps, tally.A);
check('B: slk moves Ship under the resting pointer right after his 1 px move: a click at once does nothing and says why', tally.B.refusedWithToast === tally.B.reps, tally.B);
done();
// page-test: areas=hold-press
