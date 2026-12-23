// The Claude Code panel's box and its button (session.js), in the t3
// look at 1440 px, as T3 Code's composer: while the session works and the
// box is empty the button is Interrupt (x's move, a square); with text
// typed it is Queue (Claude Code takes it when its turn ends) with a
// small Interrupt beside; when idle it is Send. When slk changes its
// meaning (a turn ends or begins) it is a new button: a click aimed at
// the old one within the still time sends nothing and interrupts
// nothing. Enter never interrupts; x interrupts only with the keys in the
// panel. The header's control ends the session and says so. The box is as
// tall as its text, as T3 Code's composer is: two lines at least, 208 px
// at most with the text scrolling inside, two lines again after a send.
// The parts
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

const state = { name: 'following', refuses: false };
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
    if (state.refuses && b.type === 'send-to-session') {
      res.statusCode = 409;
      return res.end('Not now (an invented refusal).');
    }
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

// ---------- The box's height, as T3 Code's composer's ----------
// T3 Code's composer (ComposerPromptEditorTiptap.tsx) is two lines tall at
// least, as tall as its text up to 208 px (max-h-52), scrolls its text
// inside past that, shrinks as text is deleted, is two lines again after
// a send, and has no handle to drag. The box here does the same, whatever
// changed its text: his typing, a send, a refusal that gives the text
// back, the page itself. The transcript above stays at its end, or at the
// line the reader scrolled it to. In a panel too short for the box (under
// the thread, in a short window) it stops where the options row would
// leave the panel, and scrolls inside from there.
const TWO = 2 * 22 + 2; // px: two lines of the field and its 1 px above and below
const MOST = 208; // px: T3 Code's max-h-52
// boxNow is the box as drawn: its height (h), the height its text needs at
// its width (text, measured on a twin with no least or most height),
// whether the text scrolls inside it and shows its last line, where the
// caret is (the browser shows the caret, which can leave a few pixels
// under the line out of view), the
// button's place in the box's corner, where the transcript is, and what
// of the panel is in view.
const boxNow = async () => {
  await sleep(150);
  return js(`(() => {
    const f = document.getElementById('session-box'); const row = f.closest('.sp-boxrow'); const p = document.getElementById('session'); const t = p.querySelector('.sp-scroll');
    const twin = f.cloneNode(); twin.removeAttribute('id'); twin.rows = 1; twin.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;flex:none;height:auto;min-height:0;max-height:none;width:' + f.offsetWidth + 'px';
    row.append(twin); twin.value = f.value; const text = twin.scrollHeight; twin.remove();
    const r = row.getBoundingClientRect(), b = p.querySelector('.sp-send').getBoundingClientRect(), pr = p.getBoundingClientRect();
    const seen = (el) => { const q = el?.getBoundingClientRect(); return !!q && q.height > 0 && q.top >= pr.top - 0.5 && q.bottom <= Math.min(pr.bottom, innerHeight) + 0.5; };
    return { h: f.offsetHeight, text, scrolls: f.scrollHeight > f.clientHeight + 1, caretLine: f.scrollTop >= f.scrollHeight - f.clientHeight - 8, len: f.value.length, caret: f.selectionStart,
      corner: [Math.round(r.right - b.right), Math.round(r.bottom - b.bottom)], inBox: b.top >= r.top && b.left >= r.left && b.right <= r.right && b.bottom <= r.bottom,
      fromEnd: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), top: Math.round(t.scrollTop), talk: t.clientHeight,
      opts: seen(p.querySelector('.sp-opts')), foot: seen(p.querySelector('.sp-foot')), boxSeen: seen(row), keyline: document.getElementById('keyline').getBoundingClientRect().bottom <= innerHeight + 0.5, over: p.scrollHeight - p.clientHeight };
  })()`);
};
const fitted = (b) => b.h === Math.min(MOST, Math.max(TWO, b.text));
const intoBox = () => page.asReader("(document.getElementById('session-box').focus(), true)");
// emptyBox deletes the box's text as he would: all of it selected, then deleted.
const emptyBox = () => page.asReader("(() => { const f = document.getElementById('session-box'); f.focus(); f.select(); return document.execCommand('delete'); })()");
const SAID = 'The sidebar keeps the order the reader gave it, and the rows under a group move with the group when it is dragged. ';
const prompt = (n) => Array.from({ length: n }, (_, i) => `${i + 1}. ${SAID}`).join('').trim();
await page.size(1440, 900);
await show('working');
await intoPanel();
await intoBox();
await emptyBox();
const empty = await boxNow();
check('the box empty, its placeholder alone in it, is two lines tall', empty.h === TWO && empty.len === 0, empty);
await page.type('Check the logs first');
const one = await boxNow();
check('with one line typed the box is still two lines tall', one.h === TWO, one);
await page.type('\nthen the build\nthen the tests\nand say which failed');
const four = await boxNow();
check('with four lines typed the box is four lines tall, the height of its text', four.h === 4 * 22 + 2 && fitted(four), four);
await page.shot('session-composer-box-four-lines.png');
await emptyBox();
let now = await boxNow();
check('the text deleted by hand, the box is as tall as it was empty', now.len === 0 && now.h === empty.h, now);
await page.type(prompt(2));
const wrapped = await boxNow();
check('with text that wraps to more lines the box is the height of its text, between two lines and 208 px', wrapped.text > 4 * 22 + 2 && wrapped.text < MOST && fitted(wrapped), wrapped);
await page.type(` ${prompt(12)}`);
const most = await boxNow();
check('with more text than fits the box is 208 px tall, T3 Code\'s most, and the text scrolls inside it with the caret\'s line in view', most.h === MOST && most.text > MOST && most.scrolls && most.caretLine, most);
check('the button stays in the box\'s corner at every height: inside the box, as far from its right and bottom edges empty, at four lines and at its tallest',
  [empty, four, most].every((b) => b.inBox && b.corner[0] === empty.corner[0] && b.corner[1] === empty.corner[1]), [empty.corner, four.corner, most.corner]);
check('the transcript above stays at its end as the box grows', [empty, four, most].every((b) => b.fromEnd <= 1), [empty.fromEnd, four.fromEnd, most.fromEnd]);
await page.shot('session-composer-box-tallest.png');
// A box that hides text above it fades the top of its text (text-above,
// page.js): it never looks like a box that shows all it holds. The fade
// is a line deep (deep, in px, beside the line's height), and 8 px in a
// box that shows one line, whose line keeps its ink below that.
const fade = async () => {
  await sleep(200);
  return js("(() => { const f = document.getElementById('session-box'); const cs = getComputedStyle(f); const mask = cs.webkitMaskImage || cs.maskImage || 'none'; const line = parseFloat(cs.lineHeight); return { top: Math.round(f.scrollTop), most: f.scrollHeight - f.clientHeight, fades: mask !== 'none', deep: parseFloat((mask.match(/([\\d.]+)px\\)$/) || [])[1]), line, shown: Math.floor(f.clientHeight / line), len: f.value.length }; })()");
};
const fades = { tallest: await fade() };
await page.asReader("(document.getElementById('session-box').scrollTop = 0, true)");
fades.atTop = await fade();
await page.shot('session-composer-box-tallest-at-top.png');
await page.asReader("(() => { const f = document.getElementById('session-box'); f.scrollTop = f.scrollHeight; return true; })()");
fades.back = await fade();
check('more text than the box shows, its first lines scrolled out above: the top of its text fades', fades.tallest.top > 0 && fades.tallest.fades, fades.tallest);
check('the box shows more than one line of it: the fade is one line deep', fades.tallest.shown >= 2 && fades.tallest.deep === fades.tallest.line, fades.tallest);
check('the same text scrolled back to its top: nothing fades; scrolled down again, it fades again', fades.atTop.most > 0 && fades.atTop.top === 0 && !fades.atTop.fades && fades.back.top > 0 && fades.back.fades, fades);
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = posts(from);
now = await boxNow();
check('a send empties the box and leaves it as tall as it was empty, not as tall as the prompt it sent', sent.length === 1 && sent[0].type === 'send-to-session' && now.len === 0 && now.h === empty.h, { sent: sent.length, now, empty: empty.h });
check('after the send the transcript is at its end and the button in the box\'s corner', now.fromEnd <= 1 && now.inBox && now.corner[0] === empty.corner[0] && now.corner[1] === empty.corner[1], now);
fades.sent = await fade();
check('a send empties the box, and nothing fades', fades.sent.len === 0 && fades.sent.top === 0 && !fades.sent.fades, fades.sent);
await page.shot('session-composer-box-after-send.png');

// A send slk refuses gives the text back, at the height of the text.
state.refuses = true;
await intoBox();
await page.type(prompt(2));
const whole = await boxNow();
await page.key('Enter');
await sleep(400);
state.refuses = false;
now = await boxNow();
check('a send slk refuses gives the text back, and the box is the height of that text again', now.len === whole.len && now.h === whole.h && fitted(now), { whole, now });

// Hidden and shown again: the box is as tall as what it holds then (the
// page empties the box of a panel it shows again).
await page.key('Escape');
await page.asReader('(slk.session.leave(), slk.focusColumn(thread), true)');
await page.key('s');
await sleep(400);
const gone = !(await js("document.getElementById('session').getClientRects().length"));
await page.key('s');
await sleep(500);
now = await boxNow();
check('the panel hidden and shown again: the box is the height of what it holds, two lines when that is nothing', gone && fitted(now) && (now.len > 0 || now.h === TWO), { gone, whole, now });

// The panel dragged narrower and wider: the text wraps anew, and the box
// is the height the text needs at each width.
await intoBox();
await emptyBox();
await page.type(prompt(2));
const wide = await boxNow();
await narrow();
await sleep(300);
const thin = await boxNow();
check('the panel dragged to 360 px with text in the box: the text wraps to more lines, and the box is the height it needs now', fitted(wide) && thin.text > wide.text && thin.len === wide.len && fitted(thin), { wide, thin });
await intoBox();
await emptyBox();
now = await boxNow();
check('at 360 px the placeholder wraps, and the empty box is still two lines tall', now.len === 0 && now.h === TWO, now);
await page.type(prompt(2));
const thinOne = await boxNow();
await js("(frameEl.classList.remove('session-sized'), document.getElementById('session').style.removeProperty('--session-w'), true)");
await sleep(300);
now = await boxNow();
check('the panel wide again: the text wraps to fewer lines, and the box is the height it needs now', now.text < thinOne.text && fitted(thinOne) && fitted(now), { thinOne, now });
// Whatever changes the box's width, it is fitted again: here the small
// Interrupt beside it is taken away by hand, as a button's change does.
const beside = now;
await js("(document.querySelector('#session .sp-int').hidden = true, true)");
await sleep(200);
now = await boxNow();
check('the box wider with nothing typed (a button beside it gone): the text wraps to fewer lines, and the box is the height it needs now', now.len === beside.len && now.text < beside.text && fitted(now), { beside, now });
await js("(document.querySelector('#session .sp-int').hidden = false, true)");
await sleep(200);
await emptyBox();

// Many lines put in at once, as a paste does (the clipboard is not used).
await page.asReader(`(() => { const f = document.getElementById('session-box'); f.focus(); return document.execCommand('insertText', false, ${JSON.stringify(Array.from({ length: 14 }, (_, i) => `line ${i + 1} of what was pasted`).join('\n'))}); })()`);
now = await boxNow();
check('fourteen lines put in at once, as a paste does: the box is 208 px tall and the text scrolls inside it with the caret\'s line in view', now.h === MOST && now.text > MOST && now.scrolls && now.caretLine, now);
await emptyBox();
now = await boxNow();
check('the pasted lines deleted, the box is as tall as it was empty', now.len === 0 && now.h === empty.h, now);
// A placeholder is not text: one that wraps to more lines than the box's
// two leaves the empty box at two lines (the next draw puts slk's
// placeholder back).
await js(`(document.getElementById('session-box').placeholder = ${JSON.stringify(prompt(2))}, true)`);
await page.type('x');
await emptyBox();
now = await boxNow();
check('a placeholder that wraps to more lines than two, a letter typed and deleted: the empty box is still two lines tall', now.len === 0 && now.h === TWO, now);

// Text the page itself puts in the box (as a kept draft would be put
// back) has its height at slk's next change; and after a reload the box
// is as tall as what it holds (the page keeps no draft of this box).
await js(`(document.getElementById('session-box').value = ${JSON.stringify(prompt(2))}, true)`);
await show('following');
now = await boxNow();
check('text the page puts in the box with no key of his is given its height when slk next draws the panel', now.len === whole.len && fitted(now), now);
await page.open(s.url);
await page.asReader("slk.pinned.view('thread')");
await show('working');
now = await boxNow();
check('after a reload the box holds nothing and is two lines tall', now.len === 0 && now.h === TWO, now);

// The transcript, longer than its view, with the reader above its end.
await show('long');
await intoPanel();
await intoBox();
await page.type(prompt(8));
const longEnd = await boxNow();
check('a long transcript at its end stays at its end with the box at its tallest', longEnd.h === MOST && longEnd.fromEnd <= 1 && longEnd.talk > 200, longEnd);
for (const up of [60, 400]) {
  await page.asReader(`(() => { const t = document.querySelector('#session .sp-scroll'); slk.ownScroll(t, (t) => { t.scrollTop = t.scrollHeight - t.clientHeight - ${up}; }); return true; })()`);
  await sleep(300);
  await intoBox();
  const before = await boxNow();
  await page.type('x');
  const typed = await boxNow();
  await emptyBox();
  const shrunk = await boxNow();
  check(`the reader ${up} px above the transcript's end, the box at its tallest: a letter typed moves no line of the transcript, and with the text deleted its top line is where it was${up < 162 ? ', or the transcript at its end where the taller view reaches it' : ''}`,
    before.fromEnd === up && typed.top === before.top && typed.h === MOST && (shrunk.top === before.top || (up < 162 && shrunk.fromEnd <= 1 && shrunk.top < before.top)) && shrunk.h === TWO, { before: [before.top, before.fromEnd], typed: [typed.top, typed.fromEnd], shrunk: [shrunk.top, shrunk.fromEnd, shrunk.h] });
  await page.type(prompt(8));
}
await emptyBox();
await page.asReader("(() => { const t = document.querySelector('#session .sp-scroll'); slk.ownScroll(t, (t) => { t.scrollTop = t.scrollHeight; }); return true; })()");

// Short and narrow windows: the panel is under the thread, with less
// height than the box at its tallest wants. At 960x450 it has room for
// one line of the box.
for (const [w, h] of [[960, 520], [960, 450], [760, 900]]) {
  await page.size(w, h);
  await show('working');
  await intoPanel();
  await intoBox();
  await emptyBox();
  const bare = await boxNow();
  await page.type(prompt(12));
  const full = await boxNow();
  check(`${w}x${h}: the box empty, and with more text than fits, leaves the options row, the foot and the key line in view, stays inside the panel with its button in its corner, and is whole lines tall, 208 px at most`,
    [bare, full].every((b) => b.opts && b.foot && b.keyline && b.boxSeen && b.inBox && b.over <= 0 && b.h <= MOST && (b.h === MOST || (b.h - 2) % 22 === 0)) && full.h >= bare.h && full.scrolls && full.caretLine, { bare, full });
  const faded = await fade();
  check(h === 450
    ? `${w}x${h}: the box shows one line, with text above it: the fade is 8 px deep, and the line he types keeps its ink below that`
    : `${w}x${h}: the box shows more than one line, with text above them: the fade is one line deep`,
  faded.top > 0 && faded.fades && (h === 450 ? faded.shown === 1 && faded.deep === 8 && faded.line === 22 : faded.shown >= 2 && faded.deep === faded.line), faded);
  await page.shot(`session-composer-box-${w}x${h}.png`);
  await emptyBox();
}
await page.size(1440, 900);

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
