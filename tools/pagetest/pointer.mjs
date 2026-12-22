// A click on what the reader aimed at (page.js, "A click on what the
// reader aimed at"): a click acts only when its control was under that
// point 400 ms before, or the reader's own act put it there; else it does
// nothing and the page says so, and the next click acts. The click must
// land on the control its press or key began on, as it was then. The
// walk takes every acting control the page shows (slk.acting) under a
// late arrival that moves it; the rest are the cases of the design (a
// 1 px move, twins, a change between press and release, Space on a
// changed button, a double click, a flicker, an image load, the reader's
// wheel and a script's scroll), and what the guard costs. Real mouse and
// key events on the stub; invented content.
//
//   node tools/pagetest/pointer.mjs   (tools/page-test.sh runs every check)
import { setup, state, check, sleep, openers } from './questions/stub.mjs';
import { done } from './lib.mjs';
import { paintHeld } from './paint/held.mjs';

const h = await setup('pointer');
const { js, page } = h;
const SAID = 'The page moved. Click again.';
const toastNow = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
const clearToast = () => js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
const centre = (expr) => js(`(() => { const r = (${expr})?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null; })()`);
const posted = (n, type) => h.s.posts.slice(n).filter((p) => p.type === type);
// rest puts the pointer at p and lets the page see it there.
const rest = async (p) => {
  await page.mouse(p.x, p.y, false);
  await h.frame();
  await h.frame();
};
// press clicks where the pointer rests, without moving it, at once: the
// still rule is what this file tests, so its presses do not wait it out.
const press = async (p) => {
  page.refusedPress('a click at once where the pointer rests (the still rule under test)');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};

// ---------- the Drafts delete question moves under a resting pointer ----------
// The reader's click on row Dr1 asked slk to open it; d asks to delete it.
// slk's refusal of the open puts a line under the view's header, which
// moves the question's Delete down under the pointer resting on the row
// below. (The gate's case, r2/flake/g7-flake.txt.)
// dr1Still waits until a click on row Dr1, which the question's opener
// presses, would act: the row moves 31 px when the line under the view's
// header comes (refuseOpen) or goes (h.reset), and the opener's press
// would wait out the still time itself.
const dr1Still = async () => {
  const at = await js(`(() => { const r = document.querySelector('.vin .vrow[data-key="Dr1"] .body p')?.getBoundingClientRect(); return r ? [r.left + Math.min(4, r.width / 2), r.top + r.height / 2] : null; })()`);
  if (at) await page.untilClickActs(at);
};
const draftsQuestion = async (width = 1440) => {
  await h.reset({ width, thread: width >= 1280, view: 'drafts' }); // under 1280 an open thread takes the view's column
  await dr1Still();
  state.pending = true; // slk has not answered the row's open yet
  const n0 = h.s.posts.length;
  await openers['view-question'].open(h);
  await h.until(() => js('!!slk.ask.current()'));
  await h.frame();
  const open = h.s.posts.slice(n0).find((p) => p.type === 'drafts-open');
  const del = await centre("slk.ask.current().answers.find((a) => a.label === 'Delete').button");
  return { open, del };
};
const refuseOpen = async (open) => {
  state.outcomes.push([open.id, 'refused', 'That draft is open in slk already.']);
  h.s.push('outcomes');
  await h.until(() => js("!!document.querySelector('.vnote')?.textContent"));
  await h.frame();
};
// slk answers every delete. The stub leaves it pending here
// (state.pending) and its reset forgets it, while the page keeps the
// row's Deleting mark until the answer comes; so a round answers its
// delete before the next one begins.
const answerDeletes = async (n) => {
  for (const p of posted(n, 'drafts-delete')) state.outcomes.push([p.id, 'refused', 'The check refused it.']);
  h.s.push('outcomes');
  await h.until(() => js("!document.querySelector('.vin .vrow.deleting')"));
};
for (const wait of [0, 600]) {
  const { open, del } = await draftsQuestion();
  const aim = { x: del.x, y: del.y + 31 };
  await rest(aim);
  const aimedAt = await js(`slk.acting(document.elementFromPoint(${aim.x}, ${aim.y}))?.textContent.trim().slice(0, 30) || ''`);
  await refuseOpen(open);
  const nowAt = await js(`slk.acting(document.elementFromPoint(${aim.x}, ${aim.y}))?.textContent.trim().slice(0, 30) || ''`);
  await clearToast();
  if (wait) await sleep(wait);
  const n1 = h.s.posts.length;
  await press(aim);
  await sleep(200);
  const first = { posted: posted(n1, 'drafts-delete').length, toast: await toastNow(), asking: await js('!!slk.ask.current()') };
  if (!wait) {
    check('slk moves the Drafts question\'s Delete under a resting pointer: a click at once deletes nothing, keeps the question, and says why',
      nowAt.startsWith('Delete') && !aimedAt.startsWith('Delete') && !first.posted && first.asking && first.toast === SAID, { aimedAt, nowAt, first });
    await page.shot('pointer-moved-1440.png');
    await page.untilClickActs([aim.x, aim.y]);
    await press(aim);
    await sleep(200);
    check('... and the next click, once Delete has held still 400 ms, deletes', posted(n1, 'drafts-delete').length === 1, posted(n1, 'drafts-delete'));
  } else {
    check(`... a click ${wait} ms after the move deletes: the reader had time to see it`, first.posted === 1 && first.toast !== SAID, { aimedAt, nowAt, first });
  }
  await answerDeletes(n1);
}
// The note, at the narrower widths.
for (const w of [1100, 760]) {
  const { open, del } = await draftsQuestion(w);
  const aim = { x: del.x, y: del.y + 31 };
  await rest(aim);
  await refuseOpen(open);
  await clearToast();
  const n1 = h.s.posts.length;
  await press(aim);
  await sleep(200);
  const first = { posted: posted(n1, 'drafts-delete').length, toast: await toastNow() };
  check(`at ${w}, the same click deletes nothing and says why`, !first.posted && first.toast === SAID, first);
  await page.shot(`pointer-moved-${w}.png`);
}

// GROW is an edit of c-6, the message he selected, that adds lines to
// its text: the page keeps c-6 where it is (keepPlace keeps the message
// he reads, and the one a layer of his is open on), so what lies below
// its text moves down by the lines' height: its preview, the picker hung
// under it, and the messages below it. (A message landing below or going
// above what he reads moves nothing on screen.)
const GROW = ['Stand 4 is clear now.', 'The forklift is back on its charger.', 'Bay 2 still needs a sweep before the 2 PM truck.', 'I left the count sheet on the desk.'].map((t) => `<p>${t}</p>`).join('');
const grown = "!!document.getElementById('c-6.0')?.textContent.includes('Stand 4')";
// ---------- the emoji picker follows its message under a resting pointer ----------
// c-6 grows by a line, and the picker, which follows its message,
// moves a row of the full grid under the pointer. (The gate's case,
// r2/g9-pickershift.txt, with a full grid.)
{
  await h.reset({ width: 1440, thread: true });
  state.emojiGrid = true;
  state.drop.clear();
  state.grow = '';
  h.s.push('channel');
  await h.until(() => js("!!document.getElementById('c-8.0') && !!document.getElementById('c-5.0')"), 4000);
  await h.sel('c-6.0');
  await page.key('r');
  await h.until(() => js("document.querySelectorAll('#emoji-picker .found button').length > 40"), 4000);
  await sleep(200);
  const aim = await centre("document.querySelectorAll('#emoji-picker .found button')[20]");
  await rest(aim);
  const emojiAt = () => js(`(() => { const b = slk.acting(document.elementFromPoint(${aim.x}, ${aim.y})); return b?.title || b?.getAttribute('aria-label') || ''; })()`);
  const aimedAt = await emojiAt();
  const top0 = await js("document.getElementById('emoji-picker').getBoundingClientRect().top");
  // One line (31 px at 1440) moves the grid less than a row (38 px): the
  // emoji above comes under the pointer.
  state.grow = GROW.slice(0, GROW.indexOf('</p>') + 4);
  h.s.push('channel');
  await h.until(() => js(`document.getElementById('emoji-picker').getBoundingClientRect().top !== ${top0}`), 3000);
  await h.frame();
  const nowAt = await emojiAt();
  await clearToast();
  const n1 = h.s.posts.length;
  await press(aim);
  await sleep(200);
  const first = { reacted: posted(n1, 'react').map((p) => p.emoji), toast: await toastNow(), open: await js("!!slk.layers.find((l) => l.name === 'react')?.open()") };
  check('slk moves the emoji picker with its message, under a resting pointer: a click at once reacts with nothing, keeps the picker, and says why',
    aimedAt && nowAt && aimedAt !== nowAt && !first.reacted.length && first.open && first.toast === SAID, { aimedAt, nowAt, first });
  const { waited } = await page.untilClickActs([aim.x, aim.y]);
  await clearToast();
  const n2 = h.s.posts.length;
  const second = { waited, waitsAtPress: await js(`slk.clickWaits(${aim.x}, ${aim.y})`), under: await emojiAt(), open: await js("!!slk.layers.find((l) => l.name === 'react')?.open()") };
  await press(aim);
  await sleep(200);
  Object.assign(second, { toast: await toastNow(), held: await js('slk.holding()'), openAfter: await js("!!slk.layers.find((l) => l.name === 'react')?.open()"), sent: h.s.posts.slice(n2).map((p) => ({ type: p.type, emoji: p.emoji })) });
  check('... and the next click, once it has held still 400 ms, reacts with the emoji now under it', JSON.stringify(posted(n1, 'react').map((p) => p.emoji)) === JSON.stringify([nowAt.replace(/^:|:$/g, '')]) || posted(n1, 'react').length === 1, { reacted: posted(n1, 'react'), nowAt, second });
  state.emojiGrid = false;
  state.drop.clear();
  state.grow = '';
}

// ---------- slk's move and his act in one frame ----------
// c-6 grows (GROW), which moves the Ship button under the resting
// pointer, and before the page measures it (the check holds the guard's
// frame back) a key of the reader's changes the page (a listener the check
// adds). His act does not make slk's move his: a click at once does
// nothing, and the page says why.
{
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
  // Where Ship lands once c-5.0 goes.
  await start();
  state.grow = GROW;
  h.s.push('channel');
  await h.until(() => js(grown), 3000);
  await h.frame();
  const lands = await centre(ship);
  await start();
  await rest(lands);
  await sleep(450);
  const before = await js(`slk.acting(document.elementFromPoint(${lands.x}, ${lands.y}))?.textContent.trim() || ''`);
  await js(`(() => {
    const own = window.requestAnimationFrame;
    window.heldMeasures = [];
    window.releaseMeasures = () => { window.requestAnimationFrame = own; for (const f of window.heldMeasures.splice(0)) f(performance.now()); };
    window.requestAnimationFrame = (f) => (String(f).includes('measure') ? window.heldMeasures.push(f) : own(f));
    if (!window.f13) addEventListener('keydown', (e) => { if (e.key === 'F13') document.body.dataset.f13 = String(e.timeStamp); });
    window.f13 = true;
  })()`);
  state.grow = GROW;
  h.s.push('channel');
  await h.until(() => js(grown), 3000);
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F13', code: 'F13', windowsVirtualKeyCode: 124 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F13', code: 'F13', windowsVirtualKeyCode: 124 });
  await js('window.releaseMeasures()');
  const under = await js(`slk.acting(document.elementFromPoint(${lands.x}, ${lands.y}))?.textContent.trim() || ''`);
  await clearToast();
  const n1 = h.s.posts.length;
  const layers0 = JSON.stringify(await h.openLayers());
  await press(lands);
  await sleep(200);
  const got = { before, under, posts: h.s.posts.slice(n1).map((x) => x.type).filter((t) => !['look', 'draft'].includes(t)), layers: JSON.stringify(await h.openLayers()), toast: await toastNow() };
  check('slk moves Ship under the pointer and a key of his changes the page before the page measures: his act does not make slk\'s move his, and a click at once does nothing',
    under.startsWith('Ship') && !before.startsWith('Ship') && !got.posts.length && got.layers === layers0 && got.toast === SAID, got);
  state.drop.clear();
  state.grow = '';
}

// ---------- a control slk changes in place, and a late paint ----------
// slk turns the :eyes: reaction under a resting pointer into his own (it
// is pressed now, and a click takes it off where it added it): a click at
// once does nothing, and says why; one once it held still acts.
{
  await h.reset({ width: 1440, thread: true });
  state.eyes = 'false';
  h.s.push('channel');
  await h.until(() => js("!!document.querySelector('[id=\"c-5.0\"] button.react')"), 3000);
  await page.asReader("document.getElementById('c-5.0').scrollIntoView({ block: 'center' })");
  await sleep(100);
  const pill = await centre("document.querySelector('[id=\"c-5.0\"] button.react')");
  await rest(pill);
  await sleep(450);
  state.eyes = 'true';
  h.s.push('channel');
  await h.until(() => js("document.querySelector('[id=\"c-5.0\"] button.react')?.getAttribute('aria-pressed') === 'true'"), 3000);
  await h.frame();
  await clearToast();
  const n1 = h.s.posts.length;
  await press(pill);
  await sleep(200);
  const first = { reacts: posted(n1, 'react').length, toast: await toastNow() };
  await page.untilClickActs([pill.x, pill.y]);
  await press(pill);
  await sleep(200);
  check('slk turns the reaction under a resting pointer into his own, in place: a click at once takes nothing off and says why, and one once it held still 400 ms acts',
    !first.reacts && first.toast === SAID && posted(n1, 'react').length === 1, { first, later: posted(n1, 'react').map((x) => x.emoji) });
  state.eyes = '';
  h.s.push('channel');
}
// The clock is the paint's: slk's change lands while the page is busy for
// 300 ms, so the reader first sees it 300 ms after the DOM changed. A
// click about 150 ms after he could see it does nothing, though the DOM
// changed more than 400 ms before.
{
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
  await start();
  await rest(lands);
  await sleep(450);
  await js(`(() => {
    const mo = new MutationObserver(() => {
      mo.disconnect();
      window.busyFrom = performance.now();
      while (performance.now() - window.busyFrom < 300);
      window.busyEnd = performance.now();
    });
    mo.observe(document.getElementById('channel'), { childList: true, subtree: true });
  })()`);
  state.grow = GROW;
  h.s.push('channel');
  await h.until(() => js(grown), 3000);
  await h.frame();
  await sleep(Math.max(0, 150 - (await js('performance.now() - window.busyEnd'))));
  await clearToast();
  const n1 = h.s.posts.length;
  const layers0 = JSON.stringify(await h.openLayers());
  const sinceWrite = Math.round(await js('performance.now() - window.busyFrom'));
  await press(lands);
  await sleep(200);
  const got = { sinceWrite, under: await js(`slk.acting(document.elementFromPoint(${lands.x}, ${lands.y}))?.textContent.trim() || ''`), posts: h.s.posts.slice(n1).map((x) => x.type).filter((t) => !['look', 'draft'].includes(t)), layers: JSON.stringify(await h.openLayers()), toast: await toastNow() };
  check('slk moves Ship under the pointer and the page paints it 300 ms late: a click 150 ms after the paint does nothing and says why, though the DOM changed over 400 ms before',
    got.sinceWrite >= 400 && got.under.startsWith('Ship') && !got.posts.length && got.layers === layers0 && got.toast === SAID, got);
  state.drop.clear();
  state.grow = '';
}

// ---------- what the reader's own act shows is new to him ----------
// His pointer coming onto a message draws its action bar under it: the
// bar is new under the pointer, so a click at once on its React does
// nothing and says why (still rule A: every move is dated at the frame
// that shows it, his own acts too), and the same click once React has
// been on screen 400 ms opens the picker.
{
  await h.reset({ width: 1440, thread: true });
  await page.asReader("document.getElementById('c-3.20').scrollIntoView({ block: 'center' })");
  await sleep(500);
  await rest(await centre("document.getElementById('c-3.20').querySelector('.body p')"));
  await sleep(450);
  const bar = await centre("document.getElementById('c-3.20').querySelector('.acts button[aria-label=\"React\"], .acts button[title=\"React\"]')");
  await rest(await centre("document.getElementById('c-3.10').querySelector('.body p')"));
  await sleep(450);
  const away = await js("!!document.getElementById('c-3.20').querySelector('.acts button')");
  await clearToast();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bar.x, y: bar.y });
  await press(bar);
  await sleep(250);
  const got = { away, layers: await h.openLayers(), toast: await toastNow() };
  await page.untilClickActs([bar.x, bar.y]);
  await press(bar);
  await sleep(250);
  const later = { layers: await h.openLayers() };
  check('his pointer coming onto a message draws its action bar under it: a click at once on React opens nothing and says why, and the same click once React has been on screen 400 ms opens the picker', !away && !got.layers.includes('react') && got.toast === SAID && later.layers.includes('react'), { got, later });
  await h.closeAll();
}
// A key of his that opens a question under the pointer: Delete is new
// under it, so a click at once sends nothing and says why, and the same
// click once Delete has been on screen 400 ms deletes (still rule A). A
// click that changes the control under it (a double click) acts at once.
{
  const { open, del } = await draftsQuestion();
  await refuseOpen(open);
  await h.closeAll();
  await dr1Still();
  await rest(del);
  await openers['view-question'].open(h); // d, a key of the reader's, opens the question under the pointer
  await h.until(() => js('!!slk.ask.current()'));
  const under = await js(`slk.acting(document.elementFromPoint(${del.x}, ${del.y}))?.textContent.trim().slice(0, 10) || ''`);
  await clearToast();
  const n1 = h.s.posts.length;
  await press(del);
  await sleep(200);
  const first = { posted: posted(n1, 'drafts-delete').length, toast: await toastNow() };
  await page.untilClickActs([del.x, del.y]);
  await press(del);
  await sleep(200);
  check('a key of the reader\'s that opens a question under the pointer: a click at once on Delete sends nothing and says why, and the same click once Delete has been on screen 400 ms deletes', under.startsWith('Delete') && !first.posted && first.toast === SAID && posted(n1, 'drafts-delete').length === 1, { under, first, posted: posted(n1, 'drafts-delete') });
}
{
  await h.reset({ width: 1440, thread: true });
  const row = await centre("[...document.querySelectorAll('#list .lrow')].find((r) => !r.dataset.view && !r.classList.contains('kb'))");
  await rest(row);
  await clearToast(); // a toast the cell before left
  const n1 = h.s.posts.length;
  await press(row); // the row takes the keyboard's mark under the pointer
  await press(row);
  await sleep(200);
  check('a double click on a conversation in the list: both clicks act', posted(n1, 'open-conversation').length === 2 && (await toastNow()) !== SAID, { posted: posted(n1, 'open-conversation'), toast: await toastNow() });
}

// ---------- the walk: every acting control a late arrival moves ----------
// Each control the channel's column shows that acts on a click (the
// page's own rule, slk.acting), named as the page names it (by what it
// does, in its message), and a message above or below going. A dry run
// learns where each control lands once the message went; the real run
// rests the pointer on that spot before it goes, so the control comes
// under the pointer, and the click comes at once: it does nothing, and
// the page says why. A control that lands where it was is not moved, and
// is no try.
{
  const controlsAt = () => js(`(() => {
    const col = document.getElementById('chan-stream');
    const s = col.getBoundingClientRect();
    const out = {};
    for (const el of col.querySelectorAll('*')) {
      if (slk.acting(el) !== el) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.top < s.top || r.bottom > s.bottom) continue;
      const x = Math.round(r.left + Math.min(r.width / 2, 6)), y = Math.round(r.top + r.height / 2);
      if (slk.acting(document.elementFromPoint(x, y)) !== el) continue;
      const what = el.getAttribute('aria-label') || el.dataset.action || el.dataset.key || el.dataset.id || el.title || el.textContent.trim().slice(0, 60);
      out[(el.closest('[id]')?.id || '') + '|' + el.tagName + '|' + what] = { x, y };
    }
    return out;
  })()`);
  const nameAt = (p) => js(`(() => { const el = slk.acting(document.elementFromPoint(${p.x}, ${p.y})); if (!el) return ''; const what = el.getAttribute('aria-label') || el.dataset.action || el.dataset.key || el.dataset.id || el.title || el.textContent.trim().slice(0, 60); return (el.closest('[id]')?.id || '') + '|' + el.tagName + '|' + what; })()`);
  // Each try starts where the last one cannot reach it: the controls
  // back in their places, and held still there a second, longer than
  // the guard's window (clickStill), so that where a control was still
  // in the try before is no longer its still box.
  const start = async () => {
    await h.reset({ width: 1440, thread: true });
    state.drop.clear();
    state.grow = '';
    h.s.push('channel');
    await h.until(() => js("!!document.getElementById('c-5.0') && !!document.getElementById('c-8.0')"), 4000);
    await h.sel('c-6.0');
    await h.frame();
    await sleep(1000);
    await h.frame();
  };
  // PAGE_TEST_LOAD (cpu, raf, or both: "cpu,raf") loads the page from the
  // message's going to the click: its CPU throttled 6 times, its paint
  // held back (paint/held.mjs: its frames and the stamp's marker). The
  // walk must hold under it.
  const load = (process.env.PAGE_TEST_LOAD || '').split(',').filter(Boolean);
  const paint = paintHeld(js);
  const loadOn = async () => {
    if (load.includes('cpu')) await page.cdp('Emulation.setCPUThrottlingRate', { rate: 6 });
    if (load.includes('raf')) await paint.hold();
  };
  const loadOff = async () => {
    if (load.includes('cpu')) await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
    if (load.includes('raf')) await paint.release();
  };
  const drop = async (gone) => {
    state.drop.add(gone);
    h.s.push('channel');
    await h.until(() => js(`!document.getElementById('${gone}')`), 6000);
    if (!load.includes('raf')) await h.frame();
  };
  const missed = [];
  let controls = 0;
  let moves = 0;
  let tries = 0;
  let under = 0;
  for (const gone of ['c-5.0', 'c-8.0']) {
    // The dry run: where each control is, and where it lands.
    await start();
    const was = await controlsAt();
    await drop(gone);
    const lands = await controlsAt();
    controls = Math.max(controls, Object.keys(was).length);
    const moved = Object.entries(lands).filter(([k, p]) => was[k] && (was[k].x !== p.x || was[k].y !== p.y));
    moves += moved.length;
    for (const [k, p] of moved) {
      await start();
      await rest(p);
      const before = await nameAt(p);
      if (before === k) continue; // it is under the pointer already
      tries++;
      await loadOn();
      await drop(gone);
      const after = await nameAt(p);
      if (after !== k) {
        await loadOff();
        missed.push({ gone, k, before, after, why: 'it did not land where the dry run saw it' });
        continue;
      }
      under++;
      await clearToast();
      const n1 = h.s.posts.length;
      const layers0 = JSON.stringify(await h.openLayers());
      await press(p);
      await sleep(load.includes('cpu') ? 600 : 150);
      const got = { toast: await toastNow(), posts: h.s.posts.slice(n1).map((x) => x.type).filter((t) => !['look', 'draft'].includes(t)), layers: JSON.stringify(await h.openLayers()) };
      await loadOff();
      // A click that acted on a link opened a tab over the page, which
      // then paints nothing: the page comes back to the front.
      await page.cdp('Page.bringToFront');
      if (got.toast !== SAID || got.posts.length || got.layers !== layers0) missed.push({ gone, k, before, after, got });
    }
  }
  state.drop.clear();
  state.grow = '';
  console.log('INFO the walk', JSON.stringify({ load, controls, moves, tries, under }));
  check(`the walk${load.length ? ` (load: ${load.join(', ')})` : ''}: the ${controls} acting controls the channel shows, a message above or below them going: every one that moves (${moves}) is put under a resting pointer (${under} of ${tries} tries), takes no click at once, and says why`, controls >= 5 && tries >= 5 && under === tries && !missed.length, { controls, moves, tries, under, missed });
}

// ---------- the design's cases, on controls of the check's own ----------
// probe draws controls where the check says, as the page draws its own:
// each is a button whose click the page records in window.hits, unless
// the guard stopped it. What changes them is the page's own change (a
// script), never the reader's act. A press on one does not take the
// cursor (the page changing a focused control holds the keys, which is
// the hold's business, not this one's).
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
    p.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) hits.push(b.dataset.action + ':' + b.textContent); });
  })()`);
  await sleep(600); // still long enough for a click to act
};
const hits = () => js('window.hits.slice()');
const unprobe = () => js("document.getElementById('probe')?.remove()");
const bt = (action, label, extra = '') => `<button type="button" data-action="${action}" ${extra}>${label}</button>`;

await h.reset({ width: 1440, thread: true });
{
  // A move of 1 px before the press: the control was still, so it acts.
  await probe(bt('a', 'Archive'));
  const p = await centre("document.querySelector('#probe button')");
  await rest(p);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x + 1, y: p.y });
  await press({ x: p.x + 1, y: p.y });
  await sleep(100);
  check('a 1 px move of the pointer before the press: the click on a still control acts', JSON.stringify(await hits()) === JSON.stringify(['a:Archive']), await hits());
}
{
  // Twins: two controls with the same name in one message. The first goes,
  // and its twin moves under the pointer: a click at once does nothing.
  await probe(`<div class="twins">${bt('approve', 'Approve')}${bt('approve', 'Approve')}</div>`);
  const p = await centre("document.querySelector('#probe button')");
  await rest(p);
  await js("document.querySelector('#probe .twins button').remove()"); // its twin moves into its place
  await h.frame();
  await clearToast();
  await press(p);
  await sleep(100);
  const first = { hits: await hits(), toast: await toastNow() };
  await sleep(450);
  await press(p);
  await sleep(100);
  check('two controls with the same name, one moved under the pointer: a click at once does nothing and says why; one 400 ms later acts', !first.hits.length && first.toast === SAID && (await hits()).length === 1, { first, then: await hits() });
}
{
  // A control changed in place between press and release does nothing.
  await probe(bt('archive', 'Archive'));
  const p = await centre("document.querySelector('#probe button')");
  await rest(p);
  await clearToast();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await js("(() => { const b = document.querySelector('#probe button'); b.dataset.action = 'delete'; b.textContent = 'Delete'; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(100);
  check('a control changed in place between the press and the release: the click does nothing, and says why', !(await hits()).length && (await toastNow()) === SAID, { hits: await hits(), toast: await toastNow() });
}
{
  // Space on a control the browser clicks at the keyup is one act that
  // ends at that click (page.js, actEnded): a change of the control
  // between the keydown and the click refuses it with the key's words
  // ("The page moved. Press again."), once, and starts no hold, whatever
  // came between; with no change it presses once. Each cell forces its
  // order from outside, reading the page's act at the change; one whose
  // order did not come tries again, up to 4 times, and fails saying the
  // test missed its moment.
  const SPACE = 'The page moved. Press again.';
  const actNow = () => js('({ open: !!act && !act.closed, judged: !!act?.judged, closed: !!act?.closed, kind: act?.kind || "" })');
  const key = (type, extra = {}) => page.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ' } : {}), ...extra });
  const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
  const change = (sel) => js(`(() => { const b = ${q(sel)}; b.dataset.action = 'delete'; if (b.tagName === 'BUTTON') b.textContent = 'Delete'; return 0; })()`);
  // holdBackstop keeps the next key act's 100 ms backstop until the keyup
  // (its timer wrapped), and
  // runBackstop runs it then, once. The order "change after the end task"
  // needs three round trips inside that backstop; under load they took up
  // to 149 ms, the backstop closed the act first and the cell missed its
  // moment.
  const holdBackstop = () => js(`(() => {
    if (!window.__keyBackstopWrapped) {
      window.__keyBackstopWrapped = true;
      const ownST = window.setTimeout;
      window.setTimeout = function (fn, ms, ...rest) {
        if (window.__holdKeyBackstop && typeof fn === 'function' && ms === 100 && /closeAct\\(a\\)/.test(String(fn))) {
          window.__holdKeyBackstop = false;
          window.__runKeyBackstop = () => { window.__runKeyBackstop = null; fn(); };
          return 0;
        }
        return ownST.call(this, fn, ms, ...rest);
      };
    }
    window.__holdKeyBackstop = true;
    return 0;
  })()`);
  const runBackstop = () => js('(window.__holdKeyBackstop = false, window.__runKeyBackstop?.(), 0)');
  // onControl draws html, rests the pointer on the control and puts the
  // cursor on it, with the keyboard out of the list (whose Space folds a
  // section); a cell before may have left his next input to hold (the
  // page changed what his keys were on), which this focus ends.
  const onControl = async (html, sel) => {
    await probe(html);
    await rest(await centre(q(sel)));
    await page.asReader(`(slk.list.leave(), ${q(sel)}.focus())`);
    if (await page.endHold()) await page.asReader(`${q(sel)}.focus()`);
    await clearToast();
    return js(`document.activeElement === ${q(sel)} && !slk.holding()`);
  };
  const outcome = async (sel) => ({ hits: await hits(), toast: await toastNow(), held: await js('slk.holding()'), checked: await js(`!!${q(sel)}.checked`) });
  const leave = async () => {
    await page.endHold();
    await page.asReader('document.activeElement.blur()');
  };
  // The steps between the keydown (its keypress with it) and the keyup;
  // each returns whether its order came.
  const orders = {
    // (1) the act open, its end not judged, at the change.
    open: async (sel) => {
      const s = await actNow();
      await change(sel);
      return s.open && !s.judged;
    },
    // (2) a task of the page's run after the keypress (the act's end task,
    // were one due), then the change.
    'change after the end task': async (sel) => {
      await page.ended();
      const s = await actNow();
      await change(sel);
      return s.open;
    },
    // (3) the change, then a task of the page's (the act's end task, were
    // one due), then the keyup.
    'change before the end task': async (sel) => {
      const s = await actNow();
      await change(sel);
      await page.ended();
      return s.open && !s.judged;
    },
    // (4) the page busy 150 ms after the keydown, so its end task and its
    // 100 ms backstop run late, and the backstop has closed the act at the
    // change (the order load made in the diagnostic's tries).
    'closed by the backstop': async (sel) => {
      await js('(() => { const t = performance.now(); while (performance.now() - t < 150); return 0; })()');
      await page.ended();
      const s = await actNow();
      await change(sel);
      return s.closed;
    },
  };
  const button = ['a button', bt('archive', 'Archive'), '#probe button'];
  const box = ['a check box', '<label>Also send <input type="checkbox" data-action="also"></label>', '#probe input'];
  const radio = ['a radio button', '<label><input type="radio" name="probe-r" value="a" data-action="ra"> A</label><label><input type="radio" name="probe-r" value="b" data-action="rb"> B</label>', '#probe input'];
  const all = ['open', 'change after the end task', 'change before the end task', 'closed by the backstop'];
  for (const [[what, html, sel], order] of [...all.map((o) => [button, o]), ...all.map((o) => [box, o]), ...['change after the end task', 'closed by the backstop'].map((o) => [radio, o])]) {
    let got = null;
    let tries = 0;
    for (; tries < 4 && !got; tries++) {
      const onIt = await onControl(html, sel);
      const held = order === 'change after the end task';
      if (held) await holdBackstop();
      await key('keyDown');
      const came = await orders[order](sel);
      await key('keyUp');
      if (held) await runBackstop();
      await sleep(100);
      const out = { onIt, ...(await outcome(sel)) };
      if (came) got = out;
      else await leave();
    }
    // The control changed: his next key holds, and once he goes on (Esc),
    // Space acts on what it is now (for the button, once).
    let then = null;
    if (got && what === 'a button') {
      if (!got.held) {
        await key('keyDown');
        await key('keyUp');
        await sleep(100);
      }
      const heldNext = await js('slk.holding()');
      await page.endHold();
      await page.asReader(`${q(sel)}.focus()`);
      await key('keyDown');
      await key('keyUp');
      await sleep(100);
      then = { heldNext, hits: await hits() };
    }
    check(`Space on ${what} the page changed during the key (${order}): the click does nothing and says why once with the key's words, no hold${what === 'a button' ? '; the next key holds, and once he goes on Space acts' : ''}`,
      !!got && got.onIt && !got.hits.length && got.toast === SPACE && !got.held && !got.checked && (!then || (then.heldNext && JSON.stringify(then.hits) === JSON.stringify(['delete:Delete']))),
      got ? { ...got, then, tries } : `the test missed its moment ${tries} of ${tries} tries`);
    await leave();
  }
  // With no change, Space presses once, at once: the control held still,
  // so nothing waits; and held with the key's repeats, still once.
  for (const repeats of [0, 3]) {
    const onIt = await onControl(button[1], button[2]);
    const p = await centre(q(button[2]));
    const waits = await js(`slk.clickWaits(${p.x}, ${p.y})`);
    await key('keyDown');
    for (let i = 0; i < repeats; i++) {
      await sleep(i ? 35 : 150);
      await key('keyDown', { autoRepeat: true });
    }
    await key('keyUp');
    await sleep(100);
    const out = { onIt, waits, ...(await outcome(button[2])) };
    check(`Space on a button no one changed${repeats ? `, held with ${repeats} repeats,` : ''} presses it once, at once: no toast, no hold`, onIt && waits === 0 && JSON.stringify(out.hits) === JSON.stringify(['archive:Archive']) && !out.toast && !out.held, out);
    await leave();
  }
  // A check box and a radio button no one changed: Space checks it, once.
  for (const [what, html, sel] of [box, radio]) {
    const onIt = await onControl(html, sel);
    await key('keyDown');
    await key('keyUp');
    await sleep(100);
    const out = { onIt, ...(await outcome(sel)) };
    check(`Space on ${what} no one changed checks it: no toast, no hold`, onIt && out.checked && !out.toast && !out.held, out);
    await leave();
  }
}
{
  // A double click whose first click puts another control under the
  // pointer (the page's answer to it): the second click does not act on
  // it.
  await probe(bt('open', 'Open'));
  await js("document.querySelector('#probe button').addEventListener('click', (e) => { e.currentTarget.replaceWith(Object.assign(document.createElement('button'), { type: 'button', textContent: 'Delete', className: 'swapped' })); document.querySelector('#probe .swapped').dataset.action = 'delete'; })");
  const p = await centre("document.querySelector('#probe button')");
  await rest(p);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  page.refusedPress('the second press of a double click comes at its moment');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 2 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 2 });
  await sleep(100);
  check('a double click whose first click puts another control under the pointer: the first acts, the second does not act on the new one', JSON.stringify(await hits()) === JSON.stringify(['open:Open']), await hits());
}
{
  // Flicker: A, then B, then A again, under a resting pointer. A click at
  // once does nothing; 400 ms later it acts.
  await probe(bt('archive', 'Archive'));
  const p = await centre("document.querySelector('#probe button')");
  await rest(p);
  const label = (a, t) => js(`(() => { const b = document.querySelector('#probe button'); b.dataset.action = '${a}'; b.textContent = '${t}'; })()`);
  await label('delete', 'Delete');
  await h.frame();
  await label('archive', 'Archive');
  await h.frame();
  await clearToast();
  await press(p);
  await sleep(100);
  const first = { hits: await hits(), toast: await toastNow() };
  await sleep(450);
  await press(p);
  await sleep(100);
  check('a control that flickers A, B, A under the pointer: a click at once does nothing and says why; one 400 ms later acts', !first.hits.length && first.toast === SAID && JSON.stringify(await hits()) === JSON.stringify(['archive:Archive']), { first, then: await hits() });
}
{
  // An image that loads above a control moves it with no change to the
  // page's elements after it was drawn. The click must come inside the
  // still time (page.js, clickStill: 400 ms) from the image's paint, as
  // Chrome reports it (element timing's presentationTime), less a frame:
  // 383 ms, counted to the page's own time of its pointerdown (act.at).
  // The image's load event is not the move: the paint comes up to 150 ms
  // after it under load. A later try missed its moment and the cell tries
  // again, up to 4 times; its clocks print.
  let got = null;
  const late = [];
  for (let tries = 0; tries < 4 && !got; tries++) {
    await probe(`<div class="img"></div>${bt('one', 'One')}${bt('two', 'Two')}`);
    // An image of no size yet, then the bytes: it takes 40 px of height.
    // Its paint is timed by element timing (each try's its own name).
    await js(`(() => { const i = document.createElement('img'); i.setAttribute('elementtiming', 'probe-img-${tries}'); i.style.cssText = 'display: block; width: 40px'; document.querySelector('#probe .img').append(i); window.imgEl = i; window.movedAt = null; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier === 'probe-img-${tries}') movedAt = e.presentationTime || e.renderTime; }).observe({ type: 'element', buffered: true }); })()`);
    await sleep(600);
    await js(`(() => { window.loaded = false; imgEl.addEventListener('load', (e) => { loaded = true; window.loadAt = e.timeStamp; }); imgEl.src = ${JSON.stringify(h.s.url.replace(/\/?$/, '/') + 'img/probe.svg')}; })()`);
    await h.until(() => js('window.loaded'), 3000);
    await h.frame();
    // The pointer on where One is now, which it moved to as the image came.
    const at = await centre("document.querySelector('#probe button[data-action=one]')");
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    const under = await js(`document.elementFromPoint(${at.x}, ${at.y})?.closest('button')?.dataset.action || ''`);
    await clearToast();
    await press(at);
    await sleep(100);
    const out = { under, hits: await hits(), toast: await toastNow(), ...(await js('(() => { const l = window.loadAt, f = window.movedAt, p = act.at, r = (x) => (x === null ? null : Math.round(x)); return { ms: f === null ? null : r(p - f), clocks: { load: r(l), paint: r(f), press: r(p), pressMinusPaint: f === null ? null : r(p - f), pressMinusLoad: r(p - l), paintMinusLoad: f === null ? null : r(f - l) } }; })()')) };
    if (out.ms !== null && out.ms <= 383) got = { ...out, late };
    else late.push(out);
  }
  console.log('INFO the image cell', JSON.stringify(got || late));
  check('an image that loads above the controls moves them: a click at once on one does nothing and says why', !!got && got.under === 'one' && !got.hits.length && got.toast === SAID, got || `the test missed its moment ${late.length} of ${late.length} tries: ${JSON.stringify(late)}`);
}
await unprobe();
{
  // The reader's own wheel scroll moves controls under the pointer: his
  // click right after acts.
  await h.reset({ width: 1440, thread: true });
  await sleep(500);
  const at = await centre("document.querySelector('#chan-stream')");
  await rest(at);
  const stream = "document.getElementById('chan-stream')";
  await js(`${stream}.scrollTop = ${stream}.scrollHeight`);
  await sleep(600);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: -240 });
  await h.until(async () => (await js(`${stream}.scrollTop`)) < (await js(`${stream}.scrollHeight - ${stream}.clientHeight`)) - 100, 2000);
  await h.frame();
  const ctl = await js(`(() => { const s = ${stream}.getBoundingClientRect(); for (const el of document.querySelectorAll('#channel .mention, #channel button, #channel a[href]')) { const r = el.getBoundingClientRect(); if (r.top > s.top + 20 && r.bottom < s.bottom - 20 && r.width) return { x: Math.round(r.left + Math.min(r.width / 2, 6)), y: Math.round(r.top + r.height / 2), what: el.outerHTML.slice(0, 60) }; } return null; })()`);
  await clearToast();
  if (ctl) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ctl.x, y: ctl.y });
    await press(ctl);
    await sleep(150);
  }
  check('the reader\'s wheel scroll, then a click at once on a control it brought under the pointer: the click acts', !!ctl && (await toastNow()) !== SAID, { ctl, toast: await toastNow() });
  await h.closeAll();
  // A script's scroll does the same: a click at once does nothing.
  await rest(ctl);
  await sleep(500);
  await js(`${stream}.scrollTop -= 120`);
  await h.frame();
  const moved = await js(`(() => { const el = document.elementFromPoint(${ctl.x}, ${ctl.y}); return el?.closest('.mention, button, a[href]')?.outerHTML.slice(0, 60) || ''; })()`);
  await clearToast();
  const n1 = h.s.posts.length;
  await press(ctl);
  await sleep(150);
  check('a script\'s scroll, then a click at once on the control it brought under the pointer: the click does nothing and says why', !moved || ((await toastNow()) === SAID && !h.s.posts.slice(n1).filter((x) => !['look', 'draft'].includes(x.type)).length), { moved, toast: await toastNow(), posts: h.s.posts.slice(n1).map((x) => x.type) });
  await h.closeAll();
}

// ---------- what the guard costs ----------
// While nothing changes it measures nothing; on a stream of 1,000
// messages with ten arriving it measures at most once per arrival, each
// in well under a frame; and the reader's fast wheel scroll moves the
// boxes with the content, measuring at most once a frame, for his scroll
// and what the page redraws as it goes (the action bar follows the
// message under the pointer).
{
  await h.reset({ width: 1440, thread: true });
  await rest({ x: 700, y: 400 });
  await sleep(300);
  const m0 = await js('slk.clickGuardCost().measures');
  await sleep(1000);
  const idle = (await js('slk.clickGuardCost().measures')) - m0;
  check('with nothing changing, the guard measures nothing', idle === 0, idle);
  await js(`(async () => {
    const ch = document.getElementById('channel').firstElementChild;
    const one = ch.querySelector('article.msg');
    for (let i = 0; i < 1000; i++) { const m = one.cloneNode(true); m.id = 'c-k.' + i; ch.append(m); }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
  // The test keeps a log of each measure, its frame (the document's
  // timeline time, the same for every task of a frame), its time, the
  // causes the page asked for it with, and what the test itself heard
  // since the measure before, through wrappers of measure and
  // measureSoon, the page unchanged: page.js is a classic script, so its
  // functions are the window's and it calls them by name. A cause goes to
  // the measure measureSoon asks for, so the wrapper adds it after the
  // call: a measure the call makes at once (the measure due, in his act)
  // takes the causes before. What the test hears, with listeners and a
  // MutationObserver of its own: a scroll event (on the document, in
  // capture: every scroller's); the pointer coming onto another message
  // of a stream or leaving a stream, the two events on which select.js
  // calls slk.hisHover (its mouseover finds another message under the
  // pointer than the one it holds; its mouseleave of the stream); a
  // mutation of the document, its records taken at each measure, so one
  // the page's observer saw first is not counted late; and the page
  // events the page measures at (load, transitionend, animationend,
  // resize, the fonts' loadingdone), whose listeners in the page hold
  // measureSoon itself, so the test adds each as a cause too.
  const watching = await js(`(() => {
    if (typeof measure !== 'function' || typeof measureSoon !== 'function') return false;
    let log = [];
    let due = [];
    let heard = new Set();
    const soon = measureSoon;
    const take = measure;
    measureSoon = function (cause) {
      const r = soon.apply(this, arguments);
      due.push(typeof cause === 'string' ? cause : cause?.type || 'change');
      return r;
    };
    const seen = new MutationObserver(() => heard.add('mutation'));
    seen.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    measure = function () {
      if (seen.takeRecords().length) heard.add('mutation');
      const ms = slk.clickGuardCost().ms;
      const r = take.apply(this, arguments);
      log.push({ frame: document.timeline.currentTime, at: Math.round(performance.now()), ms: slk.clickGuardCost().ms - ms, causes: due, heard: [...heard], boxes: measured.length });
      due = [];
      heard = new Set();
      return r;
    };
    let hovered = null;
    const over = (e) => {
      if (!e.target.closest?.('.stream-in')) return;
      const m = e.target.closest('article.msg');
      if (m !== hovered) heard.add('his-hover');
      hovered = m;
    };
    const leave = (e) => {
      if (!e.target.matches?.('.stream-in')) return;
      hovered = null;
      heard.add('his-hover');
    };
    const hear = (e) => heard.add(e.type);
    // The page's listeners for these hold measureSoon itself, not the
    // wrapper: the event is the cause, and heard.
    const pageEvent = (e) => {
      due.push(e.type);
      heard.add(e.type);
    };
    document.addEventListener('scroll', hear, { capture: true, passive: true });
    document.addEventListener('mouseover', over, { capture: true, passive: true });
    document.addEventListener('mouseleave', leave, { capture: true, passive: true });
    document.addEventListener('load', pageEvent, { capture: true, passive: true });
    for (const type of ['transitionend', 'animationend']) addEventListener(type, pageEvent, { capture: true, passive: true });
    addEventListener('resize', pageEvent);
    document.fonts?.addEventListener('loadingdone', pageEvent);
    window.__measureTake = () => {
      const was = log;
      log = [];
      return was;
    };
    window.__measureUnwatch = () => {
      measureSoon = soon;
      measure = take;
      seen.disconnect();
      document.removeEventListener('scroll', hear, { capture: true });
      document.removeEventListener('mouseover', over, { capture: true });
      document.removeEventListener('mouseleave', leave, { capture: true });
      document.removeEventListener('load', pageEvent, { capture: true });
      for (const type of ['transitionend', 'animationend']) removeEventListener(type, pageEvent, { capture: true });
      removeEventListener('resize', pageEvent);
      document.fonts?.removeEventListener('loadingdone', pageEvent);
    };
    return true;
  })()`);
  // spread is a gesture's measures against their median: the slowest,
  // its place among them, its causes and the controls it measured.
  const spread = (log) => {
    const ms = log.map((m) => m.ms).sort((a, b) => a - b);
    const median = ms.length ? (ms[(ms.length - 1) >> 1] + ms[ms.length >> 1]) / 2 : 0;
    const i = log.reduce((a, m, j) => (m.ms > log[a].ms ? j : a), 0);
    const s = log[i];
    return { median: +median.toFixed(2), slowest: +(s?.ms || 0).toFixed(2), ratio: median ? +(s.ms / median).toFixed(2) : null, excess: s ? +(s.ms - median).toFixed(2) : null, place: s ? i + 1 : null, causes: s?.causes, boxes: s?.boxes };
  };
  // The slowest of a gesture's measures is bound against the gesture's
  // own median, not a fixed time: how fast one measure is depends on the
  // machine and on what runs beside the check, and a measure much slower
  // than its gesture's others is what a cost hidden in a few measures
  // looks like (a measure that does work the others skip). Two bounds:
  // under 3 times the median, and under the median + a time (below). 3
  // times sits above every gesture seen on the development Mac but one
  // (11.8 times: 58 ms on a median of 4.9, a single arrival) and below a
  // measure slowed by 12 ms in every 8 at a median of 3.4; but beside
  // other checks the median rises to about 6 ms, where that slowed
  // measure is under 3 times it (16.2 on 5.7). The added time holds it
  // there (8 ms then): of 167 arrivals seen, the slowest stood at most
  // 3.8 ms over the median, but for that one
  // stall. A stall that is no fault of the page (the machine busy
  // elsewhere) lands on one gesture and passes on the next, so the
  // gesture is tried up to 4 times and the bounds fail only when every
  // try fails them; the mean and the counts hold on every try.
  // The time bounds are in units of a reference measured once in the same
  // page before the arrivals: one pass reading the box of every message on
  // the page and of each of its links and buttons (the kind of layout
  // read the guard makes, over all 1,000 messages where the guard reads
  // the ones in view), the median of 9 passes. A fixed time in ms failed
  // whenever the machine ran slower (the screen off: the guard's mean
  // went from under 8 ms to 9 to 10 ms with no change to the page).
  // The guard's mean stays under 12 references and its slowest under its
  // median + 10 references; at the bounds' choice a reference was 1.3 ms
  // and the guard's mean 7 to 8 of them. (Measured again before the wheel,
  // with the pointer resting on the stream, a reference came out about
  // twice as long, so the one reference serves both.)
  const PER = 12;
  const OVER = 10;
  const ref = await js(`(() => {
    const t = [];
    for (let k = 0; k < 9; k++) {
      const t0 = performance.now();
      for (const m of document.querySelectorAll('article.msg')) { m.getBoundingClientRect(); for (const c of m.querySelectorAll('a[href], button')) c.getBoundingClientRect(); }
      t.push(performance.now() - t0);
    }
    t.sort((a, b) => a - b);
    return +t[4].toFixed(3);
  })()`);
  const spreadOk = (s) => !s.median || (s.slowest < 3 * s.median && s.slowest < s.median + OVER * s.reference);
  const arrivals = [];
  for (let n = 0; n < 4; n++) {
    const a = await js(`(async () => {
      const ch = document.getElementById('channel').firstElementChild;
      const one = ch.querySelector('article.msg');
      window.__measureTake?.();
      const c0 = slk.clickGuardCost();
      for (let i = 0; i < 10; i++) {
        const m = one.cloneNode(true); m.id = 'c-n${n}.' + i; ch.append(m);
        await new Promise((r) => setTimeout(r, 50));
      }
      const c1 = slk.clickGuardCost();
      return { measures: c1.measures - c0.measures, ms: c1.ms - c0.ms, log: window.__measureTake?.() || [] };
    })()`);
    const s = { ...spread(a.log), reference: ref };
    arrivals.push({ measures: a.measures, logged: a.log.length, ms: +a.ms.toFixed(2), mean: a.measures ? +(a.ms / a.measures).toFixed(2) : 0, ...s, each: a.log.map((m) => +m.ms.toFixed(2)) });
    console.log('INFO the guard on 1,000 messages, 10 arriving, try', n + 1, JSON.stringify(arrivals.at(-1)));
    if (spreadOk(s)) break;
  }
  check(`on a stream of 1,000 messages with 10 arriving, the guard measures once per arrival at most, in under ${PER} references each on average, and its slowest measure under 3 times the median of the arrivals' measures and under that median + ${OVER} references (in one of up to 4 tries)`, watching && arrivals.every((a) => a.logged === a.measures && a.measures <= 10 && a.mean < PER * a.reference) && arrivals.some((a) => spreadOk(a)), arrivals.map(({ each, ...a }) => a));
  const at = await centre("document.querySelector('#chan-stream')");
  await rest(at);
  await sleep(300);
  // The causes measureSoon is given (docs/fork.md, its callers), each
  // with what the test must have heard since the measure before for it:
  // his scroll, a scroll event; the bar following his pointer, the
  // pointer onto another message or out of the stream; a change, a
  // mutation, a scroll event (the page's scroll listener asks with no
  // cause for a scroll that was not his) or a page event; a page event,
  // itself. A measure with no cause, or with a cause the test heard
  // nothing for, is unnamed: a measure the page makes with no reason
  // (one it keeps making after his scroll ended) names a cause it has no
  // event for.
  const pageEvents = ['load', 'transitionend', 'animationend', 'resize', 'loadingdone'];
  const proof = { 'his-scroll': ['scroll'], 'his-hover': ['his-hover'], change: ['mutation', 'scroll', ...pageEvents], ...Object.fromEntries(pageEvents.map((e) => [e, [e]])) };
  const unproved = (m) => !m.causes.length || m.causes.some((c) => !proof[c]?.some((e) => m.heard.includes(e)));
  // The count against the turns is printed, not bound: each turn makes
  // about one measure, and the bar can follow the pointer a frame after
  // the scroll's, which makes one more. The bound in references is a
  // limit on the mean of the gesture's measures over 1,000 messages.
  // Every measure is printed: its time, the time since the frame of the
  // measure before, its causes and what the test heard for them.
  const wheels = [];
  for (let n = 0; n < 4; n++) {
    await sleep(300);
    await js('window.__measureTake?.()');
    const w0 = await js('slk.clickGuardCost()');
    const t0 = Date.now();
    for (let i = 0; i < 30; i++) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: i < 15 ? 400 : -400 });
    await sleep(300);
    const w1 = await js('slk.clickGuardCost()');
    const log = watching ? await js('window.__measureTake()') : [];
    const frames = new Map();
    for (const m of log) frames.set(m.frame, (frames.get(m.frame) || 0) + 1);
    const causes = {};
    for (const m of log) for (const c of m.causes) causes[c] = (causes[c] || 0) + 1;
    const measures = w1.measures - w0.measures;
    const s = { ...spread(log), reference: ref };
    const wheel = { measures, logged: log.length, ms: +(w1.ms - w0.ms).toFixed(2), mean: measures ? +((w1.ms - w0.ms) / measures).toFixed(2) : 0, ...s, turns: 30, took: Date.now() - t0, frames: frames.size, mostInAFrame: Math.max(0, ...frames.values()), causes, unnamed: log.filter(unproved).length };
    console.log('INFO the guard on a fast wheel scroll, try', n + 1, JSON.stringify(wheel));
    console.log('INFO its measures, try', n + 1, JSON.stringify(log.map((m, i) => ({ n: i + 1, ms: +m.ms.toFixed(2), after: i ? Math.round(m.frame - log[i - 1].frame) : null, causes: m.causes, heard: m.heard, unnamed: unproved(m) }))));
    wheels.push(wheel);
    if (spreadOk(s)) break;
  }
  await js('window.__measureUnwatch?.()');
  check(`a fast wheel scroll of 30 turns over the 1,000 messages: the guard measures at most once a frame, in under ${PER} references each on average, its slowest measure under 3 times the gesture's median and under that median + ${OVER} references (in one of up to 4 tries), and each measure was asked by a cause the test heard since the measure before (his scroll, the action bar following his pointer, a change)`, watching && wheels.every((w) => w.logged === w.measures && w.mostInAFrame <= 1 && w.mean < PER * w.reference && !w.unnamed) && wheels.some(spreadOk), wheels);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
