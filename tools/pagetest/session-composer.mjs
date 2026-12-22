// The Claude Code panel's box and its button (session.js), in the t3
// look at 1440 px, as T3 Code's composer: while the session works and the
// box is empty the button is Interrupt (x's move, a square); with text
// typed it is Queue (Claude Code takes it when its turn ends) with a
// small Interrupt beside; when idle it is Send. When slk changes its
// meaning (a turn ends or begins) it is a new button: a click aimed at
// the old one within the still time sends nothing and interrupts
// nothing. Enter never interrupts; x interrupts only with the keys in the
// panel. The header's control ends the session and says so. The parts
// are fixture/session (internal/ui's TestSessionPageFixtures). Every name
// is invented.
//
//   node tools/pagetest/session-composer.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

const state = { name: 'following' };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => fx(state.name, 'session'),
  outcomes: () => '<div></div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const show = async (name) => {
  state.name = name;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-opts')`));
  await sleep(250);
};
const intoPanel = async () => {
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
};
const posts = (from) => s.posts.slice(from).filter((p) => /session/.test(p.type));
// button is the box's button and the small Interrupt as the reader reads them.
const button = () => js(`(() => { const b = document.querySelector('#session .sp-send'); const i = document.querySelector('#session .sp-int');
  return { word: b.textContent.trim(), action: b.dataset.action, square: !!b.querySelector('svg.sq'), int: i && !i.hidden && i.getClientRects().length ? i.textContent.trim() : '' }; })()`);
const centre = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const setBox = (text) => page.asReader(`(() => { const f = document.getElementById('session-box'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

if (look !== 't3') {
  check('the slk look draws no session panel', !(await js("!!document.querySelector('#session')?.getClientRects().length")));
  done();
}
await page.asReader("slk.pinned.view('thread')");

// ---------- Its words, by state ----------
await show('following');
await intoPanel();
let b = await button();
check('idle: the button is Send ↵, with no Interrupt beside it', b.word === 'Send ↵' && b.action === 'send-to-session' && !b.square && !b.int, b);
await page.shot('session-composer-idle.png');
const head = await js("document.querySelector('#session .sp-head')?.textContent.replace(/\\s+/g, ' ').trim()");
check('the header ends the session in its own words, End session, and says no Stop', head.includes('End session') && !/\bStop\b/.test(head), head);
await page.shot('session-composer-header.png');

await show('working');
await intoPanel();
b = await button();
check('working with the box empty: the button is Interrupt x, with its square shape', b.word === 'Interrupt x' && b.action === 'interrupt-session' && b.square && !b.int, b);
await page.shot('session-composer-working-empty.png');
let from = s.posts.length;
await page.click('#session .sp-send');
await sleep(250);
let sent = posts(from);
check('a click on Interrupt, held still, interrupts the turn (interrupt-session) and sends nothing else', sent.length === 1 && sent[0].type === 'interrupt-session', sent);

await page.key('i');
await page.type('Check the logs first');
b = await button();
check('working with text typed: the button is Queue ↵, and a small Interrupt sits beside it', b.word === 'Queue ↵' && b.action === 'send-to-session' && b.int === 'Interrupt', b);
await page.shot('session-composer-working-text.png');
from = s.posts.length;
await page.type('x');
await sleep(150);
check('x typed in the box is text: it interrupts nothing', !posts(from).length && (await js("document.getElementById('session-box').value")).endsWith('x'), posts(from));
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('Enter in the box queues the text (send-to-session), and never interrupts', sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'Check the logs firstx', sent);
await page.key('Escape');

// ---------- The button changes under the pointer ----------
// flipThenClick rests the pointer on the button in state before (with
// text in the box), has slk draw state after, and clicks there about at
// ms after the new button shows; it gives what was posted and how long
// after the change the click came.
const flipThenClick = async (before, after, text, at) => {
  await show(before);
  await intoPanel();
  await setBox(text);
  const [x, y] = await centre('#session .sp-send');
  await page.mouse(x, y);
  const was = await js("document.querySelector('#session .sp-send').dataset.mode");
  const flipped = js(`new Promise((ok) => { const t0 = performance.now(); const tick = () => { const m = document.querySelector('#session .sp-send')?.dataset.mode; if (m && m !== ${JSON.stringify(was)}) { window.__flipAt = performance.now(); return ok(true); } if (performance.now() - t0 > 3000) return ok(false); requestAnimationFrame(tick); }; tick(); })`);
  state.name = after;
  s.push('session', 'thread-state', 'pinned');
  const from = s.posts.length;
  if (!(await flipped)) return { flipped: false };
  if (at > 25) await sleep(at - 15);
  page.refusedPress(`a click ${at} ms after the button changed`);
  await page.mouse(x, y, true);
  // The press came before this, on the page's clock: an upper bound (the
  // gate may stop its click before any listener of the check's).
  const upTo = Math.round(await js('performance.now() - window.__flipAt'));
  await sleep(250);
  return { flipped: true, after: upTo, sent: posts(from) };
};
for (const at of [30, 120]) {
  const r = await flipThenClick('working', 'following', '', at);
  check(`the pointer rests on Interrupt and the turn ends: a click about ${at} ms later sends nothing and interrupts nothing`, r.flipped && r.after < 400 && !r.sent.length, r);
}
{
  // Once the new Send held still, a click with the box empty does
  // nothing; with text, it sends.
  await show('working');
  await intoPanel();
  const [x, y] = await centre('#session .sp-send');
  await page.mouse(x, y);
  state.name = 'following';
  s.push('session', 'thread-state', 'pinned');
  await until(() => js("document.querySelector('#session .sp-send')?.dataset.mode === 'send'"));
  from = s.posts.length;
  await page.mouse(x, y, true);
  await sleep(250);
  const empty = posts(from);
  await setBox('Now the tests');
  await page.mouse(x, y, true);
  await sleep(250);
  sent = posts(from);
  check('after the still time, a click on Send with the box empty does nothing; with text it sends', !empty.length && sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'Now the tests', { empty, sent });
}
for (const at of [30, 120]) {
  const r = await flipThenClick('following', 'working', 'Run the build', at);
  check(`the pointer rests on Send with text typed and a turn begins: a click about ${at} ms later neither sends nor interrupts`, r.flipped && r.after < 400 && !r.sent.length, r);
}

// ---------- Deny is for the question shown ----------
// The box's Deny answers the open question with the words typed. When
// slk replaces the question with another, Deny is a new button: a click
// (or Enter) aimed at the old one within the still time sends nothing and
// keeps the words; after it, Deny answers the question now shown.
const requestOf = (st) => fx(st, 'session').match(/class="sp-ask" data-request="([^"]*)"/)?.[1] || '';
const swapThen = async (how, at) => {
  await show('asks');
  await intoPanel();
  await setBox('Not that one');
  const [x, y] = await centre('#session .sp-send');
  if (how === 'click') await page.mouse(x, y);
  else await page.asReader("(document.getElementById('session-box').focus(), true)");
  const swapped = js(`new Promise((ok) => { const t0 = performance.now(); const tick = () => { if (document.querySelector('#session .sp-ask')?.dataset.request === ${JSON.stringify(requestOf('replaced'))}) { window.__swapAt = performance.now(); return ok(true); } if (performance.now() - t0 > 3000) return ok(false); requestAnimationFrame(tick); }; tick(); })`);
  state.name = 'replaced';
  s.push('session', 'thread-state', 'pinned');
  if (!(await swapped)) return { swapped: false };
  const from = s.posts.length;
  if (at > 25) await sleep(at - 15);
  if (how === 'click') {
    page.refusedPress(`a click ${at} ms after the question changed`);
    await page.mouse(x, y, true);
  } else {
    await page.key('Enter', { unseen: true });
  }
  const upTo = Math.round(await js('performance.now() - window.__swapAt'));
  await sleep(250);
  return { swapped: true, after: upTo, sent: posts(from), box: await js("document.getElementById('session-box').value") };
};
for (const how of ['click', 'Enter']) {
  for (const at of [50, 110, 200]) {
    const r = await swapThen(how, at);
    check(`the words typed for one question, slk replaces it: ${how === 'click' ? 'a click on Deny' : 'Enter'} about ${at} ms later sends nothing and keeps the words`,
      r.swapped && r.after < 400 && !r.sent.length && r.box === 'Not that one', r);
  }
}
{
  // After the still time, Deny answers the question now shown.
  await show('asks');
  await intoPanel();
  await setBox('Not that one');
  state.name = 'replaced';
  s.push('session', 'thread-state', 'pinned');
  await until(() => js(`document.querySelector('#session .sp-ask')?.dataset.request === ${JSON.stringify(requestOf('replaced'))}`));
  from = s.posts.length;
  await page.click('#session .sp-send');
  await sleep(250);
  sent = posts(from);
  check('a click on Deny after the still time denies the question now shown, with the words', sent.length === 1 && sent[0].type === 'answer-session' && sent[0].request === requestOf('replaced') && sent[0].allow === false && sent[0].text === 'Not that one', sent);
}

// ---------- At the narrowest panel the reader can drag to ----------
// resize.js keeps the panel at 360 px at least: the options row, the box
// with Queue and the small Interrupt, all inside it.
const narrow = async () => js("(frameEl.classList.add('session-sized'), document.getElementById('session').style.setProperty('--session-w', '360px'), true)");
// fits says what of the panel at 360 px is outside it, what overlaps
// (the header's pieces, the row's options), what text is cut short, and
// the box's width.
const fits = () => js(`(() => { const p = document.getElementById('session').getBoundingClientRect(); const out = [], overlap = [], cut = [];
  const seen = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length);
  for (const el of seen('#session .sp-opt, #session .sp-send, #session .sp-int:not([hidden]), #session .sp-head > :not(.sp-gap)')) { const r = el.getBoundingClientRect(); if (r.left < p.left - 0.5 || r.right > p.right + 0.5) out.push(el.className + ' ' + Math.round(r.left) + '-' + Math.round(r.right)); }
  for (const group of ['#session .sp-head > :not(.sp-gap)', '#session .sp-opt']) { const els = seen(group); for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect(); if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlap.push(els[i].className + ' / ' + els[j].className); } }
  for (const el of seen('#session .sp-opt b, #session .sp-head .st, #session .sp-end .nm')) if (el.scrollWidth > el.clientWidth + 1) cut.push(el.textContent);
  const f = document.getElementById('session-box').getBoundingClientRect(); return { width: Math.round(p.width), out, overlap, cut, field: Math.round(f.width) }; })()`);
await show('working');
await narrow();
await intoPanel();
await setBox('');
await page.key('i');
await page.type('Check the logs first');
let fit = await fits();
check('at 360 px, working with text typed: the row, Queue, the small Interrupt and the header fit inside the panel, nothing overlaps or is cut short, the box keeps 120 px', fit.width <= 362 && !fit.out.length && !fit.overlap.length && !fit.cut.length && fit.field >= 120, fit);
await page.shot('session-composer-360-working-text.png');
await page.key('Escape');
await show('stopped');
fit = await fits();
check('at 360 px, a stopped session: the row with Next session fits inside the panel, nothing overlaps or is cut short', fit.width <= 362 && !fit.out.length && !fit.overlap.length && !fit.cut.length, fit);
await page.shot('session-composer-360-stopped.png');
await js("(frameEl.classList.remove('session-sized'), document.getElementById('session').style.removeProperty('--session-w'), true)");

// ---------- x interrupts only with the keys in the panel ----------
await show('working');
await intoPanel();
from = s.posts.length;
await page.key('x');
await sleep(250);
sent = posts(from);
check('x with the keys in the panel interrupts while it works', sent.length === 1 && sent[0].type === 'interrupt-session', sent);
await show('following');
await intoPanel();
from = s.posts.length;
await page.key('x');
await sleep(250);
check('x while idle interrupts nothing', !posts(from).length, posts(from));

// ---------- the notice's Undo key passes through the panel ----------
await intoPanel();
await js("(window.__reached = [], document.addEventListener('keydown', (e) => window.__reached.push([e.key, e.defaultPrevented])), true)");
await page.key('u');
await page.key('q');
await sleep(150);
const reached = await js('window.__reached');
check('with the keys in the panel, u goes on to the notice (Undo), and a key the panel does not know stops there', JSON.stringify(reached) === JSON.stringify([['u', false]]), reached);

done();
