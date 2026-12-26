// still-back-in-view: what was in view, went out of it and is back. His
// own scroll that brings it back leaves it his to click at once, wherever
// it lands; anything else that brings it back is the page moving, and a
// click within the still time does nothing and says why. Each row is his
// real click, at once after the thing came back.
//   stream-key-up: his PageUp brings it back from above.
//   stream-wheel, stream-key: his wheel, or his PageUp and PageDown, takes
//     a channel's mention out of view and brings it back at another height.
//   stream-renamed: stream-wheel, with what it says changed while it was
//     out of view (one more reply, one more reaction).
//   stream-retargeted: the same, with what it acts on changed (its
//     data-user): it is another control, and waits.
//   stream-own: the page's own scroll (slk.ownScroll, as every scroll it
//     makes) brings it back, 600 ms after his wheel: inside the second in
//     which a scroll nobody marked counts as his wheel's.
//   stream-over-inner: his wheel over a box in a message that stands at
//     its end: the channel scrolls, by his wheel, and brings it back.
//   stream-own-edges: stream-own, with the click just before and just
//     after the 400 ms: the first does nothing, the second acts.
//   stream-unmarked: 600 ms after his wheel scrolled the channel, a scroll
//     of it that nobody marked brings it back.
//   stream-wheel-other-way: 300 ms after his wheel scrolled the channel
//     away from it, a scroll nobody marked brings it back.
//   stream-wheel-header, panel-wheel-top, panel-wheel-thread: his wheel
//     over the channel's header (nothing there scrolls), up at the
//     transcript's top (it scrolls nothing), or over the thread beside the
//     panel (the thread scrolls); 300 ms later a scroll nobody marked
//     brings it back. His wheel did not make it.
//   stream-change: his wheel brings it back and the page changes in that
//     frame: the change may have moved it.
//   stream-newest: the page's own scroll to the newest message brings it
//     back, made in the task of his wheel's scroll.
//   stream-own-before: the page scrolls the channel, and his wheel brings
//     it back within the still time of that.
//   stream-hidden: a style sheet hides it in place, and shows it in the
//     task of his wheel's scroll (by hand, as :hover does, with no change
//     of the document): it stood in the view all along, so his scroll did
//     not bring it.
//   panel-wheel, panel-own, panel-change: the same for a line of the
//     Claude Code panel's transcript, from below the window.
//   panel-clipped: his wheel brings a line the panel clips (above its top,
//     inside the window) into what it shows, from the transcript's end.
//   key-other-way, key-late, key-on-header, panel-key-thread: the same for
//     his scroll keys. His PageUp scrolled the channel up, and a scroll
//     nobody marked brings it back down; his PageDown was 600 ms before
//     it, was on a button of the header (it scrolls nothing), or scrolled
//     the thread beside the panel.
//   key-own: his PageDown scrolled the channel, and 350 ms after it the
//     page's own scroll the same way brings the mention back.
//   key-pressed-drawn-anew: nothing has the keyboard, so his PageDown
//     scrolls the pane he pressed in last, though the message he pressed
//     was drawn anew since; what it brings back is his.
//   message-renamed: a message has another name when his wheel brings it
//     back: it is another message.
//   panel-card: a card over the box covers a line; slk takes the card away
//     and the line is under his resting pointer.
//   panel-card-part: the card covers the lower part of a line, and his
//     pointer rests there. panel-card-seen: it rests on the part that
//     showed all along, and the click acts.
//   thread-line-part: a line over the thread covers the upper part of a
//     message, as the state line does, and his pointer rests there.
//   panel-fold: a line in a shut fold. His wheel takes the fold out of
//     view, the page opens it, and his wheel brings it back.
// Invented content. The panel's keys that scroll it (j, k, G) scroll it by
// the page's own hand and are no part of this.
import fs from 'node:fs';
import { setup, sleep, check } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const h = await setup('still-back-in-view');
const { js, page } = h;
const SAID = 'The page moved. Click again.';
const STREAM = "document.querySelector('#chan-stream')";
const TALK = "document.querySelector('#session .sp-scroll')";
const part = (name) => fs.readFileSync(fixture('session', name, 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, 'data-thread="C1/1796290860.000100"').replace(/data-team="[^"]*"/, 'data-team="T1"');
const long = part('long');
const card = part('asks').match(/<div class="sp-card" data-slot="card">[\s\S]*?(?=<div class="sp-says")/)[0];
const longAsks = long.replace(/<div class="sp-card" data-slot="card">[\s\S]*?(?=<div class="sp-says")/, () => card);
const draw = (html) => js(`(() => { const t = document.createElement('template'); t.innerHTML = ${JSON.stringify(html)}; slk.parts.get('session').apply(t.content); slk.redrawMarks(); })()`);
const mouse = (type, x, y, o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'none', pointerType: 'mouse', ...o });
const wheel = (x, y, by) => mouse('mouseWheel', x, y, { deltaX: 0, deltaY: by });
const pastStill = () => sleep(600);
const middle = '(() => { const b = __c.getBoundingClientRect(); return [Math.round(b.left + Math.min(b.width / 2, 40)), Math.round((b.top + b.bottom) / 2)]; })()';
const at = (y) => `Math.abs(${middle}[1] - ${y}) < 2`;
const landed = (y) => h.until(() => js(at(y)), 2000);

// back runs move, waits for test (what __c marks is back) and presses
// __c. The page's own frames watch for test, and the press names the time
// two frames after it held, so a slow machine sends it late and changes
// nothing. It says what the page answers of a press there and then
// (waits), and whether the press acted: its click reached __c, or the page
// said it moved. point is where he presses, the middle of __c if not
// named; with after, the press comes that many ms after the page has __c
// moved.
async function back(row, move, test, { point = middle, after = null } = {}) {
  await js("(window.__clicked = 0, window.__toasts = [], __c.addEventListener('click', () => window.__clicked++, { once: true }), window.__toast ||= slk.toast, slk.toast = (x, k) => (window.__toasts.push(String(x)), window.__toast.call(slk, x, k)), 0)");
  await js(`(window.__back = new Promise((done) => {
    const holds = () => ${test};
    const end = performance.now() + 3000;
    const next = () => { try { tick(); } catch (e) { done({ threw: String(e) }); } };
    const tick = () => (holds() ? requestAnimationFrame(() => requestAnimationFrame(() => { try { const at = ${point}; done({ at, on: __c.contains(document.elementFromPoint(...at)), waits: slk.clickWaits(...at), when: performance.now() }); } catch (e) { done({ threw: String(e) }); } })) : performance.now() > end ? done(null) : requestAnimationFrame(next));
    next();
  }), 0)`);
  await move();
  const r = await js('__back');
  if (!r?.on) throw new Error(`${row}: it is not back in view: ${JSON.stringify(r)}, now at ${await js(middle)}`);
  if (after !== null) {
    await h.until(() => js('Number.isFinite(slk.movedAt(__c))'), 2000);
    r.when = (await js('slk.movedAt(__c)')) + after;
  }
  page.refusedPress(`${row}: a press ${after === null ? 'at once' : `${after} ms`} after it came back`, { at: r.when });
  await mouse('mousePressed', ...r.at, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseReleased', ...r.at, { button: 'left', clickCount: 1 });
  await h.frame();
  const { clicked, toasts } = await js('({ clicked: __clicked, toasts: __toasts })');
  return { waits: r.waits, at: r.at, out: clicked && !toasts.includes(SAID) ? 'acted' : !clicked && toasts.includes(SAID) ? 'refused' : 'neither' };
}
const acts = (row, says, r) => check(`${row}: ${says}: a click at once acts`, r.out === 'acted' && r.waits === 0, r);
const waits = (row, says, r) => check(`${row}: ${says}: a click at once does nothing and says why`, r.out === 'refused' && r.waits > 0, r);

await page.timedPresses();

// stream puts the channel at its newest with a mention in view past its
// still time, marked, then takes it out of view (his wheel, below it).
async function stream(row, away = () => wheel(700, 400, -900), out = '__c.getBoundingClientRect().top > innerHeight') {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: false });
  await js(`(() => { const s = ${STREAM}; s.scrollTop = s.scrollHeight; window.__c = s.querySelector('button.mention'); return 0; })()`);
  await mouse('mouseMoved', 700, 400);
  await pastStill();
  const was = await js(middle);
  if ((await js(`slk.clickWaits(${was[0]}, ${was[1]})`)) !== 0) throw new Error(`${row}: the mention was not still in view`);
  await away();
  await h.until(() => js(out), 2000);
  await pastStill();
  const off = await js(middle);
  if (!(await js(out))) throw new Error(`${row}: the mention did not leave the view (${off})`);
  return { was, off };
}

{
  const { was, off } = await stream('stream-wheel');
  const y = was[1] + 90;
  acts('stream-wheel', 'his wheel took the mention out of view and brought it back 90 px lower', await back('stream-wheel', () => wheel(700, 400, off[1] - y), at(y)));
}
{
  const { was, off } = await stream('stream-over-inner');
  const y = was[1] + 90;
  await js(`(() => {
    const m = document.elementFromPoint(700, 400).closest('article.msg'), b = m.getBoundingClientRect();
    const box = document.createElement('div');
    box.id = 'inner';
    box.style.cssText = 'position: absolute; z-index: 9; overflow: auto; width: 200px; height: 60px; left: ' + (600 - b.left) + 'px; top: ' + (370 - b.top) + 'px';
    box.append(document.createElement('div'));
    box.firstChild.style.height = '300px';
    m.style.position = 'relative';
    m.append(box);
    box.scrollTop = 300;
  })()`);
  await pastStill();
  const over = await js("(() => { const b = document.getElementById('inner'); return { on: b.contains(document.elementFromPoint(700, 400)), end: b.scrollTop }; })()");
  const r = await back('stream-over-inner', () => wheel(700, 400, off[1] - y), at(y));
  check('stream-over-inner: his wheel was over a box that stood at its end', over.on && over.end === 240 && (await js("document.getElementById('inner').scrollTop")) === 240, over);
  acts('stream-over-inner', 'his wheel over a box at its end scrolled the channel and brought the mention back', r);
}
{
  const { was } = await stream('stream-key', async () => {
    await js(`(() => { const s = ${STREAM}; s.tabIndex = -1; s.focus({ preventScroll: true }); return 0; })()`);
    await page.key('PageUp');
    await pastStill();
    await wheel(700, 400, -150);
  });
  const r = await back('stream-key', () => page.key('PageDown'), '__c.getBoundingClientRect().bottom < innerHeight - 100');
  check('stream-key: PageDown brought the mention back at another height', Math.abs(r.at[1] - was[1]) > 20, { was, ...r });
  acts('stream-key', 'his keys took the mention out of view and his PageDown brought it back', r);
}
{
  // Out over the top: the channel has room under its newest message here.
  const above = `__c.getBoundingClientRect().bottom < ${STREAM}.getBoundingClientRect().top - 20`;
  await stream('stream-key-up', async () => {
    await js(`(() => { const s = ${STREAM}; const room = document.createElement('div'); room.style.height = '2000px'; window.__top = s.scrollTop; s.firstElementChild.append(room); s.tabIndex = -1; s.focus({ preventScroll: true }); return 0; })()`);
    await pastStill();
    // The channel stayed at its end, past the room: back to the mention.
    await js(`(slk.ownScroll(${STREAM}, (s) => { s.scrollTop = __top; }), 0)`);
    await pastStill();
    await wheel(700, 400, 600);
  }, above);
  acts('stream-key-up', 'his wheel took the mention out over the top and his PageUp brought it back', await back('stream-key-up', () => page.key('PageUp'), `!(${above}) && __c.getBoundingClientRect().top > ${STREAM}.getBoundingClientRect().top + 60`));
}
{
  const { was, off } = await stream('stream-renamed');
  const y = was[1] + 90;
  await js("(__c.setAttribute('aria-label', 'Dario Bianchi, away'), 0)");
  await pastStill();
  acts('stream-renamed', 'the mention said something else by the time his wheel brought it back', await back('stream-renamed', () => wheel(700, 400, off[1] - y), at(y)));
}
{
  const { was, off } = await stream('stream-retargeted');
  const y = was[1] + 90;
  await js("(__c.dataset.user = 'U_SOMEONE_ELSE', 0)");
  await pastStill();
  waits('stream-retargeted', 'the mention acts on someone else by the time his wheel brought it back', await back('stream-retargeted', () => wheel(700, 400, off[1] - y), at(y)));
}
{
  const { was, off } = await stream('stream-own');
  const y = was[1] + 90;
  waits('stream-own', "the page's own scroll brought the mention back", await back('stream-own', () => js(`(slk.ownScroll(${STREAM}, (s) => { s.scrollTop += ${off[1] - y}; }), 0)`), at(y)));
}
{
  const out = {};
  for (const after of [392, 408]) {
    const { was, off } = await stream('stream-own-edges');
    const y = was[1] + 90;
    out[after] = await back('stream-own-edges', () => js(`(slk.ownScroll(${STREAM}, (s) => { s.scrollTop += ${off[1] - y}; }), 0)`), at(y), { after });
  }
  check("stream-own-edges: the page's own scroll brought the mention back: a click 392 ms after does nothing and says why, and one 408 ms after acts", out[392].out === 'refused' && out[408].out === 'acted', out);
}
// unmarked scrolls el by by, with no word that the page did it, 300 ms
// after his next wheel reaches the page: past what that wheel scrolls.
const unmarked = (el, by) => js(`(addEventListener('wheel', () => setTimeout(() => { ${el}.scrollTop += ${by}; }, 300), { once: true, capture: true, passive: true }), 0)`);
{
  const { was, off } = await stream('stream-unmarked');
  const y = was[1] + 90;
  await wheel(700, 400, off[1] > y ? 10 : -10);
  await pastStill();
  const now = await js(middle);
  waits('stream-unmarked', 'a scroll nobody marked, 600 ms after his wheel, brought the mention back', await back('stream-unmarked', () => js(`(${STREAM}.scrollTop += ${now[1] - y}, 0)`), at(y)));
}
// The same for a key of his that scrolls: the keyboard is on el, which
// takes no key of its own.
const keysOn = (el) => js(`(() => { const e = ${el}; if (e.tabIndex < 0) e.tabIndex = -1; e.focus({ preventScroll: true }); return document.activeElement === e; })()`);
const unmarkedAfterKey = (el, by, ms = 300) => js(`(addEventListener('keydown', () => setTimeout(() => { ${el}.scrollTop += ${by}; }, ${ms}), { once: true, capture: true }), 0)`);
{
  const { was, off } = await stream('key-other-way');
  const y = was[1] + 90;
  await keysOn(STREAM);
  const top = await js(`${STREAM}.scrollTop`);
  // The page's own scroll goes to where the mention is back, however far
  // his PageUp went.
  await js(`(addEventListener('keydown', () => setTimeout(() => { window.__keyTop = ${STREAM}.scrollTop; ${STREAM}.scrollTop = ${top + off[1] - y}; }, 350), { once: true, capture: true }), 0)`);
  const r = await back('key-other-way', () => page.key('PageUp'), at(y));
  const up = await js('__keyTop');
  check('key-other-way: his PageUp scrolled the channel up first', up < top - 50, { top, up });
  waits('key-other-way', 'his PageUp scrolled the channel up, and a scroll nobody marked brought the mention back down', r);
}
{
  const { was } = await stream('key-late', () => wheel(700, 400, -1800));
  const y = was[1] + 90;
  await keysOn(STREAM);
  await page.key('PageDown');
  await pastStill();
  waits('key-late', 'a scroll nobody marked, 600 ms after his PageDown, brought the mention back', await (async () => {
    const now = await js(middle);
    if (now[1] < (await js('innerHeight'))) throw new Error(`key-late: his PageDown brought the mention back itself (${now})`);
    return back('key-late', () => js(`(${STREAM}.scrollTop += ${now[1] - y}, 0)`), at(y));
  })());
}
{
  const { was, off } = await stream('key-own', () => wheel(700, 400, -1800));
  const y = was[1] + 90;
  await keysOn(STREAM);
  const top = await js(`${STREAM}.scrollTop`);
  await js(`(addEventListener('keydown', () => { const heard = performance.now(); setTimeout(() => { window.__keyTop = ${STREAM}.scrollTop; window.__ownAfter = performance.now() - heard; slk.ownScroll(${STREAM}, (s) => { s.scrollTop = ${top + off[1] - y}; }); }, 350); }, { once: true, capture: true }), 0)`);
  const r = await back('key-own', () => page.key('PageDown'), at(y));
  const down = await js('__keyTop');
  // By the page's clock. The timer asks for 350 ms, so it may come up to
  // 150 ms late; later than that the row judges nothing, and says so here.
  const ownAfter = await js('__ownAfter');
  check("key-own: his PageDown scrolled the channel down first, and the page's own scroll went on down within the key's 500 ms", down > top + 50 && down < top + off[1] - y - 50 && ownAfter < 500, { top, down, to: top + off[1] - y, ownAfter });
  waits('key-own', "his PageDown scrolled the channel down, and the page's own scroll brought the mention back", r);
}
{
  const { was, off } = await stream('key-on-header');
  const y = was[1] + 90;
  if (!(await keysOn("document.querySelector('#col-chan .head button')"))) throw new Error('key-on-header: no button of the header took the keyboard');
  await unmarkedAfterKey(STREAM, off[1] - y);
  waits('key-on-header', "his PageDown on a button of the channel's header scrolled nothing, and a scroll nobody marked brought the mention back", await back('key-on-header', () => page.key('PageDown'), at(y)));
}
{
  const { was, off } = await stream('stream-wheel-other-way');
  const y = was[1] + 90;
  const by = off[1] > y ? -10 : 10;
  await unmarked(STREAM, off[1] - y - by);
  const top = await js(`${STREAM}.scrollTop`);
  const r = await back('stream-wheel-other-way', () => wheel(700, 400, by), at(y));
  const moved = (await js(`${STREAM}.scrollTop`)) - top;
  check('stream-wheel-other-way: his wheel scrolled the channel, and the scroll nobody marked went the other way', Math.abs(moved - (off[1] - y)) < 2 && Math.sign(moved) === -Math.sign(by), { by, moved });
  waits('stream-wheel-other-way', 'his wheel scrolled the channel one way, and a scroll nobody marked brought the mention back the other way', r);
}
{
  const { was, off } = await stream('stream-wheel-header');
  const y = was[1] + 90;
  const head = await js("(() => { const b = document.querySelector('#col-chan .head').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round((b.top + b.bottom) / 2)]; })()");
  await unmarked(STREAM, off[1] - y);
  waits('stream-wheel-header', 'his wheel over the header scrolled nothing, and a scroll nobody marked brought the mention back', await back('stream-wheel-header', () => wheel(...head, 40), at(y)));
}
{
  const { was, off } = await stream('stream-change');
  const y = was[1] + 90;
  await js(`(${STREAM}.addEventListener('scroll', () => { __c.style.outline = '1px dashed'; }, { once: true }), 0)`);
  waits('stream-change', 'his wheel brought the mention back and the page changed in the same frame', await back('stream-change', () => wheel(700, 400, off[1] - y), at(y)));
}
{
  await stream('stream-newest');
  await js(`(${STREAM}.addEventListener('scroll', () => slk.ownScroll(${STREAM}, (s) => { s.scrollTop = s.scrollHeight; }), { once: true }), 0)`);
  waits('stream-newest', "the page's own scroll to the newest brought the mention back, in the task of his wheel's scroll", await back('stream-newest', () => wheel(700, 400, 40), '__c.getBoundingClientRect().bottom < innerHeight - 20'));
}

{
  const { was, off } = await stream('stream-own-before');
  const y = was[1] + 90;
  // In his wheel's event, which the browser waits for before it scrolls
  // (the listener is not passive): the page's scroll, and its measure.
  await js(`(${STREAM}.addEventListener('wheel', () => { slk.ownScroll(${STREAM}, (s) => { s.scrollTop += 10; }); measure(performance.now()); }, { once: true, passive: false }), 0)`);
  waits('stream-own-before', 'the page scrolled the channel and his wheel then brought the mention back', await back('stream-own-before', () => wheel(700, 400, off[1] - 10 - y), at(y)));
}
{
  const { was } = await stream('stream-hidden', () => js(`(() => {
    window.__sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, __sheet];
    __sheet.replaceSync('#' + CSS.escape(__c.closest('article.msg').id) + ' button.mention { display: none; }');
    document.body.dataset.measured = '1';
  })()`), '__c.getClientRects().length === 0');
  await js(`(${STREAM}.addEventListener('scroll', () => __sheet.replaceSync(''), { once: true }), 0)`);
  waits('stream-hidden', "the mention, hidden in place, shows again in the task of his wheel's scroll", await back('stream-hidden', () => wheel(700, 400, -60), at(was[1] + 60)));
}

// panel draws the long transcript with every fold open, at its start.
// __c is a line in view past its still time.
async function panel(row, html = long) {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await draw(html);
  await page.asReader("(slk.pinned.view('thread'), 0)");
  await js(`(() => { for (const d of document.querySelectorAll('#session details.sp-turnfold:not([data-fold="t0"])')) d.open = true; ${TALK}.scrollTop = 0; })()`);
  const box = await js(`(() => { const b = ${TALK}.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; })()`);
  const rest = [Math.round(box[0] + 60), Math.round((box[1] + box[3]) / 2)];
  await mouse('mouseMoved', ...rest);
  await pastStill();
  return { box, rest };
}
const LINES = "[...document.querySelectorAll('#session .sp-scroll summary')].filter((e) => e.checkVisibility() && slk.acting(e))";
// gone has his wheel show a line far down and take it away again, below
// the window, past its still time.
async function gone(row) {
  const p = await panel(row);
  const y = await js(`(() => { window.__c = ${LINES}.find((e) => e.getBoundingClientRect().top > innerHeight + 300); return ${middle}[1]; })()`);
  await wheel(...p.rest, y - p.rest[1]);
  await landed(p.rest[1]);
  await pastStill();
  if ((await js(`slk.clickWaits(...${middle})`)) !== 0) throw new Error(`${row}: the line was not still in view`);
  await wheel(...p.rest, -5000);
  await landed(y);
  await pastStill();
  return { ...p, y };
}
{
  const { rest, y } = await gone('panel-wheel');
  acts('panel-wheel', "his wheel brought a line of the panel's transcript back 60 px higher", await back('panel-wheel', () => wheel(...rest, y - rest[1] + 60), at(rest[1] - 60)));
}
{
  const { rest, y } = await gone('panel-own');
  waits('panel-own', "the page's own scroll brought the line back", await back('panel-own', () => js(`(slk.ownScroll(${TALK}, (t) => { t.scrollTop += ${y - rest[1] + 60}; }), 0)`), at(rest[1] - 60)));
}
{
  const { rest, y } = await gone('panel-change');
  await js(`(${TALK}.addEventListener('scroll', () => { __c.style.outline = '1px dashed'; }, { once: true }), 0)`);
  waits('panel-change', 'his wheel brought the line back and the page changed in the same frame', await back('panel-change', () => wheel(...rest, y - rest[1] + 60), at(rest[1] - 60)));
}
{
  const { rest, y } = await gone('panel-wheel-top');
  await unmarked(TALK, y - rest[1] + 60);
  waits('panel-wheel-top', "his wheel at the transcript's top scrolled nothing, and a scroll nobody marked brought the line back", await back('panel-wheel-top', () => wheel(...rest, -40), at(rest[1] - 60)));
}
{
  const { rest, y } = await gone('panel-wheel-thread');
  const [x, on, top] = await js(`(() => { const s = thread.closest('.stream'); s.firstElementChild.style.paddingBottom = '2000px'; s.scrollTop = 0; const b = s.getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round((b.top + b.bottom) / 2), s.scrollTop]; })()`);
  await pastStill();
  await unmarked(TALK, y - rest[1] + 60);
  const r = await back('panel-wheel-thread', () => wheel(x, on, 40), at(rest[1] - 60));
  const by = (await js("thread.closest('.stream').scrollTop")) - top;
  check('panel-wheel-thread: his wheel scrolled the thread', by === 40, { by });
  waits('panel-wheel-thread', 'his wheel scrolled the thread, and a scroll nobody marked brought the line back in the panel', r);
}
{
  const { rest, y } = await gone('panel-key-thread');
  await js("(() => { const s = thread.closest('.stream'); s.firstElementChild.style.paddingBottom = '2000px'; s.scrollTop = 0; return 0; })()");
  await keysOn("thread.closest('.stream')");
  await pastStill();
  await unmarkedAfterKey(TALK, y - rest[1] + 60);
  const r = await back('panel-key-thread', () => page.key('PageDown'), at(rest[1] - 60));
  const by = await js("thread.closest('.stream').scrollTop");
  check('panel-key-thread: his PageDown scrolled the thread', by > 50, { by });
  waits('panel-key-thread', 'his PageDown scrolled the thread, and a scroll nobody marked brought the line back in the panel', r);
}
{
  // Nothing has the keyboard: the browser scrolls the pane he pressed in
  // last, though slk has drawn what he pressed anew since.
  await stream('key-pressed-drawn-anew', async () => {
    const y = await js("(() => { for (let y = 400; y > 100; y -= 4) { window.__pressed = document.elementFromPoint(700, y)?.closest('#chan-stream article.msg'); if (__pressed && !slk.acting(document.elementFromPoint(700, y))) return y; } return null; })()");
    if (y === null) throw new Error('key-pressed-drawn-anew: no message to press');
    await h.until(() => js(`slk.clickWaits(700, ${y}) === 0`), 3000);
    await mouse('mousePressed', 700, y, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', 700, y, { button: 'left', clickCount: 1 });
    await pastStill();
    await wheel(700, 400, -900);
  });
  const set = await js('(() => { document.activeElement.blur(); const m = __pressed; m.replaceWith(m.cloneNode(true)); return { gone: !m.isConnected, on: document.activeElement === document.body }; })()');
  await pastStill();
  check('key-pressed-drawn-anew: nothing has the keyboard, and the message he pressed is another element', set.gone && set.on, set);
  acts('key-pressed-drawn-anew', 'his PageDown scrolled the pane he pressed in and brought the mention back', await back('key-pressed-drawn-anew', () => page.key('PageDown'), '__c.getBoundingClientRect().bottom < innerHeight - 100'));
}
{
  const { was, off } = await stream('message-renamed');
  const y = was[1] + 90;
  await js("(() => { __c = __c.closest('article.msg'); __c.id = 'c-renamed'; return 0; })()");
  await pastStill();
  const from = (await js(middle))[1];
  waits('message-renamed', 'the message took another name while it was out of view, and his wheel brought it back', await back('message-renamed', () => wheel(700, 400, off[1] - y), at(from - (off[1] - y))));
}
{
  const { rest } = await panel('panel-fold');
  const y = await js(`(() => { window.__c = document.querySelector('#session details.sp-turnfold[data-fold="t0"] .sp-turnwork summary'); return ${middle}[1]; })()`);
  await wheel(...rest, 3000);
  await h.until(() => js('__c.getBoundingClientRect().bottom < -100'), 2000);
  await pastStill();
  const was = await js(`(() => { const d = __c.closest('details.sp-turnfold'); const r = { shut: !d.open, top: ${TALK}.scrollTop }; d.open = true; return r; })()`);
  await pastStill();
  // Back in two wheels: the first leaves the transcript's end, which the
  // page answers with a change of its own, and stops 200 px short.
  const now = y - 40;
  await wheel(...rest, (await js(`${middle}[1]`)) + 200);
  await h.until(() => js(`Math.abs(${middle}[1] + 200) < 2`), 2000);
  await pastStill();
  check('panel-fold: the fold was shut with the line laid out in view, and the page opened it out of view', was.shut && y > 0 && y < 900, { y, now, ...was });
  waits('panel-fold', 'the page opened the fold out of view and his wheel brought its line back', await back('panel-fold', () => wheel(...rest, -200 - now), at(now)));
}
{
  const { box, rest } = await panel('panel-clipped');
  const atEnd = `${TALK}.scrollTop + ${TALK}.clientHeight >= ${TALK}.scrollHeight - 1`;
  await wheel(...rest, 9000);
  await h.until(() => js(atEnd), 2000);
  // Room under the last line, so that the end leaves a line in the strip
  // between the window's top and the panel's.
  await js(`(() => {
    window.__c = ${LINES}.find((e) => e.getBoundingClientRect().top > ${box[1]});
    const talk = ${TALK};
    talk.style.paddingBottom = parseFloat(getComputedStyle(talk).paddingBottom) + __c.getBoundingClientRect().bottom - ${box[1] - 8} + 'px';
  })()`);
  await wheel(...rest, 9000);
  await h.until(() => js(atEnd), 2000);
  await pastStill();
  const c = await js(`(() => { const b = __c.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, atEnd: ${atEnd} }; })()`);
  check("panel-clipped: at the transcript's end the line stands above the panel's top, inside the window", c.atEnd && c.top >= 0 && c.bottom < box[1], { box, ...c });
  const y = (c.top + c.bottom) / 2;
  acts('panel-clipped', "his wheel, from the transcript's end, brought up a line the panel had clipped", await back('panel-clipped', () => wheel(...rest, y - rest[1]), at(rest[1])));
}
{
  const { box, rest } = await panel('panel-card');
  // A line whose middle lies in the last 80 px the panel shows: the card
  // takes more than that from it.
  const y = await js(`(() => { window.__c = ${LINES}.find((e) => e.getBoundingClientRect().top > innerHeight + 300); return ${middle}[1]; })()`);
  const low = Math.round(box[3]) - 40;
  await wheel(...rest, y - low);
  await landed(low);
  await mouse('mouseMoved', rest[0], low);
  await pastStill();
  const top = await js(`${TALK}.scrollTop`);
  await draw(longAsks);
  await h.frame();
  const covered = await js(`({ card: !!document.querySelector('#session .sp-cardslot .sp-ask'), line: __c.contains(document.elementFromPoint(${rest[0]}, ${low})), bottom: Math.round(${TALK}.getBoundingClientRect().bottom), top: ${TALK}.scrollTop })`);
  check('panel-card: the card covers the line, which stays where it stood', covered.card && !covered.line && covered.bottom < low && covered.top === top, { low, top, ...covered });
  await pastStill();
  waits('panel-card', 'slk took the card away and the line it covered lies under his resting pointer', await back('panel-card', () => draw(long), `__c.contains(document.elementFromPoint(${rest[0]}, ${low}))`));
}
// cardOver has slk put a card over the box that covers a line but for its
// first 9 px, his pointer at rest under px below the card's top edge
// (above it with under < 0), then take the card away.
async function cardOver(row, under) {
  const { rest } = await panel(row);
  await draw(longAsks);
  await h.frame();
  const edge = await js(`${TALK}.getBoundingClientRect().bottom`);
  await draw(long);
  await h.frame();
  const top = await js(`(() => { window.__c = ${LINES}.find((e) => e.getBoundingClientRect().top > innerHeight + 300); return __c.getBoundingClientRect().top; })()`);
  await wheel(...rest, Math.round(top - edge + 9));
  await h.until(() => js(`Math.abs(__c.getBoundingClientRect().top - ${edge - 9}) < 2`), 2000);
  const p = [await js('Math.round(__c.getBoundingClientRect().left + 40)'), Math.round(edge + under)];
  await mouse('mouseMoved', ...p);
  await pastStill();
  const on = `__c.contains(document.elementFromPoint(${p}))`;
  const before = await js(`({ on: ${on}, waits: slk.clickWaits(${p}) })`);
  await draw(longAsks);
  await h.frame();
  const cover = await js(`(() => { const b = __c.getBoundingClientRect(), t = ${TALK}.getBoundingClientRect(); return { on: ${on}, part: b.top < t.bottom - 1 && b.bottom > t.bottom + 1 }; })()`);
  check(`${row}: the line was his to click, and the card covers its lower part, ${under < 0 ? 'not ' : ''}under his pointer`, before.on && before.waits === 0 && cover.part && cover.on === under < 0, { edge, p, before, cover });
  await pastStill();
  return back(row, () => draw(long), `!document.querySelector('#session .sp-cardslot .sp-ask') && ${on}`, { point: `[${p}]` });
}
waits('panel-card-part', 'slk took the card away and the part of the line it covered lies under his resting pointer', await cardOver('panel-card-part', 6));
acts('panel-card-seen', 'slk took the card away and his pointer rests on the part of the line that showed all along', await cardOver('panel-card-seen', -5));
{
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  // A message that starts above the edge the thread has with 42 px of a
  // line over it, and ends below it.
  const p = await js(`(() => {
    const s = thread.closest('.stream');
    s.firstElementChild.style.paddingBottom = '2000px';
    window.__c = [...s.querySelectorAll('article.msg')].find((m) => m.getBoundingClientRect().height > 40);
    slk.ownScroll(s, () => { s.scrollTop += __c.getBoundingClientRect().top - s.getBoundingClientRect().top - 12; });
    const b = s.getBoundingClientRect(), m = __c.getBoundingClientRect();
    return { x: Math.round(m.right - 60), y: Math.round(b.top + 26), top: m.top, bottom: m.bottom, stream: b.top };
  })()`);
  await mouse('mouseMoved', p.x, p.y);
  await h.until(() => js(`slk.clickWaits(${p.x}, ${p.y}) === 0`), 3000);
  const on = `__c.contains(document.elementFromPoint(${p.x}, ${p.y}))`;
  const before = await js(`({ on: ${on}, waits: slk.clickWaits(${p.x}, ${p.y}) })`);
  await js("(() => { const l = document.createElement('div'); l.id = 'line-over'; l.style.cssText = 'height: 42px; flex: none'; thread.closest('.stream').before(l); })()");
  await pastStill();
  const cover = await js(`(() => { const b = thread.closest('.stream').getBoundingClientRect(), m = __c.getBoundingClientRect(); return { on: ${on}, stream: b.top, top: m.top, part: m.top < b.top && m.bottom > b.top + 1 }; })()`);
  check('thread-line-part: the message was his to click, and the line covers its upper part, under his pointer', before.on && before.waits === 0 && !cover.on && cover.part && Math.abs(cover.top - p.top) < 1, { p, before, cover });
  waits('thread-line-part', 'the line over the thread went and the part of the message it covered lies under his resting pointer', await back('thread-line-part', () => js("(document.getElementById('line-over').remove(), 0)"), on, { point: `[${p.x}, ${p.y}]` }));
}
done();
// page-test: areas=hold-press
