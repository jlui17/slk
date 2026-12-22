// press-commit: slk's commit while his press is down (page.js, restOf).
// No layer and one layer of each kind (a question, a menu, the workspace
// list, the status menu, a picker, a view's question, an app's form), a
// press with the mouse on each kind of target (the channel's box, the
// reply box, a channel link, a message's text, a reaction, a Block Kit
// button, a list row, the top
// layer's own first control), and a commit of slk's 120 ms into the
// press, of each kind: another person's message in the thread, in the
// channel out of view (the stream scrolled up from its bottom), at the
// channel's end with the stream at its bottom, someone typing in the
// thread (the typing line), a mention count on another list row, a
// reaction count in the thread, an edit in the
// thread, the answer to his own request (his reaction, sent before the
// press), slk switching the channel, slk closing the thread, and the
// press's target removed. Under a layer over a list or a stream (the
// workspaces, the status menu, More, the picker, a question), his press on
// the layer's own control also meets a commit to another row of that list
// (another workspace's unread mark, another draft), which gives what no
// commit gives, and one that changes what the layer is about (the current
// workspace renamed, his presence, the draft edited), which holds with
// its cause or refuses. An edit of the message the layer was opened for
// is no change for the layer, which acts on the message by its name: it
// is judged as any other commit (More and the picker act as with no
// commit; a question lives in its message, so a press on it is refused
// once when slk draws the message anew under it). The button goes up 400 ms into the press, then
// he presses j. The control for each cell is the same press with no
// commit, from the same start.
// The rule: what his pointerdown did is his; the commit is judged as one
// after an act of his. One that did not change his place or his target
// gives what no commit gives; one that moved slk's place (its counter)
// holds, with its cause; one that moved or removed what he pressed (what
// lies under the point at his release is not what lay there at his
// pointerdown) is refused with "The page moved. Click again." and sends
// nothing. Nothing differs from the control in silence: a cell that lands
// elsewhere than its control says so (a toast or a hold).
// A refused press under a layer that stays open leaves his keys, after
// j, where the same commit with no press leaves them.
// A cell that differs from its control only in where the cursor lands
// is run again with the commit right after the release: the commit may
// have drawn anew what the control's cursor went to.
// Each cell starts on a reloaded page and asserts its start (the layers
// open, the cursor, the selections, the scroll places); one elsewhere
// fails as "wrong start". Invented content, the stub of layers/setup.mjs.
// PC_LAYERS (comma; all: every layer the walks open), PC_TARGETS,
// PC_COMMITS, PC_INPUTS (split by |; mouse|finger adds the finger's press).
// One layer of each kind: the other layers of a kind take the press the
// same way. The mouse: the reader uses one.
import { check, done, deadlineIn, sleep, fixture } from './lib.mjs';
import fs from 'node:fs';
import { reset, caughtUp, reload } from './holdwalk/table.mjs';
import { layers, page, js, s, state, isOpen, parts, P, M } from './layers/setup.mjs';

deadlineIn(+(process.env.PC_DEADLINE || 12_000_000));
state.refuse = () => false;
const W = 1440, H = 900;
const only = (k, all) => (process.env[k] ? all.filter((x) => process.env[k].split('|').includes(x)) : all);
const onlyLayers = process.env.PC_LAYERS ? process.env.PC_LAYERS.split(',') : null;
class NA extends Error {}
const QUIET = new Set(['older', 'seen', 'look', 'typing', 'read', 'draft', 'draft-preview', 'emoji-list', 'forward-list', 'message-more', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list']);
const MOVED = 'The page moved. Click again.';

// ---------- Content ----------
const art = (id, who, body) => `<article class="msg" id="${id}"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body">${body}</div></div></article>`;
// Another person's message in the thread, there from the start: the edit
// and the reaction count change it.
const OTHER_ID = 'm-1796299900.000100';
const other = ({ edited = false, count = 2 } = {}) => art(OTHER_ID, 'Dario Whitlock', `<p>${edited ? 'The dock gate is fixed, and the crane at stand 8 is serviced on Monday morning before the shift.' : 'The dock gate is fixed.'}</p><div class="reacts"><button type="button" class="react" data-emoji="thumbsup" title=":thumbsup:" aria-pressed="false"><span class="emoji">👍</span>${count}</button></div>`);
const THREAD_NEW = art('m-1796299960.000100', 'Ana Ruiz', '<p>Agreed, ship it Friday.</p>');
const CHAN_NEW = art('c-990.0', 'Ana Ruiz', '<p>Stand 4 is clear now.</p>');
const base = () => ({ thread: other() });
// The channel list, its payments row's mention count raised by one.
const LIST = fs.readFileSync(fixture('merged', 'nothread', 'list.html'), 'utf8');
const MENTION_FROM = '<span class="nm">payments</span><span class="pill" aria-label="2 mentions">2</span>';
if (!LIST.includes(MENTION_FROM)) throw new Error('the list fixture has no payments row with 2 mentions');
const LIST_MORE = LIST.replace(MENTION_FROM, '<span class="nm">payments</span><span class="pill" aria-label="3 mentions">3</span>');
// Four plain messages at the channel's end, so the channel scrolls (setup
// up): no link, reaction or button among them.
const FILLER = [1, 2, 3, 4].map((i) => art(`c-985.${i}`, 'Lee Park', `<p>Dock log ${i}: the morning count is in, nothing out of place at the gate or the racks.</p>`)).join('');

// ---------- What the page shows ----------
const here = () => js(`(() => { const a = document.activeElement; const t = slk.top(); const b = document.getElementById('held'); const sc = (q) => { const s = document.querySelector(q); return !s ? 'none' : s.scrollTop + s.clientHeight >= s.scrollHeight - 4 ? 'at its bottom' : 'up from its bottom'; }; const ofMsg = (el) => (el ? el.closest?.('article.msg')?.id || el.dataset?.of || '' : ''); return { open: slk.layers.filter((l) => l.open()).map((l) => l.name), of: Object.fromEntries(slk.layers.filter((l) => l.open()).map((l) => [l.name, ofMsg(l.el?.())])), top: t?.name || '', on: !a || a === document.body ? 'the body' : a.tagName + (a.id ? '#' + a.id : '') + (a.closest('#col-chan') ? ' (channel)' : a.closest('#col-main') ? ' (thread)' : ''), held: slk.holding(), cause: slk.holding() ? b?.dataset?.cause || '' : '', banner: slk.holding() && b ? b.textContent.replace(/\\s+/g, ' ').trim().slice(0, 200) : '', chan: document.querySelector('#col-chan article.msg.sel')?.id || '', main: document.querySelector('#col-main article.msg.sel')?.id || '', chanScroll: sc('#chan-stream'), pressOn: slk.pressOn?.() ?? null }; })()`);
const startOf = async () => { const h = await here(); return JSON.stringify([h.open, h.top, h.on, h.chan, h.main, h.held, h.chanScroll]); };
const spy = () => js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
// What a press at x, y acts on: the control there, or the stream message
// its click selects (page.js, pressOn); its identity, its message and box.
// At the pointerdown (down) it notes the element; later it says whether
// the element there now is that one (same).
const targetAt = (xy, down = false) => js(`(() => { const e = document.elementFromPoint(${xy[0]}, ${xy[1]}); const t = e && (slk.acting(e) || e.closest('.stream-in article.msg') || e.closest('textarea')); if (${down}) window.__pressed = t; if (!t) return null; const b = t.getBoundingClientRect(); return { same: t === window.__pressed, id: t.matches('article.msg') ? 'msg ' + t.id : t.tagName === 'TEXTAREA' ? 'box ' + (t.closest('#col-chan') ? 'channel' : 'thread') : slk.identity(t), msg: t.closest('article.msg')?.id || '', box: [b.left, b.top, b.right, b.bottom].map(Math.round) }; })()`);
const pressedGone = () => js('!window.__pressed?.isConnected');
// Whether the pressed element was taken out of the page while the button
// was down, even if put back (a redraw of its message moved it into the
// new one): Chrome sends no click there, so the press's own end must say
// so, as for an element that went. Its ancestors at the pointerdown are
// noted, so a removal is known whatever the element is in by then.
const watchPressed = () => js(`(() => { window.__pressedOut = false; window.__pressObs?.disconnect(); const p = window.__pressed; if (!p) return 0; const anc = []; for (let n = p; n; n = n.parentNode) anc.push(n); window.__pressObs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.removedNodes) if (anc.includes(n)) window.__pressedOut = true; }); window.__pressObs.observe(document.documentElement, { childList: true, subtree: true }); return 0; })()`);
const pressedOut = () => js('(window.__pressObs?.takeRecords().forEach((m) => { for (const n of m.removedNodes) if (n === window.__pressed || n.contains?.(window.__pressed)) window.__pressedOut = true; }), window.__pressObs?.disconnect(), !!window.__pressedOut)');
// PC_TRACE=1: each trusted pointer, mouse, click, focus and key event at
// the window's capture, the toasts, and the stack of each focusin and
// toast (what moved the cursor, what said it), for reading a cell.
const TRACE = process.env.PC_TRACE === '1';
const traceOn = () => js(`(() => { window.__tr = []; if (window.__trOn) return 0; window.__trOn = 1; const nm = (t) => !t || !t.tagName ? String(t && t.nodeName) : t.tagName + (t.id ? '#' + t.id : '') + (typeof t.className === 'string' && t.className ? '.' + t.className.split(' ')[0] : ''); const st = () => (new Error().stack || '').split('\\n').slice(2, 12).map((l) => l.trim().replace(/\\(.*\\/assets\\//, '(').replace(/^at /, '')).join(' < '); for (const ty of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'focusin', 'keydown']) addEventListener(ty, (e) => { if (!e.isTrusted) return; window.__tr.push([Math.round(performance.now()), ty, nm(e.target), 'top ' + (slk.top?.()?.name || '-'), 'on ' + nm(document.activeElement), ty === 'focusin' ? st() : ''].join(' ')); }, true); const t = slk.toast; slk.toast = (...a) => (window.__tr.push(Math.round(performance.now()) + ' TOAST ' + a[0] + ' ' + st()), t.apply(slk, a)); const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); for (const q of ['#chan-stream', '#stream']) { const cs = document.querySelector(q); if (!cs) continue; Object.defineProperty(cs, 'scrollTop', { get() { return d.get.call(this); }, set(v) { window.__tr.push(Math.round(performance.now()) + ' SET ' + q + ' scrollTop ' + Math.round(d.get.call(this)) + ' -> ' + Math.round(v) + ' ' + st()); d.set.call(this, v); }, configurable: true }); cs.addEventListener('scroll', () => window.__tr.push(Math.round(performance.now()) + ' scroll ' + q + ' ' + Math.round(cs.scrollTop))); } const pe = () => slk.pressedEl?.(); const hit = (n) => { const on = pe(); return on && n && (n === on || n.contains?.(on)); }; const wrap = (proto, name, pick) => { const f = proto[name]; proto[name] = function (...a) { const ns = pick(this, a); if (ns.some(hit)) window.__tr.push(Math.round(performance.now()) + ' DETACH ' + name + ' ' + nm(this) + ' ' + st()); return f.apply(this, a); }; }; wrap(Element.prototype, 'remove', (t) => [t]); wrap(Node.prototype, 'removeChild', (t, a) => [a[0]]); wrap(Element.prototype, 'replaceChildren', (t) => [...t.childNodes]); wrap(Element.prototype, 'append', (t, a) => a); wrap(Element.prototype, 'prepend', (t, a) => a); wrap(Element.prototype, 'after', (t, a) => a); wrap(Element.prototype, 'before', (t, a) => a); wrap(Element.prototype, 'replaceWith', (t) => [t]); wrap(Node.prototype, 'appendChild', (t, a) => [a[0]]); wrap(Node.prototype, 'insertBefore', (t, a) => [a[0]]); return 0; })()`);

// ---------- Targets ----------
// A point on the target, 12 px clear of the top layer's box, inside the
// stream's view; text: on no control.
const pointOn = (q, { text = false } = {}) => js(`(() => { const l = slk.top?.()?.el?.(); const L = l?.getBoundingClientRect(); for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.top < 60 || r.bottom > innerHeight - 30) continue; const st = e.closest('.stream')?.getBoundingClientRect(); for (const fx of [0.15, 0.5, 0.85]) { const x = Math.round(r.left + r.width * fx), y = Math.round(r.top + Math.min(r.height / 2, 9)); if (st && (y < st.top + 6 || y > st.bottom - 6)) continue; if (L && L.width && x > L.left - 12 && x < L.right + 12 && y > L.top - 12 && y < L.bottom + 12) continue; const at = document.elementFromPoint(x, y); if (!at || !(e === at || e.contains(at)) || (l && l.contains(at))) continue; if (${text} && slk.acting(at)) continue; return [x, y]; } } return null; })()`);
const layerControl = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const b of el.querySelectorAll('button, a[href], input, textarea')) { if (slk.acting(b) !== b || b.disabled) continue; const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); if (h && (b === h || b.contains(h))) return [x, y]; } return null; })()`);
const TARGETS = {
  "the channel's box": { box: true, at: () => pointOn('#col-chan textarea') },
  'the reply box': { box: true, at: () => pointOn('#col-main textarea') },
  'a channel link': { at: () => pointOn('#col-chan .stream-in article.msg .body a[href]') },
  "a message's text": { at: () => pointOn('#col-chan .stream-in article.msg .body p', { text: true }) },
  'a reaction': { at: () => pointOn('#col-chan .stream-in article.msg .reacts .react') },
  'a Block Kit button': { at: () => pointOn('#col-chan .stream-in article.msg button.btn') },
  // Another conversation's row: payments has its own mention count.
  'a list row': { at: () => pointOn('#list .lrow[data-id="C2"] .nm') },
  "the top layer's own first control": { inLayer: true, at: layerControl },
};

// ---------- Setups and commits ----------
// A setup is the start both the commit and its control press from.
const SETUPS = {
  base: { name: 'the stream at its bottom' },
  // The channel's stream scrolled up from its bottom: its end is below
  // the screen.
  up: { name: 'four more messages at the channel\'s end, the channel scrolled up from its bottom by its last message and 20 px', before: async () => {
    state.extra = { ...base(), channel: FILLER };
    s.push('channel', { by: '' });
    await caughtUp();
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  }, after: async () => {
    const ok = await js("(() => { const s = document.querySelector('#chan-stream'); const ms = s.querySelectorAll('article.msg'); const h = ms[ms.length - 1]?.getBoundingClientRect().height || 0; const up = Math.ceil(h + 20); if (s.scrollHeight - s.clientHeight < up) return false; s.scrollTop = s.scrollHeight - s.clientHeight - up; return true; })()");
    if (!ok) throw new NA('the channel does not scroll by its last message');
  } },
  // His reaction sent before the press, its answer to come.
  asked: { name: 'his 👀 sent before the press, not answered yet', before: async (c) => {
    const xy = await pointOn('#col-chan [id="c-5.0"] .reacts .react');
    if (!xy) throw new NA('no 👀 on screen to send');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1], button: 'none', buttons: 0 });
    await sleep(450);
    const n0 = s.posts.length;
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: xy[0], y: xy[1], button: 'left', buttons: 1, clickCount: 1 });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xy[0], y: xy[1], button: 'left', buttons: 0, clickCount: 1 });
    await sleep(250);
    const p = s.posts.slice(n0).find((x) => x.type === 'react');
    if (!p) throw new Error('wrong start: his 👀 was not sent');
    c.asked = p.id;
  } },
};
// Each commit: its setup, what it does, and how the page shows it landed.
const COMMITS = {
  "another person's message in the thread": { setup: 'base', run: () => { state.extra = { ...base(), thread: other() + THREAD_NEW }; s.push('thread', { by: '' }); }, landed: "!!document.getElementById('m-1796299960.000100')" },
  "another person's message in the channel, out of view": { setup: 'up', run: () => { state.extra = { ...base(), channel: FILLER + CHAN_NEW }; s.push('channel', { by: '' }); }, landed: "!!document.getElementById('c-990.0')" },
  "another person's message at the channel's end, the stream at its bottom": { setup: 'base', run: () => { state.extra = { ...base(), channel: CHAN_NEW }; s.push('channel', { by: '' }); }, landed: "!!document.getElementById('c-990.0')" },
  'someone typing in the thread (the typing line)': { setup: 'base', run: () => { state.live = 'Ana Ruiz is typing…'; s.push('live', { by: '' }); }, landed: "[...document.querySelectorAll('.live-line')].some((l) => !l.hidden && /typing/.test(l.textContent))" },
  "a mention count on another list row": { setup: 'base', run: () => { state.list = LIST_MORE; s.push('list', { by: '' }); }, landed: `document.querySelector('#list .lrow[data-id="C3"] .pill')?.textContent === '3'` },
  'a reaction count in the thread': { setup: 'base', run: () => { state.extra = { ...base(), thread: other({ count: 3 }) }; s.push('thread', { by: '' }); }, landed: `/3/.test(document.getElementById('${OTHER_ID}')?.querySelector('.react')?.textContent || '')` },
  'an edit in the thread': { setup: 'base', run: () => { state.extra = { ...base(), thread: other({ edited: true }) }; s.push('thread', { by: '' }); }, landed: `/Monday/.test(document.getElementById('${OTHER_ID}')?.textContent || '')` },
  'the answer to his own request (his 👀)': { setup: 'asked', run: (c) => { state.eyes = true; state.outcomes = state.outcomes.map((o) => (o[0] === c.asked ? [o[0], 'done'] : o)); s.push('channel', 'outcomes', { by: c.asked }); }, landed: `document.getElementById('c-5.0')?.querySelector('.react')?.getAttribute('aria-pressed') === 'true'` },
  'slk switches the channel': { setup: 'base', place: true, run: () => { Object.assign(state, { conv: 'C2' }); s.push('list', 'channel', 'channel-head', 'channel-box', { by: '' }); }, landed: "!document.getElementById('c-5.0')" },
  'slk closes the thread': { setup: 'base', place: true, run: () => { state.thread = false; s.push('head', 'thread', 'box', { by: '' }); }, landed: `!document.getElementById('${OTHER_ID}')` },
  "the press's target removed": { setup: 'base', removes: true, run: (c) => { state.drop.add(c.msg); s.push('channel', 'thread', { by: '' }); }, landed: (c) => `!document.getElementById(${JSON.stringify(c.msg)})` },
  // A layer over a list or a stream, his press on its own control. Another
  // row of the list the layer lies over (otherRow) gives what no commit
  // gives; a change of what the layer is about (openedFor) holds or
  // refuses; an edit of the message it was opened for is judged as any
  // other commit. Each runs under its layer kinds alone, on the layer's
  // control.
  'another workspace gets unread messages (its row in the workspace list)': { setup: 'base', otherRow: true, layers: ['workspaces'], run: () => { state.parts.workspaces = () => parts.workspaces().replace('class="wsrow" tabindex="-1" data-team="T3"', 'class="wsrow unread" tabindex="-1" data-team="T3"'); s.push('workspaces', { by: '' }); }, landed: `!!document.querySelector('.ws-menu .wsrow.unread[data-team="T3"]')` },
  'another draft edited in the Drafts view': { setup: 'base', otherRow: true, layers: ['view-question'], run: () => { state.parts['view-drafts'] = () => parts['view-drafts']().replace('once staging is green</p>', 'once staging is green, then the docs</p>'); s.push('view-drafts', { by: '' }); }, landed: `/then the docs/.test(document.querySelector('.vin [data-key="Dr2"]')?.textContent || '')` },
  'the current workspace renamed (its row in the workspace list)': { setup: 'base', openedFor: true, layers: ['workspaces'], run: () => { state.parts.workspaces = () => parts.workspaces().replace('>Tidewater Bikes</span>', '>Tidewater Bikes North</span>'); s.push('workspaces', { by: '' }); }, landed: "[...document.querySelectorAll('.wsrow .nm')].some((n) => n.textContent === 'Tidewater Bikes North')" },
  'slk sets him away (the status menu\'s own rows)': { setup: 'base', openedFor: true, layers: ['presence'], run: () => { state.parts.presence = () => fs.readFileSync(fixture('presence', 'away.html'), 'utf8'); s.push('presence', { by: '' }); }, landed: `document.querySelector('.me-row[aria-current="true"]')?.dataset.kind === 'away'` },
  'an edit of the message the layer was opened for': { setup: 'base', layers: ['more', 'react', 'delete'], run: (c) => { const [from, to] = c.layer === 'delete' ? ['Totals for both weeks, to compare.', 'Totals for both weeks, to compare, and week 47.'] : ['again overnight. Log attached.', 'again overnight. Log attached, Pier Nine too.']; state.parts.thread = () => parts.thread().replace(from, to); s.push('thread', { by: '' }); }, landed: (c) => `/week 47|Pier Nine too/.test(document.getElementById('m-${c.layer === 'delete' ? M : P}')?.textContent || '')` },
  'an edit of the draft the question was opened for': { setup: 'base', openedFor: true, layers: ['view-question'], run: () => { state.parts['view-drafts'] = () => parts['view-drafts']().replace('the pier names wrap</p>', 'the pier names wrap at 90%</p>'); s.push('view-drafts', { by: '' }); }, landed: `/at 90%/.test(document.querySelector('.vin [data-key="Dr1"]')?.textContent || '')` },
};
const LAYER_CONTROL = "the top layer's own first control";
// The commits a cell under layer l on target tn runs.
const commitsFor = (l, tn, names) => names.filter((cn) => !COMMITS[cn].layers || (COMMITS[cn].layers.includes(l) && tn === LAYER_CONTROL));
const noPressCommitsFor = (l, names) => names.filter((cn) => !COMMITS[cn].layers || COMMITS[cn].layers.includes(l));

// ---------- A cell ----------
const mouse = (type, xy, buttons) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
const touch = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const keyJ = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j', unmodifiedText: 'j' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74 });
};
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
const declared = {};
async function fresh(l, setup, c, input) {
  await closeOtherTabs();
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  // The stub's state goes back to the start before the reload, so that
  // what the last cell's commit put in (a message at the channel's end)
  // is not drawn again: the reset draws again every part pushed since.
  state.drop = new Set();
  state.eyes = false;
  state.live = '';
  state.list = null;
  state.parts = {};
  state.extra = base();
  await reload();
  await reset({ thread: true, w: W });
  s.push('thread', { by: '' });
  await caughtUp();
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  await sleep(450);
  if (SETUPS[setup].before) await SETUPS[setup].before(c);
  await l.open();
  await caughtUp();
  await sleep(150);
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  if (l.name !== 'no layer' && !(await isOpen(l.name))) throw new Error(`wrong start: ${l.name} did not open`);
  if (SETUPS[setup].after) {
    await SETUPS[setup].after(c);
    if (l.name !== 'no layer' && !(await isOpen(l.name))) throw new NA(`the ${l.name} closes as the channel scrolls up`);
  }
  // A finger's touch is on before the still time: turning it on may lay
  // the page out again. The still time counts from the frame that shows
  // the setup's last move (the page dates a move by it), so it starts
  // after that frame: else a control the press is judged on that the
  // still wait below does not ask about (one Chrome puts a tap on beside
  // its point) is still short of it.
  if (input === 'finger') await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const [, shown] = await js('Promise.all([slk.seenPaint?.(), new Promise((r) => requestAnimationFrame((t) => requestAnimationFrame(() => r(t))))])');
  await sleep(450); // past the still time: what he presses has not just moved
  if (await js('slk.holding()')) throw new Error('wrong start: a hold stands');
  const st = await startOf();
  const k = `${l.name} / ${setup}`;
  declared[k] ??= st;
  if (st !== declared[k]) throw new Error(`wrong start: ${st}, declared ${declared[k]}`);
  return shown;
}
// A press refused at the start whose pointerdown went to a control beside
// its point (a finger's tap Chrome put on a control beside it, its touch
// adjustment) missed its moment: the still wait asked about what lies at
// the point. The page's toast at that pointerdown names the control it
// judged (judged). The cell tries again, up to 4 times, and fails with
// that text after the fourth.
const BESIDE = 'which the still wait did not ask about';
const judgeOn = () => js("(() => { window.__judged = null; if (!window.__judgeWrap) { window.__judgeWrap = 1; const own = slk.toast; slk.toast = function (...a) { const e = window.event; if (e?.type === 'pointerdown' && !window.__judged) window.__judged = e.target; return own.apply(this, a); }; } return 0; })()");
const judged = (xy) => js(`(() => { const nm = (t) => t.tagName + (typeof t.className === 'string' && t.className ? '.' + t.className.split(' ')[0] : ''); const on = window.__judged; const at = document.elementFromPoint(${xy[0]}, ${xy[1]}); return on && at && on !== at && !on.contains(at) ? nm(on) + ' beside the point (on ' + nm(at) + ')' : ''; })()`);
const missed = { tries: 0, cells: 0 };
async function one(...args) {
  const errors = [];
  for (;;) {
    const r = await oneTry(...args);
    if (!r.error?.includes(BESIDE) || errors.length === 3) {
      if (errors.length) {
        r.missed = errors;
        missed.tries += errors.length;
        missed.cells++;
      }
      return r;
    }
    errors.push(r.error);
  }
}
// later: the commit comes right after the release instead (the control
// for a landing the commit itself changes, below).
async function oneTry(l, tn, input, cn, setup, { later = false } = {}) {
  const r = { layer: l.name, target: tn, input, commit: cn || 'none (control)', setup, later };
  const t = TARGETS[tn];
  const c = cn ? COMMITS[cn] : null;
  const ctx = { layer: l.name };
  try {
    if (t.inLayer && l.name === 'no layer') throw new NA('no layer is open');
    if (c?.removes && t.box) throw new NA('slk removes no box');
    r.shown = await fresh(l, setup, ctx, input);
    let xy = await t.at();
    if (!xy) throw new NA(`no ${tn} on screen clear of the layer`);
    xy = xy.slice(0, 2);
    r.down0 = await targetAt(xy, true);
    if (!r.down0) throw new NA(`nothing that acts at the point of ${tn}`);
    ctx.msg = r.down0.msg;
    if (c?.removes && !ctx.msg) throw new NA('the target is in no message');
    await spy();
    const n0 = s.posts.length;
    const tabs0 = (await page.tabs()).length;
    r.before = await here();
    r.lastChan = await js("[...document.querySelectorAll('#col-chan article.msg')].pop()?.id || ''");
    if (TRACE) await traceOn();
    if (input === 'mouse') {
      await mouse('mouseMoved', xy, 0);
      await sleep(450);
    }
    // What he presses has stood still long enough for a press on it to
    // act (slk.clickWaits, the page's own still rule): a busy host lays
    // the page out late after the setup's scroll.
    if ((await page.untilClickActs(xy)).left) throw new Error(`wrong start: ${tn} never stood still`);
    await watchPressed();
    // The press's own time, for its margin: how long after the frame that
    // showed the setup's last move (r.shown) it came.
    await js("(window.__downAt = null, addEventListener('pointerdown', (e) => { window.__downAt = e.timeStamp; }, { capture: true, once: true }), 0)");
    await judgeOn();
    try {
      if (input === 'finger') await touch('touchStart', [xy]);
      else await mouse('mousePressed', xy, 1);
    } catch (e) {
      const beside = /press refused at the start/.test(e.message) ? await judged(xy) : '';
      throw beside ? new Error(`${e.message}; its pointerdown went to ${beside}, ${BESIDE}`) : e;
    }
    const t0 = Date.now();
    await sleep(120);
    const downAt = await js('window.__downAt');
    if (downAt !== null && r.shown != null) r.margin = Math.round(downAt - r.shown);
    r.down = await here();
    if (c && !later) {
      c.run(ctx);
      const landed = typeof c.landed === 'function' ? c.landed(ctx) : c.landed;
      for (let i = 0; i < 50 && !(await js(landed)); i++) await sleep(5);
      r.landed = await js(landed);
    }
    for (let left = 400 - (Date.now() - t0); left > 0; left = 400 - (Date.now() - t0)) await sleep(Math.min(left, 50));
    if (c && !later && !r.landed) throw new Error('the commit did not land while the button was down');
    r.downLate = await here();
    r.up0 = await targetAt(xy);
    r.gone = await pressedGone();
    r.out = await pressedOut();
    if (input === 'finger') await touch('touchEnd', []);
    else await mouse('mouseReleased', xy, 0);
    if (c && later) {
      c.run(ctx);
      const landed = typeof c.landed === 'function' ? c.landed(ctx) : c.landed;
      for (let i = 0; i < 50 && !(await js(landed)); i++) await sleep(5);
      r.landed = await js(landed);
      if (!r.landed) throw new Error('the commit did not land after the release');
    }
    await sleep(500);
    await caughtUp();
    r.released = await here();
    r.toasts = await js('window.__toasts.slice()');
    r.sent = s.posts.slice(n0).filter((p) => !QUIET.has(p.type)).map((p) => p.type);
    r.tabs = (await page.tabs()).length - tabs0;
    await closeOtherTabs();
    await spy();
    await keyJ();
    await sleep(400);
    await caughtUp();
    r.afterJ = await here();
    r.toastsJ = await js('window.__toasts.slice()');
    if (TRACE) r.trace = await js('window.__tr');
  } catch (e) {
    if (e instanceof NA) r.na = e.message;
    else r.error = String(e.stack || e).slice(0, 300);
  }
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 }).catch(() => {});
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
  console.log('INFO', JSON.stringify(r).slice(0, TRACE ? 200000 : 3000));
  return r;
}

// The same start and commit with no press at all, then j: where a refused
// press under a layer that stays open leaves his keys (the page put the
// cursor back in the layer, and the layer gives it back on close to where
// it was before the press).
async function noPress(l, cn, setup) {
  const r = { layer: l.name, commit: cn || 'none (control)', setup };
  const c = cn ? COMMITS[cn] : null;
  const ctx = { layer: l.name };
  try {
    await fresh(l, setup, ctx, 'mouse');
    await spy();
    await sleep(120);
    if (c) {
      c.run(ctx);
      const landed = typeof c.landed === 'function' ? c.landed(ctx) : c.landed;
      for (let i = 0; i < 50 && !(await js(landed)); i++) await sleep(5);
      if (!(await js(landed))) throw new Error('the commit did not land');
    }
    await sleep(780);
    await caughtUp();
    r.released = await here();
    await keyJ();
    await sleep(400);
    await caughtUp();
    r.afterJ = await here();
  } catch (e) {
    if (e instanceof NA) r.na = e.message;
    else r.error = String(e.stack || e).slice(0, 300);
  }
  console.log('INFO', JSON.stringify({ noPress: true, ...r }).slice(0, 3000));
  return r;
}

// One layer of each kind, and every layer a commit below is for.
const LAYER_KINDS = ['delete', 'more', 'workspaces', 'presence', 'react', 'view-question', 'form'];
const settings = [{ name: 'no layer', open: async () => {} }, ...layers].filter((l) => (onlyLayers ? onlyLayers.includes('all') || onlyLayers.includes(l.name) : l.name === 'no layer' || LAYER_KINDS.includes(l.name)));
// onlyCursorDiffers: the cell and its control agree in all but where the
// cursor is after the release and after j.
const onlyCursorDiffers = (r) => {
  const k = (x) => x && JSON.stringify([x.open, x.held, x.chan, x.main]);
  const c = r.control;
  return !COMMITS[r.commit]?.place && r.released.on !== c.released.on && k(r.released) === k(c.released) && JSON.stringify(r.sent) === JSON.stringify(c.sent) && r.tabs === c.tabs && JSON.stringify(r.toasts) === JSON.stringify(c.toasts) && !r.afterJ.held && !c.afterJ.held;
};
// A layer named (in PC_LAYERS or LAYER_KINDS) that the walks do not open
// would run nothing.
const unknownLayers = (onlyLayers || LAYER_KINDS).filter((n) => n !== 'all' && !settings.some((l) => l.name === n));
const rows = [];
const noPresses = new Map(); // `${layer} / ${commit}` -> its no-press row
for (const l of settings) {
  if (l.name !== 'no layer') {
    const commits = only('PC_COMMITS', Object.keys(COMMITS));
    noPresses.set(`${l.name} / `, await noPress(l, '', 'base'));
    for (const cn of noPressCommitsFor(l.name, commits).filter((x) => !COMMITS[x].removes)) noPresses.set(`${l.name} / ${cn}`, await noPress(l, cn, COMMITS[cn].setup));
  }
  for (const tn of only('PC_TARGETS', Object.keys(TARGETS))) {
    for (const input of (process.env.PC_INPUTS || 'mouse').split('|')) {
      const commits = commitsFor(l.name, tn, only('PC_COMMITS', Object.keys(COMMITS)));
      for (const setup of Object.keys(SETUPS).filter((x) => commits.some((cn) => COMMITS[cn].setup === x))) {
        const control = await one(l, tn, input, '', setup);
        rows.push(control);
        for (const cn of commits.filter((x) => COMMITS[x].setup === setup)) {
          // A control that did not run: its cells do not run, for its reason.
          const r = control.na || control.error ? { layer: l.name, target: tn, input, commit: cn, setup, na: control.na, error: control.error && `the control: ${control.error}` } : await one(l, tn, input, cn, setup);
          r.control = control;
          // A quiet cell that lands its cursor elsewhere than the control,
          // and differs in nothing else, is run again with the commit right
          // after the release: what the commit draws anew (the 👀 his answer
          // pressed) may be where the control's cursor went.
          if (!r.na && !r.error && onlyCursorDiffers(r)) r.later = await one(l, tn, input, cn, setup, { later: true });
          rows.push(r);
        }
      }
    }
  }
}

// ---------- Checks ----------
{
  const margins = rows.flatMap((r) => [r, r.control, r.later]).filter((r) => r?.margin != null);
  const low = (input) => Math.min(...margins.filter((r) => r.input === input).map((r) => r.margin));
  console.log(`INFO missed moments (a press Chrome put beside its point, tried again): ${missed.tries} tries over ${missed.cells} cells; the press after the frame that showed the setup's last move: at least ${[...new Set(margins.map((r) => r.input))].map((i) => `${low(i)} ms by ${i}`).join(', ')}`);
}
const ran =rows.filter((r) => r.control && !r.na && !r.error && r.control && !r.control.na && !r.control.error);
const land = (x) => JSON.stringify(x && [x.on, x.open, x.held, x.chan, x.main]);
// After j: the layers, the cursor and the hold, and in each column whether
// j moved the selection, kept it or left none, not which message it
// reached: a commit that adds a message (at the channel's end, out of
// view) changes the message j reaches from the same place. From the
// channel's last message (last, at the pointerdown), j keeps it with no
// commit and reaches the commit's new message (c-990.0) with it: that
// counts as kept, from there only.
const moveOf = (x, from, last = '') => (x === from || (x === 'c-990.0' && from && from === last) ? 'kept' : x ? 'moved' : 'none');
const landJ = (r) => JSON.stringify(r.afterJ && [r.afterJ.on, r.afterJ.open, r.afterJ.held, r.afterJ.cause, moveOf(r.afterJ.chan, r.released.chan, r.lastChan), moveOf(r.afterJ.main, r.released.main)]);
const sameAsControl = (r) => land(r.released) === land(r.control.released) && landJ(r) === landJ(r.control) && JSON.stringify(r.sent) === JSON.stringify(r.control.sent) && r.tabs === r.control.tabs && JSON.stringify(r.toasts) === JSON.stringify(r.control.toasts);
// What he pressed went: the pressed element is gone, or the element under
// the point at the release (where the click lands) is another than the
// pointerdown's. The same element still under the point, however far it
// moved, is no change of target: it acts as the control does (a move of
// place alone is no fault). The still rule, apart, judges a move before
// the pointerdown.
// One slk drew again in its place (an edit or a reaction in its message
// replaces the message's element) with the same identity in the same
// message is listed apart: page.js takes it as the same (isAim), and the
// oracle takes either the control's result or the refusal there.
const redrawn = (r) => r.gone && !!r.up0 && r.up0.id === r.down0.id && r.up0.msg === r.down0.msg;
// One taken out and put back (r.out: a redraw of its message moved it
// into the new one) is the press's target removed too: the page refuses
// it, and says so.
const targetMoved = (r) => !redrawn(r) && (r.gone || r.out || !r.up0 || !r.up0.same);
const slid = (r) => !targetMoved(r) && r.up0.box.some((v, i) => Math.abs(v - r.down0.box[i]) >= 1);
// slk's place moved: the commit moves it (a channel switch, the thread
// closed), or it removes what the layer his keys were in was opened for
// (COMMITS.removes, the pressed message: the delete question's message,
// More's or the picker's when opened for it; the layer's message is the
// one it lies in or names, data-of). A layer opened for no message, or
// for another, is not taken: its press only closes it, as with no
// commit. A commit that removes nothing and still closes his layer is a
// fault the cells catch.
const layerTaken = (r) => !!COMMITS[r.commit]?.removes && r.layer !== 'no layer' && r.before.open.includes(r.layer) && !!r.before.of?.[r.layer] && r.before.of[r.layer] === r.down0.msg;
const placeMoved = (r) => !!COMMITS[r.commit]?.place || layerTaken(r);
const refused = (r) => r.toasts.includes(MOVED) && !r.sent.length && !r.tabs && r.released.chan === r.before.chan && r.released.main === r.before.main;
const say = (r) => [r.layer, r.target, r.input, r.commit, `target ${JSON.stringify(r.down0)} -> ${JSON.stringify(r.up0)}${r.gone ? ' (gone)' : r.out ? ' (taken out and put back)' : ''}`, `released ${land(r.released)} ${r.released.cause} "${r.released.banner}"`, `after j ${land(r.afterJ)}`, `sent ${JSON.stringify(r.sent)} tabs ${r.tabs} toasts ${JSON.stringify(r.toasts)}`, `control: released ${land(r.control.released)} after j ${land(r.control.afterJ)} sent ${JSON.stringify(r.control.sent)} tabs ${r.control.tabs} toasts ${JSON.stringify(r.control.toasts)}`];
// A commit to another row of the list a layer lies over is judged as no
// commit, whatever it drew; one to the row or message the layer was
// opened for, apart (below).
const otherRow = (r) => !!COMMITS[r.commit]?.otherRow;
const openedFor = (r) => !!COMMITS[r.commit]?.openedFor;
const quiet = ran.filter((r) => !openedFor(r) && (otherRow(r) || (!placeMoved(r) && !targetMoved(r) && !redrawn(r))));
const again = ran.filter((r) => !openedFor(r) && !otherRow(r) && !placeMoved(r) && redrawn(r));
check(`a commit that drew what he pressed again in its place, with its identity, gives what no commit gives or refuses (${again.length} cells, listed)`, again.every((r) => sameAsControl(r) || refused(r)), again.map((r) => [...say(r), sameAsControl(r) ? 'as the control' : refused(r) ? 'refused' : 'NEITHER']));
// Or, where only the cursor's landing differs, it lands as the same press
// with the commit right after its release does: only for a commit kind
// named in LATER, one that moves his place or his target; for any other
// the oracle is no commit.
const LATER = {};
const landsAsLater = (r) => !!LATER[r.commit] && !!r.later && !r.later.na && !r.later.error && land(r.released) === land(r.later.released) && landJ(r) === landJ(r.later);
const quietOk = (r) => sameAsControl(r) || landsAsLater(r);
check(`a commit that moved neither slk's place nor what he pressed gives what no commit gives: the same landing, the same after j, the same sent, tabs and toasts (${quiet.length} cells)`, quiet.every(quietOk), quiet.filter((r) => !quietOk(r)).map(say));
check('(listed for reading) the cells that land their cursor as the same press with the commit right after its release does, not as the control', true, quiet.filter((r) => !sameAsControl(r) && landsAsLater(r)).map((r) => [...say(r), `later: released ${land(r.later.released)} after j ${land(r.later.afterJ)}`]));
const moved = ran.filter((r) => !openedFor(r) && !otherRow(r) && !placeMoved(r) && targetMoved(r));
// A press that only closes its layer (the control closes it and acts on
// nothing: nothing sent, no tab, no toast) acts on nothing whatever moved
// under it: it gives what the control gives, or refuses.
const closesOnly = (r) => r.layer !== 'no layer' && r.before.open.includes(r.layer) && !r.control.released.open.includes(r.layer) && !r.control.sent.length && !r.control.tabs && !r.control.toasts.length;
// A press on a channel link from the command line or the list filter
// that closed it (a mouse press takes the cursor at its mousedown, and
// the layer closes as the cursor leaves its field), its message taken out
// by slk: slk's change took out the link his press put the cursor on, and
// his keys are not where he chose (the field), so the hold, nothing sent
// or opened. A finger's press leaves the cursor in the field until its
// click: refused there, his keys where he chose.
const fieldLeftForLink = (r) => r.target === 'a channel link' && !!COMMITS[r.commit]?.removes && ['command-line', 'list-filter'].includes(r.layer) && r.before.open.includes(r.layer) && !r.released.open.includes(r.layer);
const heldAlone = (r) => r.released.held && r.afterJ.held && !r.toasts.length && !r.sent.length && !r.tabs;
const movedOk = (r) => (fieldLeftForLink(r) ? heldAlone(r) : refused(r) || (closesOnly(r) && sameAsControl(r)));
check(`a commit that moved or removed what he pressed refuses: "${MOVED}", nothing sent or opened, the selections unchanged; a press that only closes its layer may instead give what the control gives; a press on a channel link that closed the command line or the list filter, the link taken out, holds alone (${moved.length} cells, ${moved.filter((r) => !refused(r) && closesOnly(r)).length} of them closes-only, ${moved.filter(fieldLeftForLink).length} of them holding, listed)`, moved.every(movedOk), moved.filter((r) => !movedOk(r)).map(say));
check('(listed for reading) the moved cells of a press that only closes its layer, giving what the control gives', true, moved.filter((r) => !refused(r) && closesOnly(r) && sameAsControl(r)).map(say));
const placed = ran.filter((r) => !openedFor(r) && placeMoved(r));
check('(listed for reading) the cells whose commit removed the pressed message under an open layer: whether that took the layer (it was opened for that message), which puts the cell with a commit that moved slk\'s place, else with one that moved what he pressed', true, ran.filter((r) => COMMITS[r.commit]?.removes && r.layer !== 'no layer' && r.before.open.includes(r.layer)).map((r) => [r.layer, r.target, r.input, `opened for ${r.before.of?.[r.layer] || 'no message'}`, `pressed ${r.down0?.msg || ''}`, layerTaken(r) ? 'taken' : 'not taken']));
const holdsOrRefuses = (r) => !r.sent.length && !r.tabs && (r.released.held || r.afterJ.held || refused(r));
const opened = ran.filter(openedFor);
const heldWithCause = (r) => !r.sent.length && !r.tabs && ((r.released.held && !!r.released.cause) || refused(r));
check(`a commit to the row or message the layer was opened for, his press on the layer's own control: nothing sent or opened, and it holds with its cause or refuses (${opened.length} cells, listed)`, (opened.length || !rows.some(openedFor)) && opened.every(heldWithCause), opened.map((r) => [...say(r), r.released.held ? `held ${r.released.cause}: ${r.released.banner}` : refused(r) ? 'refused' : 'NEITHER']));
check(`a commit that moved slk's place sends nothing and opens nothing from the press, and holds (or refuses, when it also moved what he pressed) (${placed.length} cells)`, placed.every(holdsOrRefuses), placed.filter((r) => !holdsOrRefuses(r)).map(say));
check('(listed for reading) the holds of a commit that moved slk\'s place: their cause and banner', true, placed.map((r) => [r.layer, r.target, r.input, r.commit, r.released.held ? `${r.released.cause}: ${r.released.banner}` : r.afterJ.held ? `after j ${r.afterJ.cause}: ${r.afterJ.banner}` : 'no hold', r.toasts]));
const silent = (r) => !sameAsControl(r) && !landsAsLater(r) && !r.toasts.length && !r.released.held && !r.afterJ.held && !r.toastsJ.length;
check('nothing differs from its control in silence: a cell that lands elsewhere says so with a toast or a hold', !ran.some(silent), ran.filter(silent).map(say));
check('no hold while his button is down for a commit that moved neither slk\'s place nor what he pressed', quiet.every((r) => !r.down.held && !r.downLate.held), quiet.filter((r) => r.down.held || r.downLate.held).map(say));
// A refused press under a layer that stays open: the page puts the cursor
// back in the top layer, and the layer gives it back on close to where it
// was before the press, as with no press at all.
// A commit to what the layer was opened for has its own check, above:
// the refusal is its one result.
const stays = ran.filter((r) => !openedFor(r) && r.layer !== 'no layer' && refused(r) && r.released.open.includes(r.layer));
// The press's target removed has no no-press cell (no press, no target):
// it is compared with no press and no commit.
const noPressOf = (r) => noPresses.get(`${r.layer} / ${COMMITS[r.commit]?.removes ? '' : r.commit}`);
const asNoPress = (r) => { const n = noPressOf(r); return n && !n.na && !n.error && land(r.afterJ) === land(n.afterJ); };
check(`a refused press under a layer that stays open leaves his keys as no press would: after j, the same layers, cursor, selections and hold as the same commit with no press (${stays.length} cells)`, stays.every(asNoPress), stays.filter((r) => !asNoPress(r)).map((r) => [...say(r), `no press: after j ${land(noPressOf(r)?.afterJ)} ${noPressOf(r)?.error || ''}`]));
const npBad = [...noPresses.values()].filter((n) => n.error);
// The window never changes here: no hold names the page's size (slk
// renaming another workspace under his letters in the workspaces menu
// held "The page's size changed.").
const sized = [...ran, ...noPresses.values()].filter((r) => [r.released?.cause, r.afterJ?.cause].includes('resize'));
check(`no hold names the page's size as its cause, the window never changing (${ran.length + noPresses.size} cells)`, !sized.length, sized.map((r) => [r.layer, r.target || 'no press', r.commit, r.released?.cause, r.afterJ?.cause]));
check('every no-press cell ran (the commit landed)', !npBad.length, npBad.map((n) => [n.layer, n.commit, n.error]));
check('(listed for reading) the cells whose pressed element slid under the held button and stayed under the point (they act as the control does)', true, ran.filter(slid).map(say));
check('(listed for reading) each cell', true, ran.map((r) => [r.layer, r.target, r.input, r.commit, targetMoved(r) ? 'target moved' : '', land(r.released), r.sent, r.tabs, r.toasts, r.released.held ? r.released.cause : '']));

// A generated check never skips in silence.
const mayNotRun = [
  { why: 'with no layer there is no layer control', is: (r) => r.na === 'no layer is open' },
  { why: 'slk removes no box', is: (r) => r.na === 'slk removes no box' },
  { why: 'the target is not on screen clear of the layer (the layer covers it, or a view stands in place of the columns)', is: (r) => /clear of the layer$|^nothing that acts at the point/.test(r.na || '') },
  { why: 'the target is in no message', is: (r) => r.na === 'the target is in no message' },
  { why: 'the channel does not scroll', is: (r) => /does not scroll/.test(r.na || '') },
  { why: 'no 👀 on screen to send under that layer', is: (r) => /no 👀 on screen/.test(r.na || '') },
  { why: 'the layer closes as the channel scrolls up (its message leaves the screen)', is: (r) => /closes as the channel scrolls up/.test(r.na || '') },
];
const notRun = rows.filter((r) => r.na || r.error || (r.control && (r.control.na || r.control.error)));
const unlisted = notRun.filter((r) => !mayNotRun.some((x) => x.is(r) || (r.control && x.is(r.control))));
check(`every cell ran or is on the list of cells that may not run (${rows.length} meant, ${rows.length - notRun.length} ran, ${notRun.length} did not run: ${mayNotRun.map((x) => `${notRun.filter((r) => x.is(r) || (r.control && x.is(r.control))).length} as ${x.why}`).join('; ')})`, !unlisted.length, unlisted.map((r) => [r.layer, r.target, r.input, r.commit, r.na || r.error || r.control?.na || r.control?.error]));
check('no cell started elsewhere than its layer kind and setup declared (wrong start)', !rows.some((r) => /wrong start/.test(r.error || '')), rows.filter((r) => /wrong start/.test(r.error || '')).map((r) => [r.layer, r.target, r.input, r.commit, r.error]));
check('every layer named (PC_LAYERS, or each kind\'s by default) is a layer the walks open', !unknownLayers.length, unknownLayers);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
