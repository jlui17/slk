// press-still: a press acts only on what it aimed at. The aim of a press
// holds the control under its pointerdown (none, on a message's text) and
// the message under it (page.js, aimed). A click that lands where that
// control is not, or in another message, is refused with "The page moved.
// Click again." and selects nothing; and a press on what moved under a
// resting pointer less than the still time ago (a message's text as much
// as a control: selecting is an act) is refused the same way.
//
// 1. slk changes the channel while the press is on (at once: the finger or
//    the button down) or between a tap's backstop and its late click (by
//    construction: the last touchend listener runs the press's backstop
//    and gives slk's change right after it). The mouse (and a finger,
//    PA_INPUTS); a press on a
//    message's text, a link, a reaction, a Block Kit button; the change is
//    another person's message at the end with the stream at the bottom,
//    the pressed message removed, the message above it removed, the
//    pressed message replaced, a photo above loading with the stream at
//    the bottom. After each: the selection is what it was or the pressed
//    message, never another; where the click lands on another message or
//    control than the pointerdown's, or what the pointerdown was on left
//    the page before the click (the pressed message replaced: drawn again
//    as new elements), mouse or finger, nothing is sent or opened and the
//    page says "The page moved."; where it lands on the same, which never
//    left the page, the press acts as with no change.
// 2. The still rule: the change first, with his pointer at rest, then a
//    press 0, 100 or 300 ms after the change painted is refused when what
//    lies under the pointer moved (selection unchanged, nothing sent), and
//    a press after the still time acts on what lies there now. A press on
//    a message that did not move while another part changed (the thread,
//    or a photo above that the keeper keeps the message still under) is
//    never refused.
// 3. More's menu names its message (data-of): a row pressed while the
//    menu named one message and clicked once it names another is refused
//    and sends nothing.
// 4. A tap at a zero contact radius 4, 8 and 12 px beside a link, an
//    author's name, a reaction and a Block Kit button (Chrome puts its
//    pointerdown on the control and its click on the text at the point):
//    with nothing moving it selects the message and says nothing; with the
//    message replaced in the press it is refused. A tap on the next
//    message's text just below a control (alone: PA_PARTS=ab) selects that
//    message, and is refused with it taken out in the press or come under
//    the point 100 ms before.
// Not every target meets every change at every moment: the page has one
// rule for them all, so each kind of change and each thing a press can do
// (an app's action, a reaction, a link) is here at least once (GATE).
// A landing's gate runs that short set; the full pass on main
// (PAGE_TEST_FULL=1, or PA_ALL=1 for this check by hand) runs every
// target with every change. A cell that missed its
// moment, which a busy machine brings about, runs again, TRIES times in
// all.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { layers, page, js, s, state, until, sel } from './layers/setup.mjs';

deadlineIn(+(process.env.PA_DEADLINE || 3_600_000));
state.refuse = () => false;
const W = 1440, H = 900;
const OVER = 550; // ms: the over-hold a correct press may wait past the still time (still-clock/parts.mjs, OVER)
// The mouse by default: the reader uses one. A finger's press (PA_INPUTS=
// mouse|touch) and the taps beside a control (PA_PARTS=beside, part 4)
// run only when asked.
const want = new Set((process.env.PA_PARTS || 'moved,still,menu').split(','));
const INPUTS = process.env.PA_INPUTS ? process.env.PA_INPUTS.split('|') : ['mouse'];
// For a look at a few cells: PA_INPUTS, PA_TARGETS, PA_CHANGES (lists split by |).
const only = (k, all) => (process.env[k] ? all.filter((x) => process.env[k].split('|').includes(x)) : all);

const TRIES = 4;
const ALL = ['PAGE_TEST_FULL', 'PA_ALL', 'PA_INPUTS', 'PA_TARGETS', 'PA_CHANGES', 'PA_PARTS'].some((k) => process.env[k]);
// GATE is the cells of parts 1 and 2 that run: the target, the change by
// the first words of its name, and, in part 2, the press's moments.
const GATE = {
  moved: [['button', 'the pressed message replaced'], ['button', "another person's message"], ['button', 'the message above it removed'], ['link', "another person's message"], ['reaction', 'the pressed message removed'], ['reaction', 'a photo above']],
  still: [
    ['button', "another person's message", 0, 'after the still time'],
    ['link', 'a photo in the message above it', 100],
    ['reaction', 'the message above it removed', 0],
    ['button', 'a photo above every note loading, X in the middle', 0],
    ['link', 'a message in the thread', 100],
  ],
};
const inGate = (part, target, change, delay) => ALL || GATE[part].some(([t, c, ...delays]) => t === target && change.startsWith(c) && (part === 'moved' || delays.includes(delay)));

// ---------- What reaches the page, and slk's change at a moment ----------
// slk's commit events are held while __holdCommits is on and given to the
// page's own listener when the check says (__releaseCommits); the commits
// the page then asks for are served from memory, so the page applies them
// in that task. __backstopNow runs the press's backstop at once, in place
// of its timer. Every pointer, touch, mouse and key event is logged from a
// listener before the page's, and what lies under the point at the
// pointerdown and at the click (its message, and the identity of its
// control) is noted.
const source = `(() => {
  window.__ev = [];
  const name = (t) => !t || !t.tagName ? String(t && t.nodeName) : t.tagName + (t.id ? '#' + t.id : '');
  for (const ty of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) addEventListener(ty, (e) => e.isTrusted && window.__ev.push([ty, e.pointerType || '', Math.round(performance.now()), name(e.target)]), true);
  const OwnES = window.EventSource;
  window.__held = [];
  window.EventSource = class extends OwnES {
    addEventListener(type, fn, opts) {
      if (type !== 'commit') return super.addEventListener(type, fn, opts);
      return super.addEventListener(type, (e) => (window.__holdCommits ? window.__held.push([fn, this, e.data]) : fn.call(this, e)), opts);
    }
  };
  window.__releaseCommits = () => {
    window.__holdCommits = false;
    for (const [fn, es, data] of window.__held.splice(0)) fn.call(es, new MessageEvent('commit', { data }));
    window.__ev.push(['slk-change', '', Math.round(performance.now()), '']);
  };
  const ownFetch = window.fetch;
  window.fetch = function (url, ...rest) {
    if (window.__commitsBody && String(url).startsWith('commits?since=')) {
      const b = window.__commitsBody;
      window.__commitsBody = null;
      return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(b)) });
    }
    return ownFetch.call(this, url, ...rest);
  };
  const ownST = window.setTimeout;
  window.setTimeout = function (fn, ms, ...rest) {
    if (typeof fn === 'function' && /backstopPress/.test(String(fn))) {
      const f = fn;
      fn = (...a) => { window.__ev.push(['backstop', '', Math.round(performance.now()), '']); return f(...a); };
      const id = ownST.call(this, fn, ms, ...rest);
      window.__backstopNow = () => { window.__backstopNow = null; clearTimeout(id); fn(); };
      return id;
    }
    return ownST.call(this, fn, ms, ...rest);
  };
  // The frame that painted the held photo once it loaded (headless Chrome
  // runs no frame while nothing changes, so a frame asked for later can
  // come 100 ms or more after the paint): window.__painted.
  document.addEventListener('load', (e) => { if (/late-pa-/.test(e.target?.src || '')) requestAnimationFrame(window.__painted); }, true);
  // __painted, a frame callback in the frame that paints a change, marks
  // its two clocks: __movedAt, that frame's own time, at or before the
  // paint (the early presses count from it), and __shownBy, the time two
  // frames later, at or after the paint as Chrome shows it (in headless
  // Chrome a frame later was up to 3.6 ms before the paint's
  // presentationTime, two never were): the press after the still time
  // counts from it.
  window.__painted = (t) => {
    window.__movedAt = t;
    requestAnimationFrame(() => requestAnimationFrame(() => (window.__shownBy = performance.now())));
  };
  // The still rule's judge (section 2): when a change of the check's own
  // showed, by element timing, apart from the frames above and from the
  // page's stamps: an entry's presentationTime by its name (__seen), for
  // the held photo (pa-photo-n), the thread's new message (pa-thread-n),
  // or a mark (pa-mark-k: a word fixed in the window's corner, moving
  // nothing, put in in the task of slk's change).
  window.__seen = {};
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('pa-')) { window.__seen[e.identifier] = e.presentationTime || e.renderTime; if (e.identifier.startsWith('pa-mark-')) e.element?.remove(); } }).observe({ type: 'element', buffered: true });
  let marks = 0;
  window.__mark = () => {
    const p = document.createElement('span');
    p.setAttribute('elementtiming', 'pa-mark-' + ++marks);
    p.textContent = 'mark';
    p.style.cssText = 'position: fixed; right: 2px; bottom: 2px; font: 10px sans-serif; pointer-events: none';
    document.documentElement.append(p);
    return p.getAttribute('elementtiming');
  };
  // What an event lands on (its target: Chrome moves a tap onto a
  // control near it), or what lies at a point.
  const on = (t) => { const c = t && slk.acting(t); return { msg: t?.closest?.('article.msg')?.id || '', ctl: c ? slk.identity(c) : '' }; };
  window.__under = (x, y) => on(document.elementFromPoint(x, y));
  // What a press at x, y acts on: the control there, or the message its
  // click selects; its identity and its box.
  window.__targetAt = (x, y) => { const e = document.elementFromPoint(x, y); const t = e && (slk.acting(e) || e.closest('.stream-in article.msg')); if (!t) return null; const b = t.getBoundingClientRect(); return { id: t.matches('article.msg') ? 'msg ' + t.id : slk.identity(t), msg: t.closest('article.msg')?.id || '', box: [b.left, b.top, b.right, b.bottom] }; };
  // The boxes of every control and message in view, by identity.
  window.__boxesNow = () => { const out = {}; for (const t of document.querySelectorAll('article.msg, article.msg a[href], article.msg button')) { const b = t.getBoundingClientRect(); if (b.bottom > 0 && b.top < innerHeight) out[t.matches('article.msg') ? 'msg ' + t.id : slk.identity(t)] = [b.left, b.top, b.right, b.bottom]; } return out; };
  addEventListener('pointerdown', (e) => { if (e.isTrusted) { window.__aimDown = on(e.target); window.__downAt = e.timeStamp; window.__downEl = e.target; window.__downGone = false; } }, true);
  addEventListener('click', (e) => { if (e.isTrusted) { window.__aimClick = on(e.target); window.__downEl = null; } }, true);
  // Whether what the pointerdown was on left the page before its click
  // (or, with no click, before the check looks), even if put back.
  new MutationObserver((recs) => {
    const el = window.__downEl;
    if (el && !window.__downGone && recs.some((r) => [...r.removedNodes].some((n) => n === el || n.contains?.(el)))) window.__downGone = true;
  }).observe(document, { subtree: true, childList: true });
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source });

// ---------- Content ----------
// Ten notes by Sam Reyes, each with its text, a link, a reaction row and a
// Block Kit button, under a photo by Lee Park whose image the check holds;
// the stream shows its newest. X is the note nearest the bottom, but the
// last, whose target is on screen (shown.x); the one above it is the note
// before.
const art = (id, who, body) => `<article class="msg" id="${id}"><time class="time" title="Today">12:00<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body">${body}</div></div></article>`;
const note = (n, i, words = `the check ran at stand ${i}`) => art(`c-80.${n}${String(i).padStart(2, '0')}`, 'Sam Reyes', `<p>Dock note ${i}: ${words}, see <a href="https://notes.example/${n}-${i}" target="_blank" rel="noopener noreferrer">log ${i}</a> for the rest.</p>`
  + `<div class="att"><div class="buttons"><button type="button" class="btn press" data-index="1" data-block="b${i}" data-action="ack-${i}" data-drawn="d${n}${i}">Ack ${i}</button></div></div>`
  + `<div class="reacts"><button type="button" class="react" data-emoji="thumbsup" title=":thumbsup:" aria-pressed="false"><span class="emoji">👍</span>${i}</button></div>`);
const idOf = (n, i) => `c-80.${n}${String(i).padStart(2, '0')}`;
// c: { n, gone: Set of i, replaced, extra, photoIn: i (the photo in that
// note, not in Lee Park's), longer: i (that note edited longer), cont: i
// (that note the next line of a run, with no name) }
const photo = (n) => `<figure class="shot"><img src="img/late-pa-${n}" elementtiming="pa-photo-${n}" alt="dock.png"></figure>`;
const LONGER = 'the crane at stand 8 is serviced on Monday, and the gate sticks when the wind turns; the forklift at stand 3 needs its battery swapped before the night shift, and the clerk asks that every pallet left by the fence be tagged with its bay, its owner and the day it came in';
function content(c) {
  let h = art(`c-79.${c.n}`, 'Lee Park', `<p>A photo of the dock.</p>${c.photoIn ? '' : photo(c.n)}`);
  for (let i = 1; i <= 10; i++) {
    if (c.gone?.has(i)) continue;
    let m = c.replaced && i === c.x ? note(c.n, i, 'the crane at stand 8 is serviced on Monday, and the gate sticks') : c.longer === i ? note(c.n, i, LONGER) : note(c.n, i);
    if (c.photoIn === i) m = m.replace('</div></article>', `${photo(c.n)}</div></article>`);
    // A run's next line by the same person: no name, the run's small gap.
    if (c.cont === i) m = m.replace('<article class="msg"', '<article class="msg cont"').replace(/<div class="who">.*?<\/div>/, '');
    h += m;
  }
  if (c.extra) h += art(`c-81.${c.n}`, 'Ana Ruiz', '<p>Stand 4 is clear now.</p>');
  return h;
}
const held = new Map();
state.other = (name, req, res) => {
  const m = name.match(/^img\/late-(.+)$/);
  if (!m) return false;
  held.set(m[1], res);
  return true;
};
const release = (key) => {
  const res = held.get(key);
  if (!res) return false;
  held.delete(key);
  res.setHeader('Content-Type', 'image/svg+xml');
  res.end('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="416"><rect width="720" height="416" fill="#d9e2ea"/></svg>');
  return true;
};

// ---------- One cell ----------
let N = 0;
let shown = null;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older'];
const TARGETS = {
  text: (id) => `[id="${id}"] .body > p`,
  link: (id) => `[id="${id}"] .body a[href]`,
  reaction: (id) => `[id="${id}"] .reacts .react`,
  button: (id) => `[id="${id}"] button.btn`,
};
// The point of a target: inside it, clear of its neighbours (text: left
// of its link).
// A message's text is pressed on its first words ("Dock note"), a
// control at its middle.
const pointOf = (q) => js(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) return null; let r = e.getBoundingClientRect(); if (!r.width || r.top < 70 || r.bottom > innerHeight - 70) return null; if (e.matches('p')) { const g = document.createRange(); g.setStart(e.firstChild, 0); g.setEnd(e.firstChild, 9); r = g.getBoundingClientRect(); } return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const snap = async () => ({
  sel: await js("document.querySelector('#col-chan article.msg.sel')?.id || ''"),
  open: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'),
});
async function fresh(c = {}) {
  await js('(window.__releaseCommits?.(), window.__backstopNow = null, window.__commitsBody = null, 0)').catch(() => {});
  for (const k of [...held.keys()]) release(k);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  await page.size(W, H);
  await page.reload();
  await page.seen();
  state.drop = new Set();
  shown = { n: ++N, ...c };
  await reset({ thread: true, w: W });
  state.extra = { channel: content(shown) };
  s.push('channel');
  await caughtUp();
  if (!(await until(() => js(`!!document.getElementById(${JSON.stringify(idOf(shown.n, 10))})`), 3000))) throw new Error('the notes did not come in');
  // Every image in but the photo, unless the cell keeps it back.
  await until(() => held.has(`pa-${shown.n}`), 3000);
  if (!c.photoLate) release(`pa-${shown.n}`);
  for (const k of [...held.keys()]) if (k !== `pa-${shown.n}`) release(k);
  await sleep(200);
}
// The stream at its bottom (the page keeps the newest), or X in the
// middle of it.
const placeX = (where) => js(`(() => { const s = document.querySelector('#chan-stream'); if (${JSON.stringify(where)} === 'bottom') { s.scrollTop = s.scrollHeight; return 0; } const m = document.getElementById(${JSON.stringify(idOf(shown?.n, 7))}).getBoundingClientRect(); const r = s.getBoundingClientRect(); s.scrollTop += m.top + m.height / 2 - (r.top + r.height / 2); return 0; })()`);
// pickX takes as X the note nearest the bottom, but the last, whose target
// is on screen, and returns that target's point.
async function pickX(r, target, prefer) {
  for (const i of prefer ? [prefer] : [9, 8, 7, 6, 5, 4, 3, 2]) {
    const xy = await pointOf(TARGETS[target](idOf(shown.n, i)));
    if (xy) {
      shown.x = i;
      r.X = idOf(shown.n, i);
      return xy;
    }
  }
  throw new NA(`no ${target} of a note on screen`);
}
const atBottom = () => js("(() => { const s = document.querySelector('#chan-stream'); return s.scrollTop + s.clientHeight >= s.scrollHeight - 4; })()");
// slk's change: held from the page until released at its moment.
async function holdChange(fn) {
  await js('(window.__holdCommits = true, window.__held = [], 0)');
  const v0 = s.version;
  fn();
  state.extra = { channel: content(shown) };
  s.push('channel', { by: '' });
  if (!(await until(() => js('window.__held.length > 0')))) throw new Error("slk's commit did not reach the page");
  const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
  await js(`(window.__commitsBody = ${JSON.stringify(body)}, 0)`);
}
const CHANGES = {
  "another person's message at the end, the stream at the bottom": { where: 'bottom', apply: () => (shown.extra = true) },
  'the pressed message removed': { where: 'bottom', apply: () => (shown.gone = new Set([shown.x])) },
  'the message above it removed': { where: 'bottom', apply: () => (shown.gone = new Set([shown.x - 1])) },
  'the pressed message replaced': { where: 'bottom', apply: () => (shown.replaced = true) },
  'a photo above loading, the stream at the bottom': { where: 'bottom', photo: true },
};
// apply makes the change now: the held commit given, or the photo let in
// and loaded.
// The change's clocks (__painted): __movedAt and __shownBy.
async function applyNow(ch) {
  await js('(window.__movedAt = null, window.__shownBy = null, 0)');
  if (ch.photo) release(`pa-${shown.n}`);
  else await js('(window.__releaseCommits(), requestAnimationFrame(window.__painted), 0)');
  if (!(await until(() => js('window.__movedAt != null'), 2000))) throw new Error('the change did not paint');
}
const mouse = (type, xy) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
const touch = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const toastSpy = () => js(`(() => { window.__toasts = []; window.__ev = []; window.__aimDown = null; window.__aimClick = null; window.__downEl = null; window.__downGone = false; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
async function observe(r, n0, tabs0) {
  await sleep(ALL ? 700 : 400);
  r.after = await snap();
  r.toasts = await js('window.__toasts');
  r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !QUIET.includes(t));
  r.tabs = (await page.tabs()).length - tabs0;
  r.aimDown = await js('window.__aimDown');
  r.aimClick = await js('window.__aimClick');
  r.downGone = await js('window.__downGone === true');
  r.events = (await js('window.__ev')).map((e) => `${e[0]}${e[1] ? ':' + e[1] : ''}@${e[2]}${e[3] ? ' ' + e[3] : ''}`);
}
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
class NA extends Error {}
// A cell that could not be placed at its moment: never a pass, never a
// fail; counted and listed.
class Missed extends Error {}
async function cell(meta, run) {
  const r = { ...meta };
  try {
    await closeOtherTabs();
    await run(r);
  } catch (e) {
    if (e instanceof NA) r.na = e.message;
    else if (e instanceof Missed) r.missed = e.message;
    else r.error = String(e).slice(0, 240);
  }
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  console.log('INFO', JSON.stringify(r));
  return r;
}
const inItsMoment = async (meta, run) => {
  let r = await cell(meta, run);
  for (let n = 1; n < TRIES && r.missed; n++) r = await cell(meta, run);
  return r;
};
const rows = { moved: [], still: [], menu: [], beside: [], ab: [] };
const expectAct = { text: (r) => r.after.sel === r.X && !r.sent.length && !r.tabs, link: (r) => r.tabs === 1 && !r.sent.length, reaction: (r) => r.sent.join() === 'react', button: (r) => r.sent.join() === 'press' };
const refusedMsg = (r) => (r.toasts || []).some((t) => /The page moved\. Click again\./.test(t));

// ---------- 1. slk's change while the press is on, or before its late click ----------
if (want.has('moved')) {
  for (const input of INPUTS) {
    for (const target of only('PA_TARGETS', Object.keys(TARGETS))) {
      for (const [change, ch] of Object.entries(CHANGES).filter(([c]) => only('PA_CHANGES', [c]).length)) {
        for (const when of input === 'touch' && !ch.photo ? ['at once', 'late'] : ['at once']) {
          if (!inGate('moved', target, change, when)) continue;
          rows.moved.push(await cell({ input, target, change, when }, async (r) => {
            await fresh({ photoLate: ch.photo });
            await placeX(ch.where);
            await sleep(150);
            if (ch.where === 'bottom' && !(await atBottom())) throw new Error('the stream is not at its bottom');
            const xy = await pickX(r, target);
            await sleep(450); // past the still time: the press aims at what it sees
            if (!ch.photo) await holdChange(ch.apply);
            await toastSpy();
            r.before = await snap();
            const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
            r.xTop0 = await js(`document.getElementById(${JSON.stringify(r.X)})?.getBoundingClientRect().top ?? null`);
            if (input === 'touch') {
              await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
              if (when === 'late') {
                await js("(addEventListener('touchend', () => { window.__backstopNow?.(); window.__releaseCommits(); }, { once: true }), 0)");
                await touch('touchStart', [xy]);
                await sleep(40);
                await touch('touchEnd', []);
              } else {
                await touch('touchStart', [xy]);
                await until(() => js("window.__ev.some((e) => e[0] === 'pointerdown')"), 500);
                await applyNow(ch);
                await sleep(40);
                await touch('touchEnd', []);
              }
            } else {
              await mouse('mouseMoved', xy);
              await sleep(30);
              await mouse('mousePressed', xy);
              await until(() => js("window.__ev.some((e) => e[0] === 'pointerdown')"), 500);
              await applyNow(ch);
              await sleep(40);
              await mouse('mouseReleased', xy);
            }
            r.xTop1 = await js(`document.getElementById(${JSON.stringify(r.X)})?.getBoundingClientRect().top ?? null`);
            await observe(r, n0, tabs0);
          }));
        }
      }
    }
  }
}

// ---------- 2. The still rule ----------
const MOVES = {
  // The keeper's own write: the stream at its newest stays there, so what
  // grows below X moves X up.
  "another person's message at the end, the stream at the bottom": { where: 'bottom', apply: () => (shown.extra = true) },
  'the message below it edited longer, the stream at the bottom': { where: 'bottom', apply: () => (shown.longer = shown.x + 1) },
  // In the middle, nothing selected, the keeper keeps the first message
  // fully in view: a photo loading in the note just above X (note 7, at
  // the middle) moves X down.
  'a photo in the message above it loading, X in the middle': { where: 'middle', photo: true, photoIn: 6, x: 7 },
  // In the middle: the keeper keeps the message above the gap still, and
  // the gap closes from below, moving X up.
  'the message above it removed, X in the middle': { where: 'middle', apply: () => (shown.gone = new Set([shown.x - 1])) },
  // The other side: what lies under his pointer does not move. A photo
  // above every note: in the middle the keeper keeps the first message in
  // view, and at the bottom it keeps the newest, so X stays.
  'a photo above every note loading, X in the middle': { where: 'middle', photo: true, still: true },
  // X itself edited longer, in the middle: its link, button and reaction
  // move down, and X's own text, the same message, comes under the pointer.
  'X itself edited longer, X in the middle': { where: 'middle', apply: () => (shown.longer = shown.x), still: true },
  'a photo above every note loading, the stream at the bottom': { where: 'bottom', photo: true, still: true },
  'a message in the thread': { where: 'bottom', thread: true, still: true },
};
// The still rule's moments, judged by when the check's own changes showed
// (__seen), never by the frames that time the presses nor by the page's
// stamps: X was put in place by a script scroll, so it was in place
// PLACED ms or more, from the frame that drew the scroll, before the
// change began (the page measures the change no sooner); and a press
// meant inside the still time came less than 400 ms after the change
// showed. Else the cell missed its moment.
// PLACED = 400 (the still time) + 255 (still-clock's PENDING, its bound
// on a pending stamp) + 17 (shownSlack): the page grants X's still box
// that much later than the scroll's frame at most, as it compares the
// change's measure time with the scroll's stamp (presentation + 17), so
// a row is judged only where that cost cannot reach it.
const PLACED = 672;
const seenAt = async (name) => ((await until(() => js(`window.__seen[${JSON.stringify(name)}] != null`), 2000)) ? js(`window.__seen[${JSON.stringify(name)}]`) : null);
const stillMoment = {
  // After the script scroll that placed X: a time at or after the frame
  // that drew it showed, the time two frames on (as __shownBy; a mark's
  // entry did not come for 6 of 32 scrolls tried).
  placed: () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now()))))'),
  // The change, once X has been in place PLACED ms and more: when it
  // began, on the page's clock, and the name of what times its showing:
  // the photo let in (its own entry), slk's commit given with a mark in
  // the same task, or the thread's new message.
  async change(mv, placedAt) {
    for (let left = placedAt + PLACED + 100 - (await js('performance.now()')); left > 0; left = placedAt + PLACED + 100 - (await js('performance.now()'))) await sleep(Math.min(left, 50));
    await js('(window.__movedAt = null, window.__shownBy = null, 0)');
    let name, at;
    if (mv.thread) {
      state.extra = { ...state.extra, thread: art('m-82.1', 'Ana Ruiz', `<p elementtiming="pa-thread-${shown.n}">Noted, thanks.</p>`) };
      at = await js('performance.now()');
      s.push('thread', { by: '' });
      await caughtUp();
      name = `pa-thread-${shown.n}`;
      await js('(requestAnimationFrame(window.__painted), 0)');
    } else if (mv.photo) {
      name = `pa-photo-${shown.n}`;
      at = await js('performance.now()');
      release(`pa-${shown.n}`);
    } else {
      await holdChange(mv.apply);
      [name, at] = await js('(() => { const at = performance.now(); window.__releaseCommits(); const m = window.__mark(); requestAnimationFrame(window.__painted); return [m, at]; })()');
    }
    if (!(await until(() => js('window.__movedAt != null'), 2000))) throw new Error('the change did not paint');
    return { name, at };
  },
  // After the press: when the change showed, and whether the cell was at
  // its moment.
  async judge(r, change, placedAt, early) {
    r.inPlaceMs = Math.round(change.at - placedAt);
    const at = await seenAt(change.name);
    if (at == null) return (r.missed = 'no element timing for the change');
    r.pressedAfterSeen = Math.round((await js('window.__downAt ?? -1')) - at);
    if (r.inPlaceMs < PLACED) r.missed = `X was in place ${r.inPlaceMs} ms before the change began, under ${PLACED}`;
    else if (early && r.pressedAfterSeen >= 400) r.missed = `pressed ${r.pressedAfterSeen} ms after the change showed, not inside the still time`;
  },
};
if (want.has('still')) {
  for (const input of INPUTS) {
    for (const target of only('PA_TARGETS', Object.keys(TARGETS))) {
      for (const [move, mv] of Object.entries(MOVES).filter(([c]) => only('PA_CHANGES', [c]).length)) {
        for (const delay of [0, 100, 300, 'after the still time']) {
          if (!inGate('still', target, move, delay)) continue;
          rows.still.push(await inItsMoment({ input, target, move, delay }, async (r) => {
            await fresh({ photoLate: mv.photo, photoIn: mv.photoIn });
            await placeX(mv.where);
            const placedAt = await stillMoment.placed();
            await sleep(150);
            if (mv.where === 'bottom' && !(await atBottom())) throw new Error('the stream is not at its bottom');
            const xy = await pickX(r, target, mv.x);
            if (input === 'mouse') await mouse('mouseMoved', xy);
            await sleep(450);
            r.t0 = await js(`window.__targetAt(${xy[0]}, ${xy[1]})`);
            const boxes0 = await js('window.__boxesNow()');
            const change = await stillMoment.change(mv, placedAt);
            // What the press acts on now, and whether it moved under his
            // pointer: a target that was not there before, or one that
            // moved 1 px or more and was not under the point before.
            r.t1 = await js(`window.__targetAt(${xy[0]}, ${xy[1]})`);
            const was = r.t1 && boxes0[r.t1.id];
            const inside = (b) => !!b && xy[0] >= b[0] && xy[0] <= b[2] && xy[1] >= b[1] && xy[1] <= b[3];
            r.movedUnder = !!r.t1 && (!was || (was.some((v, i) => Math.abs(v - r.t1.box[i]) >= 1) && !inside(was)));
            // The press after the still time comes 400 + OVER ms after the
            // paint was surely on screen: OVER, the over-hold a correct
            // press may wait past the still time (still-clock/parts.mjs).
            const late = delay === 'after the still time';
            if (late && !(await until(() => js('window.__shownBy != null'), 2000))) throw new Error('no frame came two frames after the paint');
            const wait = late ? 400 + OVER : delay;
            const since = () => js(`performance.now() - window.${late ? '__shownBy' : '__movedAt'}`);
            for (let left = wait - (await since()); left > 0; left = wait - (await since())) await sleep(Math.min(left, 50));
            r.pageWaits = await js(`[Math.round(performance.now() - window.__movedAt), Math.round(slk.clickWaits(${xy[0]}, ${xy[1]}))]`);
            await toastSpy();
            r.before = await snap();
            const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
            // The press goes at its stated time after the move, raw: the
            // lib's press wrapper neither waits the still time for it nor
            // judges its start; the cell judges it.
            const raw = 'a press at its stated time after the move (press-still), judged by the cell';
            if (input === 'touch') {
              await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
              page.refusedPress(raw);
              await touch('touchStart', [xy]);
              await sleep(40);
              await touch('touchEnd', []);
            } else {
              page.refusedPress(raw);
              await mouse('mousePressed', xy);
              await sleep(40);
              await mouse('mouseReleased', xy);
            }
            await observe(r, n0, tabs0);
            // The pointerdown's time after the change painted, on the page's clock.
            r.pressedAfterMs = Math.round((await js("window.__downAt ?? -1")) - (await js('window.__movedAt')));
            r.pressedAfterShownBy = Math.round((await js("window.__downAt ?? -1")) - (await js('window.__shownBy')));
            // For reading only, never the judge: the page's own stamp for
            // what lies under the point, less the change's showing.
            r.pageStampLessSeen = await js(`(() => { const e = document.elementFromPoint(${xy[0]}, ${xy[1]}); const t = e && (slk.acting(e) || e.closest('article.msg')); const a = t && slk.movedAt(t); const s = window.__seen[${JSON.stringify(change.name)}]; return a != null && s != null ? Math.round((a - s) * 10) / 10 : null; })()`);
            await stillMoment.judge(r, change, placedAt, !late);
          }));
        }
      }
    }
  }
}

// ---------- 4. A tap beside a control, at a zero contact radius ----------
// At radius 0 Chrome puts the pointerdown on a control within about 12 px
// of the point (its touch adjustment) and the mousedown, mouseup and click
// on the text at the point. With nothing moving, the tap is a press on
// that text: it selects the message, and says nothing. With slk's change
// in the press (the pressed message replaced) it is refused, a true cause.
const BESIDE = {
  link: (id) => `[id="${id}"] .body a[href]`,
  name: (id) => `[id="${id}"] .who .name`,
  reaction: (id) => `[id="${id}"] .reacts .react`,
  button: (id) => `[id="${id}"] button.btn`,
};
// Points d px off each side of the control, on its message, on no control.
const besidePoints = (q, d) => js(`(() => {
  const e = document.querySelector(${JSON.stringify(q)});
  if (!e || !slk.acting(e)) return [];
  const b = e.getBoundingClientRect(), m = e.closest('article.msg'), cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
  const out = [];
  for (const [side, x, y] of [['left', b.left - ${d}, cy], ['right', b.right + ${d}, cy], ['above', cx, b.top - ${d}], ['below', cx, b.bottom + ${d}]]) {
    const at = document.elementFromPoint(x, y);
    if (at && m.contains(at) && !slk.acting(at) && y > 70 && y < innerHeight - 70) out.push([side, Math.round(x), Math.round(y)]);
  }
  return out;
})()`);
const tap0 = (type, xy) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: xy ? [{ x: xy[0], y: xy[1], id: 1, radiusX: 0, radiusY: 0 }] : [] });
if (want.has('beside')) {
  for (const kind of Object.keys(BESIDE)) {
    for (const d of [4, 8, 12]) {
      for (const change of ['none', 'the pressed message replaced']) {
        // The header keeps its place when the body is replaced, so the
        // click still comes on the text at the point.
        if (change !== 'none' && (kind !== 'name' || d !== 8)) continue;
        rows.beside.push(await cell({ input: 'touch', target: `beside ${kind}`, change, delay: d }, async (r) => {
          await fresh();
          await placeX('middle');
          await sleep(150);
          r.X = idOf(shown.n, 7);
          shown.x = 7;
          const pts = await besidePoints(BESIDE[kind](r.X), d);
          if (!pts.length) throw new NA(`no point ${d} px beside the ${kind} on its message's text`);
          const [side, x, y] = pts[0];
          r.side = side;
          await sleep(450); // past the still time
          if (change !== 'none') await holdChange(CHANGES[change].apply);
          await toastSpy();
          r.before = await snap();
          const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
          await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
          await tap0('touchStart', [x, y]);
          await until(() => js("window.__ev.some((e) => e[0] === 'pointerdown')"), 500);
          if (change !== 'none') await applyNow(CHANGES[change]);
          await sleep(40);
          await tap0('touchEnd');
          await observe(r, n0, tabs0);
        }));
      }
    }
  }
}

// The point on message B's text just below a control of message A above
// it (B the next line of A's run, the nearest B comes: a message with a
// name starts more than 20 px below). The point is his aim: the tap
// selects B, whichever of A's control or B's text Chrome puts its
// pointerdown on (at radius 0 it put none on A's control from 10 to 12 px
// below, the run's gap: listed). B taken out in the press, or B come
// under the point (C between them removed, A selected so the keeper
// holds it) less than the still time before the tap while A's control
// held still, is refused with the true cause.
const abPoints = (aId, bId) => js(`(() => {
  const A = document.getElementById(${JSON.stringify(aId)}), B = document.getElementById(${JSON.stringify(bId)});
  if (!A || !B) return [];
  const cs = [...A.querySelectorAll('.reacts .react, button.btn, .body a[href]')];
  const out = [];
  cs.forEach((e, i) => {
    const b = e.getBoundingClientRect();
    for (const d of [8, 9, 10, 11, 12]) for (const [side, x, y] of [['below', (b.left + b.right) / 2, b.bottom + d], ['below left', b.left + 2, b.bottom + d], ['below right', b.right - 2, b.bottom + d]]) {
      const at = document.elementFromPoint(x, y);
      if (at && B.contains(at) && !slk.acting(at) && y > 70 && y < innerHeight - 70) out.push({ i, side, d, x: Math.round(x), y: Math.round(y) });
    }
  });
  return out;
})()`);
const abAt = (aId, bId, spec) => abPoints(aId, bId).then((ps) => ps.find((q) => q.i === spec.i && q.side === spec.side && q.d === spec.d) || null);
const boxOfSel = (q) => js(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); })()`);
async function abTap(r, x, y, during) {
  await toastSpy();
  r.before = await snap();
  const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await tap0('touchStart', [x, y]);
  await until(() => js("window.__ev.some((e) => e[0] === 'pointerdown')"), 500);
  if (during) await during();
  await sleep(40);
  await tap0('touchEnd');
  await observe(r, n0, tabs0);
}
if (want.has('beside') || want.has('ab')) {
  const wins = [];
  // Plain: A note 6, B note 7.
  for (let k = 0; k < 10; k++) {
    rows.ab.push(await cell({ input: 'touch', target: 'A/B', change: 'none', delay: k }, async (r) => {
      await fresh({ cont: 7 });
      await placeX('middle');
      await sleep(150);
      r.A = idOf(shown.n, 6); r.X = r.B = idOf(shown.n, 7);
      const ps = await abPoints(r.A, r.B);
      if (k >= ps.length) {
        if (k === 0) r.probe = await js(`(() => { const A = document.getElementById(${JSON.stringify(r.A)}); const out = []; for (const e of A.querySelectorAll('.reacts .react, button.btn, .body a[href]')) { const b = e.getBoundingClientRect(); for (const d of [2, 4, 8, 12, 16, 20, 24, 30]) { const at = document.elementFromPoint((b.left + b.right) / 2, b.bottom + d); out.push([e.tagName + '.' + e.className, d, at ? at.tagName + '.' + at.className + ' in ' + (at.closest('article.msg')?.id || '-') + (slk.acting(at) ? ' ACTS' : '') : null]); } } return out; })()`);
        throw new NA(`no point ${k} on B's text below A's controls`);
      }
      r.spec = ps[k];
      await sleep(450);
      await abTap(r, ps[k].x, ps[k].y);
      if (r.aimClick?.msg === r.B && !r.aimClick.ctl) wins.push(ps[k]);
    }));
  }
  const spec = wins[0];
  // B taken out in the press.
  rows.ab.push(await cell({ input: 'touch', target: 'A/B', change: 'B removed in the press' }, async (r) => {
    if (!spec) throw new NA("no point where the click came on B's text");
    await fresh({ cont: 7 });
    await placeX('middle');
    await sleep(150);
    r.A = idOf(shown.n, 6); r.X = r.B = idOf(shown.n, 7);
    const q = await abAt(r.A, r.B, spec);
    if (!q) throw new NA('the point is gone');
    r.spec = q;
    await sleep(450);
    await holdChange(() => (shown.gone = new Set([7])));
    await abTap(r, q.x, q.y, () => applyNow({}));
  }));
  // B come under the point while A's control held still: C (note 7)
  // between A (6) and B (8) removed, the tap 100 ms after it painted.
  rows.ab.push(await cell({ input: 'touch', target: 'A/B', change: 'B moved under the point, A still' }, async (r) => {
    if (!spec) throw new NA("no point where the click came on B's text");
    await fresh({ cont: 8 });
    await placeX('middle');
    await sleep(150);
    r.A = idOf(shown.n, 6); r.X = r.B = idOf(shown.n, 8);
    // A selected: the keeper holds it through the swap, so C's removal
    // moves B up under the point and leaves A's control where it is.
    await sel(r.A);
    await sleep(150);
    const ctlQ = `[id="${r.A}"] :is(.reacts .react, button.btn, .body a[href])`;
    const ctlAt = () => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(ctlQ)})][${spec.i}]; if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); })()`);
    r.ctl0 = await ctlAt();
    r.B0 = await boxOfSel(`[id="${r.B}"]`);
    await sleep(450);
    await holdChange(() => (shown.gone = new Set([7])));
    await applyNow({});
    r.ctl1 = await ctlAt();
    r.B1 = await boxOfSel(`[id="${r.B}"]`);
    const q = await abAt(r.A, r.B, spec);
    if (!q) throw new NA('B is not at the point after C was removed');
    r.spec = q;
    await sleep(100);
    r.pressedAfterMs = 100;
    // At its stated time, raw (as in the still cells above).
    page.refusedPress('a tap 100 ms after B came under the point (press-still), judged by the cell');
    await abTap(r, q.x, q.y);
  }));
}

// ---------- 3. More's menu names its message ----------
if (want.has('menu')) {
  const more = layers.find((l) => l.name === 'more');
  for (const how of ['the message it names changed between the pointerdown and the click', 'control: nothing changed']) {
    rows.menu.push(await cell({ how }, async (r) => {
      await fresh();
      await more.open();
      await until(() => js("!!document.querySelector('#more-menu button kbd')"), 2000);
      r.of0 = await js("document.getElementById('more-menu')?.dataset.of || ''");
      const xy = await js("(() => { const b = [...document.querySelectorAll('#more-menu button')].find((e) => /Copy text/i.test(e.textContent)); if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]; })()");
      if (!xy) throw new Error('no Copy text row in More');
      await mouse('mouseMoved', xy);
      await sleep(450);
      await toastSpy();
      r.before = await snap();
      const n0 = s.posts.length, tabs0 = (await page.tabs()).length;
      await mouse('mousePressed', xy);
      await until(() => js("window.__ev.some((e) => e[0] === 'pointerdown')"), 500);
      if (how.startsWith('the message')) await js("(document.getElementById('more-menu').dataset.of = 'c-5.0', 0)");
      await sleep(40);
      await mouse('mouseReleased', xy);
      await observe(r, n0, tabs0);
    }));
  }
}

// ---------- Checks ----------
const ran = (list) => list.filter((r) => !r.na && !r.error);
const said = (r) => [r.input, r.target, r.change || r.move, r.when ?? r.delay, `sel ${r.before?.sel}->${r.after?.sel}`, `sent ${JSON.stringify(r.sent)}`, `tabs ${r.tabs}`, `toasts ${JSON.stringify(r.toasts)}`, `down ${JSON.stringify(r.aimDown)}`, `click ${JSON.stringify(r.aimClick)}`, (r.events || []).join(' ')];
if (want.has('moved')) {
  const m = ran(rows.moved);
  check(`(listed for reading) slk's change while the press is on or before its late click: each cell (${m.length} ran)`, true, m.map(said));
  check('after slk\'s change during the press, the selection is what it was or the pressed message, never another', m.every((r) => [r.before.sel, r.X].includes(r.after.sel)), m.filter((r) => ![r.before.sel, r.X].includes(r.after.sel)).map(said));
  const landedElse = (r) => r.aimClick && (r.aimClick.msg !== r.aimDown?.msg || r.aimClick.ctl !== r.aimDown?.ctl);
  const elsewhere = m.filter(landedElse);
  check(`a click that lands on another message or control than its pointerdown's is refused: "The page moved. Click again.", nothing sent or opened, the selection unchanged (${elsewhere.length} cells)`, elsewhere.length && elsewhere.every((r) => refusedMsg(r) && !r.sent.length && !r.tabs && r.after.sel === r.before.sel), elsewhere.filter((r) => !(refusedMsg(r) && !r.sent.length && !r.tabs && r.after.sel === r.before.sel)).map(said));
  // What the pointerdown was on left the page before the click, even if
  // drawn again in its place with the same identity: refused once, mouse
  // (Chrome sends no click) or finger. The pressed message replaced is the
  // change that does it, at once and, for a finger, late.
  const gone = m.filter((r) => r.downGone);
  const goneCase = (input, when) => gone.some((r) => r.input === input && r.when === when && r.change === 'the pressed message replaced');
  const goneOk = (r) => refusedMsg(r) && !r.sent.length && !r.tabs && r.after.sel === r.before.sel;
  check(`a press whose element left the page between its pointerdown and its click (drawn again in its place, or taken out), mouse or finger, is refused: "The page moved. Click again.", nothing sent or opened, the selection unchanged (${gone.length} cells: ${gone.filter((r) => r.input === 'mouse').length} mouse, ${gone.filter((r) => r.input === 'touch').length} finger; the pressed message replaced: mouse ${goneCase('mouse', 'at once')}, finger at once ${goneCase('touch', 'at once')}, finger late ${goneCase('touch', 'late')})`,
    goneCase('mouse', 'at once') && (!INPUTS.includes('touch') || (goneCase('touch', 'at once') && goneCase('touch', 'late'))) && gone.every(goneOk), gone.filter((r) => !goneOk(r)).map(said));
  const same = m.filter((r) => r.aimClick && !landedElse(r) && !r.downGone);
  check(`a click that lands on the same message and control as its pointerdown acts as with no change (${same.length} cells)`, same.length && same.every((r) => expectAct[r.target](r) && !refusedMsg(r)), same.filter((r) => !(expectAct[r.target](r) && !refusedMsg(r))).map(said));
  const noClick = m.filter((r) => !r.aimClick);
  check(`a press that got no click sends nothing and opens nothing (${noClick.length} cells)`, noClick.every((r) => !r.sent.length && !r.tabs), noClick.filter((r) => r.sent.length || r.tabs).map(said));
  check('(listed for reading) a press that got no click: what it said', true, noClick.map(said));
}
if (want.has('still')) {
  // A cell that missed its moment is judged by nothing below.
  const missed = ran(rows.still).filter((r) => r.missed);
  for (const r of missed) console.log(`INFO missed its moment: ${r.input} | ${r.target} | ${r.move} | ${r.delay} :: ${r.missed}`);
  const st = ran(rows.still).filter((r) => !r.missed);
  // A miss is never a pass, and a run where every press of a kind (its
  // input, target and change) inside the still time missed judged that
  // kind on nothing.
  const kindOf = (r) => `${r.input} | ${r.target} | ${r.move}`;
  const kinds = [...new Set(rows.still.map(kindOf))];
  const inside = (r) => r.delay !== 'after the still time';
  const unjudged = kinds.filter((k) => !st.some((r) => kindOf(r) === k && inside(r)));
  check(`the still rule judged every kind of cell (input, target and change) on a press inside the still time: ${kinds.length - unjudged.length} of ${kinds.length} kinds; ${st.length} of ${ran(rows.still).length} cells judged, ${missed.length} missed their moment`, !unjudged.length, unjudged);
  check(`(listed for reading) the still rule: each cell (${st.length} ran)`, true, st.map((r) => [...said(r), `page: ${JSON.stringify(r.pageWaits)} (ms since the paint, the page's wait)`, `moved under ${r.movedUnder}`, `pressed ${r.pressedAfterMs} ms after the change painted, ${r.pressedAfterSeen} after it showed`, `X in place ${r.inPlaceMs} ms before`, `page stamp less the showing ${r.pageStampLessSeen}`, `acts on ${r.t1?.id}`]));
  // The still time is 400 ms (page.js, clickStill): a press under 350 ms
  // after the frame that painted the change is inside it, one 400 + OVER
  // ms or more after the paint was surely shown is past it and the
  // over-hold; one between is listed.
  const soon = st.filter((r) => r.movedUnder && r.pressedAfterMs < 350);
  check(`a press on what moved under his resting pointer less than the still time ago is refused: "The page moved. Click again.", the selection unchanged, nothing sent or opened (${soon.length} cells)`, soon.length && soon.every((r) => refusedMsg(r) && r.after.sel === r.before.sel && !r.sent.length && !r.tabs), soon.filter((r) => !(refusedMsg(r) && r.after.sel === r.before.sel && !r.sent.length && !r.tabs)).map(said));
  const later = st.filter((r) => r.movedUnder && r.pressedAfterShownBy >= 400 + OVER);
  const actsOnNow = (r) => !refusedMsg(r) && (r.t1?.msg && !r.t1.id.includes('"a"') && !r.t1.id.includes('"button"') ? r.after.sel === r.t1.msg : r.sent.length + r.tabs > 0);
  check(`a press after the still time acts on what lies under the pointer now (${later.length} cells)`, later.length && later.every(actsOnNow), later.filter((r) => !actsOnNow(r)).map(said));
  // Not moved under him: what lies under the point now lay under it
  // before (the same target, or a message whose box held the point).
  const stillUnder = st.filter((r) => !r.movedUnder && r.t1);
  check(`a press on what did not move under his pointer, while another part changed, is never refused, and acts on what lies under it (${stillUnder.length} cells)`, stillUnder.length && stillUnder.every(actsOnNow), stillUnder.filter((r) => !actsOnNow(r)).map(said));
  // A tap near no control: Chrome's touch adjustment may move it onto a
  // control near it (an author's name), which then acts as any press on
  // it does (listed). A mouse press lands where it is.
  const none = st.filter((r) => !r.t1 && r.input === 'mouse');
  check(`a mouse press where nothing that acts lies under the point now sends nothing, opens nothing and leaves the selection (${none.length} cells)`, none.every((r) => !r.sent.length && !r.tabs && r.after.sel === r.before.sel), none.filter((r) => r.sent.length || r.tabs || r.after.sel !== r.before.sel).map(said));
  check('(listed for reading) a tap where nothing that acts lies under the point: what Chrome moved it onto, and what it did', true, st.filter((r) => !r.t1 && r.input === 'touch').map(said));
  check('(listed for reading) the cells pressed 350 ms or more after the change painted, and before the still time and the over-hold', true, st.filter((r) => r.movedUnder && r.pressedAfterMs >= 350 && !(r.pressedAfterShownBy >= 400 + OVER)).map(said));
  // Each move moved what lies under the pointer in some cell, and each
  // change meant to leave it still left it still in every cell.
  check('every move moved what lies under his pointer in some cell, and the changes meant to leave it still left it still', Object.entries(MOVES).filter(([k]) => rows.still.some((r) => r.move === k)).every(([k, v]) => (v.still ? st.filter((r) => r.move === k).every((r) => !r.movedUnder) : st.some((r) => r.move === k && r.movedUnder))), Object.entries(MOVES).map(([k, v]) => [k, v.still ? 'still' : 'moves', `${st.filter((r) => r.move === k && r.movedUnder).length} of ${st.filter((r) => r.move === k).length} moved`]));
}
if (want.has('menu')) {
  const mm = ran(rows.menu);
  const changed = mm.filter((r) => r.how.startsWith('the message'));
  const control = mm.filter((r) => r.how.startsWith('control'));
  check("More's menu names the message it was opened for (data-of)", mm.every((r) => r.of0), mm.map((r) => [r.how, r.of0]));
  check('a More row pressed while the menu named one message and clicked once it names another is refused and sends nothing', changed.length && changed.every((r) => refusedMsg(r) && !r.sent.length), changed.map(said));
  check('(control) the same row with nothing changed acts: it sends copy', control.length && control.every((r) => r.sent.includes('copy') && !refusedMsg(r)), control.map(said));
}
if (want.has('beside')) {
  const b = ran(rows.beside);
  check(`(listed for reading) a tap beside a control at radius 0: each cell (${b.length} ran)`, true, b.map((r) => [...said(r), r.side]));
  // The start: Chrome moved the pointerdown onto the control and the click
  // onto the text, for every kind.
  const moved = (r) => r.aimDown?.ctl && r.aimClick && !r.aimClick.ctl && r.aimClick.msg === r.X;
  const still = b.filter((r) => r.change === 'none' && moved(r));
  const kinds = Object.keys(BESIDE).map((k) => [k, still.filter((r) => r.target === `beside ${k}`).length]);
  const quiet = (r) => r.after.sel === r.X && !refusedMsg(r) && !r.sent.length && !r.tabs;
  check(`a tap beside a control at radius 0, its pointerdown on the control and its click on the text, with nothing moving, selects the message and says nothing (${still.length} cells: ${kinds.map(([k, n]) => `${k} ${n}`).join(', ')})`, kinds.every(([, n]) => n > 0) && still.every(quiet), still.filter((r) => !quiet(r)).map(said));
  const nothingMoved = b.filter((r) => r.change === 'none');
  check(`with nothing moving, no tap beside a control says "The page moved." (${nothingMoved.length} cells)`, nothingMoved.length > 0 && nothingMoved.every((r) => !refusedMsg(r)), nothingMoved.filter(refusedMsg).map(said));
  const changed = b.filter((r) => r.change !== 'none');
  const refusedOk = (r) => refusedMsg(r) && !r.sent.length && !r.tabs && r.after.sel === r.before.sel;
  check(`the same tap with the pressed message replaced in the press is refused: "The page moved. Click again.", nothing sent, the selection unchanged (${changed.length} cells, ${changed.filter(moved).length} with the click on the text)`, changed.some(moved) && changed.every(refusedOk), changed.filter((r) => !refusedOk(r)).map(said));
}
if (want.has('beside') || want.has('ab')) {
  const ab = ran(rows.ab);
  check(`(listed for reading) a tap on message B's text just below a control of message A: each cell (${ab.length} ran)`, true, ab.map((r) => [...said(r), JSON.stringify(r.spec), r.ctl0 ? `A's control ${r.ctl0} -> ${r.ctl1}, B ${r.B0} -> ${r.B1}` : '']));
  const onB = (r) => r.aimClick?.msg === r.B && !r.aimClick.ctl;
  const crossed = (r) => onB(r) && r.aimDown?.msg === r.A && r.aimDown?.ctl;
  const plain = ab.filter((r) => r.change === 'none' && onB(r));
  const selB = (r) => r.after.sel === r.B && !refusedMsg(r) && !r.sent.length && !r.tabs;
  check(`a tap on message B's text just below message A's control, with nothing moving, selects B and says nothing (${plain.length} cells, ${plain.filter(crossed).length} with the pointerdown on A's control)`, plain.length > 0 && plain.every(selB), plain.filter((r) => !selB(r)).map(said));
  const refusedOk = (r) => refusedMsg(r) && !r.sent.length && !r.tabs && r.after.sel === r.before.sel;
  const gone = ab.filter((r) => r.change === 'B removed in the press');
  check(`the same tap with B taken out in the press is refused: "The page moved. Click again.", nothing sent, the selection unchanged (${gone.length} cells)`, gone.length > 0 && gone.every(refusedOk), gone.map(said));
  const under = ab.filter((r) => r.change === 'B moved under the point, A still');
  const startUnder = (r) => onB(r) && JSON.stringify(r.ctl0) === JSON.stringify(r.ctl1) && JSON.stringify(r.B0) !== JSON.stringify(r.B1);
  check(`the same tap 100 ms after B came under the point, A's control still, is refused by the still rule: "The page moved. Click again.", nothing sent, the selection unchanged (${under.length} cells, ${under.filter(startUnder).length} with A's control still, B moved, the click on B)`, under.length > 0 && under.every(startUnder) && under.every(refusedOk), under.map((r) => [...said(r), `A's control ${r.ctl0} -> ${r.ctl1}, B ${r.B0} -> ${r.B1}`]));
}
// A generated check never skips in silence.
const all = [...rows.moved, ...rows.still, ...rows.menu, ...rows.beside, ...rows.ab];
const notRun = all.filter((r) => r.na || r.error);
check(`no cell errors (${all.length - all.filter((r) => r.error).length} of ${all.length} ran)`, !all.some((r) => r.error), all.filter((r) => r.error).map((r) => [r.input, r.target, r.change || r.move || r.how, r.when ?? r.delay, r.error]));
const mayNotRun = [{ why: 'the target is not on screen', is: (r) => /^no .* of a note on screen$/.test(r.na || '') }, { why: "no text of the message that far beside the control", is: (r) => /^no point \d+ px beside the /.test(r.na || '') }, { why: "fewer than ten points on B's text below A's controls", is: (r) => /^no point \d on B's text/.test(r.na || '') }];
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r)));
check(`every cell ran or is on the list of cells that may not run (${all.length} meant, ${all.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r)).length} as ${x.why}`).join('; ')})`, !unlisted.length, unlisted.map((r) => [r.input, r.target, r.change || r.move || r.how, r.na || r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press
