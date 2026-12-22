// The hold walk (page.js, "The keys go where the reader left the
// keyboard"), as a table: the ways the reader puts his keys somewhere
// (rows), his last act there (lasts), and what slk changes next
// (changes). Each cell resets the page, enters the row, does the last
// act, makes the change, and then the reader types " jj fine" and
// presses Enter. Where the change took away or covered what the row's
// keys go to (its deps meet the change's affects), the first key is held,
// the hold's banner and its key line show, and nothing is posted but a
// draft of what was typed before; elsewhere nothing is held. The rows and changes are
// read against the page's and the server's own registries (registry
// below): a layer, a view or a cover added later fails the walk until it
// has a row or a change here.
//
// The hold-walk-*.mjs checks each walk a slice: the box crossed with
// every last act and every change (the places the gate found), the
// other fields, and the keys places and layers, each with one last act.
//
// deps and affects name what a place hangs on:
//   chan    the conversation's column showing, uncovered
//   cover   the page's own cover over that column (Inbox, pins, search),
//           which keeps the column when slk opens a thread beside it
//   conv    the conversation slk shows
//   thread  the thread slk shows, and its column
//   about   the message the place is about (row.about) still shown
//   view    the view or cover over that column: every keys place hangs
//           on it (page.js keyboardAt: a key goes to a column, under the
//           view over the conversation, under the top layer)
//
// The four views are one mechanism to the hold (slk.overColumn): each
// is walked from the boxes and from a message in the channel, and the
// other rows take one of them (alike).
import fs from 'node:fs';
import path from 'node:path';
import { check, sleep, here } from '../lib.mjs';
import { P, R, M, T, state, s, page, js, partNames, until, isOpen, sel, blur, press, showView, closeAll, layers, openFormAsked, splitBox } from '../layers/setup.mjs';

export { check, page, reset, caughtUp, line };

// aim presses what the walk means to press, as he does: once it is
// placed and still (its box the same across two frames) and the click
// guard's wait at its point is over (slk.clickWaits). What the press
// lands on is checked against it: a press that lands on something else
// (the page moved it between the aim and the press, as the emoji
// picker's search scrolls the messages) is an aim miss, counted in
// aimMisses, said, and pressed again, so a page that starts moving
// things under his pointer shows as a rising count. A press the gate
// stops (a hold) lands on nothing and is no miss, nor is one on the
// element slk drew again in its place. target is a selector,
// or { el, name, left } with el a page expression for the element and
// left to press 12 px in from its left.
export const aimMisses = [];
export async function aim(target, { scroll = false } = {}) {
  const el = typeof target === 'string' ? `document.querySelector(${JSON.stringify(target)})` : target.el;
  const name = typeof target === 'string' ? target : target.name;
  const box = `(() => { const e = ${el}; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`;
  if (scroll) await js(`(${el})?.scrollIntoView({ block: 'nearest' })`);
  for (let tries = 1; ; tries++) {
    let r = null;
    for (let t = 0; t < 40 && !r; t++) {
      const a = await js(box);
      if (!a) throw new Error(`nothing matches ${name}`);
      await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
      const b = await js(box);
      if (JSON.stringify(a) === JSON.stringify(b)) r = b;
    }
    if (!r) throw new Error(`${name} never stood still`);
    const x = r[0] + (target.left ? Math.min(12, r[2] / 2) : r[2] / 2), y = r[1] + r[3] / 2;
    await page.untilClickActs([x, y]);
    await js(`(() => { window.__aimed = null; const want = ${el}; document.addEventListener('pointerdown', (e) => { const now = ${el}; window.__aimed = !!(want?.contains(e.target) || now?.contains(e.target)); window.__aimedAt = e.target?.tagName + '.' + (e.target?.className || '') + ' in ' + (e.target?.parentElement?.closest?.('[id]')?.id || ''); }, { capture: true, once: true }); return 0; })()`);
    await page.mouse(x, y, true);
    if ((await js('window.__aimed')) !== false) return;
    const got = await js('window.__aimedAt');
    aimMisses.push({ name, got });
    console.log('INFO aim missed', JSON.stringify({ name, got }));
    if (tries === 3) throw new Error(`aim missed ${name} 3 times, pressing ${got}`);
  }
}
// aiming runs fn with every page.click aimed (aim): the walks' clicks,
// and those of the layers they open.
export async function aiming(fn) {
  const click = page.click;
  page.click = (q, o) => aim(q, o);
  try {
    return await fn();
  } finally {
    page.click = click;
  }
}

const housekeeping = new Set(['look', 'draft', 'jump-list', 'complete-list', 'forward-list', 'people-list', 'emoji-list', 'shortcut-list', 'message-more', 'marks-list', 'presence-open', 'pins-list', 'inbox-fetch', 'hidden-list']);
const holding = () => js('slk.holding()');
const inField = () => js("(() => { const a = document.activeElement; return !!a && a.matches('input, textarea, select, [contenteditable]') && !!a.getClientRects().length; })()");
const line = () => js("[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
// banner is the hold's banner's text, or '' with none.
const banner = () => js("document.getElementById('held')?.hidden === false ? document.getElementById('held').dataset.text : ''");
// Each try reads the stub's versions anew: a post that comes late (a
// draft saved after the last key) may move one meanwhile.
// A snapshot (a reload, a page fallen behind) marks every part with its
// one commit's version, later than the part's own: caught up is a part
// seen at or after the version slk last changed it in.
const caughtUp = (ms = 4000) => until(() => js(`(() => { const told = ${JSON.stringify(s.versions)}; return [...slk.parts].every(([n, p]) => !(n in told) || p.seen >= told[n]); })()`), ms);
const typeKeys = async (t) => { for (const c of t) await page.key(c); };
const focusChannel = () => page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");

let width = 1440;
// Every action is refused at once but a profile, whose card shows while
// slk's answer is on its way.
state.refuse = (type) => type !== 'profile';
// The parts pushed since the last reset: the reset draws them again as
// they start.
const pushed = new Set();
const push = s.push.bind(s);
s.push = (...names) => { for (const n of names) if (typeof n === 'string') pushed.add(n); return push(...names); };
// reset puts the page back to a cell's start: no layer, edit, view or
// hold, every message back, the boxes empty, the width and the thread.
async function reset({ thread = true, w = 1440 } = {}) {
  await page.endHold();
  if (w !== width) {
    width = w;
    await page.size(w, 900);
  }
  if (state.thread !== thread) pushed.add('head').add('thread').add('box');
  if (state.th || state.team !== 'T1') pushed.add('head').add('thread').add('box').add('channel').add('channel-box');
  Object.assign(state, { thread, th: '', team: 'T1', conv: 'C1', view: '', form: '', edit: ['', '', ''] });
  state.drop.clear();
  push(...pushed);
  pushed.clear();
  await caughtUp(5000);
  // An edit open (its message back on screen now): its Esc cancels it.
  if (await js("!!document.querySelector('form.editor textarea')?.getClientRects().length")) {
    await js("document.querySelector('form.editor textarea').focus()");
    await page.endHold();
    await page.key('Escape');
  }
  await closeAll();
  await js('slk.cover?.(null)');
  const ok = await until(() => js(`!!document.getElementById('c-5.0') && !!document.querySelector('#thread .msgs')?.dataset.thread === ${thread} && !slk.layers.some((l) => l.open())`), 4000);
  if (!ok) throw new Error(`the page did not reset, a fault of the page: ${JSON.stringify(await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'))} open`);
  await js("for (const t of document.querySelectorAll('#col-chan textarea, #box')) t.value = ''");
  await blur();
  // The reset moved the keyboard with no act of the reader's, and slk
  // changed the columns by no one's request: he looks at each column
  // with his own key (Shift), and Esc approves it where the keys hold
  // (page.js, approved), as he would.
  await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('thread')), 0)");
  await page.endHold();
  await focusChannel();
  await page.endHold();
  // Each cell is a sitting of its own: the page's record of names
  // (page.js, nameRecord) starts again with what he approved now.
  await js('slk.names.forget()');
}

// reload loads the page again and waits until the new page is up (its
// script ran and slk's first commit applied); what the new page holds
// input for (its quiet) every input of lib's waits out itself (b.seen).
// slkLook puts the page in the slk look (on) or back in the run's look
// (off) from its next load. A row whose window narrows to move his keys
// runs in the slk look, which at 760 shows the open thread in the
// channel's place; the t3 look keeps the channel column and its box on
// screen there and hides the thread, so no move of his keys is due. The
// code that moves his keys with the window is the same in both looks.
export const slkLook = (on) => js(on ? "(document.cookie = 'slk.page.look=slk; path=/', 0)" : "(document.cookie = 'slk.page.look=; path=/; max-age=0', 0)");

export async function reload() {
  await js('(window.__before = 1, 0)');
  await page.cdp('Page.reload', {});
  const up = await until(() => js('!window.__before && typeof slk !== "undefined" && !!slk.chosen()').catch(() => false), 5000);
  if (!up) throw new Error('the page did not load again');
}

// ---------- Rows: the ways the reader puts his keys somewhere ----------

const CHAN_BOX = '#col-chan textarea';
// Field rows: the cursor is in a field. deps as above; about, the
// message it is for; start, the thread open or not that it needs; layer,
// the layer that owns the field (for the registry).
export const fieldRows = [
  { name: 'the channel box, clicked into', box: true, deps: ['chan', 'conv'], enter: () => page.click(CHAN_BOX) },
  { name: 'the channel box, by i on a message', box: true, deps: ['chan', 'conv'], enter: async () => { await sel('c-5.0'); await press('i'); } },
  { name: 'the thread box, clicked into', box: true, start: { thread: true }, deps: ['thread'], enter: () => page.click('#box') },
  { name: 'an edit of his own message (E)', deps: ['chan', 'conv', 'about'], about: 'c-6.0', enter: async () => { await sel('c-6.0'); await press('E'); await until(() => js("document.activeElement?.closest('article')?.id === 'c-6.0'")); } },
  { name: 'the emoji picker (r) on a channel message', layer: 'react', deps: ['chan', 'conv', 'about'], about: 'c-5.0', enter: async () => { await sel('c-5.0'); await press('r'); await until(() => isOpen('react')); } },
  { name: 'the forward picker (F) on a channel message', layer: 'forward', deps: ['chan', 'conv', 'about'], about: 'c-5.0', enter: async () => { await sel('c-5.0'); await press('F'); await until(() => isOpen('forward')); await until(inField); } },
  { name: "Jump's field (Ctrl+P)", layer: 'jump', deps: [], enter: async () => { await press('Ctrl+P'); await until(() => isOpen('jump')); } },
  { name: "the New message picker's field (Ctrl+N)", layer: 'new-message', deps: [], enter: async () => { await blur(); await press('Ctrl+N'); await until(() => isOpen('new-message')); } },
  { name: 'the command line (:)', layer: 'command-line', deps: [], enter: async () => { await sel('c-5.0'); await press(':'); } },
  { name: "the channel list's filter (/ in the list)", layer: 'list-filter', deps: [], enter: async () => { await blur(); await page.asReader('slk.list.enter()'); await press('/'); } },
  // His press on the list's own menu opens it: his keys are in the list
  // under it, where the menu gives the cursor back (page.js, declaredBy).
  { name: "the status form's text (presence menu)", layer: 'presence', ground: 'list', deps: [], enter: async () => { await blur(); await page.click('#list .me-pick'); await page.click('.me-menu .me-row[data-kind="set-status"]'); } },
  { name: "an app form's box", layer: 'form', deps: [], enter: async () => { await openFormAsked(); await page.click('.form-shade textarea'); } },
  { name: "the pins' filter (p, /)", cover: 'pins.js', deps: ['cover', 'conv'], enter: async () => { await focusChannel(); await press('p'); await until(() => js("!!document.querySelector('.pins-in')?.isConnected")); await press('/'); } },
  { name: 'the search field of the conversation (/)', cover: 'search.js', deps: ['cover', 'conv'], enter: async () => { await focusChannel(); await press('/'); await until(() => js("document.activeElement?.placeholder === 'Search #kiosk-app'")); } },
];

// Keys rows: no field has the cursor; the keys go to a column, a view or
// a layer.
export const keysRows = [
  { name: 'the channel list', deps: [], enter: async () => { await blur(); await page.asReader('slk.list.enter()'); } },
  // The selected message is part of the place (page.js, keyboardAt): its
  // going moves the keys.
  { name: 'a message in the channel', deps: ['chan', 'about'], about: 'c-5.0', enter: () => sel('c-5.0') },
  { name: 'a message in the thread', deps: ['thread', 'about'], about: `m-${P}`, enter: () => sel(`m-${P}`) },
  { name: 'the Inbox', cover: 'inbox.js', deps: ['cover', 'conv'], enter: async () => { await showView('inbox'); await focusChannel(); await press('j'); } },
  { name: "an app's Home", view: 'apphome', deps: ['chan', 'conv'], enter: async () => { await showView('apphome'); await focusChannel(); } },
  { name: 'the Drafts view', view: 'drafts', deps: ['chan', 'conv'], enter: async () => { await showView('drafts'); await focusChannel(); await press('j'); } },
];

// Layer rows: each layer of the page (layers/setup.mjs opens them) whose
// keys are its own, no field in it. Its deps, and the message it is for.
// The column the keyboard is in under the layer is part of the place:
// a layer opened from the thread hangs on the thread too.
const layerDeps = {
  delete: { deps: ['thread', 'about'], about: `m-${M}` },
  'load-images': { deps: ['thread', 'about'], about: `m-${T}` },
  'remove-preview': { deps: ['chan', 'conv', 'about'], about: 'c-6.0' },
  join: { deps: ['chan', 'conv'] },
  confirm: { deps: ['chan', 'conv', 'about'], about: 'c-7.0' },
  hide: { deps: ['thread', 'about'], about: `m-${R}` },
  more: { deps: ['thread', 'about'], about: `m-${P}` },
  commands: { deps: ['thread'] },
  workspaces: { deps: ['chan'] },
  presence: { deps: ['chan'] },
  'all-keys': { deps: ['thread'] },
  // The viewer shows the image it opened on, whatever becomes of its
  // message.
  viewer: { deps: ['thread'], about: `m-${R}` },
  'marks-wait': { deps: ['thread', 'about'], about: `m-${P}` },
  'marks-list': { deps: ['thread'] },
  profile: { deps: ['thread', 'about'], about: `m-${P}` },
  shortcuts: { deps: ['thread', 'about'], about: `m-${P}` },
  'view-question': { deps: ['chan', 'conv'], view: 'drafts' },
  'apphome-confirm': { deps: ['chan', 'conv'], view: 'apphome' },
};
const fieldLayers = new Set(fieldRows.map((r) => r.layer).filter(Boolean));
// The forward picker's question, asked under its message once the reader
// picks where it goes.
const forwardAsk = { name: 'forward-ask', open: async () => { await sel('c-5.0'); await press('F'); await until(() => js("document.querySelectorAll('.forward-shade .jump-row').length > 0")); await page.key('Enter'); } };
layerDeps['forward-ask'] = { deps: ['chan', 'conv', 'about'], about: 'c-5.0' };
export const layerRows = [...layers, forwardAsk].filter((l) => !fieldLayers.has(l.name) || l.name === 'presence').map((l) => ({
  name: `${l.name} open`, layer: l.name, ...(layerDeps[l.name] || { deps: null }),
  enter: async () => { await l.open(); await until(() => isOpen(l.name)); },
}));

// ---------- Lasts: the reader's last act in the place ----------

// The field's own click: where the cursor is, by the mouse.
const clickField = () => aim({ el: 'document.activeElement', name: 'the field with the cursor', left: true });
export const fieldLasts = {
  'typed "Thanks"': () => typeKeys('Thanks'),
  'typed "Th", then ←': async () => { await typeKeys('Th'); await page.key('ArrowLeft'); },
  'typed "Th", then Home and End': async () => { await typeKeys('Th'); await page.key('Home'); await page.key('End'); },
  'typed "Th", then Cmd+A': async () => { await typeKeys('Th'); await page.key('a', { meta: true }); },
  'typed "Th", then Cmd+V': async () => { await typeKeys('Th'); await page.key('v', { meta: true }); },
  'typed "Th", then clicked in the field': async () => { await typeKeys('Th'); await clickField(); },
  'nothing after coming in': async () => {},
};
export const keysLasts = {
  'nothing after coming in': async () => {},
  'pressed j': () => page.key('j'),
};

// ---------- Changes: what slk changes next ----------

// The views slk can show over the conversation: the server's view parts.
const gui = path.resolve(here, '../../internal/gui');
const serverParts = [...new Set(fs.readdirSync(gui).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
  .flatMap((f) => [...fs.readFileSync(path.join(gui, f), 'utf8').matchAll(/part\w+\s*=\s*"([a-z-]+)"/g)].map((m) => m[1])))];
const viewParts = serverParts.filter((p) => p.startsWith('view-'));
const pushViews = () => s.push('list', 'channel', ...viewParts.filter((v) => partNames.includes(v)));

export const changes = [
  ...viewParts.map((v, i) => ({
    name: `slk shows ${v.slice(5)} over the conversation`, view: v.slice(5), counter: true, affects: ['chan', 'cover', 'view'], alike: i > 0, cross: i === 0,
    run: async () => { state.view = v.slice(5); pushViews(); },
  })),
  { name: 'slk switches the conversation', cross: true, counter: true, affects: ['conv', 'cover'], run: async () => { Object.assign(state, { conv: 'C2', view: '' }); s.push('channel-head', 'channel-box'); pushViews(); } },
  { name: 'slk switches the workspace', cross: true, counter: true, affects: ['conv', 'cover'], run: async () => { Object.assign(state, { team: 'T2', conv: 'C2', view: '' }); s.push('channel-head', 'channel-box'); pushViews(); } },
  ...[1100, 760].map((w) => ({ name: `slk opens a thread at ${w}`, cross: true, start: { thread: false, w }, counter: true, affects: ['chan', 'thread'], run: async () => { state.thread = true; s.push('head', 'thread', 'box'); } })),
  { name: 'slk closes the thread', start: { thread: true }, counter: true, affects: ['thread'], run: async () => { state.thread = false; s.push('head', 'thread', 'box'); } },
  { name: 'slk shows another thread in the thread column', cross: true, start: { thread: true }, counter: true, affects: ['thread'], run: async () => { state.th = 'other'; s.push('head', 'thread', 'box'); } },
  { name: 'the window narrows to 760 with the thread open', width: true, cross: true, start: { thread: true }, affects: ['chan'], run: async () => { width = 760; await page.size(760, 900); } },
  { name: 'slk no longer shows the message it is about', about: true, affects: ['about'], run: async (row) => { state.drop.add(row.about); s.push('channel', 'thread'); } },
  { name: 'slk draws every part again, unchanged', affects: [], run: async () => s.push(...partNames) },
];

// moves says the change takes away or covers what the row's keys go to.
// With no field, the place is also the conversation the page shows and
// the thread the thread column shows (page.js keyboardAt): a change of
// either moves every keys row. A change that moves slk's place (counter:
// the stub's counter moves with it) holds every row: the reader's choice
// names slk's place counter (page.js, the gate).
export const moves = (row, change) => !!change.counter || change.affects.some((a) => row.deps.includes(a) || (['view', 'conv', 'thread'].includes(a) && row.kind === 'keys'));

// applies says the cell can be set up: the row's start and the change's
// agree, the message the change drops is the row's, and a view is not
// the one the row already shows.
const applies = (row, change) => !(row.start && change.start && row.start.thread !== change.start.thread)
  && (!change.about || !!row.about) && !(change.view && change.view === row.view);

// ---------- A cell ----------

const results = [];
// cell walks one: row, its last act, the change; then " jj fine" and
// Enter. Returns whether the cell held. onHeld runs while the first key
// is held (the shots of the hold's banner).
export const cell = (...a) => aiming(() => cellOf(...a));
async function cellOf(row, [lastName, last], change, { onHeld } = {}) {
  if (!applies(row, change)) return null;
  const name = `${row.name}, ${lastName}, then ${change.name}`;
  const start = { thread: change.start?.thread ?? row.start?.thread ?? true, w: change.start?.w ?? 1440 };
  await reset(start);
  await row.enter();
  // A click within 400 ms of the reset's redraw under the pointer is
  // refused (page.js, the click after the page moved): the reader clicks
  // again.
  if (row.kind === 'field' && !(await until(inField, 600))) {
    await sleep(450);
    await row.enter();
  }
  // A way in that has slk show something (a view) moved the keys before
  // the reader acted there: he ends that hold first.
  await page.endHold();
  await sleep(80);
  const fieldIn = await inField();
  if (row.kind === 'field' && !fieldIn) return check(`${name}: the row puts the cursor in its field`, false, await js("document.activeElement?.outerHTML?.slice(0, 120) || ''"));
  if (row.kind === 'keys' && row.layer && !(await isOpen(row.layer))) return check(`${name}: the row opens its layer`, false, await js("({ top: slk.top()?.name || '', focus: document.activeElement?.outerHTML?.slice(0, 80) || '' })"));
  // The ground under a layer: the column his keys were in when he opened it.
  const ground = row.ground || (row.layer ? await js("slk.list?.active() ? 'list' : slk.col?.closest('#col-main') ? 'thread' : 'channel'") : '');
  await last();
  await sleep(80);
  const split = await splitBox();
  if (split) check(`${name}: when his cursor is in a ground box, slk's keyboard is in that box's column`, false, split);
  const n0 = s.posts.length;
  const h0 = await js('slk.holds()');
  await change.run(row);
  await caughtUp();
  await sleep(150);
  // A layer the change closed under the keys moved them too (a question
  // whose message the relayout took off screen). Under a layer that
  // stays open, the width moved only the ground, where he put his keys
  // (W7): his next key in the layer is not held.
  const open = row.layer && (await isOpen(row.layer));
  const want = (moves(row, change) && !(change.width && open)) || (row.layer && row.kind === 'keys' && !open);
  await page.key(' ');
  await sleep(50);
  const shown = await line();
  const said = await banner();
  // Held is the first key's: a hold the keys after it start (slk refusing
  // what Enter asked, which moves the keys) is not the change's.
  const held = (await js('slk.holds()')) > h0;
  if (onHeld && await holding()) await onHeld(shown);
  await typeKeys('jj fine');
  await page.key('Enter');
  await sleep(250);
  const posts = s.posts.slice(n0).filter((p) => !housekeeping.has(p.type));
  const sent = posts.map((p) => `${p.type} ${p.channel || ''}/${p.thread || ''} ${JSON.stringify(p.text ?? p.emoji ?? p.action ?? p.query ?? '')}`);
  results.push({ row: row.name, last: lastName, change: change.name, want, held });
  if (want) {
    const lineOK = shown.length === 1 && shown[0] === 'Esc Go on' && /^Keys held · (slk |The message|The page's size)/.test(said);
    check(`${name}: the first key is held, the hold's banner and key line show, and nothing is posted`, held && lineOK && !sent.length, { held, line: shown, banner: said, sent });
    // A place in the workspace slk switched to is named with that
    // workspace, always: #launches alone is also a channel of the
    // workspace he was in.
    if (change.name === 'slk switches the workspace' && said.includes('#launches')) {
      const ws = await js("slk.workspaceName?.('T2') || ''");
      check(`${name}: the hold names #launches with the workspace slk switched to`, !!ws && said.includes(`${ws} › #launches`), { ws, banner: said });
    }
  } else {
    // A field keeps its place when the conversation changes behind it:
    // what it sends goes where it went, never to the new conversation.
    const moved = change.affects.includes('conv') ? posts.filter((p) => p.channel === 'C2' || p.team === 'T2') : [];
    check(`${name}: nothing is held${change.affects.includes('conv') ? ', and nothing goes to the new conversation' : ''}`, !held && !moved.length, { held, line: shown, sent });
  }
  await page.endHold();
  // He closes the layer with his key. Where slk changed or closed the
  // ground he had put his keys in under it, a second hold says what was
  // under it changed while it was open (and names the conversation when
  // the thread closed), before anything is written; elsewhere nothing
  // holds.
  if (row.layer && (await isOpen(row.layer))) {
    const h1 = await js('slk.holds()');
    const n1 = s.posts.length;
    await page.key('Escape');
    await caughtUp();
    await sleep(150);
    if (!(await isOpen(row.layer))) {
      // His keys came back to another ground column than the one he put
      // them in (a thread slk opened took the header's button), but for
      // the width's move, which is his.
      const at = JSON.parse(await js('slk.keyboardAt()'))[1].part;
      const off = ['list', 'thread', 'channel'].includes(at) && at !== ground && !change.width;
      // The command line acts on every ground part, the list of marks on
      // the part it was opened from: ending the first hold, whose banner
      // named what is under it now, approved them (page.js, startHold's
      // actsOnParts), so its close holds again only when his keys come
      // back to another column than he put them in.
      const seenUnder = ['command-line', 'marks-list'].includes(row.layer) && held;
      const under = off || (!seenUnder && ((ground === 'thread' && change.affects.includes('thread')) || (ground === 'channel' && change.affects.some((a) => ['conv', 'view', 'cover'].includes(a)))));
      const b = await page.banner();
      const again = (await js('slk.holds()')) > h1;
      const named = !(ground === 'thread' && change.name === 'slk closes the thread') || b?.part === 'channel';
      // An app's form closes only by slk: his Esc asks slk to close it
      // (form-close), which acts on the form, not on the ground under it.
      const wrote = s.posts.slice(n1).filter((p) => !housekeeping.has(p.type) && !(row.layer === 'form' && p.type === 'form-close')).map((p) => p.type);
      if (again && change.name === 'slk switches the workspace' && (b?.text || '').includes('#launches')) {
        const ws = await js("slk.workspaceName?.('T2') || ''");
        check(`${name}: closing the ${row.layer}, the hold names #launches with the workspace slk switched to`, !!ws && b.text.includes(`${ws} › #launches`), { ws, banner: b?.text || '' });
      }
      check(`${name}: closing the ${row.layer} ${under ? 'holds again, saying what was under it changed' : 'holds nothing'}`, under ? again && b?.cause === 'under' && /^Keys held · What was under the (?!layer with no name)[^\n]+ changed while it was open\.\n/.test(b.text) && named && !wrote.length : !again, { ground, again, banner: b?.text || '', wrote });
      await page.endHold();
    }
  }
  return held;
}

// ---------- The reader's own switch ----------

// A switch that answers the reader's own request (a click on a
// conversation in the list, a workspace from the workspaces menu) is
// his: the request is one slk marks as moving the keys, so the keys wait
// for slk's answer (page.js, chosen), and the next key acts where it
// leaves them. Keys pressed while slk answers do nothing (the key line
// says "Opening…"), and the key after it lands acts there.
export const ownSwitches = [
  { name: 'a click on another conversation in the list', ask: () => page.click('#list .lrow[data-id="C2"]'), type: 'open-conversation', to: { conv: 'C2' } },
  { name: 'another workspace from the workspaces menu', ask: async () => { await page.click('#list .ws-pick'); await page.click('.wsrow[data-team="T2"]'); }, type: 'switch-workspace', to: { team: 'T2', conv: 'C2' } },
];
export const ownSwitchCell = (...a) => aiming(() => ownSwitchCellOf(...a));
async function ownSwitchCellOf(way, wentOn) {
  const name = `${way.name}, slk switching as it answers${wentOn ? ', the reader pressing keys before it lands' : ''}`;
  await reset({ thread: true, w: 1440 });
  let answered = false;
  let answer = null;
  state.answer = (b) => {
    if (b.type !== way.type) return false;
    // slk answers in a later update, once the check lets it (after the
    // keys he presses meanwhile): until then the request is pending.
    const o = [b.id, 'pending'];
    state.outcomes.push(o);
    answer = () => {
      // slk closes the thread on every switch of the conversation
      // (reduceChannelSelected calls CloseThread).
      Object.assign(state, way.to, { view: '', thread: false });
      o[1] = 'done';
      s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', 'outcomes');
      answered = true;
    };
    return true;
  };
  const h0 = await js('slk.holds()');
  const asked = s.posts.length;
  await way.ask();
  await until(() => s.posts.slice(asked).some((p) => p.type === way.type)); // the request reached slk
  const n1 = s.posts.length;
  let waited = null;
  if (wentOn) {
    await page.key('k');
    await page.key('Enter');
    await sleep(200);
    waited = { line: await line(), answered, sent: s.posts.slice(n1).filter((p) => !housekeeping.has(p.type)).map((p) => p.type) };
  }
  answer();
  await until(() => answered, 3000);
  await caughtUp();
  await sleep(150);
  const n0 = s.posts.length;
  await page.key('j');
  await sleep(100);
  const held = (await js('slk.holds()')) > h0;
  const shown = await line();
  state.answer = null;
  const sent = s.posts.slice(n0).filter((p) => !housekeeping.has(p.type)).map((p) => p.type);
  if (wentOn) check(`${name}: the keys pressed before it lands do nothing and the line says "Opening…"; the key after it lands is not held`, !held && waited.answered === false && waited.line[0] === 'Opening…' && !waited.sent.length, { held, waited, line: shown, sent });
  else check(`${name}: nothing is held`, !held, { held, line: shown, sent });
  await page.endHold();
}

// ---------- Registry ----------

// registry fails on what the page or the server has that the table does
// not walk: a layer with no row, a view part with no change and no
// fixture, a file that opens a cover with no row in it.
export async function registry() {
  const pageLayers = await js('slk.layers.map((l) => l.name)');
  const walked = new Set([...fieldRows, ...layerRows].map((r) => r.layer).filter(Boolean));
  const notWalked = pageLayers.filter((n) => !walked.has(n));
  check('every layer of the page has a row in the hold walk', !notWalked.length, { notWalked });
  const noDeps = layerRows.filter((r) => !r.deps).map((r) => r.layer);
  check('every layer row says what it hangs on', !noDeps.length, { noDeps });
  const noFixture = viewParts.filter((v) => !partNames.includes(v));
  check("every view slk shows has a change in the hold walk, drawn by the walk's stub", viewParts.length >= 4 && !noFixture.length, { viewParts, noFixture });
  const assets = path.resolve(here, '../../internal/gui/assets');
  const coverFiles = fs.readdirSync(assets).filter((f) => f.endsWith('.js') && /slk\.cover\((?!null)/.test(fs.readFileSync(path.join(assets, f), 'utf8')));
  const rowCovers = new Set([...fieldRows, ...keysRows].map((r) => r.cover).filter(Boolean).concat(['views.js']));
  const unwalked = coverFiles.filter((f) => !rowCovers.has(f));
  check('every file that opens a cover has a row in the hold walk (views.js: the view changes)', coverFiles.length >= 3 && !unwalked.length, { coverFiles, unwalked });
}

// summary prints the table walked: cells, held and not, by change.
export function summary(label) {
  const by = {};
  for (const r of results) (by[r.change] ||= { held: 0, free: 0 })[r.held ? 'held' : 'free']++;
  console.log(`${label}: ${results.length} cells`, JSON.stringify(by));
  check(`(listed for reading) the walk's aim misses: ${aimMisses.length}`, true, aimMisses);
}

for (const r of fieldRows) r.kind = 'field';
for (const r of [...keysRows, ...layerRows]) r.kind = 'keys';
// A row on a message of the thread, or a layer opened from the thread
// (layers/setup.mjs opens most there), needs the thread open.
for (const r of [...keysRows, ...layerRows]) {
  if (!r.start && (r.about?.startsWith('m-') || (r.layer && r.deps && !r.deps.includes('chan')))) r.start = { thread: true };
}
