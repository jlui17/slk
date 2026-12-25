// What the checks of where his keys go share (page.js, "The keys go where
// the reader left the keyboard"): the page on layers/setup.mjs's stub
// with reset, caughtUp and reload; what the page says of a move of slk's
// (said: nothing) and his next key (nextKey); and a table of the ways
// the reader puts his keys somewhere (rows), his last act there (lasts)
// and what slk changes next (changes), which moved-keys-act.mjs walks.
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
// ---------- What the page says of slk's move, and his next key ----------

// said is every word on the page that tells him slk moved or that a key
// or a send of his was not taken.
export const said = () => js(`(() => {
  const text = document.body.innerText.replace(/\\s+/g, ' ');
  return [...text.matchAll(/Keys held[^.]*\\.?|slk moved[^.]*\\.?|[^.]*on its own\\.?|The page moved\\.[^.]*\\.?|Go on|Not sent: [^.]*\\.?/g)].map((m) => m[0].trim());
})()`);
// where is what his next key goes to, as the page shows it.
export const where = () => js(`(() => {
  const a = document.activeElement;
  const f = a && a.matches('input, textarea, [contenteditable]') && a.getClientRects().length ? a : null;
  const m = slk.selected?.()?.el || document.getElementById(slk.selected?.()?.id || '');
  const all = m ? [...m.closest('.msgs')?.querySelectorAll('.msg') || []] : [];
  return {
    field: f ? f.id || f.className || f.tagName : '', value: f ? f.value ?? f.textContent : '',
    layers: slk.layers.filter((l) => l.open()).map((l) => l.name),
    selected: slk.selected?.()?.id || '', last: !!m && all[all.length - 1] === m, only: all.length < 2,
  };
})()`);
// nextKey presses his next key and says whether it did what that key
// does where the keyboard is. probe 'jump' is for a view, whose own
// selection the page's selected message does not show.
export async function nextKey(probe = '') {
  const at = await where();
  if (at.field) {
    await page.key('z');
    const now = await where();
    return { key: 'z', at, now, acted: now.field === at.field && now.value.length === at.value.length + 1 && now.value.includes('z') };
  }
  if (at.layers.length) {
    await page.key('Escape');
    await sleep(150);
    const now = await where();
    return { key: 'Esc', at, now, acted: now.layers.length === at.layers.length - 1 };
  }
  if (probe === 'jump' || !at.selected || at.only) {
    await page.key('p', { ctrl: true });
    const acted = await until(() => isOpen('jump'), 1500);
    const now = await where();
    await page.key('Escape');
    await until(async () => !(await isOpen('jump')), 1500);
    return { key: 'Ctrl+P', at, now, acted };
  }
  const key = at.last ? 'k' : 'j';
  await page.key(key);
  await sleep(150);
  const now = await where();
  return { key, at, now, acted: !!now.selected && now.selected !== at.selected };
}

// The look is a setting slk keeps (lib.mjs, the stub's settings), which
// it writes on the page's root as it serves it.
export const slkLook = (on) => {
  if (on) s.settings['page.look'] = 'slk';
  else delete s.settings['page.look'];
};

export const reload = () => page.reload();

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
  { name: "the list of actions' field (Ctrl+K)", layer: 'palette', deps: [], enter: async () => { await blur(); await press('Ctrl+K'); await until(() => isOpen('palette')); } },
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
  // Settings is about no message and no conversation: it is opened with
  // the keys in the thread's column, as All keys is.
  settings: { deps: ['thread'] },
  'settings-remove': { deps: ['thread'] },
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

for (const r of fieldRows) r.kind = 'field';
for (const r of [...keysRows, ...layerRows]) r.kind = 'keys';
// A row on a message of the thread, or a layer opened from the thread
// (layers/setup.mjs opens most there), needs the thread open.
for (const r of [...keysRows, ...layerRows]) {
  if (!r.start && (r.about?.startsWith('m-') || (r.layer && r.deps && !r.deps.includes('chan')))) r.start = { thread: true };
}
