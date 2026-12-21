// stream-still: what he reads stays still. Two parts.
//
// The default run is small, about a minute and a half: the channel at
// 1440 as first loaded, nothing open, the anchor in the middle, his
// selection made before and after placing, every growth, and the
// parts that judge his scrolls, a swap settled before a frame, his D
// above, the anchor deleted and More open. SK_COLS, SK_STATES,
// SK_OPENS, SK_PLACES, SK_SELECTS, SK_PARTS and SK_REPS widen it to
// the whole matrix below (hours), and SS_PLACING=1 adds the placing
// walk, at 1440: under 900 px the page shows one column, the
// keyboard's (docs/fork.md, P1.5), which the walk does not put there.
//
// The keep (page.js, keepPlace): what he reads stays where it is on
// screen when a stream's content grows or shrinks by anything but a
// scroll. The browser's scroll anchoring is off in every stream (page.css),
// so the page is the only keeper.
//
// Cells: three states of the page (as first loaded; after a reload with no
// wheel scroll, when Chrome's own anchoring did nothing; after a reload and
// one wheel scroll), three columns (the channel at 1440 wide, the thread
// at 1440 and at 760), what is open on the anchor message (nothing, only
// the message selected; More; the delete question; the confirm question of
// a Block Kit button, which closes and acts; the image viewer, out of the
// stream), what changes (a photo loading above the anchor, one below it,
// the question itself put in, a message above edited longer by another
// person, a message above deleted, messages put in above, a link preview
// coming in above, a reaction row added above, an emoji image loading in a
// line above) and where the anchor sits (the newest message shown, the
// oldest shown, the middle). With nothing open, each change slk sends
// through a swap (an edit, a delete, messages put in above, a link
// preview, a reaction row) and the photo above also run with his
// selection made after the anchor was placed, by a click on it or by j or
// k from the next message, so no scroll of his noted the place after he
// selected. In each: the anchor's text moves under 1 px in
// every painted frame, what is under his resting pointer is the same
// element, and the page scrolls the stream by exactly what the content
// above the anchor grew, in one write, and not at all for a change below
// it. With More open the menu keeps its place beside its message.
//
// Positions are read after the page's ResizeObserver has run in a frame,
// by an observer of the test's own made after the page's (Chrome calls
// observers in the order they were made): a requestAnimationFrame callback
// runs before the observers, so it sees the layout of a growth before the
// page corrects it, which is never painted. A frame with no observer call
// is read in its requestAnimationFrame callback.
//
// Then his own scrolls across a growth (a run of wheel ticks while a photo
// loads, a wheel tick and a growth in one frame, a drag of the scroll
// bar); eight wheel ticks of 60 px up from the stream's bottom, down to
// it and down from its top, a photo loading after 0 to 8 of them, with
// nothing open and with the delete question open, each ending where the
// ticks alone end, plus the growth when the stream was at its newest as
// the photo came; his keys across a photo's load (j and k, which move the
// selection and scroll it into view, and ArrowUp, ArrowDown, PageUp,
// PageDown, Space and End, which scroll no stream in the page: the cursor
// is on the body, and the page handles none of them itself); the anchor
// message itself deleted (the message above it stays); and a stream at
// its newest message as a photo loads in its last message.
// Invented content.
//
// Placing (target.js, placeLayer): a layer placed in a stream scrolls it
// only where the page scrolls it: when a question or menu opens and
// changes a stream's height, the page places it (the message keeps its
// place unless the question would be cut off, then the smallest scroll
// that shows it), and the browser makes no scroll of its own after. Each
// layer the walks open on a message, at 1440 and 760 wide, his pointer
// resting on a link or a reaction of the messages shown: every scroll
// event of a stream is at a scroll top the page set, and once the layer is
// open and painted nothing under his pointer moves; his Esc closes it, and
// after that paint nothing under his pointer moves either. Invented
// content.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen, sel, press, until, P, R, M, T } from './layers/setup.mjs';

deadlineIn(+(process.env.SS_DEADLINE || (process.env.SK_PARTS || process.env.SS_PLACING ? 4_800_000 : 300_000)));
state.refuse = () => false;
// Every scroll top the page sets on a stream, every scroll event of one,
// and every time the page finds a stream's top other than where it last
// saw or put it, in order: a scroll event at a top the page did not set,
// or a top the page finds moved, is the browser's own. A top pulled back
// to the stream's end as its content shrank is a clamp, not a scroll of
// the browser's choosing, and is listed apart (a top that goes down from
// the stream's end).
const monitor = `(() => {
  if (window.__sc) return 0;
  window.__sc = [];
  const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
  const lastTop = new WeakMap();
  const id = (st) => st.id || st.parentElement?.id;
  const now = () => Math.round(performance.now());
  const isStream = (e) => e.classList?.contains('stream');
  // A top that went down from the stream's end is a clamp: the content
  // under it shrank (a note under the last message went), whatever grew
  // since.
  const atEnd = (st, top) => top >= st.scrollHeight - st.clientHeight - 1;
  const seen = (st) => {
    const top = d.get.call(st);
    const l = lastTop.get(st);
    if (l !== undefined && l.top !== top) window.__sc.push([top < l.top && (l.end || atEnd(st, top)) ? 'clamp' : 'moved', id(st), top, now(), l.top, st.scrollHeight, st.clientHeight, new Error().stack.split('\\n').slice(2, 6).map((x) => x.trim().replace(/^at /, '').replace(/\\(?http[^)]*\\/assets\\//, '(')).join(' < ')]);
    lastTop.set(st, { top, end: atEnd(st, top) });
  };
  const put = (st, was, how) => { const top = d.get.call(st); lastTop.set(st, { top, end: atEnd(st, top) }); window.__sc.push(['set', id(st), top, now(), was, how]); };
  window.__mut = [];
  const desc = (n) => n.nodeType === 1 ? (n.id || n.tagName) + '.' + String(n.className || '').split(' ').slice(0, 2).join('.') : '#text';
  new MutationObserver((ms) => { for (const m of ms) { if (!m.target.closest?.('.stream') && !(m.target.querySelector?.('.stream'))) continue; window.__mut.push([now(), m.type, desc(m.target), m.attributeName || '', [...m.addedNodes].map(desc).join(','), [...m.removedNodes].map(desc).join(',')]); if (window.__mut.length > 400) window.__mut.shift(); } }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  window.__scStart = () => { window.__sc.length = 0; window.__mut.length = 0; for (const st of document.querySelectorAll('.stream')) lastTop.set(st, { top: d.get.call(st), end: atEnd(st, d.get.call(st)) }); return 0; };
  Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get() { if (isStream(this)) seen(this); return d.get.call(this); }, set(v) { if (!isStream(this)) return d.set.call(this, v); seen(this); const was = d.get.call(this); d.set.call(this, v); put(this, was, new Error().stack.split('\\n').slice(2, 6).map((x) => x.trim().replace(/^at /, '').replace(/\\(?http[^)]*\\/assets\\//, '(')).join(' < ')); } });
  // scrollIntoView and focus scroll a stream too: the top after the call
  // is one the page set.
  for (const [proto, name] of [[Element.prototype, 'scrollIntoView'], [HTMLElement.prototype, 'focus']]) { const f = proto[name]; proto[name] = function (...a) { const sts = [...document.querySelectorAll('.stream')].filter((st) => st.contains(this)); for (const st of sts) seen(st); const was = sts.map((st) => d.get.call(st)); const r = f.apply(this, a); sts.forEach((st, i) => put(st, was[i], name)); return r; }; }
  addEventListener('scroll', (e) => { const t = e.target; if (!isStream(t)) return; seen(t); window.__sc.push(['scroll', id(t), d.get.call(t), now()]); }, true);
})()`;

const frames = (n = 2) => js(`new Promise((r) => { let i = 0; const f = () => (++i >= ${n} ? r(0) : requestAnimationFrame(f)); requestAnimationFrame(f); })`);
const mouse = (type, xy, button = 'left') => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : button, buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
// Every toast the page raises, in order. The toast is one element that
// keeps its last words when it hides, so its text does not say whether a
// press just now was refused; the log of what it was given does.
const toastMark = () => js(`(() => { if (!window.__toastLog) { window.__toastLog = []; const t = document.querySelector('.toast'); new MutationObserver(() => window.__toastLog.push(t.title)).observe(t, { attributes: true, attributeFilter: ['title'] }); } return window.__toastLog.length; })()`);
const toastsSince = (n) => js(`(window.__toastLog || []).slice(${n})`);
const refusal = (texts) => texts.filter((t) => /^The page moved/.test(t));
// His click: a reader looks before he clicks, so the click waits the
// page's still time when what is under it moved this moment (page.js,
// stillUnder). A click the page refuses all the same fails the cell: it
// does not go on from a start it did not make.
let waits = [];
async function click(xy) {
  await mouse('mouseMoved', xy);
  const { waited } = await page.untilClickActs(xy);
  waits.push(waited);
  const t = await toastMark();
  await mouse('mousePressed', xy);
  await mouse('mouseReleased', xy);
  await frames(2);
  const no = refusal(await toastsSince(t));
  if (no.length) throw new Error(`press refused: ${no.join(' | ')}`);
  return waited;
}
// ---------- The keep ----------
{
const env = (k, all) => (process.env[k] ? process.env[k].split(',') : all);
const REPS = +(process.env.SK_REPS || 1);
const COLS = env('SK_COLS', ['channel@1440']);
const STATES = env('SK_STATES', ['first load']);
const OPENS = env('SK_OPENS', ['nothing']);
const GROWTHS = env('SK_GROWTHS', ['a photo loading above', 'a photo loading below', 'the question put in', 'a message above edited longer', 'a message above deleted', 'the photo message above deleted', 'messages put in above', 'a link preview coming in above', 'a reaction row added to the message just above', 'the message just above edited longer', 'the message just above deleted', 'an emoji image loading in a line above']);
const PLACES = env('SK_PLACES', ['middle']);
const PARTS = env('SK_PARTS', ['cells', 'his scrolls', 'settled before a frame', 'his D above', 'anchor deleted', 'more']);
// How his selection of the anchor is made: before the cell places it (a
// scroll of the page's, which notes the place after), or after, by a
// click on it or by j or k, which notes nothing.
const SELECTS = env('SK_SELECTS', ['before placing', 'a click after placing']);
// The changes slk sends through a swap, and the photo above: the ones
// that run with each way of selecting, with nothing open.
// The changes to the message just above the anchor (a reaction row, an
// edit, a delete) come in between it and the first message in view, so a
// keep anchored on that first message instead of his selection moves the
// one he selected; a change above everything in view (the older ones, and
// older history put in at the top) cannot tell the two apart.
const BY_SELECT = new Set(['a photo loading above', 'a message above edited longer', 'a message above deleted', 'messages put in above', 'a link preview coming in above', 'a reaction row added to the message just above', 'the message just above edited longer', 'the message just above deleted']);

// ---------- Content ----------
const pre = (col) => (col === 'channel' ? 'c' : 'm');
const art = (id, who, own, body) => `<article class="msg${own ? ' own' : ''}" id="${id}"><time class="time" title="Today">12:00<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body">${body}</div></div></article>`;
const K = 6; // the anchor: his sixth message
const reacts = '<div class="reacts"><button type="button" class="react" data-emoji="thumbsup" title=":thumbsup:" aria-pressed="false"><span class="emoji">👍</span>2</button></div>';
const confirmButton = '<div class="att"><div class="buttons"><button type="button" class="btn press main" data-index="1" data-block="b1" data-action="ship" data-drawn="30b838b8bff8dc35" data-confirm-title="Ship release 4.2?" data-confirm-text="It goes out to every customer now." data-confirm-ok="Ship" data-confirm-dismiss="Not yet">Ship it</button></div></div>';
// c: { n, e: plain | long | preview | reacts | emoji | gone, inserted, gone: Set of ids }
const ids = (col, n) => ({ e: `${pre(col)}-70.${n}`, pa: `${pre(col)}-71.${n}`, pb: `${pre(col)}-73.${n}`, mine: (i) => `${pre(col)}-9${String(i).padStart(2, '0')}.${n}`, ins: (i) => `${pre(col)}-72.${n}${i}` });
function content(col, c) {
  const id = ids(col, c.n);
  const key = (what) => `${what}-${col}-${c.n}`;
  const eBody = {
    plain: '<p>The dock schedule for the week is in the sheet.</p>',
    long: '<p>The dock schedule for the week is in the sheet. Stands 3 and 4 swap on Thursday, and the late crew takes stand 9 from Friday on, so check the sheet before you book a slot. The harbor office has the keys for the new lockers; ask them at the desk.</p><p>Edited: the times are in the second tab now.</p>',
    preview: '<p>The dock schedule for the week is in the sheet.</p><div class="att"><b><a href="https://sheets.example/dock" target="_blank" rel="noopener noreferrer">Dock schedule, week 50</a></b><p>Every stand, every crew, with the late shifts marked.</p><p>Updated by the harbor office.</p></div>',
    reacts: '<p>The dock schedule for the week is in the sheet.</p>',
    emoji: `<p>The dock schedule <img src="img/late-${key('emoji')}" alt=":dock:"> for the week is in the sheet.</p>`,
  }[c.e];
  // Older history slk put in at the top, as its answer to the page's
  // `older` (channel.js).
  let h = '';
  if (c.older) for (let i = 1; i <= 3; i++) h += art(`${pre(col)}-69.${c.n}${i}`, 'Ana Ruiz', false, `<p>Last week's note ${i}: the gate at stand ${i} sticks.</p>`);
  h += c.e === 'gone' ? '' : art(id.e, 'Lee Park', false, eBody);
  if (!c.paGone) h += art(id.pa, 'Lee Park', false, c.pa2 ? `<p>A photo of the dock, cropped.</p><figure class="shot"><img src="img/late-${key('pa2')}" alt="dock.png"></figure>` : `<p>A photo of the dock.</p><figure class="shot"><img src="img/late-${key('pa')}" alt="dock.png"></figure>`);
  if (c.inserted) for (let i = 1; i <= 3; i++) h += art(id.ins(i), 'Ana Ruiz', false, `<p>Older note ${i}: the crane at stand ${i} is serviced on Monday.</p>`);
  for (let i = 1; i <= 12; i++) {
    if (c.gone?.has(id.mine(i))) continue;
    let body = `<p>Dock note ${i}: the ${col} check ran at stand ${i}, see <a href="https://notes.example/${col}-${i}" target="_blank" rel="noopener noreferrer">log ${i}</a> for the rest.</p>`;
    // The reaction row comes in on the message just above the anchor: in
    // view unless the anchor is the oldest shown, so a keeper anchored on
    // the first message in view would miss it.
    if (c.e === 'reacts' && i === K - 1) body += reacts;
    if (c.editJustAbove && i === K - 1) body += '<p>Edited: the stand log moved to the harbor office sheet, second tab, with the late crew\'s notes under each stand and the lockers listed at the end.</p>';
    if (i === K) body += confirmButton + `<figure class="shot"><img src="img/late-${key('v')}" data-full="img/late-${key('v')}" alt="stand.png"></figure>`;
    h += art(id.mine(i), 'Sam Reyes', true, body);
  }
  h += art(id.pb, 'Lee Park', false, `<p>The stand after the rain.</p><figure class="shot"><img src="img/late-${key('pb')}" alt="stand-rain.png"></figure>`);
  // Room below, so the anchor can sit at the stream's top (the oldest shown)
  // without the stream being at its end, where the page keeps the newest.
  if (c.tail) for (let i = 1; i <= 6; i++) h += art(`${pre(col)}-74.${c.n}${i}`, 'Ana Ruiz', false, `<p>Later note ${i}: stand ${i} is clear.</p>`);
  return h;
}
// The images: each held until released.
const held = new Map();
state.other = (name, req, res) => {
  const m = name.match(/^img\/late-(.+)$/);
  if (!m) return false;
  held.set(m[1], res);
  return true;
};
const sizes = { pa: [720, 416], pa2: [720, 416], pb: [720, 416], emoji: [40, 40], v: [320, 120] };
const release = (key) => {
  const res = held.get(key);
  if (!res) return false;
  held.delete(key);
  const [w, h] = sizes[key.split('-')[0]];
  res.setHeader('Content-Type', 'image/svg+xml');
  res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#d9e2ea"/></svg>`);
  return true;
};
const releaseAll = () => { for (const k of [...held.keys()]) release(k); };

// ---------- The page ----------
const STREAM = { channel: '#chan-stream', thread: '#stream' };
const INNER = { channel: '#channel', thread: '#thread' };
let reloads = 0;
async function enterState(st) {
  if (st === 'first load') {
    if (reloads) throw new Error('the first load is gone: run its cells first');
    await js(monitor);
    await reset({ thread: true, w: 1440 });
    await caughtUp(5000);
    return;
  }
  if (!reloads) await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: monitor });
  reloads++;
  await page.cdp('Page.reload', {});
  await sleep(1500);
  await reset({ thread: true, w: 1440 });
  await caughtUp(5000);
}
const wheelOver = async (col, dy) => {
  const c = await js(`(() => { const r = document.querySelector(${JSON.stringify(STREAM[col])}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c[0], y: c[1], deltaX: 0, deltaY: dy });
};
const closeLayers = async () => {
  for (let i = 0; i < 4 && (await js('slk.layers.some((l) => l.open())')); i++) {
    await page.key('Escape');
    await sleep(60);
  }
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
};

let N = 0;
let shown = null; // { col, c }
async function show(col, w, c) {
  await page.size(w, 900);
  state.extra = { ...(state.extra || {}), channel: col === 'channel' ? content(col, c) : '', thread: col === 'thread' ? content(col, c) : '' };
  s.push('channel', 'thread');
  await caughtUp();
  shown = { col, c };
  await until(() => js(`!!document.getElementById(${JSON.stringify(ids(col, c.n).mine(K))})`), 3000);
}
const redraw = async (change) => {
  Object.assign(shown.c, change);
  state.extra = { ...state.extra, [shown.col]: content(shown.col, shown.c) };
  s.push(shown.col);
  await caughtUp();
};
const loaded = (col, what, n) => js(`(() => { const i = document.querySelector('img[src*="late-${what}-${col}-${n}"]'); return !!i && i.complete && i.naturalHeight > 0; })()`);
// Puts the anchor message where the cell says: its top just under the
// stream's top (the oldest shown), its middle at the stream's middle, or
// its bottom just over the stream's bottom (the newest shown).
const placeAt = (col, id, where) => js(`(() => {
  const s = document.querySelector(${JSON.stringify(STREAM[col])}); const r = s.getBoundingClientRect();
  const m = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
  const y = ${JSON.stringify(where)} === 'oldest shown' ? r.top + 12 : ${JSON.stringify(where)} === 'middle' ? r.top + r.height / 2 - m.height / 2 : r.bottom - 12 - m.height;
  s.scrollTop += m.top - y;
  const off = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect().top - y;
  if (Math.abs(off) >= 1) throw new Error('the anchor could not be put at the ' + ${JSON.stringify(where)} + ': it sits ' + Math.round(off) + ' px off, scrollTop ' + s.scrollTop + ' of ' + (s.scrollHeight - s.clientHeight));
  return Math.round(s.scrollTop);
})()`);
// The test's own reader of the anchor's place, made after the page's
// observers, and its frame loop.
const watch = (col, id) => js(`(() => {
  const s = document.querySelector(${JSON.stringify(STREAM[col])});
  const inner = document.querySelector(${JSON.stringify(INNER[col])});
  const text = () => document.getElementById(${JSON.stringify(id)})?.querySelector('.body > p');
  const menu = () => document.getElementById('more-menu');
  const p0 = text().getBoundingClientRect();
  const rest = [Math.round(p0.left + 8), Math.round(p0.top + 6)];
  const under = () => { const e = document.elementFromPoint(rest[0], rest[1]); return e ? (e.closest('article.msg')?.id || '') + ' ' + e.tagName : ''; };
  const read = () => { const t = text(); const m = menu(); const msg = document.getElementById(${JSON.stringify(id)}); return { top: t ? t.getBoundingClientRect().top : null, menu: m && !m.hidden && msg ? m.getBoundingClientRect().top - msg.getBoundingClientRect().top : null, under: under(), st: s.scrollTop }; };
  const k = window.__k = { frame: 0, samples: [], stop: false, rest, t0: read() };
  // A tick the frame loop resizes each frame, in a shadow root so no
  // observer of the page's document sees it change: the test's observer
  // then runs in every frame, after the page's (made first) and after every
  // animation frame callback, so its reading is what that frame paints.
  if (!window.__tick) {
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; left: 0; top: 0; width: 0; height: 0; overflow: hidden; pointer-events: none; visibility: hidden';
    window.__tick = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));
    document.documentElement.appendChild(host);
  }
  const raf = () => { if (k.stop) return; k.frame++; k.samples.push(['raf', k.frame, read()]); window.__tick.style.width = (k.frame % 2) + 1 + 'px'; requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
  k.ro = new ResizeObserver(() => { if (!k.stop) k.samples.push(['ro', k.frame, read()]); });
  k.ro.observe(inner);
  k.ro.observe(window.__tick);
  k.sc0 = window.__sc.length;
  return { rest, t0: k.t0 };
})()`);
// The painted frames: a frame's last observer reading when the observers
// ran in it, else its frame loop reading.
const painted = (samples) => {
  const byFrame = new Map();
  for (const [kind, f, v] of samples) {
    const b = byFrame.get(f) || {};
    if (kind === 'ro') b.ro = v;
    else b.raf = v;
    byFrame.set(f, b);
  }
  return [...byFrame.entries()].map(([f, b]) => [f, b.ro || b.raf]);
};
const unwatch = () => js(`(() => { const k = window.__k; k.stop = true; k.ro.disconnect(); const sets = window.__sc.slice(k.sc0).filter((e) => e[0] === 'set'); return { samples: k.samples, t0: k.t0, sets, rest: k.rest }; })()`);

// ---------- One cell ----------
const rows = [];
const bad = { moved: [], under: [], writes: [], menu: [], closed: [], errors: [] };
class NA extends Error {}
const r1 = (x) => Math.round(x * 10) / 10;
async function cell(meta, fn) {
  const r = { ...meta };
  waits = [];
  try {
    const t = await toastMark();
    await fn(r);
    // No press of the cell, key or click, was refused on the way.
    const no = refusal(await toastsSince(t));
    if (no.length) throw new Error(`press refused: ${no.join(' | ')}`);
  } catch (e) {
    if (e instanceof NA) r.na = e.message;
    else { r.error = String(e.stack || e).slice(0, 400); bad.errors.push([meta, r.error]); }
  }
  if (waits.length) r.clickWaited = waits;
  try { await js('(window.__k && (window.__k.stop = true, window.__k.ro?.disconnect()), 0)'); } catch {}
  releaseAll();
  try { await closeLayers(); } catch {}
  rows.push(r);
  console.log('INFO', JSON.stringify(r).slice(0, 1500));
}

// His key or click that opens it; a key slk's new content held (the page
// holds his first key after slk changed what is under it) is let go as he
// would, with Esc, and pressed again.
const opening = async (act, ok, what) => {
  for (let i = 0; i < 3; i++) {
    await act();
    if (await until(async () => (await ok()) || (await js('slk.holding()')), 3000) && (await ok())) return;
    for (let j = 0; j < 3 && (await js('slk.holding()')); j++) await page.endHold();
  }
  throw new Error(`${what} did not open (slk got ${JSON.stringify(s.posts.slice(-4).map((p) => p.type))}): ` + (await js('JSON.stringify({ sel: [...document.querySelectorAll(".msg.sel")].map((m) => m.id), top: slk.top()?.name || "", open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), banner: document.getElementById("held")?.textContent?.slice(0, 120) || "", toasts: [...document.querySelectorAll(".toast")].map((t) => t.textContent.slice(0, 80)), ae: document.activeElement?.id || document.activeElement?.tagName })')));
};
const opens = {
  nothing: async () => {},
  more: () => opening(() => press('M'), () => js("!!document.querySelector('#more-menu button kbd') && !document.getElementById('more-menu').hidden"), 'More'),
  delete: () => opening(() => press('D'), () => isOpen('delete'), 'the delete question'),
  confirm: (col, id) => opening(() => page.asReader(`document.getElementById(${JSON.stringify(id)}).querySelector('button.press[data-confirm-title]').click()`), () => js("slk.layers.some((l) => l.open() && l.name === 'confirm')"), 'the confirm question'),
  viewer: () => opening(() => press('v'), () => isOpen('viewer'), 'the viewer'),
};
const isQuestion = (o) => o === 'delete' || o === 'confirm';

async function keepCell(r, col, w, open, growth, where, how = 'before placing') {
  const n = ++N;
  const c = { n, e: growth === 'an emoji image loading in a line above' ? 'emoji' : 'plain', inserted: false, tail: true };
  await show(col, w, c);
  if (!(await js(`(() => { const r = document.querySelector(${JSON.stringify(STREAM[col])}).getBoundingClientRect(); return r.width > 100 && r.height > 100; })()`))) throw new NA(`the ${col} is not shown at ${w}`);
  const id = ids(col, n);
  const anchor = id.mine(K);
  const holdBack = { 'a photo loading above': `pa-${col}-${n}`, 'a photo loading below': `pb-${col}-${n}`, 'an emoji image loading in a line above': `emoji-${col}-${n}` }[growth];
  // Every image but the one the cell loads late comes now.
  await until(() => held.has(`pa-${col}-${n}`) && held.has(`pb-${col}-${n}`) && held.has(`v-${col}-${n}`), 3000);
  for (const k of [...held.keys()]) if (k !== holdBack) release(k);
  const allIn = async () => (await loaded(col, 'pa', n) || holdBack?.startsWith('pa')) && (await loaded(col, 'pb', n) || holdBack?.startsWith('pb')) && (await loaded(col, 'v', n));
  // Every image but the late one is in before the change, or a photo still
  // loading would be a second change inside the cell.
  if (!(await until(allIn, 8000))) throw new Error('the images released did not load in 8 s');
  if (holdBack && !held.has(holdBack)) await until(() => held.has(holdBack), 2000);
  if (holdBack && !held.has(holdBack)) throw new Error('the page did not ask for the late image');
  const isSel = (x) => js(`!!document.getElementById(${JSON.stringify(x)})?.classList.contains('sel')`);
  const selectBy = async (x) => {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3 && (await js('slk.holding()')); j++) await page.endHold();
      await sel(x);
      if (await until(() => isSel(x), 1000)) return;
    }
    throw new Error(`${x} could not be selected`);
  };
  const scrollTop = () => js(`document.querySelector(${JSON.stringify(STREAM[col])}).scrollTop`);
  if (how === 'before placing') {
    await selectBy(anchor);
    await frames(2);
    r.placed = await placeAt(col, anchor, where);
    await frames(2);
  } else {
    // Placed with nothing selected (a click), or with the message next to
    // the anchor selected by his click (j or k), so the place noted names
    // another message; then his selection of the anchor, which notes
    // nothing. (A script's change of the selection would be slk moving
    // his keys: his next key holds.)
    for (let j = 0; j < 3 && (await js('slk.holding()')); j++) await page.endHold();
    if (how === 'j or k after placing') {
      // From the next message on the side that is in view: k from below
      // when the anchor is the oldest shown, else j from above.
      r.key = where === 'oldest shown' ? 'k' : 'j';
      await selectBy(id.mine(where === 'oldest shown' ? K + 1 : K - 1));
    } else await page.asReader('(picked.clear(), redrawSelection(), 0)');
    await frames(2);
    r.placed = await placeAt(col, anchor, where);
    await frames(2);
    await frames(3);
    await sleep(120);
    const st0 = await scrollTop();
    if (how === 'a click after placing') {
      const xy = await js(`(() => { const t = document.getElementById(${JSON.stringify(anchor)}).querySelector('.body > p').getBoundingClientRect(); return [Math.round(t.left + 20), Math.round(t.top + 6)]; })()`);
      await click(xy);
    } else await press(r.key);
    if (!(await until(() => isSel(anchor), 1500))) throw new Error(`his ${how} did not select the anchor: ${await js(`JSON.stringify({ col: slk.col?.className, colParent: slk.col?.closest('[id]')?.id, picked: [...picked].map(([c, i]) => [c.closest('[id]')?.id, i]), held: slk.holding(), sel: [...document.querySelectorAll('article.msg.sel')].map((m) => m.id), active: document.activeElement?.id || document.activeElement?.tagName })`)}`);
    await frames(3);
    await sleep(120);
    // At the oldest shown the selection scrolls the message's scroll
    // margin into view (select.js): the page's own scroll after his
    // click, which notes the place again, with the selection, and the
    // change after it is kept against that note.
    r.selScrolled = r1((await scrollTop()) - st0);
  }
  if (growth !== 'the question put in') {
    await opens[open](col, anchor);
    await frames(2);
    await sleep(150);
  }
  const base = await watch(col, anchor);
  await mouse('mouseMoved', [base.rest[0] + 1, base.rest[1]]);
  await mouse('mouseMoved', base.rest);
  await sleep(120);
  const k0 = await js('({ t0: (() => { const k = window.__k; k.t0 = { ...k.t0, ...(() => { const t = document.getElementById(' + JSON.stringify(anchor) + ').querySelector(".body > p").getBoundingClientRect(); return { top: t.top }; })() }; k.t0.under = (() => { const e = document.elementFromPoint(' + base.rest[0] + ', ' + base.rest[1] + '); return e ? (e.closest("article.msg")?.id || "") + " " + e.tagName : ""; })(); k.samples.length = 0; k.sc0 = window.__sc.length; return k.t0; })() })');
  r.t0 = { top: r1(k0.t0.top), under: k0.t0.under, menu: k0.t0.menu == null ? null : r1(k0.t0.menu) };
  const openNames = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name).join()');
  r.open0 = await openNames();
  const contentY0 = await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return document.getElementById(${JSON.stringify(anchor)}).getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop; })()`);
  // The change.
  if (growth === 'a photo loading above' || growth === 'a photo loading below' || growth === 'an emoji image loading in a line above') {
    release(holdBack);
    const what = holdBack.split('-')[0];
    await until(() => loaded(col, what, n), 3000);
  } else if (growth === 'the question put in') {
    await opens[open](col, anchor);
  } else if (growth === 'a message above edited longer') await redraw({ e: 'long' });
  else if (growth === 'a message above deleted') await redraw({ e: 'gone' });
  else if (growth === 'the photo message above deleted') await redraw({ paGone: true });
  else if (growth === 'messages put in above') await redraw({ inserted: true });
  else if (growth === 'a link preview coming in above') await redraw({ e: 'preview' });
  else if (growth === 'a reaction row added to the message just above') await redraw({ e: 'reacts' });
  else if (growth === 'the message just above edited longer') await redraw({ editJustAbove: true });
  else if (growth === 'the message just above deleted') await redraw({ gone: new Set([id.mine(K - 1)]) });
  await frames(3);
  await sleep(200);
  const out = await unwatch();
  r.open1 = await openNames();
  // His layer stays open: its message stays on screen through the change.
  if (growth !== 'the question put in' && r.open1 !== r.open0) bad.closed.push([r]);
  const contentY1 = await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return document.getElementById(${JSON.stringify(anchor)}).getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop; })()`);
  // What grew above the anchor: its place in the content moved by that.
  r.grewAbove = r1(contentY1 - contentY0);
  const frs = painted(out.samples);
  const moves = frs.filter(([, v]) => v.top != null && Math.abs(v.top - k0.t0.top) >= 1).map(([f, v]) => [f, r1(v.top - k0.t0.top)]);
  r.frames = frs.length;
  r.moves = moves.slice(0, 6);
  const last = frs.length ? frs[frs.length - 1][1] : null;
  r.underAfter = last?.under;
  const mine = out.sets.filter((e) => e[1] === STREAM[col].slice(1) && e[2] !== e[4]);
  r.sets = mine.map((e) => [r1(e[2] - e[4]), String(e[5]).slice(0, 160)]);
  const by = r1(mine.reduce((t, e) => t + (e[2] - e[4]), 0));
  r.wrote = by;
  if (growth === 'the question put in') {
    // The question may need the page to show it (placeLayer): that scroll
    // is the act's own. Beyond it nothing moves the anchor's text.
    const shownBy = mine.filter((e) => /placeLayer|scrollIntoView/.test(e[5])).reduce((t, e) => t + (e[2] - e[4]), 0);
    r.showScroll = r1(shownBy);
    const rest = moves.filter(([, d]) => Math.abs(d + shownBy) >= 1);
    if (rest.length) bad.moved.push([r, 'moved beyond the question\'s own showing']);
    if (Math.abs(by - shownBy) >= 1) bad.writes.push([r, `wrote ${by} beside the showing scroll ${r1(shownBy)}`]);
  } else {
    if (moves.length) bad.moved.push([r]);
    if (r.underAfter !== r.t0.under) bad.under.push([r]);
    const keeps = mine.filter((e) => !/placeLayer|scrollIntoView|focus/.test(e[5]));
    // Exactly the growth above, in one write; none for a change below.
    const want = Math.abs(r.grewAbove) >= 1 ? 1 : 0;
    if (Math.abs(by - r.grewAbove) >= 1 || keeps.length !== want) bad.writes.push([r, `wrote ${by} in ${keeps.length} writes for ${r.grewAbove} above`]);
  }
  if (open === 'more' && growth !== 'the question put in') {
    const menus = frs.map(([, v]) => v.menu).filter((m) => m != null);
    r.menuShift = menus.length ? r1(Math.max(...menus.map((m) => Math.abs(m - k0.t0.menu)))) : null;
    if (k0.t0.menu == null || r.menuShift == null || r.menuShift >= 1) bad.menu.push([r]);
  }
}

// ---------- The cells ----------
const meant = [];
for (const st of STATES) {
  if (!PARTS.includes('cells')) break;
  await enterState(st);
  if (st === 'after a reload and one wheel scroll') for (const col of ['channel', 'thread']) { await wheelOver(col, -40); await sleep(200); }
  for (let rep = 1; rep <= REPS; rep++) {
    for (const cw of COLS) {
      const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
      for (const open of OPENS) {
        for (const growth of GROWTHS) {
          if (growth === 'the question put in' && !isQuestion(open)) continue;
          for (const where of PLACES) {
            for (const how of SELECTS) {
              if (how !== 'before placing' && (open !== 'nothing' || !BY_SELECT.has(growth))) continue;
              const meta = { st, rep, col, w, open, growth, where, how };
              meant.push(meta);
              await cell(meta, (r) => keepCell(r, col, w, open, growth, where, how));
            }
          }
        }
      }
    }
  }
}

// ---------- His scrolls, the anchor deleted, the newest, More's row ----------
const textTop = (id) => js(`document.getElementById(${JSON.stringify(id)})?.querySelector('.body > p')?.getBoundingClientRect().top ?? null`);
const stTop = (col) => js(`document.querySelector(${JSON.stringify(STREAM[col])}).scrollTop`);
const settle = async () => { await frames(3); await sleep(250); };
// The stream as a cell has it, every image loaded but the ones held back,
// his sixth message selected and at the stream's middle.
async function ready(col, w, c, holdBack = []) {
  await js(monitor); // the writes' log, when the cells did not run first
  await show(col, w, c);
  if (!(await js(`(() => { const r = document.querySelector(${JSON.stringify(STREAM[col])}).getBoundingClientRect(); return r.width > 100 && r.height > 100; })()`))) throw new NA(`the ${col} is not shown at ${w}`);
  const n = c.n;
  await until(() => held.has(`pa-${col}-${n}`) && held.has(`pb-${col}-${n}`) && held.has(`v-${col}-${n}`), 3000);
  for (const k of [...held.keys()]) if (!holdBack.includes(k.split('-')[0])) release(k);
  await sleep(150);
  const anchor = ids(col, n).mine(K);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3 && (await js('slk.holding()')); j++) await page.endHold();
    await sel(anchor);
    if (await until(() => js(`!!document.getElementById(${JSON.stringify(anchor)})?.classList.contains('sel')`), 1000)) break;
  }
  await frames(2);
  await placeAt(col, anchor, 'middle');
  await settle();
  return anchor;
}
const wheelTicks = async (col, ticks, dy, during) => {
  for (let i = 0; i < ticks; i++) {
    await wheelOver(col, dy);
    if (i === 2 && during) await during();
    await sleep(50);
  }
};
const his = [];
const badHis = [];
for (const cw of COLS) {
  if (!PARTS.includes('his scrolls')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  const meta = { part: 'his scrolls', col, w };
  // A run of six wheel ticks of 40 px, with no change and then with the
  // photo above loading after the third.
  await cell({ ...meta, what: 'six wheel ticks while a photo above loads' }, async (r) => {
    const a = await ready(col, w, { n: ++N, e: 'plain' });
    const t0 = await textTop(a);
    const s0 = await stTop(col);
    await wheelTicks(col, 6, 40);
    await settle();
    r.alone = r1((await textTop(a)) - t0);
    r.aloneScroll = r1((await stTop(col)) - s0);
    const n = ++N;
    const b = await ready(col, w, { n, e: 'plain' }, ['pa']);
    if (!held.has(`pa-${col}-${n}`)) throw new Error('the photo above came at once');
    const u0 = await textTop(b);
    await wheelTicks(col, 6, 40, async () => { release(`pa-${col}-${n}`); });
    await until(() => loaded(col, 'pa', n), 3000);
    await settle();
    r.withPhoto = r1((await textTop(b)) - u0);
    r.sum = -240;
    if (Math.abs(r.alone - r.sum) >= 1 || Math.abs(r.withPhoto - r.sum) >= 1) badHis.push([r]);
  });
  // One tick, and in the same frame (its scroll event's animation frame)
  // a message above grows by 120 px.
  await cell({ ...meta, what: 'a wheel tick and a growth above in one frame' }, async (r) => {
    const n = ++N;
    const a = await ready(col, w, { n, e: 'plain' });
    const t0 = await textTop(a);
    const s0 = await stTop(col);
    await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); window.__same = null; s.addEventListener('scroll', () => requestAnimationFrame(() => { document.getElementById(${JSON.stringify(ids(col, n).e)}).querySelector('.body > p').style.paddingTop = '120px'; window.__same = s.scrollTop; }), { once: true }); return 0; })()`);
    await wheelOver(col, 40);
    await settle();
    r.grewInFrame = (await js('window.__same')) != null;
    r.moved = r1((await textTop(a)) - t0);
    r.wrote = r1((await stTop(col)) - s0 - 40);
    if (!r.grewInFrame || Math.abs(r.moved + 40) >= 1 || Math.abs(r.wrote - 120) >= 1) badHis.push([r]);
  });
  // A drag of the stream's scroll bar, the photo above loading mid-drag.
  await cell({ ...meta, what: 'a drag of the scroll bar while a photo above loads' }, async (r) => {
    const barAt = () => js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); const r = s.getBoundingClientRect(); const wbar = s.offsetWidth - s.clientWidth; if (wbar < 4) return null; const track = s.clientHeight; const thumb = Math.max(18, track * s.clientHeight / s.scrollHeight); const y = r.top + (s.scrollTop / (s.scrollHeight - s.clientHeight)) * (track - thumb) + thumb / 2; return [Math.round(r.right - wbar / 2), Math.round(y)]; })()`);
    const drag = async (a, during) => {
      const bar = await barAt();
      if (!bar) throw new NA('the stream draws no scroll bar to drag (overlay scroll bars)');
      const t0 = await textTop(a);
      await mouse('mouseMoved', bar);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: bar[0], y: bar[1], button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 4; i++) {
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bar[0], y: bar[1] + i * 10, button: 'left', buttons: 1 });
        if (i === 2 && during) await during();
        await sleep(40);
      }
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bar[0], y: bar[1] + 40, button: 'left', buttons: 0, clickCount: 1 });
      await settle();
      return r1((await textTop(a)) - t0);
    };
    r.alone = await drag(await ready(col, w, { n: ++N, e: 'plain' }));
    if (Math.abs(r.alone) < 1) throw new NA('a drag on the scroll bar scrolls nothing here');
    const n = ++N;
    const b = await ready(col, w, { n, e: 'plain' }, ['pa']);
    if (!held.has(`pa-${col}-${n}`)) throw new Error('the photo above came at once');
    r.withPhoto = await drag(b, async () => { release(`pa-${col}-${n}`); await until(() => loaded(col, 'pa', n), 3000); });
    if (Math.abs(r.withPhoto - r.alone) >= 1) badHis.push([r]);
  });
}
for (const r of rows.filter((x) => x.part === 'his scrolls')) his.push(r);

// Eight wheel ticks of 60 px: up from the stream's bottom, down to it, and
// down from its top. A photo loads after 0 to 8 of them: released right
// after the tick is sent, so its growth can fall in the frame of the
// tick's scroll (the photo in the last message for the first two, the
// photo above everything for the third). With nothing open and with the
// delete question open on his message. Each ends where the ticks alone
// end, plus the photo's height when the stream was at its newest as the
// photo came (it stays at its bottom): his scroll is never undone.
const badWheel = [];
const TICKS = 8;
const DIRS = { 'up from the bottom': { dy: -60, photo: 'pb' }, 'down to the bottom': { dy: 60, photo: 'pb' }, 'down from the top': { dy: 60, photo: 'pa' } };
for (const cw of COLS) {
  if (!PARTS.includes('wheel and photo')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  for (const open of ['nothing', 'delete']) {
    for (const [dir, { dy, photo }] of Object.entries(DIRS)) {
      // What he reads: the first message fully in view at the start (the
      // anchor placed in the middle is off screen once the stream is at
      // its top or bottom). Its index, the same in every run of the cell.
      const reads = () => js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); const r = s.getBoundingClientRect(); const ms = [...s.querySelectorAll('article.msg')]; const i = ms.findIndex((m) => { const b = m.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; }); return [i, ms[i]?.id || ''] })()`);
      const start = async (n, holdBack) => {
        const a = await ready(col, w, { n, e: 'plain' }, holdBack);
        await opens[open](col, a);
        await settle();
        await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); s.scrollTop = ${JSON.stringify(dir)} === 'down from the top' ? 0 : ${JSON.stringify(dir)} === 'up from the bottom' ? s.scrollHeight : s.scrollHeight - s.clientHeight - ${TICKS * 60}; return 0; })()`);
        await settle();
        // The start as declared: the layer named open, and the stream where
        // the cell put it. The delete question closes when its message
        // leaves the screen (target.js), as the stream at its top does.
        if (open !== 'nothing' && !(await js(`slk.layers.some((l) => l.name === ${JSON.stringify(open)} && l.open())`))) {
          const off = await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}).getBoundingClientRect(); const m = document.getElementById(${JSON.stringify(a)})?.getBoundingClientRect(); return !m || m.bottom <= s.top || m.top >= s.bottom; })()`);
          if (off) throw new NA(`the ${open} question closes as its message leaves the screen at the stream's ${dir === 'down from the top' ? 'top' : 'bottom'}`);
          throw new Error(`wrong start: the ${open} is not open, its message on screen`);
        }
        const [i, id] = await reads();
        if (i < 0) throw new Error('wrong start: no message fully in view');
        return [a, id, i];
      };
      const atBottom = () => js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return s.scrollTop + s.clientHeight >= s.scrollHeight - 4; })()`);
      let alone = null;
      await cell({ part: 'wheel and photo', col, w, what: `${open} | ${dir} | the ticks alone` }, async (r) => {
        const [, a] = await start(++N, []);
        const t0 = await textTop(a);
        const s0 = await stTop(col);
        for (let i = 0; i < TICKS; i++) { await wheelOver(col, dy); await sleep(60); }
        await settle();
        r.moved = r1((await textTop(a)) - t0);
        r.scrolled = r1((await stTop(col)) - s0);
        r.endsAtBottom = await atBottom();
        // Down to the bottom the ticks stop there.
        if (Math.abs(r.scrolled) < TICKS * 60 - 1 && !(dy > 0 && r.endsAtBottom)) throw new Error(`the ticks alone scrolled ${r.scrolled} px of ${TICKS * 60}`);
        alone = r;
      });
      for (let k = 0; k <= TICKS; k++) {
        await cell({ part: 'wheel and photo', col, w, what: `${open} | ${dir} | the photo after ${k} ticks` }, async (r) => {
          if (!alone) throw new NA('the ticks alone did not run');
          const n = ++N;
          const key = `${photo}-${col}-${n}`;
          // What he reads here is the first message fully in view at this
          // start: the photo held back leaves the content shorter than with
          // the ticks alone, so it may be another message; each moves by
          // what his ticks scroll.
          const [, a] = await start(n, [photo]);
          if (!held.has(key)) throw new Error('the photo came at once');
          const h0 = await js(`document.querySelector(${JSON.stringify(STREAM[col])}).firstElementChild.getBoundingClientRect().height`);
          const t0 = await textTop(a);
          // The room his ticks have below at the start, the photo held back.
          r.room0 = r1(await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return s.scrollHeight - s.clientHeight - s.scrollTop; })()`));
          if (k === 0) {
            release(key);
            await until(() => loaded(col, photo, n), 3000);
            await settle();
          }
          for (let i = 0; i < TICKS; i++) {
            await wheelOver(col, dy);
            if (i + 1 === k) {
              release(key);
              await until(() => loaded(col, photo, n), 3000);
            }
            await sleep(60);
          }
          await settle();
          r.growth = r1((await js(`document.querySelector(${JSON.stringify(STREAM[col])}).firstElementChild.getBoundingClientRect().height`)) - h0);
          if (r.growth < 100) throw new Error(`the photo grew the content ${r.growth} px`);
          // At its newest as the photo came: before any tick up from the
          // bottom, or after the last tick down to it when the ticks alone
          // end there.
          r.newestThen = k === 0 ? dir === 'up from the bottom' : k === TICKS && dir === 'down to the bottom' && alone.endsAtBottom;
          r.moved = r1((await textTop(a)) - t0);
          r.want = r1(alone.moved - (r.newestThen && photo === 'pb' ? r.growth : 0));
          // Down to the bottom his ticks scroll what room there is: the room
          // at this start (the photo held back, which the ticks alone did not
          // hold), and the photo's height once it loaded below before his
          // last tick. At the bottom after his last tick, the stream at its
          // newest keeps the photo's height too.
          if (dir === 'down to the bottom') {
            r.newestThen = k === TICKS && r.room0 <= TICKS * 60 + 1;
            r.want = r1(-Math.min(TICKS * 60, r.room0 + (k < TICKS ? r.growth : 0)) - (r.newestThen ? r.growth : 0));
          }
          if (Math.abs(r.moved - r.want) >= 1) badWheel.push([r]);
        });
      }
    }
  }
}

// His keys across a photo loading. j and k move the selection and scroll
// it into view (select.js): four presses, a photo above loading after the
// first; the selected message ends where the keys alone put it. The
// browser's scroll keys (PageUp, PageDown, Space, End) scroll the stream
// after his click on a message (the cursor on the body): six presses from
// the stream's bottom and from its middle, the photo in its last message
// loading before the first, after one and after four, each three times
// (when a press and the growth fall in one frame moves from run to run).
// The keys alone (the photo never loading) give each press's step; the
// run with the photo must end where those steps put him, the photo's
// height added at its moment, and kept at the bottom only when the stream
// was at its bottom as it came: his scroll is never undone.
const badKeys = [];
const SCROLL_KEYS = { PageUp: 'PageUp', PageDown: 'PageDown', Space: ' ', End: 'End' };
for (const cw of COLS) {
  if (!PARTS.includes('his keys')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  for (const key of ['j', 'k']) {
    const run = async (withPhoto) => {
      const n = ++N;
      const a = await ready(col, w, { n, e: 'plain' }, withPhoto ? ['pa'] : []);
      const t0 = await textTop(a);
      for (let i = 0; i < 4; i++) {
        await page.key(key);
        if (i === 0 && withPhoto) {
          release(`pa-${col}-${n}`);
          await until(() => loaded(col, 'pa', n), 3000);
        }
        await sleep(120);
      }
      await settle();
      const now = await js(`document.querySelector(${JSON.stringify(STREAM[col])} + ' article.msg.sel')?.id || ''`);
      const at = await js(`[...document.querySelectorAll(${JSON.stringify(STREAM[col])} + ' article.msg')].findIndex((m) => m.classList.contains('sel'))`);
      return { selected: now, at, selTop: now ? r1(await textTop(now)) : null, moved: r1((await textTop(a)) - t0) };
    };
    await cell({ part: 'his keys', col, w, what: `${key} four times, a photo above loading after the first` }, async (r) => {
      r.alone = await run(false);
      r.withPhoto = await run(true);
      if (r.alone.at !== r.withPhoto.at) badKeys.push([r, 'another message selected']);
      else if (r.alone.selTop != null && Math.abs(r.alone.selTop - r.withPhoto.selTop) >= 1) badKeys.push([r, 'the selected message ends elsewhere']);
    });
  }
  for (const [name, key] of Object.entries(SCROLL_KEYS)) {
    for (const from of ['the bottom', 'the middle']) {
      // His click on the anchor (the cursor on the body), the stream at
      // its bottom or with the anchor in the middle, then six presses.
      const start = async (n, holdBack) => {
        const a = await ready(col, w, { n, e: 'plain' }, holdBack);
        const xy = await js(`(() => { const t = document.getElementById(${JSON.stringify(a)}).querySelector('.body > p').getBoundingClientRect(); return [Math.round(t.left + 20), Math.round(t.top + 6)]; })()`);
        await click(xy);
        await settle();
        if (await js("document.activeElement && document.activeElement !== document.body")) throw new Error(`his click left the cursor on ${await js('document.activeElement.tagName')}`);
        if (from === 'the bottom') {
          await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); s.scrollTop = s.scrollHeight; return 0; })()`);
          await settle();
        }
        return a;
      };
      const atBottom = () => js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return s.scrollTop + s.clientHeight >= s.scrollHeight - 4; })()`);
      for (let rep = 1; rep <= 3; rep++) {
        let alone = null;
        await cell({ part: 'his keys', col, w, what: `${name} six times from ${from} | the keys alone | rep ${rep}` }, async (r) => {
          const a = await start(++N, ['pb']);
          const t0 = await textTop(a);
          r.max = await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return s.scrollHeight - s.clientHeight; })()`);
          r.st = [await stTop(col)];
          for (let i = 0; i < 6; i++) {
            await page.key(key);
            await sleep(120);
            r.st.push(await stTop(col));
          }
          await settle();
          r.bottomAfter = r.st.map((x) => x >= r.max - 4);
          r.step = Math.max(...r.st.slice(1).map((x, i) => Math.abs(x - r.st[i])));
          r.moved = r1((await textTop(a)) - t0);
          if (['PageUp', 'PageDown', 'Space'].includes(name) && !r.bottomAfter[0] && Math.abs(r.moved) < 1) throw new Error(`${name} scrolled nothing after his click`);
          alone = r;
        });
        for (const k of [0, 1, 4]) {
          await cell({ part: 'his keys', col, w, what: `${name} six times from ${from} | the photo after ${k} | rep ${rep}` }, async (r) => {
            if (!alone) throw new Error('the keys alone did not run');
            const n = ++N;
            const a = await start(n, ['pb']);
            if (!held.has(`pb-${col}-${n}`)) throw new Error('the photo came at once');
            const h0 = await js(`document.querySelector(${JSON.stringify(STREAM[col])}).firstElementChild.getBoundingClientRect().height`);
            const t0 = await textTop(a);
            const load = async () => {
              release(`pb-${col}-${n}`);
              await until(() => loaded(col, 'pb', n), 3000);
            };
            if (k === 0) { await load(); await settle(); }
            for (let i = 0; i < 6; i++) {
              await page.key(key);
              if (i + 1 === k) await load();
              await sleep(120);
            }
            await settle();
            r.growth = r1((await js(`document.querySelector(${JSON.stringify(STREAM[col])}).firstElementChild.getBoundingClientRect().height`)) - h0);
            if (r.growth < 100) throw new Error(`the photo grew the content ${r.growth} px`);
            r.end = r1(await stTop(col));
            // His steps from the start, the photo's height put in below
            // after k of them: kept at the bottom only if he was there.
            let at = alone.st[0];
            let max = alone.max;
            for (let i = 0; i <= 6; i++) {
              if (i === k) {
                if (at >= max - 4) at += r.growth;
                max += r.growth;
              }
              if (i === 6) break;
              at = name === 'End' ? max : name === 'PageUp' ? Math.max(0, at - alone.step) : Math.min(max, at + alone.step);
            }
            r.want = r1(at);
            if (Math.abs(r.end - r.want) >= 1) badKeys.push([r, `the stream ends at ${r.end}, his steps put it at ${r.want}`]);
          });
        }
      }
    }
  }
}

// Older history (the channel's walk up its history): his wheel takes the
// stream near its top, the page asks slk for older messages (channel.js,
// older), and slk puts them in at the top. The swap keeps the place
// (keepPlace from swap) and the content observer runs on the same change
// (keepPlace again): the two must not add. The anchor is the first
// message fully in view (the selected one is out of view). The channel's
// messages above the cell's are dropped for it, so the older ones come in
// above everything shown.
const badOlder = [];
for (const cw of COLS) {
  if (!PARTS.includes('older history')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  if (col !== 'channel') continue;
  await cell({ part: 'older history', col, w }, async (r) => {
    let fixed = [];
    try {
      const n = ++N;
      await ready(col, w, { n, e: 'plain' });
      fixed = await js(`(() => { const ids = []; for (const m of document.querySelectorAll(${JSON.stringify(STREAM[col])} + ' article.msg')) { if (m.id === ${JSON.stringify(ids(col, n).e)}) break; ids.push(m.id); } return ids; })()`);
      for (const id of fixed) state.drop.add(id);
      await redraw({});
      await settle();
      r.dropped = fixed.length;
      const asked = () => s.posts.filter((p) => p.type === 'older').length;
      const a0 = asked();
      await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); s.scrollTop = 420; return 0; })()`);
      await settle();
      for (let i = 0; i < 8 && asked() === a0; i++) {
        await wheelOver(col, -120);
        await sleep(120);
      }
      await settle();
      r.asked = asked() - a0;
      if (!r.asked) throw new Error('his wheel near the top asked slk for no older messages: scrollTop ' + (await stTop(col)));
      const first = await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); const b = s.getBoundingClientRect(); return [...s.querySelectorAll('article.msg')].find((m) => { const q = m.getBoundingClientRect(); return q.top >= b.top && q.bottom <= b.bottom; })?.id || ''; })()`);
      if (!first) throw new Error('no message fully in view');
      r.anchor = first;
      const y = () => js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return document.getElementById(${JSON.stringify(first)}).getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop; })()`);
      const base = await watch(col, first);
      const t0 = base.t0.top;
      const y0 = await y();
      await redraw({ older: true });
      await frames(3);
      await sleep(200);
      const out = await unwatch();
      r.grewAbove = r1((await y()) - y0);
      const frs = painted(out.samples);
      r.moves = frs.filter(([, v]) => v.top != null && Math.abs(v.top - t0) >= 1).map(([f, v]) => [f, r1(v.top - t0)]).slice(0, 6);
      const mine = out.sets.filter((e) => e[1] === STREAM[col].slice(1) && e[2] !== e[4]);
      r.sets = mine.map((e) => [r1(e[2] - e[4]), String(e[5]).slice(0, 160)]);
      r.wrote = r1(mine.reduce((t, e) => t + (e[2] - e[4]), 0));
      await settle();
      r.askedAfter = asked() - a0;
      if (r.grewAbove < 1 || r.moves.length || Math.abs(r.wrote - r.grewAbove) >= 1 || mine.length !== 1 || r.askedAfter !== r.asked) badOlder.push([r]);
    } finally {
      for (const id of fixed) state.drop.delete(id);
    }
  });
}

// A swap whose new image takes its size before the next frame: slk
// redraws the photo above with a new image, which the swap measures at no
// height, and the image's size comes before the browser draws (a page
// observer in the swap's own task stands in for the load), so the content
// is back at the size the content observer last saw and no observer runs.
// What he reads stays where it was drawn.
const badSettled = [];
for (const cw of COLS) {
  if (!PARTS.includes('settled before a frame')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  await cell({ part: 'settled before a frame', col, w }, async (r) => {
    const n = ++N;
    const a = await ready(col, w, { n, e: 'plain' });
    const pa = ids(col, n).pa;
    r.photo = r1(await js(`document.getElementById(${JSON.stringify(pa)}).querySelector('figure').getBoundingClientRect().height`));
    // The stand-in sets the new figure's height so that the content is
    // exactly the height it was, as an image of the old one's size would.
    await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); const inner = s.firstElementChild; const h0 = inner.getBoundingClientRect().height; window.__settled = false; const mo = new MutationObserver(() => { const f = document.querySelector('img[src*="late-pa2-${col}-${n}"]')?.closest('figure'); if (!f) return; mo.disconnect(); for (let i = 0; i < 3; i++) { const d = h0 - inner.getBoundingClientRect().height; if (Math.abs(d) < 0.01) break; f.style.paddingBottom = (parseFloat(f.style.paddingBottom || '0') + d) + 'px'; } window.__settled = Math.abs(inner.getBoundingClientRect().height - h0) < 0.01; }); mo.observe(s, { childList: true, subtree: true }); return 0; })()`);
    const base = await watch(col, a);
    await redraw({ pa2: true });
    await frames(3);
    await sleep(200);
    const out = await unwatch();
    r.settled = await js('window.__settled');
    r.observed = out.samples.filter((x) => x[0] === 'ro').length;
    const frs = painted(out.samples);
    r.moves = frs.filter(([, v]) => v.top != null && Math.abs(v.top - base.t0.top) >= 1).map(([f, v]) => [f, r1(v.top - base.t0.top)]).slice(0, 6);
    r.sets = out.sets.filter((e) => e[1] === STREAM[col].slice(1) && e[2] !== e[4]).map((e) => [r1(e[2] - e[4]), String(e[5]).slice(0, 120)]);
    if (!r.settled || r.photo < 100 || r.moves.length) badSettled.push([r]);
  });
}

// His D on a message above the one he reads: the question's message is
// the anchor while the question is open, so it stays where it is (the one
// he read may move down by the question's height).
const badAbove = [];
for (const cw of COLS) {
  if (!PARTS.includes('his D above')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  await cell({ part: 'his D above', col, w }, async (r) => {
    const n = ++N;
    const read = await ready(col, w, { n, e: 'plain' });
    const above = ids(col, n).mine(K - 2);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3 && (await js('slk.holding()')); j++) await page.endHold();
      await sel(above);
      if (await until(() => js(`!!document.getElementById(${JSON.stringify(above)})?.classList.contains('sel')`), 1000)) break;
    }
    await settle();
    const r0 = await textTop(read);
    const hOf = () => js(`document.getElementById(${JSON.stringify(above)}).getBoundingClientRect().height`);
    const h0 = await hOf();
    const base = await watch(col, above);
    await opens.delete(col, above);
    await settle();
    const out = await unwatch();
    const frs = painted(out.samples);
    const mine = out.sets.filter((e) => e[1] === STREAM[col].slice(1) && e[2] !== e[4]);
    r.sets = mine.map((e) => [r1(e[2] - e[4]), String(e[5]).slice(0, 120)]);
    const shownBy = mine.filter((e) => /placeLayer|scrollIntoView/.test(e[5])).reduce((t, e) => t + (e[2] - e[4]), 0);
    r.showScroll = r1(shownBy);
    r.moves = frs.filter(([, v]) => v.top != null && Math.abs(v.top - base.t0.top + shownBy) >= 1).map(([f, v]) => [f, r1(v.top - base.t0.top)]).slice(0, 6);
    r.readMoved = r1((await textTop(read)) - r0);
    // The question's height: what its message grew by.
    r.question = r1((await hOf()) - h0);
    if (r.moves.length || Math.abs(r.readMoved + shownBy) > r.question + 1) badAbove.push([r]);
  });
}
// The window's width changed, a photo in the stream: the top of the
// message he reads keeps its place on screen after the lines wrap again;
// a stream at its newest message stays there.
const badWidth = [];
for (const cw of COLS) {
  if (!PARTS.includes('width change')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  const w2 = w === 760 ? 860 : 1320;
  for (const where of ['middle', 'newest message']) {
    await cell({ part: 'width change', col, w, what: `${w} to ${w2}, ${where}` }, async (r) => {
      const n = ++N;
      const a = await ready(col, w, { n, e: 'plain' });
      if (where === 'newest message') await js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); s.scrollTop = s.scrollHeight; return 0; })()`);
      await settle();
      const gap = () => js(`(() => { const s = document.querySelector(${JSON.stringify(STREAM[col])}); return s.scrollHeight - s.clientHeight - s.scrollTop; })()`);
      const base = await watch(col, a);
      await page.size(w2, 900);
      await settle();
      const out = await unwatch();
      r.gap = r1(await gap());
      const frs = painted(out.samples);
      r.sets = out.sets.filter((e) => e[1] === STREAM[col].slice(1) && e[2] !== e[4]).map((e) => [r1(e[2] - e[4]), String(e[5]).slice(0, 120)]);
      if (where === 'middle') {
        r.moves = frs.filter(([, v]) => v.top != null && Math.abs(v.top - base.t0.top) >= 1).map(([f, v]) => [f, r1(v.top - base.t0.top)]).slice(0, 6);
        if (r.moves.length) badWidth.push([r]);
      } else if (r.gap > 1) badWidth.push([r]);
      await page.size(w, 900);
    });
  }
}

// The anchor message itself deleted by slk: the message above it keeps
// its place, and the gap closes from below.
const badGone = [];
for (const cw of COLS) {
  if (!PARTS.includes('anchor deleted')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  await cell({ part: 'anchor deleted', col, w }, async (r) => {
    const n = ++N;
    const a = await ready(col, w, { n, e: 'plain' });
    const above = ids(col, n).mine(K - 1);
    const next = ids(col, n).mine(K + 1);
    // What the gap is: from the deleted message's top to the next one's,
    // its margins included.
    const h = await js(`document.getElementById(${JSON.stringify(next)}).getBoundingClientRect().top - document.getElementById(${JSON.stringify(a)}).getBoundingClientRect().top`);
    const t0 = await textTop(above);
    const u0 = await textTop(next);
    await redraw({ gone: new Set([a]) });
    await settle();
    r.deletedHeight = r1(h);
    r.aboveMoved = r1((await textTop(above)) - t0);
    r.nextMoved = r1((await textTop(next)) - u0);
    if (Math.abs(r.aboveMoved) >= 1 || Math.abs(r.nextMoved + h) >= 2) badGone.push([r]);
  });
}
// A stream at its newest message stays there as a photo loads, in its
// last message or above: with nothing open, and with each layer that
// hangs in the stream below its message (More's menu, the reactions
// picker) open on the newest message. "At the newest" is the bottom of
// everything the stream shows, the layer included: after the change the
// stream is at its bottom and the whole layer is in view.
const badNewest = [];
const HANGS = {
  nothing: null,
  more: { key: 'M', el: "document.getElementById('more-menu')" },
  react: { key: 'r', el: "slk.layers.find((l) => l.name === 'react')?.el?.()" },
};
for (const cw of COLS) {
  if (!PARTS.includes('newest')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  for (const [open, hang] of Object.entries(HANGS)) {
    for (const [change, photo] of [['a photo loading in the newest message', 'pb'], ['a photo loading above', 'pa']]) {
      await cell({ part: 'newest', col, w, what: `${open} | ${change}` }, async (r) => {
        const n = ++N;
        await ready(col, w, { n, e: 'plain' }, [photo]);
        const S = JSON.stringify(STREAM[col]);
        if (hang) {
          const last = await js(`[...document.querySelectorAll(${S} + ' article.msg')].pop().id`);
          await sel(last);
          await js(`(() => { const s = document.querySelector(${S}); s.scrollTop = s.scrollHeight; return 0; })()`);
          await settle();
          await press(hang.key);
          if (!(await until(() => js(`(() => { const e = ${hang.el}; return !!e && !e.hidden && e.getClientRects().length > 0; })()`), 2000))) throw new Error(`${open} did not open`);
        }
        await js(`(() => { const s = document.querySelector(${S}); s.scrollTop = s.scrollHeight; return 0; })()`);
        await settle();
        const state = () => js(`(() => { const s = document.querySelector(${S}); const v = s.getBoundingClientRect(); const e = ${hang ? hang.el : 'null'}; const l = e && !e.hidden ? e.getBoundingClientRect() : null; return { gap: s.scrollHeight - s.clientHeight - s.scrollTop, cut: l ? Math.max(0, l.bottom - v.bottom, v.top - l.top) : null }; })()`);
        r.before = await state();
        release(`${photo}-${col}-${n}`);
        await until(() => loaded(col, photo, n), 3000);
        await settle();
        r.after = await state();
        r.gap0 = r1(r.before.gap);
        r.gap1 = r1(r.after.gap);
        r.cut = r.after.cut == null ? null : r1(r.after.cut);
        if (r.gap0 > 1 || r.gap1 > 1 || (hang && (r.cut == null || r.cut > 1))) badNewest.push([r]);
      });
    }
  }
}
// More open, a photo above loads: the menu stays beside its message and
// a press on its row acts.
const badRow = [];
for (const cw of COLS) {
  if (!PARTS.includes('more')) break;
  const [col, w] = [cw.split('@')[0], +cw.split('@')[1]];
  await cell({ part: 'more', col, w }, async (r) => {
    const n = ++N;
    const a = await ready(col, w, { n, e: 'plain' }, ['pa']);
    await opens.more(col, a);
    await settle();
    const rel = () => js(`(() => { const m = document.getElementById('more-menu'); const g = document.getElementById(${JSON.stringify(a)}); return m && !m.hidden ? m.getBoundingClientRect().top - g.getBoundingClientRect().top : null; })()`);
    const m0 = await rel();
    release(`pa-${col}-${n}`);
    await until(() => loaded(col, 'pa', n), 3000);
    await settle();
    const m1 = await rel();
    r.menuShift = m0 == null || m1 == null ? null : r1(m1 - m0);
    const row = await js(`(() => { const b = [...document.querySelectorAll('#more-menu .more-row')].find((x) => /Copy link/.test(x.textContent)) || document.querySelector('#more-menu .more-row'); const q = b?.getBoundingClientRect(); return b ? { what: b.textContent.trim().slice(0, 30), at: [Math.round(q.left + 12), Math.round(q.top + q.height / 2)] } : null; })()`);
    if (!row) throw new Error('no row in the More menu');
    r.row = row.what;
    const n0 = s.posts.length;
    // Only what this press says counts: the toast keeps the words of an
    // earlier one when it hides.
    const t = await toastMark();
    await click(row.at);
    await settle();
    r.closed = !(await isOpen('more'));
    r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !['seen', 'typing', 'read', 'look', 'draft'].includes(t));
    r.toast = (await toastsSince(t)).join(' | ');
    if (r.menuShift == null || Math.abs(r.menuShift) >= 1 || !r.closed || (!r.sent.length && !r.toast)) badRow.push([r]);
  });
}

const ran = rows.filter((r) => !r.part && !r.na && !r.error);
const said = (r) => `${r.st} | ${r.col} ${r.w} | ${r.open} | ${r.growth} | ${r.where} | ${r.how} | rep ${r.rep}`;
check(`the anchor's text moves under 1 px in every painted frame (${ran.length} cells)`, !bad.moved.length, bad.moved.slice(0, 12).map(([r, why]) => [said(r), why || '', r.moves, r.sets]));
check('what is under his resting pointer is the same element after the change', !bad.under.length, bad.under.slice(0, 12).map(([r]) => [said(r), r.t0.under, r.underAfter]));
check('the page scrolls by exactly what grew above the anchor, in one write, and not at all for a change below it', !bad.writes.length, bad.writes.slice(0, 12).map(([r, why]) => [said(r), why, r.sets]));
check('a layer open on his message stays open through every change but the question put in', !bad.closed.length, bad.closed.slice(0, 12).map(([r]) => [said(r), r.open0, r.open1]));
check('with More open, the menu keeps its place beside its message (under 1 px)', !bad.menu.length, bad.menu.slice(0, 12).map(([r]) => [said(r), r.t0.menu, r.menuShift]));
// A generated check never skips in silence: each cell meant ran, or is on
// this list with its reason.
const mayNotRun = [
  { why: "the delete question closes as its message leaves the screen at the stream's top or bottom (target.js), with every cell after it", is: (r) => r.part === 'wheel and photo' && /closes as its message leaves the screen|the ticks alone did not run/.test(r.na) && /^delete \| (down from the top|up from the bottom)/.test(r.what) },
  { why: 'the stream draws no scroll bar to drag (headless Chrome draws overlay scroll bars)', is: (r) => r.part === 'his scrolls' && /no scroll bar to drag|scrolls nothing here/.test(r.na) },
];
const notRun = rows.filter((r) => r.na || r.error);
const meantAll = meant.length + rows.filter((r) => r.part).length;
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r)));
const said2 = (r) => (r.part ? `${r.part} | ${r.col} ${r.w} | ${r.what || ''}` : said(r));
check(`every cell ran or is on the list of cells that may not run (${meantAll} meant, ${rows.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r)).length} as ${x.why}`).join('; ')})`, !unlisted.length && rows.length === meantAll, unlisted.map((r) => [said2(r), r.na || r.error]));
check(`his wheel run, a tick with a growth in its frame and a drag of the scroll bar end where his scroll put the text, a photo above loading or not (within 1 px; ${his.filter((r) => !r.na && !r.error).length} cells)`, !badHis.length, badHis.map(([r]) => r));
check('older history put in at the top after his wheel asked for it: the first message in view moves under 1 px, the page writes what came in above in one write (the swap and the observer do not add), and keeping the place asks for nothing more', !badOlder.length && (!PARTS.includes('older history') || !COLS.some((c) => c.startsWith('channel')) || rows.some((r) => r.part === 'older history' && !r.na && !r.error)), badOlder.map(([r]) => r));
check('a swap whose new image takes its size before the next frame (no content observer runs): what he reads stays where it was drawn', !badSettled.length && (!PARTS.includes('settled before a frame') || rows.some((r) => r.part === 'settled before a frame' && !r.na && !r.error)), badSettled.map(([r]) => r));
check('his D on a message above the one he reads: the question\'s message stays where it is (beyond any scroll that shows the question), and the one he read moves by no more than the question\'s height', !badAbove.length && (!PARTS.includes('his D above') || rows.some((r) => r.part === 'his D above' && !r.na && !r.error)), badAbove.map(([r]) => r));
check('a width change with a photo in the stream: the top of the message he reads keeps its place, and a stream at its newest message stays there', !badWidth.length && (!PARTS.includes('width change') || rows.some((r) => r.part === 'width change' && !r.na && !r.error)), badWidth.map(([r]) => r));
check('the anchor message deleted by slk: the message above it moves under 1 px, and the one below comes up by the gap it left (from its top to the next one\'s)', !badGone.length && (!PARTS.includes('anchor deleted') || rows.some((r) => r.part === 'anchor deleted' && !r.na && !r.error)), badGone.map(([r]) => r));
check(`his eight wheel ticks up from the bottom, down to it and down from the top, a photo loading after 0 to 8 of them, with nothing open and with the delete question: each ends within 1 px of the ticks alone, plus the photo's height when the stream was at its newest as it came (${rows.filter((r) => r.part === 'wheel and photo' && !r.na && !r.error).length} cells)`, !badWheel.length && (!PARTS.includes('wheel and photo') || rows.some((r) => r.part === 'wheel and photo' && !r.na && !r.error)), badWheel.map(([r]) => r));
check(`his keys across a photo loading: j and k end on the same message at the same place as with no photo; PageUp, PageDown, Space and End after his click, six times from the bottom and from the middle, the photo in the last message after 0, 1 or 4 of them, end within 1 px of where his steps put the stream, the photo's height kept at the bottom only when he was there as it came (${rows.filter((r) => r.part === 'his keys' && !r.na && !r.error).length} cells)`, !badKeys.length && (!PARTS.includes('his keys') || rows.some((r) => r.part === 'his keys' && !r.na && !r.error)), badKeys.map(([r, why]) => [why, r]));
check('a stream at its newest message stays at its bottom as a photo loads in its last message or above, with nothing open and with More or the reactions picker open on the newest message, whose whole layer is in view after it (within 1 px)', !badNewest.length && (!PARTS.includes('newest') || rows.some((r) => r.part === 'newest' && !r.na && !r.error)), badNewest.map(([r]) => r));
check('More open as a photo above loads: the menu stays beside its message, and a press on its row acts', !badRow.length && (!PARTS.includes('more') || rows.some((r) => r.part === 'more' && !r.na && !r.error)), badRow.map(([r]) => r));
check('(listed for reading) his scrolls', true, his);
check('no cell errors', !bad.errors.length, bad.errors.slice(0, 10));
check('(listed for reading) the writes of the first cells', true, ran.slice(0, 6).map((r) => [said(r), r.grewAbove, r.sets]));
}

// ---------- Placing ----------
if (process.env.SS_PLACING === '1') {
  // The stub's own conversation and thread, whatever the parts before
  // left in them.
  state.extra = {};
  s.push('channel', 'thread');
  await caughtUp();
  await js(monitor);
const names = ['delete', 'load-images', 'remove-preview', 'hide', 'more', 'react', 'join', 'confirm', 'view-question'].filter((n) => !process.env.LAYERS || process.env.LAYERS.split(',').includes(n));
// A link or a reaction of the messages, on screen.
const restPoint = () => js(`(() => { for (const e of document.querySelectorAll('.stream-in a[href], .stream-in .reacts button, .stream-in .react')) { const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4) continue; const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); if (e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`);
const under = (p) => js(`(() => { const e = document.elementFromPoint(${p[0]}, ${p[1]}); const c = e?.closest('a[href], button') || e; const r = c?.getBoundingClientRect(); return c ? { what: c.tagName + '.' + (c.className || '') + ':' + (c.textContent || '').trim().slice(0, 24), at: [Math.round(r.left), Math.round(r.top)] } : null; })()`);
const rows = [];
const bad = { own: [], moved: [], anchor: [], errors: [] };
// Scroll events after the last top the page set on that stream, at another top.
const browsers = (log) => {
  const last = {};
  const own = [];
  for (const [kind, id, top, t, was] of log) {
    if (kind === 'set') last[id] = top;
    else if (kind === 'moved') own.push([id, top, t, was]);
    else if (kind === 'scroll' && last[id] !== undefined && last[id] !== top) own.push([id, top, t, last[id]]);
    if (kind !== 'scroll') last[id] = top;
  }
  return own;
};
// One cell: his pointer rests at p, the layer opens, is painted, and his
// Esc closes it.
async function cell(r, l, p) {
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0] - 1, y: p[1] });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] });
  await sleep(200);
  await js('window.__scStart()');
  const t = await toastMark();
  await l.open();
  await caughtUp();
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  const no = refusal(await toastsSince(t));
  if (no.length) throw new Error(`press refused: ${no.join(' | ')}`);
  if (!(await isOpen(l.name))) {
    r.na = 'did not open';
    return;
  }
  await js('slk.seenPaint() || 0');
  await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
  const u0 = await under(p);
  await sleep(600);
  const u1 = await under(p);
  const log = await js('window.__sc.slice()');
  const own = browsers(log);
  Object.assign(r, { scrolls: log.filter((x) => x[0] === 'scroll').length, sets: log.filter((x) => x[0] === 'set').length, clamps: log.filter((x) => x[0] === 'clamp').length, own, u0, u1 });
  if (own.length) bad.own.push([r.w, r.name, r.at || '', own, log, await js(`window.__mut.filter((x) => x[0] >= ${own[0][2]} - 200 && x[0] <= ${own[0][2]} + 5)`)]);
  if (JSON.stringify(u0) !== JSON.stringify(u1)) bad.moved.push([r.w, r.name, r.at || '', u0, u1]);
  // His Esc closes it: after that paint, nothing under the pointer
  // moves, and no scroll is the browser's.
  await js('window.__scStart()');
  await page.key('Escape');
  await caughtUp();
  await js('slk.seenPaint() || 0');
  await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
  const u2 = await under(p);
  await sleep(600);
  const u3 = await under(p);
  const log2 = await js('window.__sc.slice()');
  const own2 = browsers(log2);
  r.anchors = await js("[...document.querySelectorAll('.stream')].map((x) => getComputedStyle(x).overflowAnchor)");
  if (own2.length) bad.own.push([r.w, r.name, (r.at || '') + ' after its close', own2, log2]);
  if (JSON.stringify(u2) !== JSON.stringify(u3)) bad.moved.push([r.w, r.name, (r.at || '') + ' after its close', u2, u3]);
  if (r.anchors.some((a) => a !== 'none')) bad.anchor.push([r.w, r.name, r.at || '', r.anchors]);
}
for (const w of [1440]) {
  for (const name of names) {
    const l = layers.find((x) => x.name === name);
    if (!l) continue;
    const r = { w, name };
    try {
      await page.size(w, 900);
      await reset({ thread: true, w });
      await page.endHold();
      const p = await restPoint();
      if (!p) throw new Error('no link or reaction on screen');
      await cell(r, l, p);
    } catch (e) {
      bad.errors.push([w, name, String(e.message || e).slice(0, 160)]);
    }
    rows.push(r);
    console.log('INFO', JSON.stringify(r));
  }
}
// Each layer opens on the message the walks use, the layers in the
// channel in it and the others in the thread, his pointer resting on a
// link or a reaction above that message in that stream: with every
// message after it dropped, so it is the newest and sits near the bottom
// with the stream scrolled to its end, as the page loads and after his
// column's box had his cursor and his Esc gave it back; and where the
// walks have it, after his box. The box takes 39 px of the stream and
// gives them back, and Chrome kept a node it chose then, under where
// the question goes, as its anchor: the remove-preview question in
// c-6.0 scrolled the channel by 39 px as it went in, and what was under
// his pointer moved.
const streamOf = { 'remove-preview': 'chan-stream', join: 'chan-stream', confirm: 'chan-stream', delete: 'stream', 'load-images': 'stream', hide: 'stream', more: 'stream', react: 'stream' };
const targetOf = { 'remove-preview': 'c-6.0', join: 'c-5.0', confirm: 'c-7.0', delete: `m-${M}`, 'load-images': `m-${T}`, hide: `m-${R}`, more: `m-${P}`, react: `m-${P}` };
const boxOf = { 'chan-stream': '#col-chan textarea', stream: '#box' };
// A link or a reaction on screen in that stream, above the layer's
// message if there is one there, else in it; the page may still be
// drawing, so it is looked for until one is under the point.
const restIn = async (stream, msg) => {
  for (let i = 0; i < 20; i++) {
    const p = await js(`(() => { const s = document.getElementById(${JSON.stringify(stream)}); const t = document.getElementById(${JSON.stringify(msg)}); const sr = s.getBoundingClientRect(); let above = null, inIt = null; for (const e of s.querySelectorAll('.stream-in a[href], .stream-in .reacts button, .stream-in .react')) { const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.top < sr.top || r.bottom > sr.bottom) continue; const x = Math.round(r.left + Math.min(r.width / 2, 30)), y = Math.round(r.top + r.height / 2); if (!e.contains(document.elementFromPoint(x, y))) continue; if (t && t.contains(e)) inIt = inIt || [x, y]; else above = [x, y]; } return above || inIt; })()`);
    if (p) return p;
    await sleep(100);
  }
  return null;
};
const newest = [];
for (const w of [1440]) {
  for (const name of names) {
    const l = layers.find((x) => x.name === name);
    if (!l || !streamOf[name]) continue;
    for (const [last, box] of [[true, false], [true, true], [false, true]]) {
      const r = { w, name, at: `${last ? 'newest message' : "the walks' message"}${box ? ', after his box had the cursor' : ''}` };
      // At 760 the page shows one column, the thread's.
      if (w === 760 && streamOf[name] === 'chan-stream') {
        r.na = 'its message is in the channel, which the page shows beside the thread only when wider';
        rows.push(r);
        continue;
      }
      try {
        await page.size(w, 900);
        await reset({ thread: true, w });
        await page.endHold();
        const ids = await js(`[...document.getElementById(${JSON.stringify(streamOf[name])}).querySelectorAll('article.msg')].map((m) => m.id)`);
        const i = ids.indexOf(targetOf[name]);
        if (i < 0) throw new Error(`no ${targetOf[name]} in ${streamOf[name]}`);
        if (last) {
          for (const id of ids.slice(i + 1)) state.drop.add(id);
          s.push('channel', 'thread');
          await caughtUp();
          for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
          await js(`(() => { const s = document.getElementById(${JSON.stringify(streamOf[name])}); s.scrollTop = s.scrollHeight; return 0; })()`);
        }
        r.newest = await js(`[...document.getElementById(${JSON.stringify(streamOf[name])}).querySelectorAll('article.msg')].at(-1)?.id`);
        await js('slk.seenPaint() || 0');
        await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
        await sleep(300);
        if (box) {
          const b = await js(`(() => { const e = document.querySelector(${JSON.stringify(boxOf[streamOf[name]])}); const r = e?.getBoundingClientRect(); return r && r.width ? [Math.round(r.left + 20), Math.round(r.top + r.height / 2)] : null; })()`);
          if (!b) throw new Error('no box shown');
          waits = [];
          await click(b);
          r.boxWaited = waits[0];
          await caughtUp();
          await sleep(300);
          r.box = await js("document.activeElement?.tagName === 'TEXTAREA'");
          if (!r.box) throw new Error('wrong start: his click did not put the cursor in the box');
          // His Esc gives the cursor back: the box takes its 39 px back
          // from the stream there, before the layer opens.
          await page.key('Escape');
          await caughtUp();
          await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
          await sleep(300);
          r.left = await js("document.activeElement?.tagName !== 'TEXTAREA'");
        }
        const p = await restIn(streamOf[name], targetOf[name]);
        if (!p) throw new Error(`no link or reaction above ${targetOf[name]} on screen ` + JSON.stringify(await js(`(() => { const s = document.getElementById(${JSON.stringify(streamOf[name])}); const sr = s.getBoundingClientRect(); return [Math.round(sr.top), Math.round(sr.bottom), s.scrollTop, ...[...s.querySelectorAll('.stream-in a[href], .stream-in .reacts button, .stream-in .react')].map((e) => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(Math.round(r.left + Math.min(r.width / 2, 30)), Math.round(r.top + r.height / 2)); return [e.closest('article')?.id.slice(0, 8), Math.round(r.top), Math.round(r.bottom), h ? (h.id || h.tagName) + '.' + String(h.className).slice(0, 20) : null]; })]; })()`)));
        r.stream = streamOf[name];
        await cell(r, l, p);
      } catch (e) {
        bad.errors.push([w, name, r.at, String(e.message || e).slice(0, 900)]);
      }
      rows.push(r);
      newest.push(r);
      console.log('INFO', JSON.stringify(r));
    }
  }
}
const ran = rows.filter((r) => !r.na && r.u0);
check(`every scroll of a stream while a question or menu opens is one the page made (${ran.length} cells, ${ran.reduce((n, r) => n + r.scrolls, 0)} scroll events, ${ran.reduce((n, r) => n + r.sets, 0)} the page's)`, ran.length >= 10 && !bad.own.length, bad.own);
check('once it is open and painted, and once his Esc closed it, nothing under his resting pointer moves', !bad.moved.length, bad.moved);
check("each stream's scroll anchoring stays off (page.css): the page's keep is its only keeper", !bad.anchor.length, bad.anchor);

// Reading: the shown stream scrolled up, something above his view grows
// 200 px (an image loading as he reads up): what he reads stays still,
// with no layer open and with the delete question placed in that stream.
const grow = () => js(`(async () => {
  const frames = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const top0 = slk.top()?.el?.();
  const s = (top0 && top0.closest('.stream')) || [...document.querySelectorAll('.stream')].find((x) => x.clientHeight > 0 && x.clientWidth > 0 && x.checkVisibility());
  if (!s) return { na: 'no stream shown' };
  const msgs = [...s.querySelectorAll('article.msg')];
  const st = s.getBoundingClientRect().top;
  const first = msgs.find((m) => m.getBoundingClientRect().top >= st);
  const above = msgs.filter((m) => m.getBoundingClientRect().bottom < st).at(-1);
  if (!first || !above) return { na: 'no message above the view', stream: s.id, top: s.scrollTop, h: s.scrollHeight, c: s.clientHeight, n: msgs.length };
  const was = first.getBoundingClientRect().top;
  const d = document.createElement('div');
  d.style.height = '200px';
  above.querySelector('.body').append(d);
  await frames();
  const by = Math.round(first.getBoundingClientRect().top - was);
  d.remove();
  await frames();
  return { stream: s.id, anchor: getComputedStyle(s).overflowAnchor, by };
})()`);
const roomAbove = () => js(`(async () => {
  for (const s of document.querySelectorAll('.stream')) {
    const ms = s.querySelectorAll('article.msg');
    for (const m of [...ms].slice(0, 2)) { const sp = document.createElement('div'); sp.style.height = '1200px'; m.querySelector('.body')?.append(sp); }
  }
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  // The second message's bottom 20 px above the top of the view.
  for (const s of document.querySelectorAll('.stream')) {
    const m = s.querySelectorAll('article.msg')[1];
    if (m) s.scrollTop += m.getBoundingClientRect().bottom - s.getBoundingClientRect().top + 20;
  }
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  return 0;
})()`);
const reading = [];
for (const w of [1440]) {
  await page.size(w, 900);
  await reset({ thread: true, w });
  await page.endHold();
  await roomAbove();
  reading.push({ w, layer: '', ...(await grow()) });
  const l = layers.find((x) => x.name === 'delete');
  await l.open();
  await caughtUp();
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  if (await isOpen('delete')) {
    await js('slk.seenPaint() || 0');
    reading.push({ w, layer: 'delete', ...(await grow()) });
    await page.key('Escape');
  }
}
console.log('INFO reading', JSON.stringify(reading));
check(`reading: something above his view growing 200 px moves what he reads by 0 px, with no layer open and with the delete question placed in that stream (${reading.filter((r) => !r.na).length} of 2)`, reading.filter((r) => !r.na && Math.abs(r.by) < 1).length === 2, reading);
check(`the newest message's and the box's cells ran: ${newest.filter((r) => !r.na && r.u0).length} of 24 (8 layers in their stream at 1440: on the newest message as the page loads and after his box had the cursor, on the walks' message after his box); his box had the cursor and gave it back in ${newest.filter((r) => r.box && r.left).length} of 16`, newest.filter((r) => !r.na && r.u0).length === 24 && newest.filter((r) => r.box && r.left).length === 16, newest.filter((r) => !r.u0 || (r.at.includes('box') && !(r.box && r.left))));
check('(listed for reading) cells not run', true, rows.filter((r) => r.na).map((r) => [r.w, r.name, r.na]));
check('no cell errors', !bad.errors.length, bad.errors);
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
