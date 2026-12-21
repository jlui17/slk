// still-scrollers: in every scrolling element of the page (the table,
// scrollers/table.mjs), his wheel alone brings a control never in view
// under his resting pointer, and a click at once acts, clickWaits 0: a
// scroller in a fixed box (a picker's rows, a menu) or itself the fixed
// box (the presence menu) gains as a pane does. A sticky or fixed box
// counts only between the control and the scroller that scrolled (page.js,
// cameFrom, pinned). The page measures what lies in the window, not what
// a scroller's clip shows: a control the scroller hides inside the
// window has a record, and his scroll moves it by its record, a path the
// pin never touched. So each gain cell's target lies wholly past the
// window's bottom, with no record before his wheel, and the cell says so
// per try (a miss otherwise). Where slk fills the scroller (the panes,
// the list, the pickers, the shortcuts, the marks: content below; the
// profile card, whose title the stub makes long enough to put the card's
// buttons past the window), the target is one of its controls; where its
// view never holds enough to reach past the window (the presence menu,
// the form, the draft preview), the test adds copies of the scroller's
// last control after it, each with its own label, until they reach 400
// px past the window, and the target is the first copy wholly past it.
// Copies are no part slk drew: in the form the page holds his first
// press there, and the cell presses once on the form's ground first and
// ends that hold with Esc, as he would (approve in the row). The More
// menu and the emoji picker have no cell (their rows in the table say
// why). Each gain cell opens its view as the stub's layers do, takes the
// scroller and:
//   - puts the target 30 px under the window by one script scroll, and
//     waits 1 s;
//   - rests the pointer at the lowest place in the target's column that
//     lands on the scroller itself (no sticky box of its own over it), and
//     wheels by the distance that brings the target's middle there;
//   - the moment the target is under the pointer, reads clickWaits there
//     and clicks: the click reaches the target (a listener of the test's
//     on it), and no toast says the page moved.
// Cells of the test's own (slk draws no such box):
//   nested-inner: in the channel's stream, a box sticky at the stream's
//     top holds a scroller of its own with 30 buttons; his wheel over it
//     scrolls that scroller alone and brings a button under the pointer:
//     the sticky box holds the button still for the stream's scroll, not
//     for its own scroller's, and the click acts.
//   picker-sticky: a kept refusal. At the foot of Jump's
//     rows, a section of 30 rows whose last part is a box sticky at the
//     rows' bottom with a button; his wheel brings the section's top into
//     view, and the button shows stuck at the rows' bottom under his
//     resting pointer. A sticky box inside the scroller that scrolled
//     says nothing of how its control came (pinned): the click does
//     nothing and says why. The page has no sticky or fixed box inside a
//     picker's scroller; the list's header and foot, and a sticky box in
//     a stream, are still-anchor's and still-scrollown's
//     (pinned-after-wheel).
// SS_CELLS picks cells, SS_REPS (2) each.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { page, js, s, state, layers, press } from './layers/setup.mjs';
import { scrollers } from './scrollers/table.mjs';

deadlineIn(1_800_000);
state.refuse = () => false;
const W = 1440;
const REPS = +(process.env.SS_REPS || 2);
const SAID = 'The page moved. Click again.';

// Each gain cell: the layer it opens (the stub's opener, or its own), the
// scroller it reads, whether its target is a copy, and what its target
// is when not any control but a select. The form's is a radio button: a
// press on a select is never refused, and a field label's press acts on
// the field it names, which lies above.
const PLACE = {
  dpreview: { open: 'dpreview', sc: '#compose .dpreview', copies: true },
  form: { layer: 'form', sc: '.form-body', copies: true, kind: 'input[type=radio]' },
  jump: { layer: 'jump', sc: '.jump-shade .jump-rows' },
  forward: { layer: 'forward', sc: '.forward-shade .jump-rows' },
  'marks-list': { layer: 'marks-list', sc: '.marks-shade .jump-rows' },
  'new-message': { layer: 'new-message', sc: '.people-shade .jump-rows' },
  list: { sc: '#list' },
  chan: { sc: '#chan-stream' },
  thread: { sc: '#stream' },
  profile: { layer: 'profile', sc: '.card-shade .jump-panel' },
  presence: { layer: 'presence', sc: '.me-menu', copies: true },
  shortcuts: { layer: 'shortcuts', sc: '.sc-list' },
};
const GAINS = scrollers.flatMap((r) => r.cells || []);
const CELLS = (process.env.SS_CELLS || [...GAINS, 'nested-inner', 'picker-sticky'].join(' ')).split(' ');

const ev = (type, [x, y], o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'none', buttons: 0, pointerType: 'mouse', ...o });
const wheel = ([x, y], dy) => page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
const untilFast = async (expr, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await js(expr);
    if (v) return v;
  }
  return null;
};
const letGo = async () => {
  for (let i = 0; i < 4 && (await js('slk.holding()')); i++) await page.endHold();
};

// In-page helpers: a box's name, the fixed and sticky boxes from el up
// (el's own included), the scroller's part on screen (cut by every box
// above it that clips), the controls it holds (slk.acting); the toasts.
const HELP = `(() => {
  const name = (e) => !e ? '' : e === document.body ? 'body' : ((e.tagName || '').toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : '')).slice(0, 60);
  const pins = (el) => { const out = []; for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') out.push(p + ' ' + name(e)); } return out; };
  const vis = (sc) => { const r = sc.getBoundingClientRect(); let top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight); for (let e = sc.parentElement; e && e !== document.documentElement; e = e.parentElement) { if (getComputedStyle(e).overflowY !== 'visible') { const q = e.getBoundingClientRect(); top = Math.max(top, q.top); bottom = Math.min(bottom, q.bottom); } } return { top, bottom }; };
  const controls = (sc) => { const seen = new Set(); for (const e of sc.querySelectorAll('*')) { const c = slk.acting(e); if (c && sc.contains(c) && !seen.has(c)) { const b = c.getBoundingClientRect(); if (b.height > 4 && b.width > 4) seen.add(c); } } return [...seen].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top); };
  window.__ss = { name, pins, vis, controls, toasts: [], hits: 0, log: [] };
  for (const t of ['pointerdown', 'mousedown', 'click']) addEventListener(t, (e) => e.isTrusted && window.__ss.log.push(t + ' ' + name(e.target)), true);
  const t = slk.toast;
  slk.toast = (x, k) => (window.__ss.toasts.push(String(x)), t.call(slk, x, k));
  // A link the click reaches is not followed: the test keeps the browser
  // from opening it, after the page's listeners.
  addEventListener('click', (e) => { if (e.target.closest?.('a[href]')) e.preventDefault(); });
  return 0;
})()`;

// What slk shows, enough to scroll: 120 messages in the channel and in
// the thread, each with a button; 120 conversations in the list; 60 rows
// in Jump, the forward picker and the people picker; 96 emoji; 30 marks;
// 30 shortcuts; a profile with its buttons.
const ack = (p, i) => `<article class="msg" id="${p}-9${String(i).padStart(3, '0')}.0"><time class="time" title="Today">12:00<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>Gate ${i} is checked.</p><div class="att"><div class="buttons"><button type="button" class="btn press" data-index="1" data-block="ss${p}${i}" data-action="ack-ss-${p}-${i}" data-drawn="ss${p}${i}">Ack</button></div></div></div></div></article>`;
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const listRow = (id) => `<button type="button" class="lrow" tabindex="-1" data-id="${id}"${id === 'C1' ? ' aria-current="page"' : ''}><span class="g" aria-hidden="true">#</span><span class="nm">${id === 'C1' ? 'kiosk-app' : `stand-${id.slice(1)}`}</span></button>`;
const LIST = `<div class="ls" data-team="T1"><h2 class="ws">Tidewater Bikes</h2><section class="lsec" data-key="channels"><button type="button" class="lhead" tabindex="-1"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6 3.5 3.5L11.5 6"/></svg><span class="lname">Channels</span></button>${['C1', ...Array.from({ length: 120 }, (_, k) => `X${10 + k}`)].map(listRow).join('')}</section></div>`;
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCD';
const json = (res, v) => (res.setHeader('Content-Type', 'application/json'), res.end(JSON.stringify(v)), true);
const pickRows = (n) => Array.from({ length: n }, (_, i) => ({ id: `CX${i}`, group: 'rest', unread: false, html: `<span class="nm">pier-${i}</span>`, name: `#pier-${i}` }));
function content() {
  state.extra = { channel: many(120, (i) => ack('c', i)), thread: many(120, (i) => ack('m', i)) };
  state.list = LIST;
  state.emoji = true;
  state.other = (name, req, res) => {
    const u = new URL(name, 'http://x/');
    if (u.pathname === '/forward') return json(res, { rows: pickRows(60) });
    if (u.pathname === '/jump') return json(res, { team: 'T1', rows: pickRows(60) });
    if (u.pathname === '/people') return json(res, { team: 'T1', rows: Array.from({ length: 60 }, (_, i) => ({ id: `UX${i}`, html: `<span class="nm">Rider ${i}</span>` })) });
    if (u.pathname === '/emoji') return json(res, { used: 0, emoji: Array.from({ length: 96 }, (_, i) => ({ name: `e${i}`, react: `e${i}`, html: String.fromCodePoint(0x1f600 + (i % 64)) })) });
    return false;
  };
  state.parts = {
    // data-jump-list: slk keeps the marks list, so ' opens it (marks.js).
    marks: () => `<div data-team="T1" data-jump-list data-listed="">${[...LETTERS].map((l, i) => `<i data-letter="${l}" data-where="#kiosk-app" data-author="Nadia Brook" data-at="T1 C1/ 1764927${String(100 + i)}.000100">The dock opens at ${i + 1}.</i>`).join('')}</div>`,
    shortcuts: () => `<div class="shortcuts" data-team="T1" data-state="ready" data-gen="3">${many(30, (i) => `<button type="button" class="sc-row" role="menuitem" tabindex="-1" data-app="A1" data-action="report-${i}" data-app-name="Fixit"><span class="sc-name">Report kiosk ${i + 1}</span><span class="sc-app">Fixit</span></button>`)}</div>`,
  };
  state.answer = (b) => {
    const done = (...parts) => (state.outcomes.push([b.id, 'done']), s.push(...parts, 'outcomes'), true);
    if (b.type === 'marks-list') return done('marks');
    if (b.type === 'shortcut-list') return done('shortcuts');
    if (b.type === 'profile') {
      state.parts.profile = () => `<div class="pcard" data-id="${b.id}" data-team="T1" data-user="U3" data-name="Owen Pike" data-email="true" data-huddle="true" data-url="https://tidewater.slack.com/team/U3"><div class="pc-head"><h2 class="pc-name">Owen Pike</h2></div><p class="pc-sub">@owen</p><p class="pc-title">${'Runs the kiosks at Pier Nine. '.repeat(160)}</p></div>`;
      return done('profile');
    }
    return false;
  };
}

async function fresh() {
  await page.size(W, 900);
  await page.cdp('Page.reload', {});
  await sleep(1200);
  content();
  await reset({ thread: true, w: W });
  s.push('channel', 'thread', 'list');
  await caughtUp();
  await letGo();
}

// open: the layer, as the stub opens it; dpreview: a text with links
// typed in the thread's box, then Ctrl+R, slk's answer drawn as a body
// whose every line is a link (as draftpreview.mjs answers).
async function open(pl) {
  if (pl.layer) await layers.find((x) => x.name === pl.layer).open();
  else if (pl.open === 'dpreview') {
    const was = state.answer;
    state.answer = (b) => {
      if (b.type !== 'draft-preview') return was(b);
      const body = Array.from({ length: 12 }, (_, i) => `<p>Line ${i + 1}: see <a href="https://example.com/pier/${i + 1}">the sign list ${i + 1}</a>.</p>`).join('');
      state.parts['draft-preview'] = () => `<div data-team="${b.team}" data-channel="${b.channel}" data-thread="${b.thread}" data-seq="${b.seq}"><div class="body">${body}</div></div>`;
      s.push('draft-preview');
      return true;
    };
    await page.asReader("document.getElementById('box').focus()");
    await page.cdp('Input.insertText', { text: Array.from({ length: 12 }, (_, i) => `Line ${i + 1}: see https://example.com/pier/${i + 1} for the sign list.`).join('\n') });
    await sleep(300);
    await letGo();
    await press('Ctrl+R');
    if (!(await untilFast("document.querySelector('#compose .dpreview')?.getBoundingClientRect().height > 0", 3000))) throw new Error(`the draft preview did not show: ${JSON.stringify({ asked: s.posts.filter((p) => p.type === 'draft-preview').length, panels: await js("[...document.querySelectorAll('.dpreview')].map((d) => [d.closest('[id]')?.id, d.hidden, Math.round(d.getBoundingClientRect().height)])"), focus: await js('document.activeElement?.id || document.activeElement?.tagName'), holding: await js('slk.holding()') })}`);
  }
  await sleep(700);
  await letGo();
}

// PAST: the target (window.__ssT), the scroller's first control wholly
// past the window's bottom (or, in a stream, which opens at its newest,
// its last control wholly above the window's top), so the page never
// measured it (a select opens the browser's own list at a press, and its
// click never comes, so none is taken, nor copied): one hidden by the
// scroller's clip but inside the window has a record, which his scroll
// moves as before (the pin never touched that path).
const PAST = (SC, kind = ':not(select)') => `(() => { const cs = __ss.controls(${SC}).filter((c) => !records.has(c) && c.matches(${JSON.stringify(kind)})); const t = cs.find((c) => c.getBoundingClientRect().top > innerHeight) || cs.filter((c) => c.getBoundingClientRect().bottom < 0).at(-1); window.__ssT = t; return t ? __ss.name(t) : null; })()`;

// bring: the target 30 px past the window by a script scroll; the
// pointer rests at the place in its column on the scroller nearest that
// side; his wheel brings the target's middle there. It returns the point.
async function bring(SC, r) {
  const up = await js('__ssT.getBoundingClientRect().bottom < 0');
  await js(`(() => { const sc = ${SC}, b = __ssT.getBoundingClientRect(); sc.scrollTop += ${up} ? b.bottom + 30 : b.top - (innerHeight + 30); return 0; })()`);
  await sleep(1000);
  const g = await js(`(() => { const sc = ${SC}, v = __ss.vis(sc), b = __ssT.getBoundingClientRect(); return { v: [v.top, v.bottom].map(Math.round), b: [b.left, b.top, b.right, b.bottom].map(Math.round), rec: !!records.get(__ssT), ih: innerHeight }; })()`);
  r.before = g;
  if (g.rec) throw new Error('the target has a record before his wheel');
  if (up ? g.b[3] >= 0 : g.b[1] <= g.ih) throw new Error('the scroller could not put the target past the window');
  // The place in the target's column nearest its side that lands on the
  // scroller itself, no sticky or fixed box of its own over it (the
  // list's foot, a stream's day line).
  const x = Math.round((g.b[0] + g.b[2]) / 2);
  const y = await js(`(() => { const sc = ${SC}, n = __ss.pins(sc).length; const ys = []; for (let y = ${g.v[1]} - 3; y > ${g.v[0]} + 1; y -= 2) ys.push(y); if (${up}) ys.reverse(); for (const y of ys) { const e = document.elementFromPoint(${x}, y); if (e && sc.contains(e) && __ss.pins(e).length === n && !e.closest('.day, .divider')) return y; } return null; })()`);
  if (y == null) throw new Error(`no place in the target's column lands on the scroller: ${JSON.stringify(await js(`(() => { const sc = ${SC}, b = sc.getBoundingClientRect(); return { sc: [b.left, b.top, b.right, b.bottom].map(Math.round), at: [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => { const y = Math.round(${g.v[0]} + f * (${g.v[1]} - ${g.v[0]})), e = document.elementFromPoint(${x}, y); return [y, __ss.name(e), !!e && sc.contains(e), e ? __ss.pins(e) : null]; }), top: slk.top()?.name || null, holding: !!slk.holding(), up: (() => { const out = []; for (let e = sc; e && e !== document.documentElement; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.pointerEvents !== 'auto' || cs.visibility !== 'visible' || e.inert || e.hidden || +cs.opacity < 1) out.push([__ss.name(e), cs.pointerEvents, cs.visibility, e.inert, e.hidden, cs.opacity]); } return out; })() }; })()`))}`);
  const p = [x, y];
  r.p = p;
  await ev('mouseMoved', p);
  await sleep(700);
  await wheel(p, Math.round((g.b[1] + g.b[3]) / 2 - y));
  const at = await untilFast(`(() => { const e = document.elementFromPoint(${x}, ${y}); return e && __ssT.contains(e) ? performance.now() : 0; })()`, 2500);
  if (!at) throw new Error(`his wheel did not bring the target under the pointer: at the point ${await js(`__ss.name(document.elementFromPoint(${x}, ${y}))`)}, the target at ${JSON.stringify(await js('(() => { const b = __ssT.getBoundingClientRect(); return [b.top, b.bottom].map(Math.round); })()'))}, the scroller at ${await js(`${SC}.scrollTop`)}, ${JSON.stringify(g)}, y ${y}`);
  return p;
}

// click: clickWaits at p, then a click at once; what it did.
async function click(p, r) {
  r.clickWaits = Math.round(await js(`slk.clickWaits(${p[0]}, ${p[1]})`));
  await js("(__ss.hits = 0, __ss.log.length = 0, __ssT.addEventListener('click', (e) => { if (e.isTrusted) __ss.hits++; }), 0)");
  const k0 = await js('__ss.toasts.length');
  r.under = await js(`__ss.name(document.elementFromPoint(${p[0]}, ${p[1]}))`);
  r.top = await js("(() => { const t = slk.top(); return t ? [t.name, !!t.el?.()?.contains(__ssT)] : null; })()");
  r.holding = await js('!!slk.holding()');
  page.refusedPress(`still-scrollers (${r.cell}): the cell judges its own press`);
  await ev('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
  await sleep(30);
  await ev('mouseReleased', p, { button: 'left', buttons: 0, clickCount: 1 });
  await sleep(400);
  const g = await js('__ss');
  r.refused = g.toasts.slice(k0).includes(SAID);
  r.hits = g.hits;
  r.log = g.log;
  r.toasts = g.toasts.slice(k0);
  r.after = await js(`[slk.top()?.name || null, __ss.name(document.elementFromPoint(${p[0]}, ${p[1]})), document.getElementById('keyline')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120)]`);
  r.out = r.refused && !r.hits ? 'refused' : r.hits && !r.refused ? 'acted' : r.refused ? 'both' : 'neither';
  await letGo();
}

async function gain(cell, r) {
  const pl = PLACE[cell];
  if (!pl) throw new Error(`no cell ${cell}`);
  await open(pl);
  const SC = `document.querySelector(${JSON.stringify(pl.sc)})`;
  const g = await js(`(() => { const sc = ${SC}; if (!sc || !sc.getClientRects().length) return null; return { pins: __ss.pins(sc), controls: __ss.controls(sc).length, scrolls: sc.scrollHeight > sc.clientHeight + 1 }; })()`);
  if (!g) throw new Error(`no ${pl.sc} drawn: ${JSON.stringify(await js("({ top: slk.top()?.name || null, holding: !!slk.holding(), banner: document.getElementById('held')?.hidden === false ? document.getElementById('held').textContent.replace(/\\s+/g, ' ').trim().slice(0, 160) : null, keyline: document.getElementById('keyline')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120), active: document.activeElement?.id || document.activeElement?.className || null })"))}, posts ${JSON.stringify(s.posts.slice(-6).map((p) => p.type))}`);
  r.pins = g.pins;
  if (!g.controls) throw new Error(`${pl.sc} holds no control`);
  if (pl.copies) {
    // A control inside a label (a radio button) is copied with its label.
    r.copies = await js(`(() => {
      const sc = ${SC}, kind = ${JSON.stringify(pl.kind || ':not(select)')};
      const c0 = __ss.controls(sc).filter((c) => c.matches(kind)).at(-1);
      const l0 = c0.closest('label'), last = l0 && sc.contains(l0) ? l0 : c0;
      let at = last, n = 0;
      while (at.getBoundingClientRect().bottom < innerHeight + 400 && n < 300) {
        const c = last.cloneNode(true);
        c.removeAttribute('id');
        c.dataset.ssCopy = String(++n);
        c.setAttribute('aria-label', 'Copy ' + n);
        at.after(c);
        at = c;
      }
      return n;
    })()`);
    await sleep(600);
    // The copies changed what a layer shows, under his keys: the hold
    // that starts is the test's, and he ends it, as he would.
    await letGo();
    // The copies are no part slk drew: in a layer on a part of slk's (the
    // form) the page holds his first press there, the part showing what
    // he has not approved (holdUnapprovedPress), and ending the hold
    // approves it. So he presses once on the layer's ground first (no
    // control there), and ends the hold if one comes (r.approve).
    const q = await js(`(() => { const sc = ${SC}, v = __ss.vis(sc), b = sc.getBoundingClientRect(); for (let y = v.top + 3; y < v.bottom - 3; y += 4) for (let x = b.left + 2; x < b.left + 40; x += 4) { const e = document.elementFromPoint(x, y); if (e && sc.contains(e) && !slk.acting(e) && !e.closest('input, textarea, select, label')) return [Math.round(x), Math.round(y)]; } return null; })()`);
    if (!q) throw new Error(`no ground in ${pl.sc} to press`);
    page.refusedPress(`still-scrollers (${r.cell}): his press on the layer's ground, held when the copies are not approved`);
    await ev('mouseMoved', q);
    await ev('mousePressed', q, { button: 'left', buttons: 1, clickCount: 1 });
    await ev('mouseReleased', q, { button: 'left', buttons: 0, clickCount: 1 });
    await sleep(400);
    r.approve = await js('!!slk.holding()');
    await letGo();
    if (!(await js(`!!${SC}?.getClientRects().length`))) throw new Error(`${pl.sc} closed at the press on its ground`);
  }
  if (!(await js(`${SC}.scrollHeight > ${SC}.clientHeight + 1`))) throw new Error(`${pl.sc} holds too little to scroll`);
  r.target = await js(PAST(SC, pl.kind));
  if (!r.target) throw new Error('no control past the window');
  await click(await bring(SC, r), r);
}

async function nestedInner(r) {
  await js(`(() => {
    const box = document.createElement('div');
    box.id = 'ss-nest';
    box.style.cssText = 'position: sticky; top: 0; z-index: 2; background: #222; padding: 6px';
    box.innerHTML = '<div id="ss-inner">' + Array.from({ length: 30 }, (_, i) => '<p><button type="button">Stand ' + (i + 1) + '</button></p>').join('') + '</div>';
    // The page's policy drops a style written in markup; one set through
    // the element's style stands.
    box.firstChild.style.cssText = 'max-height: 560px; overflow-y: auto';
    chanStream.prepend(box);
    return 0;
  })()`);
  await sleep(800);
  const SC = "document.getElementById('ss-inner')";
  r.pins = await js(`__ss.pins(${SC})`);
  r.target = await js(PAST(SC));
  if (!r.target) throw new Error('no button past the window');
  await click(await bring(SC, r), r);
}

async function pickerSticky(r) {
  await open(PLACE.jump);
  const SC = "document.querySelector('.jump-shade .jump-rows')";
  await js(`(() => {
    const sec = document.createElement('div');
    sec.id = 'ss-sec';
    sec.innerHTML = Array.from({ length: 30 }, (_, i) => '<p>Pier ' + (i + 1) + '</p>').join('') + '<div><button type="button" id="ss-pin">Pinned</button></div>';
    for (const p of sec.querySelectorAll('p')) p.style.cssText = 'margin: 0; padding: 8px 16px';
    sec.lastChild.style.cssText = 'position: sticky; bottom: 0; z-index: 2; background: #222; padding: 6px';
    sec.querySelector('#ss-pin').style.cssText = 'display: block; height: 40px';
    ${SC}.append(sec);
    return 0;
  })()`);
  await sleep(800);
  // The section's top 8 px under the view, in one script scroll.
  await js(`(() => { const sc = ${SC}, v = __ss.vis(sc), b = document.getElementById('ss-sec').getBoundingClientRect(); sc.scrollTop += b.top - (v.bottom + 8); window.__ssT = document.getElementById('ss-pin'); return 0; })()`);
  await sleep(1000);
  const g = await js(`(() => { const sc = ${SC}, v = __ss.vis(sc), b = __ssT.getBoundingClientRect(); return { v: [v.top, v.bottom].map(Math.round), b: [b.left, b.top, b.right, b.bottom].map(Math.round), rec: !!records.get(__ssT), max: sc.scrollHeight - sc.clientHeight - sc.scrollTop }; })()`);
  r.before = g;
  if (g.rec || g.b[1] < g.v[1]) throw new Error(`the button is in view or has a record: ${JSON.stringify(g)}`);
  if (g.max < 60) throw new Error(`the rows cannot scroll 60 px more: ${JSON.stringify(g)}`);
  // The button sticks with its box's bottom on the rows' view: the pointer
  // 12 px over that, in the button's column; his wheel of 60 px brings the
  // section's top into view and the button, stuck, under the pointer.
  // The lowest place in the button's column, 12 px or more over the
  // rows' view bottom, that lands on the rows (the key line may lie over
  // their last pixels).
  const x = Math.round((g.b[0] + g.b[2]) / 2);
  const p = [x, await js(`(() => { const sc = ${SC}; for (let y = ${g.v[1]} - 12; y > ${g.v[0]} + 1; y -= 2) { const e = document.elementFromPoint(${x}, y); if (e && sc.contains(e)) return y; } return null; })()`)];
  if (p[1] == null) throw new Error("no place in the button's column lands on the rows");
  r.p = p;
  r.atRest = await js(`__ss.name(document.elementFromPoint(${p[0]}, ${p[1]}))`);
  await ev('mouseMoved', p);
  await sleep(700);
  await wheel(p, 60);
  if (!(await untilFast(`(() => { const e = document.elementFromPoint(${p[0]}, ${p[1]}); return !!e && __ssT.contains(e); })()`, 2500))) throw new Error(`the stuck button did not come under the pointer: at the point ${await js(`__ss.name(document.elementFromPoint(${p[0]}, ${p[1]}))`)}, the button at ${JSON.stringify(await js('(() => { const b = __ssT.getBoundingClientRect(); return [b.top, b.bottom].map(Math.round); })()'))}, ${JSON.stringify(g)}`);
  await click(p, r);
}

const rows = [];
for (let rep = 0; rep < REPS; rep++) {
  for (const cell of CELLS) {
    const r = { cell, rep };
    try {
      await fresh();
      await js(HELP);
      if (cell === 'nested-inner') await nestedInner(r);
      else if (cell === 'picker-sticky') await pickerSticky(r);
      else await gain(cell, r);
    } catch (e) {
      r.error = String(e).slice(0, 1500);
      await letGo().catch(() => {});
    }
    console.log('INFO', JSON.stringify(r));
    rows.push(r);
  }
}
for (const cell of CELLS) {
  const rs = rows.filter((r) => r.cell === cell);
  const row = scrollers.find((x) => x.cells?.includes(cell));
  if (cell === 'picker-sticky') check("picker-sticky: his wheel brings a section of Jump's rows into view whose box sticky at the rows' bottom, never in view, shows stuck under his resting pointer: the sticky box inside the scroller that scrolled says nothing of how its button came, and a click at once does nothing and says why", rs.every((r) => !r.error && r.out === 'refused'), rs);
  else check(`${cell}: in ${row ? `${row.css}'s ${row.rule}` : 'a scroller in a box sticky in the channel\'s stream, its own scroll'}, his wheel alone brings a control never in view under his resting pointer: clickWaits 0, and a click at once acts`, rs.every((r) => !r.error && r.out === 'acted' && r.clickWaits === 0), rs);
}
done();
