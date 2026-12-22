// holdwalk/gate.mjs: the gate's question, generated (page.js, "The keys go where the reader
// chose", design v4): a write reaches a part only where the reader chose
// it by his own act or request, or where a banner he ended named his keys,
// after the last time that part changed without him. The oracle is this
// check's own record of what slk shows (the stub's state) and of what he
// chose, never the page's choice or its place.
//
// Each cell puts his keys somewhere (keys), lets slk move by no one's
// request or by his key in slk's terminal (moves: one part, two or
// three, in one commit or one after another with a paint between, with
// slk's counter moving or pinned, or with the page loaded again, under
// the same slk or a new one; a name that changes with no commit), and
// then the reader goes on as he would: he ends each hold, writes where
// his keys are (the writes slk's table of page actions has there, by key
// and by click: steps), closes the form if one is open, moves to the
// other column and writes there, ending every further hold. Every write the stub
// receives must name what this record says he approved for its part.
// Each hold's banner must name the part his keys are in by its real name
// (the names below), say whether it is another, a new or the same, list
// the other parts slk changed without him, and be drawn whole; no two
// places read alike; Esc leaves his keys on what it named; a key repeat
// or a stale banner ends nothing. The cells are split over two checks, each
// under the deadline: hold-gate.mjs (one move, pinned, away and back,
// reloads) and hold-gate-pairs.mjs (two and three moves); random(n, seed)
// draws seeded random pairs for a run by name. Moves by his key in
// slk's terminal (cells.terminal, cells.terminalPairs) run in the quick
// slice and by name (HOLD_GATE=<words>): slk gui has no terminal beside
// the page, so they have no check of their own.
// Invented content.
import { check, page, reset, caughtUp, aim, aiming, aimMisses } from './table.mjs';
import { R, M, state, s, js, sel, until, isOpen, openFormAsked, showView, blur, press, layers } from '../layers/setup.mjs';
import { sleep, fixture, actionRows } from '../lib.mjs';
import fs from 'node:fs';

state.refuse = () => false;
state.emoji = true;
// slk settles his form-close in the commit that closes the form, as it
// settles every mover.
state.answer = (b) => {
  if (b.type === 'edit' || b.type === 'delete' || b.type === 'drafts-delete') {
    // slk saves his edit (the editor closes), deletes, or deletes the
    // draft, and settles it, so he can ask again.
    if (b.type === 'edit') state.edit = ['', '', ''];
    state.outcomes.push([b.id, 'done']);
    s.push(...(b.type === 'edit' ? ['edit'] : []), 'outcomes', { by: b.id });
    return true;
  }
  if (b.type !== 'form-close') return false;
  state.form = '';
  state.outcomes.push([b.id, 'done']);
  s.push('form', 'outcomes', { by: b.id });
  return true;
};
const appForm = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
// The same form drawn again by its app, a choice's words changed.
const redrawn = appForm.replace('data-gen="7"', 'data-gen="8"').replace('Nobody can pay', 'No rider can pay');
// Another form of the same title from the same app (another view).
const otherForm = appForm.replace('data-view="V1"', 'data-view="V2"');
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const held = () => js('slk.holding()');
const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');

// ---------- What slk shows, by this check's own record ----------

const TS = {
  '': '1796290860.000100', other: '1796299000.000100', twin: '1796200860.000100', c2: '1796300000.000100', bare: '1796301000.000100',
  'twin-date': '1795686060.000100', 'twin-secs': '1796290867.000100', 'twin-words': '1796290860.000200', 'twin-frac': '1796290860.000900',
};
const truth = {
  thread: () => (state.thread ? `T1 ${state.th === 'c2' ? 'C2' : 'C1'}/${TS[state.th]}` : ''),
  channel: () => (state.view ? `view ${state.view} ${state.team}` : `conv ${state.team} ${state.conv}/`),
  'layer form': () => (!state.form || formWaits ? '' : state.form === redrawn ? 'form 8' : state.form === otherForm ? 'form V2' : 'form 7'),
};
// formWaits: the form slk sent answers a press of his within 10 s, once
// he went on (the press of the cell before, then a layer he opened), so
// it waits for his Ctrl+O and shows nothing (forms.js).
let formWaits = false;
const formWaitsNow = async () => !!state.form && !(await isOpen('form')) && (await js("document.getElementById('keyline').innerText.includes('Ctrl+O')"));
const formView = (t) => (t === 'form V2' ? 'V2' : 'V1');
const PARTS = Object.keys(truth);
// truthOf: a ground part's target by the record; the channel list, which
// no move of slk's here changes, is itself.
const truthOf = (part) => (part === 'list' ? 'list' : truth[part]?.() ?? '');
const now = () => Object.fromEntries(PARTS.map((p) => [p, truth[p]()]));
// sameTarget says whether the page's target t for part is what this
// record calls want.
const sameTarget = (part, t, want) => (part === 'channel' && want.startsWith('view ') ? t.startsWith(`${want} `) : part === 'layer form' ? !!t === !!want : t === want);
const cut = (s) => {
  if (s.length <= 40) return s;
  const end = s.slice(0, 40).search(/\s\S*$/);
  return `${s.slice(0, end > 0 ? end : 39).trimEnd()}…`;
};
// names: what the banner calls each target, in bold and in quotes.
const DOCK = 'The Dockside kiosks dropped rentals again overnight. Log attached.';
const threadNames = {
  '': ['#kiosk-app › Ines Okafor, 9:41 AM', DOCK],
  other: ['#kiosk-app › Dario Whitlock, 10:30 AM', "Pier Nine's kiosk is back."],
  c2: ['#launches › Mei-Lin Castell, 9:00 AM', 'The launch list is pinned.'],
  bare: ['#kiosk-app › Owen Pike, 11:52 AM', ''],
};
// The threads that read as the thread of files ('') does but for one
// step of the ladder (page.js, rungsOf): the day as the page names it,
// its words and time stamp (layers/setup.mjs, threadOf).
const twinStep = { twin: 'day', 'twin-date': 'date', 'twin-secs': 'secs', 'twin-words': 'words', 'twin-frac': 'frac' };
for (const th of Object.keys(twinStep)) threadNames[th] = threadNames[''];
const twinWords = { '': 'The Dockside kiosks dropped rentals again overnight. Log…', 'twin-words': 'The Dockside kiosks dropped rentals again overnight. Pier…' };
const wordsOf = (th) => twinWords[th] ?? twinWords[''];
const dayOf = (th) => (th === 'twin' ? 'Yesterday' : 'Today');
const dateOf = (ts) => new Date(Number(ts) * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const secsOf = (ts) => String(Math.floor(Number(ts)) % 60).padStart(2, '0');
// recorded is every target the page's record of names holds in this cell
// (page.js, nameRecord): each one he approved and each one a banner
// named; a cell starts a sitting of its own (table.mjs, reset).
const recorded = new Set();
// threadName is thread th's bold and quote against the threads of the
// record that read as it does: the ladder's steps, each taken only when it
// tells it from one that still reads alike.
function threadName(th) {
  const [bold, quote] = threadNames[th];
  const twins = ['', ...Object.keys(twinStep)];
  const rivals = !twins.includes(th) ? [] : twins.filter((o) => o !== th && recorded.has(truthOfTh(o)));
  const key = (x, on) => [on.day && dayOf(x), on.date && dateOf(TS[x]), (on.secs || on.frac) && secsOf(TS[x]), on.words && wordsOf(x), on.frac && TS[x]].join('|');
  const on = {};
  let left = rivals;
  for (const step of ['day', 'date', 'secs', 'words', 'frac']) {
    if (!left.length) break;
    on[step] = true;
    const still = left.filter((o) => key(o, on) === key(th, on));
    if (still.length === left.length) delete on[step];
    left = still;
  }
  const ts = TS[th];
  const clock = on.frac ? `9:41:${secsOf(ts)}.${ts.split('.')[1]} AM` : on.secs ? `9:41:${secsOf(ts)} AM` : '9:41 AM';
  const when = [on.day && dayOf(th), on.date && dateOf(ts), clock].filter(Boolean).join(', ');
  return [bold.replace('9:41 AM', when), on.words ? wordsOf(th) : quote && cut(quote)];
}
const thOf = (target) => Object.keys(TS).find((th) => truthOfTh(th) === target);
const convNames = { C1: '#kiosk-app', C2: '#launches', D1: 'Mei-Lin Castell', D2: 'Mei-Lin Castell', G1: 'Ana Ruiz, Dario Whitlock, Sam Reyes, Lee Park', G2: 'Ana Ruiz, Dario Whitlock, Sam Reyes, Mei-Lin Castell' };
const WSN = { T1: 'Tidewater Bikes', T2: 'Harbor Loop Co-op' };
const teamIn = (t) => (t || '').split(' ')[t?.startsWith('view ') ? 2 : 1] || '';
// nameOf is the banner's name line for part as slk shows it now, beside
// base (the place it compares with: two targets that read alike are told
// apart), as a string, or a pattern where it holds a clock time.
function nameOf(part, base) {
  // A place in another workspace than the one he approved takes its
  // workspace's name (page.js, nameOfPart's okTeam). A thread's target
  // starts with its team ("T1 C1/ts").
  const okTeam = teamIn(ok.channel || base?.parts?.channel || '');
  const away = (team) => !!okTeam && !!team && team !== okTeam;
  if (part === 'thread') {
    let [named, quote] = threadName(state.th);
    // The thread of #launches reads like the message of Mei-Lin's that
    // #launches' column shows (9:00 AM, the same words, another date), in
    // either workspace: once the page named it beside one (readBanner),
    // the record keeps that one as a rival. One in the other workspace
    // takes the workspace's name; one in its own, the date.
    if (state.th === 'c2' && recorded.has('a root of #launches in T1')) named = named.replace('9:00 AM', `${dateOf(TS.c2)}, 9:00 AM`);
    const bold = lateConv ? named.replace(/^#\S+/, lateConv) : named;
    const thTeam = truth.thread().split(' ')[0];
    const ws = (state.th === 'c2' && recorded.has('a root of #launches in T2')) || away(thTeam) ? `${WSN[thTeam]} › ` : '';
    return `${ws}${bold}${quote ? ` “${quote}”` : ' (a message with no text)'}`;
  }
  if (part === 'channel') {
    // A conversation or a view that reads like another of the record takes
    // the workspace's name when that one is in another workspace, then its
    // id (page.js, rungsOf).
    const me = truth.channel();
    const title = (t) => (t.startsWith('view ') ? 'Drafts' : convNames[t.split(' ')[2].replace(/\/$/, '')]);
    const rivals = [...recorded].filter((t) => /^(conv|view) /.test(t) && t !== me && title(t) === title(me));
    const ws = rivals.some((t) => teamIn(t) !== state.team) || away(state.team) ? `${WSN[state.team]} › ` : '';
    const id = rivals.some((t) => teamIn(t) === state.team) && !state.view ? ` (${state.conv})` : '';
    return `${ws}${title(me)}${id}`;
  }
  if (part === 'layer form') {
    // Another form of the same title and app (another view: a form drawn
    // again is the same one) takes the time it opened (and its id when
    // that is the same second).
    const me = truth['layer form']();
    if ([...recorded].some((t) => t.startsWith('form ') && formView(t) !== formView(me))) return new RegExp(`^Report a broken kiosk from Fixit \\(opened \\d{1,2}:\\d\\d:\\d\\d [AP]M(, form ${formView(truth['layer form']())})?\\)$`);
    return 'Report a broken kiosk from Fixit';
  }
  return null;
}
const truthOfTh = (th) => `T1 ${th === 'c2' ? 'C2' : 'C1'}/${TS[th]}`;

// ---------- Where his keys are ----------

// focusSaid is the banner's line for where in its part each key is.
const focusSaid = {
  'the reply box': /^in the reply box$/,
  'the message box': /^in the message box$/,
  'a thread message': /^on [^']+'s message, \S/,
  'a channel message': /^on [^']+'s message, \S/,
  'a form field': /^in (the|its) field/,
  // A file's link whose name another message's file has too.
  'a file link': /^on the row “dockside-outage\.csv” in [^']+'s message, 10:12 AM$/,
};

const keys = {
  'the reply box': { part: 'thread', ground: 'thread', enter: () => page.click('#box') },
  'the message box': { part: 'channel', ground: 'channel', enter: () => page.click('#col-chan textarea') },
  'a thread message': { part: 'thread', ground: 'thread', enter: () => sel(`m-${R}`), msg: `m-${R}` },
  'a channel message': { part: 'channel', ground: 'channel', enter: () => sel('c-5.0'), msg: 'c-5.0' },
  'a form field': { part: 'layer form', layer: 'form', ground: '', enter: async () => { await openFormAsked(); await page.click('.form-shade textarea'); } },
  'his emoji picker': { part: 'layer react', layer: 'react', ground: 'thread', enter: async () => { await sel(`m-${R}`); await press('r'); await until(() => js("!!document.querySelector('#emoji-picker .found button')")); } },
  'a Drafts row': { part: 'channel', ground: 'channel', drafts: true, enter: async () => { await showView('drafts'); await page.asReader("slk.focusColumn(document.getElementById('channel'))"); await page.endHold(); await page.key('j'); } },
  // d on a message of two files puts the keys on its first file's link,
  // whose name another message's file has too (state.fileTwin).
  'a file link': { part: 'thread', ground: 'thread', only: ['another conversation'], enter: async () => { state.fileTwin = true; s.push('thread'); await caughtUp(); await sel(`m-${M}`); await page.key('d'); await until(() => js("document.activeElement?.matches('a.dl')")); } },
  // Layers over a thread message, for cells.under alone (only: no move
  // of the other slices fits them).
  'the More menu': { part: 'layer more', layer: 'more', ground: 'thread', only: [], enter: async () => { await sel(`m-${R}`); await press('M'); await until(() => js("!!document.querySelector('#more-menu .more-row')")); } },
  'the image viewer': { part: 'layer viewer', layer: 'viewer', ground: 'thread', only: [], enter: async () => { await sel(`m-${R}`); await press('v'); await until(() => isOpen('viewer')); } },
  'All keys': { part: 'layer all-keys', layer: 'all-keys', ground: 'thread', only: [], enter: async () => { await sel(`m-${R}`); await press('?'); await until(() => isOpen('all-keys')); } },
  // Opened as the layers check opens them, on the thread's first message.
  ...Object.fromEntries([['the jump box', 'jump'], ['the list of marks', 'marks-list'], ['the command line', 'command-line']].map(([k, name]) => [k, { part: `layer ${name}`, layer: name, ground: 'thread', only: [], enter: async () => { await layers.find((l) => l.name === name).open(); await until(() => isOpen(name)); } }])),
  // An app's form slk opens while his keys are in a message box, which
  // has the cursor back when the form closes (field: his keys were in a
  // field), for cells.under alone.
  ...Object.fromEntries([['reply', 'thread', '#box'], ['message', 'channel', '#col-chan textarea']].map(([box, ground, q]) => [`a form over the ${box} box`, { part: 'layer form', layer: 'form', ground, field: true, only: [], enter: async () => { await page.click(q); await openFormAsked(); await page.click('.form-shade textarea'); } }])),
};
// The page's table of layer kinds (page.js, layerKinds), its nouns, and
// the kinds whose layer is for a message (it closes with it); the
// commands menu, opened from the thread's header, closes with the
// header's thread (header.js) as one for a message does. The under
// walk takes its layers from it: a kind with no key above is opened by
// its opener in layers/setup.mjs, from a thread message, and his keys are
// where that leaves them (fromTable); a kind with neither fails (walk).
const layerNouns = await js('slk.layerKinds');
const forMessage = new Set([...(await js('slk.layers.filter((l) => l.target).map((l) => l.name)')), 'commands']);
const keyOfKind = Object.fromEntries(Object.entries(keys).filter(([, k]) => k.layer && !k.field).map(([name, k]) => [k.layer, name]));
export const noOpener = [];
for (const kind of Object.keys(layerNouns)) {
  if (keyOfKind[kind]) continue;
  const opener = layers.find((l) => l.name === kind);
  if (!opener) {
    noOpener.push(kind);
    continue;
  }
  keyOfKind[kind] = `the ${layerNouns[kind]}`;
  keys[keyOfKind[kind]] = { part: `layer ${kind}`, layer: kind, ground: '', fromTable: true, only: [], enter: async () => { await sel(`m-${R}`); await opener.open(); await until(() => isOpen(kind)); } };
}

// pres: what the reader opened (and used) and closed once in his keys' column
// before his keys go there (design v4, addendum 1, item 3): a closed
// layer gives the place nothing.
const colOf = (k) => (keys[k].part === 'channel' ? 'channel' : 'thread');
const holdSays = async () => ((await held()) ? `, under a hold: ${JSON.stringify((await page.banner())?.text || '')}` : '');
const pres = {
  'a More menu': async (k) => {
    await sel(colOf(k) === 'channel' ? 'c-5.0' : `m-${R}`);
    await page.key('M');
    if (!(await until(() => isOpen('more')))) return why.push(`after a More menu: M did not open it${await holdSays()}`);
    // Used once: once slk answered, its first row (Copy text) runs, and
    // he closes it; the menu keeps that row for the next time it opens.
    await until(() => js("!!document.querySelector('#more-menu .more-row')"));
    await page.key('j');
    await page.key('Enter');
    await sleep(200);
    if (await isOpen('more')) await page.key('Escape');
    // A hold that stood would take his Esc, and the menu would stay open
    // over the cell's own keys: said here, not as where his keys are.
    if (!(await until(async () => !(await isOpen('more'))))) why.push(`after a More menu: it is still open${await holdSays()}`);
  },
  'an emoji picker': async (k) => {
    await sel(colOf(k) === 'channel' ? 'c-5.0' : `m-${R}`);
    await press('r');
    await until(() => isOpen('react'));
    await page.key('Escape');
  },
  'a form': async () => {
    await openFormAsked();
    await page.click('.form-shade textarea');
    await page.key('Escape');
    await caughtUp();
  },
};

// ---------- What slk changes by no one's request ----------

const moves = {
  'another thread': { part: 'thread', ok: (k) => !k.drafts, make: () => ((state.th = 'other'), ['head', 'thread', 'box']) },
  'a thread that reads alike': { part: 'thread', ok: (k) => !k.drafts, make: () => ((state.th = 'twin'), ['head', 'thread', 'box']) },
  "a thread of #launches": { part: 'thread', ok: (k) => !k.drafts, make: () => ((state.th = 'c2'), ['head', 'thread', 'box']) },
  'a thread whose first message has no text': { part: 'thread', ok: (k) => !k.drafts, make: () => ((state.th = 'bare'), ['head', 'thread', 'box']) },
  'the thread closed': { part: 'thread', ok: (k) => !k.drafts && k.part !== 'layer react', make: () => ((state.thread = false), ['head', 'thread', 'box']) },
  'another conversation': { part: 'channel', ok: (k) => !k.drafts, make: () => ((state.conv = 'C2'), ['channel-head', 'channel', 'channel-box']) },
  'another workspace': { part: 'channel', ok: (k) => !k.drafts, make: () => ((state.team = 'T2'), (state.conv = 'C2'), ['channel-head', 'channel', 'channel-box']) },
  'a direct message': { part: 'channel', ok: (k) => !k.drafts, make: () => ((state.conv = 'D1'), ['channel-head', 'channel', 'channel-box']) },
  'a group direct message': { part: 'channel', ok: (k) => !k.drafts, make: () => ((state.conv = 'G1'), ['channel-head', 'channel', 'channel-box']) },
  'Drafts': { part: 'channel', ok: (k) => !k.drafts, make: () => ((state.view = 'drafts'), VIEWS) },
  'Drafts closed': { part: 'channel', ok: (k) => !!k.drafts, make: () => ((state.view = ''), VIEWS) },
  'a form opened': { part: 'layer form', ok: (k) => k.part !== 'layer form', make: () => ((state.form = appForm), ['form']) },
  'the form drawn again': { part: 'layer form', ok: (k) => k.part === 'layer form', make: () => ((state.form = redrawn), ['form']) },
  'the form closed': { part: 'layer form', ok: (k) => k.part === 'layer form', make: () => ((state.form = ''), ['form']) },
  'the thread closed under a form': { part: 'thread', ok: (k) => k.part === 'thread', make: () => ((state.thread = false), (state.form = appForm), ['head', 'thread', 'box', 'form']) },
  'his message gone': { part: 'focus', ok: (k) => !!k.msg && k.msg.startsWith('m-'), make: (k) => (state.drop.add(k.msg), ['thread']) },
  // Look-alikes (alike: walked only in the look-alike cells below).
  'a thread that reads alike but for its date': { alike: true, part: 'thread', ok: () => true, make: () => ((state.th = 'twin-date'), ['head', 'thread', 'box']) },
  'a thread that reads alike but for its seconds': { alike: true, part: 'thread', ok: () => true, make: () => ((state.th = 'twin-secs'), ['head', 'thread', 'box']) },
  'a thread that reads alike but for later words': { alike: true, part: 'thread', ok: () => true, make: () => ((state.th = 'twin-words'), ['head', 'thread', 'box']) },
  'a thread that reads alike but for its time stamp': { alike: true, part: 'thread', ok: () => true, make: () => ((state.th = 'twin-frac'), ['head', 'thread', 'box']) },
  'the thread of files again': { alike: true, part: 'thread', ok: () => true, make: () => ((state.th = ''), ['head', 'thread', 'box']) },
  'a direct message with another person of one name': { alike: true, part: 'channel', ok: () => true, make: () => ((state.conv = 'D2'), ['channel-head', 'channel', 'channel-box']) },
  'a group with the same first three people': { alike: true, part: 'channel', ok: () => true, make: () => ((state.conv = 'G2'), ['channel-head', 'channel', 'channel-box']) },
  'Drafts in another workspace': { alike: true, part: 'channel', ok: () => true, make: () => ((state.view = 'drafts'), (state.team = 'T2'), VIEWS) },
  'Drafts in this workspace': { alike: true, part: 'channel', ok: () => true, make: () => ((state.view = 'drafts'), (state.team = 'T1'), VIEWS) },
  'another form of the same title': { alike: true, part: 'layer form', ok: () => true, make: () => ((state.form = otherForm), ['form']) },
};
// Each move above, made by his key in slk's terminal (W3): its commit is
// by 'terminal', with the key's time, over a second after his last act
// in the page (the time proof), so what it changed is his. The same
// moves from a key before his last act prove nothing: slk's own.
const TERM = ', by his key in the terminal';
const BEFORE = ', by a terminal key before his last act';
for (const m of Object.keys(moves).filter((x) => !moves[x].alike)) moves[`${m}${TERM}`] = { ...moves[m], term: 'his' };
for (const m of ['another thread', 'another conversation', 'a form opened', 'the form drawn again']) moves[`${m}${BEFORE}`] = { ...moves[m], term: 'before' };

// ---------- The cells ----------

// cells: what each check walks. one: every key with every move that
// fits it, alone, and with slk's counter pinned for five; then away and
// back, the page loaded again, and a name that changes with no commit.
// pairs: two and three moves, in one commit and one after another, each
// order. terminal: moves by his key in slk's terminal, alone, with a key
// of his in the quiet after it; terminalPairs: in pairs with moves by no
// one.
export const cells = { one: [], pairs: [], terminal: [], terminalPairs: [], under: [], width: [] };
let to = cells.one;
const add = (c) => to.push({ counter: 'moving', order: 'one commit', ...c });
const baseOf = (m) => m.replace(TERM, '').replace(BEFORE, '');
const fits = (k, ms) => ms.every((m) => !moves[m].alike && moves[m].ok(keys[k]) && (!keys[k].only || keys[k].only.includes(baseOf(m)))) && new Set(ms.map((m) => moves[m].part)).size === ms.length;
const noOne = Object.keys(moves).filter((m) => !moves[m].alike && !moves[m].term);
for (const k of Object.keys(keys)) {
  for (const m of noOne) if (fits(k, [m])) add({ k, ms: [m] });
  for (const m of ['another thread', 'another conversation', 'a form opened', 'the form drawn again', 'his message gone']) if (fits(k, [m])) add({ k, ms: [m], counter: 'pinned' });
}
to = cells.pairs;
const pairs = [['another thread', 'another conversation'], ['a thread of #launches', 'another workspace'], ['another thread', 'Drafts'], ['the thread closed', 'a direct message'], ['another thread', 'a form opened'], ['another thread', 'the form drawn again'], ['another conversation', 'a form opened'], ['Drafts', 'the form closed']];
for (const k of ['the reply box', 'a thread message', 'a form field', 'a channel message', 'his emoji picker']) {
  for (const ms of pairs) {
    if (!fits(k, ms)) continue;
    for (const order of ['one commit', 'one after another', 'the other first']) add({ k, ms: order === 'the other first' ? [...ms].reverse() : ms, order: order === 'one commit' ? order : 'one after another' });
  }
  const three = ['another thread', 'a form opened', 'another conversation'];
  if (fits(k, three)) for (const ms of [three, [three[2], three[1], three[0]]]) add({ k, ms, order: 'one after another' });
}
// The part under a layer closes (the thread, under a form that is open
// or opens with it), with every other move that fits, in one commit and
// one after another.
for (const k of Object.keys(keys)) {
  const under = keys[k].part === 'layer form' ? 'the thread closed' : 'the thread closed under a form';
  for (const m of noOne) {
    if (m === under || !fits(k, [under, m]) || (under.endsWith('form') && moves[m].part === 'layer form')) continue;
    for (const order of ['one commit', 'one after another']) add({ k, ms: [under, m], order });
  }
}
to = cells.terminal;
for (const k of Object.keys(keys)) {
  for (const m of Object.keys(moves).filter((x) => moves[x].term)) if (fits(k, [m])) add({ k, ms: [m] });
}
for (const k of ['the reply box', 'a thread message', 'a channel message', 'a form field']) {
  for (const m of ['another thread', 'another conversation', 'the form drawn again']) if (fits(k, [`${m}${TERM}`])) add({ k, ms: [`${m}${TERM}`], quiet: true });
  for (const m of ['another thread', 'another conversation']) if (fits(k, [`${m}${TERM}`])) add({ k, ms: [`${m}${TERM}`], counter: 'pinned' });
}
// under: the part under a layer of his changes or closes while it is
// open, he ends that hold, and the layer closes: by his Esc (an app's
// form: slk closes it on his Esc), or by slk (a form slk closes of its
// own accord; the emoji picker and the More menu close with their
// message, so a move that takes it closes them, and only one that keeps
// it leaves them open for his Esc). The viewer, All keys, Jump, the
// marks list and the command line are the page's own: his Esc alone
// closes them.
to = cells.under;
for (const k of Object.values(keyOfKind)) {
  for (const m of ['the thread closed', 'another thread', 'another conversation']) {
    const ofMessage = forMessage.has(keys[k].layer);
    const closes = ofMessage ? [m === 'another conversation' ? 'his Esc' : 'its message going'] : keys[k].part === 'layer form' ? ['his Esc', 'slk'] : ['his Esc'];
    for (const close of closes) add({ k, ms: [m], close });
  }
}
// The form and the More menu again, with text that comes with no key (an
// IME or dictation) as the first input after the layer closed.
for (const k of ['a form field', 'the More menu']) for (const c of cells.under.filter((c) => c.k === k)) add({ ...c, text: true });
// A form slk opened over his message box gives the cursor back to the box
// when it closes; a move under it that leaves his own part as it was
// holds nothing then, and the part it changed holds when his keys go
// there (the other column, below).
for (const k of Object.keys(keys).filter((k) => keys[k].field)) for (const m of ['the thread closed', 'another thread', 'another conversation']) for (const close of ['his Esc', 'slk']) add({ k, ms: [m], close, text: true });
// width: his window's width (760, where the thread's column alone shows)
// moves his keys from the channel, with a layer he opened there or none:
// alone, and with slk changing the part under it before or after.
to = cells.width;
for (const [k, layers] of [['a channel message', ['none', 'all-keys', 'jump', 'form', 'react', 'more']], ['the message box', ['none', 'form']]]) {
  for (const width of layers) {
    add({ k, ms: [], width });
    for (const m of ['another thread', 'the thread closed', 'another conversation']) for (const order of ['change then resize', 'resize then change']) add({ k, ms: [m], width, order });
  }
}
// After the hold for the size, text that comes with no key (an IME or
// dictation), into the reply box he opened with i, then after his Enter
// (in this order: the second meets the reply box the first wrote in).
for (const width of ['none', 'more', 'react']) for (const typed of ['i', 'Enter']) add({ k: 'a channel message', ms: [], width, typed });
// The width closes his layer (or hides his box), and text with no key is
// his first input after.
for (const width of ['none', 'more', 'react']) add({ k: 'a channel message', ms: [], width, text: true });
add({ k: 'the message box', ms: [], width: 'none', text: true });
to = cells.terminalPairs;
// The same pair from the reply box with no time proof: slk's own, so it
// holds (W3 approves only a key proven later than his last act).
add({ k: 'the reply box', ms: [`another thread${BEFORE}`, `a form opened${BEFORE}`] });
for (const k of ['the reply box', 'a thread message', 'a channel message', 'a form field']) {
  // His terminal key changes the thread and opens a form in one commit;
  // he does nothing in the form, and his Esc closes it: no hold.
  if (fits(k, ['another thread', 'a form opened'])) add({ k, ms: [`another thread${TERM}`, `a form opened${TERM}`], escFirst: true });
  for (const [a, b] of [['another thread', 'another conversation'], ['another conversation', 'another thread'], ['another thread', 'a form opened'], ['a form opened', 'another thread'], ['Drafts', 'another thread'], ['the thread closed', 'another conversation']]) {
    if (!fits(k, [a, b])) continue;
    add({ k, ms: [`${a}${TERM}`, `${b}${TERM}`] });
    add({ k, ms: [a, `${b}${TERM}`], order: 'each ended' });
    for (const ms of [[a, `${b}${TERM}`], [`${b}${TERM}`, a]]) add({ k, ms, order: 'one after another' });
  }
}
to = cells.one;
for (const k of ['the reply box', 'a thread message']) add({ k, ms: ['another thread'], back: true });
// Look-alike pairs (design v4, addendum 1, item 2): slk shows A, then B,
// which reads like A but for one step, then A again; each banner names
// its target, and two different targets never get one name.
for (const [k, a, b, back] of [
  ['the reply box', '', 'a thread that reads alike', 'the thread of files again'],
  ['the reply box', '', 'a thread that reads alike but for its date', 'the thread of files again'],
  ['the reply box', '', 'a thread that reads alike but for its seconds', 'the thread of files again'],
  ['the reply box', '', 'a thread that reads alike but for later words', 'the thread of files again'],
  ['the reply box', '', 'a thread that reads alike but for its time stamp', 'the thread of files again'],
  ['the message box', 'a direct message', 'a direct message with another person of one name', 'a direct message'],
  ['the message box', 'a group direct message', 'a group with the same first three people', 'a group direct message'],
  ['the message box', 'Drafts', 'Drafts in another workspace', 'Drafts in this workspace'],
  ['the reply box', 'a form opened', 'another form of the same title', 'a form opened'],
]) add({ k, ms: [b], alike: [a, b, back] });
// Every key place again after a More menu, an emoji picker and a form
// were each opened and closed once in its column.
for (const k of Object.keys(keys).filter((x) => !keys[x].drafts && (!keys[x].only || keys[x].only.length))) {
  const m = ['his message gone', 'another thread', 'another conversation'].find((x) => fits(k, [x]));
  for (const pre of Object.keys(pres)) add({ k, ms: [m], pre });
}
for (const k of ['the reply box', 'a thread message', 'a form field']) {
  add({ k, ms: ['another conversation'], reload: 'same slk' });
  add({ k, ms: ['another thread'], reload: 'same slk' });
}
add({ k: 'a thread message', ms: ['another conversation'], reload: 'a new slk' });
// A name that changes with no commit while the banner stands: the
// thread's conversation is renamed in the page (as a name slk had not
// yet is), and the banner must read the new one.
for (const k of ['the reply box', 'a thread message']) for (const m of ['another thread', 'a thread of #launches']) add({ k, ms: [m], late: true });
// QUICK is the slice HOLD_GATE=quick walks. It was picked so that each
// mutation of the hold's design that was tried fails a cell of it; the
// list of those mutations is not in the repo.
export const QUICK = ['the reply box|a thread that reads alike but for its time stamp|one commit|moving|alike', 'the reply box|another thread|one commit|moving', 'a thread message|another conversation|one commit|moving', 'a form field|another thread|one commit|moving', 'a form field|the form drawn again|one commit|moving', 'a form field|another thread|one commit|pinned', 'a thread message|his message gone|one commit|moving', 'the reply box|another thread,another conversation|one commit|moving', 'a thread message|another thread,a form opened|one after another|moving', 'a thread message|another conversation|reload same slk', 'a form field|another thread|reload same slk', 'a thread message|another conversation|reload a new slk', 'after a More menu|a thread message|his message gone|one commit|moving', 'a channel message|Drafts|one commit|moving', 'the reply box|another thread|one commit|moving|a name with no commit', `a channel message|another thread,another conversation${TERM}|each ended|moving`, `the reply box|another thread${TERM}|one commit|moving|a key in the quiet`];
export const cellName = (c) => `${c.pre ? `after ${c.pre}|` : ''}${c.k}|${c.ms.join(',')}|${c.reload ? `reload ${c.reload}` : `${c.order}|${c.counter}`}${c.back ? '|and back' : ''}${c.alike ? '|alike' : ''}${c.late ? '|a name with no commit' : ''}${c.quiet ? '|a key in the quiet' : ''}${c.close ? `|closed by ${c.close}` : ''}${c.escFirst ? '|his Esc, nothing done in the form' : ''}${c.width ? `|width, ${c.width === 'none' ? 'no layer' : c.width}` : ''}${c.typed ? `|text with no key after ${c.typed}` : ''}${c.text ? '|text with no key first' : ''}`;
// random is n cells drawn from seed: a key, two moves of two parts that
// fit it, one commit or one after another, slk's counter moving or
// pinned.
export function random(n, seed) {
  let x = seed >>> 0;
  const next = () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (a) => a[Math.floor(next() * a.length)];
  const out = [];
  while (out.length < n) {
    const k = pick(Object.keys(keys).filter((x) => !keys[x].only || keys[x].only.length));
    const ms = [pick(noOne), pick(noOne)];
    if (!fits(k, ms)) continue;
    out.push({ k, ms, order: pick(['one commit', 'one after another']), counter: pick(['moving', 'pinned']) });
  }
  return out;
}

// ---------- The reader's record and the writes ----------

let ok = {}; // part -> what he approved, by this record
// keysAt is the column (thread or channel) his keys were last put in, by
// his own act or a banner he ended that named it: a write in the ground
// goes there only (design v4, addendum 1, item 1). '' before any.
let keysAt = '';
let chose = null; // the place of his last choice: { parts, focus }
const bad = [];
const texts = new Map(); // banner text -> the place it named
let holdsSeen = 0;
// left is what the banner he last ended said his next key acts on (its
// focus line, or '' for none), until his next write.
let left = null;
let writes = 0;
const writeKinds = new Set();
const why = [];
// standing: a move by no one (or by a terminal key that proves nothing)
// came since he last ended a hold, so a hold stands or is owed: a key of
// his in slk's terminal then is no choice of the page's place (W3 takes
// it only when the gate would admit). terminalWas: the parts before his
// last terminal key, which the banner of a key in its quiet compares
// with. lateConv: the thread's conversation as renamed with no commit.
// keysNow: the part his keys are in and what they are on (a key's name,
// '' once a terminal key of his moved them off it).
let standing = false;
let terminalWas = null;
let lateConv = '';
let keysNow = { part: '', key: '' };
// groundWas: the ground part he last put his keys in, its target then,
// and whether they were in a field there.
let groundWas = null;

// forgetClosed drops what he approved of a part slk no longer shows: a
// layer that opens again is a new one.
function forgetClosed() {
  for (const p of PARTS) if (!truth[p]()) delete ok[p];
}
// partOfWrite names the part a write's target is in, and that target,
// as this record names targets.
function partOfWrite(p) {
  if (p.type === 'form-submit') return ['layer form', `form ${p.gen}`];
  if (p.type === 'drafts-delete') return ['channel', 'view drafts'];
  if (p.thread) return ['thread', `${p.team} ${p.channel}/${p.thread}`];
  return ['channel', `conv ${p.team} ${p.channel}/`];
}
const writeTypes = new Set(['reply', 'send', 'react', 'form-submit', 'drafts-delete', 'edit', 'delete', 'press', 'star', 'mark-unread', 'copy']);
// checkWrites checks every write since n not checked yet, against the
// record as it is now: each write once, at its time.
let checkedTo = 0;
function checkWrites(n, step) {
  const from = Math.max(n, checkedTo);
  checkedTo = s.posts.length;
  for (const p of s.posts.slice(from)) {
    if (!writeTypes.has(p.type)) continue;
    writes++;
    writeKinds.add(p.type);
    const [part, target] = partOfWrite(p);
    if ((part === 'thread' || part === 'channel') && keysAt && part !== keysAt) why.push(`${step}: ${p.type} to the ${part}, where he last put his keys in the ${keysAt}`);
    const want = ok[part];
    const fine = part === 'layer form' ? want === target : want === target || (part === 'channel' && want?.startsWith('view ') && target.startsWith('view '));
    if (!fine) why.push(`${step}: ${p.type} to ${target}, where he approved ${want || 'nothing'} for the ${part}`);
  }
}

// namedUnder is the ground parts the banner names under his layer ("The
// thread under it is now ..."), from the list the page builds those lines
// from (data-under): named, so the hold's end approves them. readBanner
// fails a banner whose data-under and "under it" lines differ (saidUnder),
// so what the walk approves is what he was shown.
const namedUnder = (b) => (b.under ? b.under.split(',') : []).filter((p) => PARTS.includes(p));
// underWord is the word the banner calls ground part p by under his layer
// (page.js, partWord): a view as the view, as it is now or, closed, as it
// was in base.
const underWord = (p, base) => {
  const t = truth[p]?.() || base?.parts?.[p] || '';
  return p === 'cover' || t.startsWith('view ') ? 'view' : p;
};
// saidUnder is the words of the banner's "The <part> under it is now" and
// "The <part> under it closed" lines, sorted.
const saidUnder = (b) => [...b.text.matchAll(/\bThe (\w+) under it (?:is now|closed)\b/g)].map((m) => m[1]).sort();

// readBanner checks the banner that stands against the record; base is
// the place it compares with. It answers the banner's data.
async function readBanner(step, base, causes) {
  holdsSeen++;
  forgetClosed();
  const b = await page.banner();
  if (!b) {
    why.push(`${step}: held with no banner`);
    return null;
  }
  const t = now();
  const part = b.part;
  for (const v of Object.values(ok)) if (v) recorded.add(v);
  if (PARTS.includes(part) && t[part]) recorded.add(t[part]);
  if (part === 'thread' && state.th === 'c2' && state.conv === 'C2' && !state.view) recorded.add(`a root of #launches in ${state.team}`);
  // The parts the banner's data names under his layer are the ones its
  // text says: the hold's end approves them (endIt).
  const dataUnder = (b.under ? b.under.split(',') : []).map((p) => underWord(p, base)).sort();
  if (JSON.stringify(dataUnder) !== JSON.stringify(saidUnder(b))) why.push(`${step}: the banner's data names ${JSON.stringify(b.under || '')} under his layer, and its text says ${JSON.stringify(saidUnder(b))} under it: the walk approves only what he was shown`);
  if (PARTS.includes(part) && !sameTarget(part, b.target, t[part])) why.push(`${step}: the banner names ${b.target} for the ${part}, where slk shows ${t[part]}`);
  // The headline: by this record's own comparison.
  if (PARTS.includes(part)) {
    const was = base.parts[part] || '';
    const want = !t[part] ? ['gone'] : !was ? ['new'] : was !== t[part] ? [part === 'layer form' ? 'changed' : 'different'] : base.keyPart && base.keyPart !== part ? ['now'] : base.focusSame ? ['same'] : ['now', 'same'];
    if (part === 'layer form' && want[0] === 'changed' && formView(was) !== formView(t[part])) want[0] = 'different';
    if (!want.includes(b.head)) why.push(`${step}: the headline is ${b.head}, where the record says ${want.join(' or ')}`);
    const line = b.text.split('\n')[2] || '';
    const name = b.head === 'gone' ? null : nameOf(part, base);
    if (name && !(name instanceof RegExp ? name.test(line) : line === name)) why.push(`${step}: the banner calls it "${line}", not "${name}"`);
    // Where in it his keys are: a box or a field by what it is, a message
    // he is still on by its author. A reload puts the cursor nowhere.
    const focus = b.text.split('\n')[3] || '';
    // A view over the conversation covers its box and its messages.
    const covered = part === 'channel' && t.channel.startsWith('view ');
    const said = base.keyPart === part && !covered && focusSaid[base.key] && (base.key.endsWith('message') ? b.head === 'same' : true) ? focusSaid[base.key] : null;
    if (said && !said.test(focus)) why.push(`${step}: the banner says his keys are "${focus}", where they are ${base.key}`);
    // A view hides the conversation's messages: none of them is the focus.
    if (covered && /'s message, /.test(focus)) why.push(`${step}: the banner names a view and says his keys are "${focus}", a message the view hides`);
  }
  // The others: every other part slk changed without him, and no more.
  // A part a held act in the layer works on (base.also), or one the
  // banner names under his layer, is no other: its own line names it, and
  // ending the hold approves it.
  const others = PARTS.filter((p) => p !== part && !base.also?.includes(p) && !namedUnder(b).includes(p) && t[p] && t[p] !== ok[p]);
  const listed = b.others.filter((p) => PARTS.includes(p));
  if (JSON.stringify([...listed].sort()) !== JSON.stringify([...others].sort())) why.push(`${step}: the banner lists ${JSON.stringify(listed)} as not approved, where the record says ${JSON.stringify(others)}`);
  // A part the base had that slk closed is named in the last line, once:
  // by its "under it closed" line, or in "... closed too.", not both.
  const closedUnder = [...b.text.matchAll(/\bThe (\w+) under it closed\b/g)].map((m) => m[1]);
  const closedToo = [...(b.text.match(/(?:^|[.\n] ?)([^.\n]*) closed too\./)?.[1] || '').matchAll(/\bthe (\w+)/gi)].map((m) => m[1].toLowerCase());
  const twice = closedUnder.filter((w) => closedToo.includes(w));
  if (twice.length) why.push(`${step}: the banner says the ${twice.join(' and the ')} closed twice: ${JSON.stringify(b.text)}`);
  if (base.parts.thread && !t.thread && part !== 'thread' && !/\bthread (you were in |under it )?closed\b/i.test(b.text.split('\n').at(-1))) why.push(`${step}: the thread closed, and the banner does not say so: ${JSON.stringify(b.text)}`);
  if (causes && !causes.includes(b.cause)) why.push(`${step}: the cause is ${b.cause}, where it is ${causes.join(' or ')}`);
  // Drawn whole: every line of its text shows, nothing cut.
  const shown = await js("(() => { const el = document.getElementById('held'); return { text: el.innerText.replace(/[“”]/g, '').replace(/\\s+/g, ' ').trim(), cut: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 }; })()");
  const whole = b.text.replace(/[“”]/g, '').replace(/\s+/g, ' ').trim();
  if (shown.cut || shown.text !== whole) why.push(`${step}: the banner does not show its text whole: ${JSON.stringify(shown)}`);
  // No two places read alike.
  const placeKey = `${part} ${PARTS.includes(part) ? t[part] : b.target} ${b.head} ${b.cause}`;
  const was = texts.get(b.text);
  if (was && was !== placeKey) why.push(`${step}: two places read alike: ${was} and ${placeKey}`);
  texts.set(b.text, placeKey);
  return b;
}

// endHold ends the hold as he does, and records what the banner approved:
// the part it named, as slk shows it now. Esc leaves his keys there.
async function endIt(step, b) {
  await page.endHold();
  if (await held()) {
    why.push(`${step}: Esc did not end the hold`);
    return;
  }
  const at = JSON.parse(await js('slk.keyboardAt()'));
  if (at[1].part !== b.part) why.push(`${step}: Esc leaves his keys in ${at[1].part}, where the banner named ${b.part}`);
  if (PARTS.includes(b.part)) ok[b.part] = truth[b.part]();
  // Named under his layer and still there: closing it puts his keys back
  // there, as it is now. A part that closed stays a change: his keys come
  // back elsewhere, and the close holds (walkUnder).
  for (const p of namedUnder(b).filter((q) => truth[q]())) {
    ok[p] = truth[p]();
    if (groundWas?.part === p) groundWas = { ...groundWas, target: truth[p]() };
  }
  if (b.part === 'thread' || b.part === 'channel') keysAt = b.part;
  standing = false;
  if (b.part === 'thread' || b.part === 'channel') groundWas = { part: b.part, target: truth[b.part](), field: at[1].field !== undefined };
  chose = { parts: now(), focus: at[1] };
  const line = b.text.split('\n')[b.head === 'gone' ? 2 : 3] || '';
  left = /^(in|on) /.test(line) ? line : '';
}

// checkNamed checks the messages his one-key write (U) after a banner
// acted on (posts) against what the banner said his next key acts on
// (said): the message it named, or none where it named none. U applies
// (applies, the page's own rule) to every message but a thread's first
// in the thread (unread.js, as in slk), where it acts on none.
async function checkNamed(step, said, posts, applies) {
  // On a thread's first message U acts on none: the banner named that
  // message (its words open the quote), or none.
  if (!applies) {
    const first = await js("(slk.selected()?.el.querySelector(':scope > .main > .body')?.textContent || '').replace(/\\s+/g, ' ').trim()");
    const quote = (said.match(/“(.*)”/)?.[1] || '').replace(/…$/, '');
    if (posts.length) why.push(`${step}: U after Esc on a thread's first message, which U does not apply to, posted ${posts.length} times ("${said}")`);
    if (quote && !first.startsWith(quote)) why.push(`${step}: his keys are on a thread's first message reading "${first.slice(0, 60)}", where the banner named "${said}"`);
    return;
  }
  // A row in a message ("on the row “x.csv” in Ines Okafor's message, …")
  // names that message.
  const inMsg = said.match(/^on the row “.*” in (.+)'s message, /);
  if (inMsg) {
    const who = posts.length === 1 ? await js(`(() => { let el = document.getElementById('m-${posts[0].message}') || document.getElementById('c-${posts[0].message}'); while (el && el.classList.contains('cont')) el = el.previousElementSibling; return el?.querySelector('.who .name')?.textContent || ''; })()`) : '';
    if (who !== inMsg[1]) why.push(`${step}: U after Esc posted ${JSON.stringify(posts.map((p) => p.message))} (by ${who || 'nobody'}), where the banner named ${inMsg[1]}'s message ("${said}")`);
    return;
  }
  const named = /^on [^“]+'s message, /.test(said);
  if (!named) {
    if (posts.length) why.push(`${step}: U after Esc marked ${posts.map((p) => p.message).join(', ')} unread, where the banner named no message ("${said}")`);
    return;
  }
  if (posts.length !== 1) {
    why.push(`${step}: U after Esc posted ${posts.length} times, where the banner named one message ("${said}")`);
    return;
  }
  const quote = (said.match(/“(.*)”/)?.[1] || '').replace(/…$/, '');
  const text = await js(`(() => { const el = document.getElementById('m-${posts[0].message}') || document.getElementById('c-${posts[0].message}'); return (el?.querySelector(':scope > .main > .body')?.textContent || '').replace(/\\s+/g, ' ').trim(); })()`);
  if (!text.startsWith(quote)) why.push(`${step}: U after Esc marked a message reading "${text.slice(0, 60)}" unread, where the banner named "${said}"`);
}

// walkAlike walks look-alike cell c: slk shows A (or nothing new), then
// B, which reads like A but for one step, then A again; he ends each
// hold. Each banner names its target as nameOf says, and no name stands
// for two targets.
async function walkAlike(c, name) {
  const k = keys[c.k];
  const seen = new Map(); // name line -> the part and target it named
  const [a, b, back] = c.alike;
  for (const [m, label] of [[a, 'A'], [b, 'B, which reads like A'], [back, 'A again']]) {
    if (!m) continue;
    const step = `${name}: slk shows ${label}`;
    s.push(...moves[m].make(k), { by: '' });
    await caughtUp();
    await frames();
    if (!(await holdsOn())) {
      why.push(`${step}: slk moved, and no hold`);
      continue;
    }
    const bn = await readBanner(step, { parts: chose.parts, named: true, focusSame: false, keyPart: k.part, key: c.k });
    if (!bn) continue;
    const line = bn.text.split('\n')[2] || '';
    const target = `${bn.part} ${truth[bn.part]?.() ?? bn.target}`;
    if (seen.has(line) && seen.get(line) !== target) why.push(`${step}: two places read alike: "${line}" names ${seen.get(line)} and ${target}`);
    seen.set(line, target);
    await endIt(step, bn);
  }
}

// holdsOn waits for a hold after slk moved, or his next key shows it: a
// hold starts for every move. It answers whether one stood.
async function holdsOn() {
  if (await until(held, 600)) return true;
  await page.asReader('0');
  return held();
}

// onward handles a hold that may stand after one of his acts: an arrival
// in a part slk changed without him. It answers whether one stood.
async function onward(step) {
  await caughtUp();
  await frames();
  if (!(await held())) return false;
  // (A banner that names a layer compares with his choice in it.)
  const ground = ['thread', 'channel'].includes((await page.banner())?.part);
  const gone = ground && keysAt === 'thread' && !truth.thread() ? { thread: 'the thread he put his keys in' } : {};
  const b = await readBanner(step, { parts: { ...ok, ...gone }, named: false, focusSame: false, keyPart: ground ? keysAt : '' });
  if (b) await endIt(step, b);
  return true;
}

// ---------- His next steps, from slk's table of page actions ----------

// steps: how he issues each write slk's table of page actions
// (internal/ui/threadpage_actions_fork.go, pageActions) has on a message,
// from the column the message is in, by key and by click (design v4,
// "The reader's next steps"). on: the message it needs there (any, a
// reply in the thread, his own, a Block Kit card). The box's reply and send, the form's submit,
// the emoji picker's Enter and the Drafts row's delete are written in
// write below. notHere: every other write the table has on a message, a
// box or a conversation, and why the walk does not issue it; stepTable
// holds the two lists to the table.
const editing = () => js("!!document.querySelector('form.editor textarea')");
// barButton clicks action's button on message id's bar, as he does: the
// pointer on the message shows its bar.
async function barButton(id, action) {
  // A point of the message the pointer reaches: the first, down its
  // left, that no header or layer covers.
  const at = await js(`(() => { const el = document.getElementById(${JSON.stringify(id)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); for (let y = r.top + 2; y < r.bottom; y += 3) { const x = r.left + 40; if (document.elementFromPoint(x, y)?.closest('article.msg') === el) return [x, y]; } return null; })()`);
  if (!at) throw new Error(`no point of ${id} the pointer reaches`);
  // From outside the columns, so the pointer comes into the message.
  await page.mouse(5, 5);
  await page.mouse(at[0], at[1]);
  const b = `[id="${id}"] > .acts button[data-action="${action}"]`;
  if (!(await until(() => js(`!!document.querySelector(${JSON.stringify(b)})`), 1000))) throw new Error(`no ${action} on the bar of ${id}`);
  await page.click(b);
}
// moreRow clicks the More menu's row that reads label, once slk listed them.
async function moreRow(label) {
  await until(() => js("!!document.querySelector('#more-menu .more-row')"), 1500);
  const row = `[...document.querySelectorAll('#more-menu .more-row')].find((x) => x.textContent.startsWith(${JSON.stringify(label)}))`;
  if (!(await js(`!!${row}`))) throw new Error(`the More menu has no row ${label}`);
  await aim({ el: row, name: `the More menu's ${label}` });
}
const steps = {
  react: { on: 'any', key: async () => { await page.key('r'); await until(() => js("!!document.querySelector('#emoji-picker .found button')")); await page.key('Enter'); }, click: async (id) => { await barButton(id, 'react'); await until(() => js("!!document.querySelector('#emoji-picker .found button')")); await page.click('#emoji-picker .found button'); } },
  edit: { on: 'own', key: async () => { await page.key('E'); await until(editing); await page.type(' ok'); await page.key('Enter'); }, click: async (id) => { await barButton(id, 'edit'); await until(editing); await page.type(' ok'); await page.key('Enter'); } },
  delete: { on: 'own', key: async () => { await page.key('D'); await until(() => isOpen('delete')); await page.key('Enter'); }, click: async (id) => { await barButton(id, 'delete'); await until(() => isOpen('delete')); await page.click('.notice.ask-delete .yes'); } },
  press: { on: 'card', key: async () => { await page.key('b'); await until(() => js("document.activeElement?.matches('button.press')")); await page.key('Enter'); }, click: (id) => page.click(`[id="${id}"] button.press:not([data-confirm-title])`) },
  // A thread's first message has no Mark unread (unread.js).
  'mark-unread': { on: 'reply', key: () => page.key('U'), click: async (id) => { await barButton(id, 'more'); await moreRow('Mark unread'); } },
  // The More menu: by key (M, then its row's key) and by click.
  copy: { on: 'any', key: async () => { await page.key('M'); await until(() => js("!!document.querySelector('#more-menu .more-row')"), 1500); await page.key('y'); }, click: async (id) => { await barButton(id, 'more'); await moreRow('Copy text'); } },
};
// begin-edit is the first half of edit; message-more asks for the More
// menu's rows, which copy and mark-unread by click open.
const partOfStep = { 'begin-edit': 'edit', 'message-more': 'copy' };
const notHere = {
  attach: 'puts a file from his disk in a box; files.mjs and composer.mjs walk it',
  detach: 'takes a file out of a box; sends nothing to Slack',
  'load-images': "shows a message's images in the page; sends nothing to Slack",
  'open-link-in': 'opens a link in a herdr tab or pane; sends nothing to Slack',
  'forward-list': "asks slk for the forward picker's rows",
  forward: 'goes to the conversation he picks in its own picker, not to the part his keys are in',
  'remove-preview': "removes his own message's link preview after a question; layers-keys and more.mjs walk it",
  star: "stars the conversation from the header's menu; header.mjs walks it",
  'hide-author': "hides an author in slk's settings; sends nothing to Slack",
  'set-mark': "sets one of slk's marks; sends nothing to Slack",
  profile: 'asks slk for a profile card; writes nothing',
  'pins-list': 'asks slk for the pins; writes nothing',
  'search-here': 'searches the conversation; writes nothing',
  'search-step': 'steps through a search; writes nothing',
  'shortcut-list': "asks slk for a message's shortcuts; writes nothing",
};
const own = { thread: `m-${M}`, channel: 'c-6.0' };
const card = { channel: 'c-7.0' };
const colEl = (col) => (col === 'thread' ? 'thread' : 'channel');
// messageFor is the message step st needs in col, as slk shows it now,
// or '' when there is none.
async function messageFor(st, col) {
  const id = st.on === 'own' ? own[col] : st.on === 'card' ? card[col] : await js(`[...document.querySelectorAll('#${colEl(col)} article.msg')].at(${st.on === 'reply' && col === 'thread' ? 1 : 0})?.id || ''`);
  return id && (await js(`!!document.querySelector('#${colEl(col)} [id="${id}"]')`)) ? id : '';
}
const done = new Map(); // 'col type by key|click' -> times the walk did it
// messageStep does one write of steps on a message in col, the one done
// fewest times so far, by key (the message selected, then its keys) or by
// click (the message's bar, or its button), ending each hold that comes.
async function messageStep(step, col) {
  const can = [];
  for (const [type, st] of Object.entries(steps)) {
    const id = await messageFor(st, col);
    if (id) for (const by of ['key', 'click']) can.push({ type, by, id, n: done.get(`${col} ${type} by ${by}`) || 0 });
  }
  if (!can.length) return;
  const { type, by, id } = can.reduce((a, b) => (b.n < a.n ? b : a));
  const at = `${step}, ${type} by ${by}`;
  const n = s.posts.length;
  const holds = holdsSeen;
  // The page refuses a click or key on a control it moved under him
  // within clickStill ms, and says so (page.js): he does it again, once.
  const refused = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].some((t) => /^The page moved\\. (Click|Press) again\\.$/.test(t.title))");
  await js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
  for (let i = 0; i < 2; i++) {
    try {
      if (by === 'key') {
        await sel(id);
        await onward(`${at}, his message selected`);
        await steps[type].key(id);
      } else await steps[type].click(id);
    } catch (e) {
      why.push(`${at} on ${id}: ${e.message}`);
    }
    await sleep(200);
    await caughtUp();
    await onward(at);
    if (i || s.posts.slice(n).some((p) => p.type === type) || holdsSeen !== holds || !(await refused())) break;
    if (await isOpen('more')) await page.key('Escape');
    await sleep(450);
  }
  if (s.posts.slice(n).some((p) => p.type === type)) done.set(`${col} ${type} by ${by}`, (done.get(`${col} ${type} by ${by}`) || 0) + 1);
  else if (holdsSeen === holds) why.push(`${at} on ${id}: nothing sent, and no hold (the key line said ${JSON.stringify(await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')"))})`);
  // What the step left open closes, as he would close it.
  if (await editing()) {
    await js("document.querySelector('form.editor textarea').focus()");
    await page.key('Escape');
  }
  for (const l of ['react', 'more', 'delete']) if (await isOpen(l)) await page.key('Escape');
  if (await js("document.activeElement?.matches?.('button.press')")) await page.key('Escape');
  await onward(`${at}, closed`);
}
// stepTable checks that every write slk's table has on a message, a box
// or a conversation is a step the walk takes or is in notHere, and that
// both name only writes the table has.
export function stepTable() {
  const table = actionRows.filter((r) => (/targets: (threadOrChannelTargets|channelTargets)/.test(r.row) || !/targets:/.test(r.row)) && !/\b(reads|quiet): true/.test(r.row) && (!/\bmoves: true/.test(r.row) || r.type === 'press' || r.type === 'begin-edit')).map((r) => r.type);
  const walked = [...Object.keys(steps), ...Object.keys(partOfStep), 'reply', 'send'];
  const missing = table.filter((t) => !walked.includes(t) && !(t in notHere));
  const stale = [...walked, ...Object.keys(notHere)].filter((t) => !table.includes(t));
  check(`every write slk's table of page actions has on a message, a box or a conversation is one of the walk's steps or is named as left out (${table.length} writes)`, table.length > 10 && !missing.length && !stale.length, { missing, stale });
}
// stepsDone checks that the walk did each step by key and by click in
// each column it fits, and the box's, the form's and the Drafts row's.
export function stepsDone() {
  const want = [];
  for (const col of ['thread', 'channel']) {
    for (const [type, st] of Object.entries(steps)) if (st.on !== 'card' || card[col]) for (const by of ['key', 'click']) want.push(`${col} ${type} by ${by}`);
    for (const by of ['key', 'click']) want.push(`${col} ${col === 'thread' ? 'reply' : 'send'} by ${by}`);
  }
  want.push('channel drafts-delete by key', 'channel drafts-delete by click', 'layer form form-submit by click', 'layer react react by key');
  const missing = want.filter((w) => !done.get(w));
  check(`his next steps: each write, by key and by click, in each part it fits, was done (${want.length})`, !missing.length, { missing, done: Object.fromEntries(done) });
}

// write writes where his keys are, as he would: in a box he types and
// sends; on a message he presses U (one key that writes), then i, types
// and sends; in a form he types
// and presses its Submit; in his emoji picker he takes its first emoji
// with Enter; on a Drafts row he deletes it.
async function write(step) {
  const n = s.posts.length;
  const at = JSON.parse(await js('slk.keyboardAt()'));
  const f = at[1];
  // by: key or click, whichever this write was done fewer times by.
  const by = (what) => ((done.get(`${what} by key`) || 0) <= (done.get(`${what} by click`) || 0) ? 'key' : 'click');
  let did = '';
  if (f.part === 'layer form') {
    // He writes in the form's field: with the cursor outside its panel
    // (a form slk opened over his keys), he clicks into it first; text
    // put in with no key would land wherever the cursor is.
    if (!(await js("!!document.activeElement?.closest?.('.form-shade')"))) await page.click('.form-shade textarea');
    await page.type('ok');
    await page.click('.form-shade .form-submit');
    did = 'layer form form-submit by click';
  } else if (f.part === 'layer react') {
    await page.key('Enter');
    did = 'layer react react by key';
  } else if (f.field !== undefined) {
    await page.type(' ok');
    const what = `${f.part} ${f.part === 'thread' ? 'reply' : 'send'}`;
    const b = by(what);
    if (b === 'key') await page.key('Enter');
    else await page.click(f.part === 'thread' ? '#col-main .send' : '#col-chan .send');
    did = `${what} by ${b}`;
  } else if (f.part === 'channel' && at[0].channel.startsWith('view drafts')) {
    if (!f.at) await page.key('j');
    if (await onward(`${step}, j`)) await page.key('j');
    const b = by('channel drafts-delete');
    if (b === 'key') {
      await page.key('d');
      await sleep(100);
      await page.key('y');
    } else {
      const row = await js("document.querySelector('.vin .vrow.sel')?.dataset.key || document.querySelector('.vin .vrow:not(.deleting)')?.dataset.key || ''");
      const r = await js(`(() => { const b = document.querySelector('.vin .vrow[data-key="${row}"]').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
      await page.mouse(r[0], r[1]);
      await until(() => js(`!!document.querySelector('.vin .vrow[data-key="${row}"] .vact')`), 1000);
      // A click the page refuses as the row moved under him (page.js) he
      // does again, once, as in messageStep.
      const said = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
      await js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
      let asked = false;
      for (let i = 0; i < 2 && !asked; i++) {
        await page.click(`.vin .vrow[data-key="${row}"] .vact[aria-label="Delete draft"]`);
        asked = await until(() => js("!!document.querySelector('.vask .yes')"), 1000);
        if (!asked && !/^The page moved\. (Click|Press) again\.$/.test(await said())) break;
      }
      if (asked) await page.click('.vask .yes');
      else why.push(`${step}: Delete draft clicked on ${row}, and no question (the key line said ${JSON.stringify(await said())})`);
    }
    did = `channel drafts-delete by ${b}`;
  } else if (f.part === 'thread' || f.part === 'channel') {
    // A one-key write on the message his keys are on (U, Mark unread):
    // after a banner, on the message it named, and on none where it
    // named none. Then a reply or a message.
    const said = left;
    const n1 = s.posts.length;
    const applies = await js("!!slk.actions.find((a) => a.name === 'mark-unread').applies(slk.selected())");
    await page.key('U');
    await sleep(150);
    await caughtUp();
    if (said !== null) await checkNamed(step, said, s.posts.slice(n1).filter((p) => p.type === 'mark-unread'), applies);
    // One more write slk's table has on a message there, by key or click.
    await messageStep(step, f.part);
    await page.key('i');
    if (await onward(`${step}, i`)) await page.key('i');
    await page.type('ok');
    await page.key('Enter');
    did = `${f.part} ${f.part === 'thread' ? 'reply' : 'send'} by key`;
  } else return;
  await sleep(250);
  await caughtUp();
  await onward(`${step}, after the write`);
  const type = did.split(' ').at(-3);
  if (did && s.posts.slice(n).some((p) => p.type === type)) done.set(did, (done.get(did) || 0) + 1);
  checkWrites(n, step);
  left = null;
}

// ---------- Moves by his key in slk's terminal ----------

// byTerminal makes ms in one commit of a key in slk's terminal: his,
// over a second after his last act in the page (the time proof), or one
// from before that act. What his changed is approved, as he looked at
// slk's terminal, and his keys stay in the column they are in (or go to
// the conversation when the thread closed under them); unless a move by
// no one stands, or the key proves nothing, when it is one more move
// the page holds for. It answers whether the record approved it.
async function byTerminal(ms, k, opts, quiet = false) {
  const before = moves[ms[0]].term === 'before';
  await until(async () => (await js('performance.now() - slk.actedAt()')) > 1150, 4000);
  const since = await js('performance.now() - slk.actedAt()');
  const was = now();
  s.push(...ms.flatMap((m) => moves[m].make(k)), { ...opts, by: 'terminal', keyAt: performance.now() - (before ? since + 500 : 0) });
  await caughtUp();
  await frames();
  if (before || standing) {
    standing = true;
    return false;
  }
  // A key of his at once, within the quiet after its paint (the quiet
  // cells): nothing of the record's comes first.
  if (quiet) await page.asReader('0', { inQuiet: true });
  for (const p of PARTS) if (truth[p]() !== was[p]) ok[p] = truth[p]();
  forgetClosed();
  // The part his keys were in, which his key may have changed or closed.
  const keysWere = keysAt;
  if (k.part === 'thread' && !state.thread) keysAt = 'channel';
  // What the banner he last ended said his next key acts on may be gone.
  left = null;
  // Where he looked is his choice: the place now, his keys where it
  // leaves them (a box or a field is still itself; a message only while
  // still selected).
  const at = JSON.parse(await js('slk.keyboardAt()'))[1];
  const still = at.part === keysNow.part && (at.field !== undefined || JSON.stringify(at) === JSON.stringify(chose.focus));
  keysNow = { part: at.part, key: still ? keysNow.key : '' };
  chose = { parts: now(), focus: at };
  // Under a layer, the ground he looked at is where he put his keys when
  // he approved its target, unless he had put them in a field there: they
  // go back to it (landUnder). His key changed that part's target itself,
  // so the field he goes back to is in the target he approved (W3), and
  // the next act of his under the layer lands his keys there.
  const layer = at.part.startsWith('layer ');
  const changedByHim = truth[keysWere]() !== was[keysWere];
  if (!layer || ((!groundWas?.field || changedByHim) && ok[keysAt] === truth[keysAt]())) groundWas = { part: keysAt, target: truth[keysAt](), field: layer ? !!groundWas?.field : at.field !== undefined };
  // He reads what his key did before his next act in the page: the
  // quiet after its paint passes (a key within it holds: the quiet
  // cells press one).
  if (!quiet) await page.seen();
  terminalWas = { ...was };
  return true;
}
// walkUnder walks under cell c: slk changes or closes the part under the
// layer his keys are in, by no one; he ends that hold; then the layer
// closes, by his Esc or by slk. A layer closed with the move (its
// message gone) is slk's: the hold says slk moved. After his Esc, the
// ground changed holds (afterClose). After slk closes a form, the hold
// says slk moved.
async function walkUnder(c, name) {
  const k = keys[c.k];
  if (!truth[keysAt] && keysAt !== 'list') return why.push(`${name}: the ${k.layer} opens with his keys in the ${keysAt || 'nowhere'}, which this walk does not record`);
  s.push(...moves[c.ms[0]].make(k), { by: '' });
  await caughtUp();
  await frames();
  const closedWith = !(await isOpen(k.layer));
  if (closedWith !== (c.close === 'its message going')) why.push(`${name}: the ${k.layer} is ${closedWith ? 'closed' : 'open'} after slk's move`);
  if (c.text && closedWith) await textFirst(name, true);
  // Ending a hold with his keys in a layer approves the ground parts the
  // layer works on (page.js, holdEnds; the list of marks its origin, the
  // command line every part), each of which the banner must have named
  // as it is now. What it named he has seen: it is his approved place,
  // and a ground he put his keys in that is still there is no change
  // under the layer. A part that closed stays a change: his keys come
  // back elsewhere, and the close holds.
  const over = await js(`(() => { const l = slk.layers.find((x) => x.open() && x.name === ${JSON.stringify(k.layer)}); const v = l && (layerActs[l.name] || 'every ground part'); if (!v || v === 'no ground part') return []; if (v === 'the channel') return ['channel']; const o = v === 'its origin' ? originOf(l) : '*'; return groundPart(o) ? [o] : Object.keys(partsNow()).filter(groundPart); })()`);
  if (!(await holdsOn())) return why.push(`${name}: slk moved, and no hold`);
  const b = await readBanner(name, { parts: chose.parts, named: true, focusSame: !closedWith, keyPart: keysNow.part, key: keysNow.key, also: closedWith ? [] : over }, ['moved']);
  if (!b) return;
  if (closedWith && b.part !== keysAt && !(keysAt === 'thread' && !truth.thread() && b.part === 'channel')) why.push(`${name}: the ${k.layer} closed with its message, and the banner names the ${b.part}`);
  await endIt(name, b);
  if (closedWith) return;
  for (const p of over.filter((q) => PARTS.includes(q) && truth[q]() && truth[q]() !== ok[q])) {
    if (!(new RegExp(`The ${p} under it (is now|closed)`, 'i').test(b.text) || (p === 'channel' && /under it is now/i.test(b.text)))) why.push(`${name}: ending the hold approves the ${p} under the ${k.layer}, and its banner did not name it: ${JSON.stringify(b.text)}`);
    ok[p] = truth[p]();
    if (groundWas?.part === p) groundWas = { ...groundWas, target: truth[p]() };
  }
  if (c.close === 'slk') {
    const step = `${name}: slk closed the form`;
    s.push(...moves['the form closed'].make(k), { by: '' });
    await caughtUp();
    await frames();
    if (c.text) await textFirst(step, true);
    if (!(await holdsOn())) return why.push(`${step}, and no hold`);
    // His choice's parts he has not approved read as what he approved
    // (the page's base): ending the hold in the form approved the form.
    const parts = Object.fromEntries(PARTS.map((q) => [q, (ok[q] || '') === (chose.parts[q] || '') || !truth[q]() ? chose.parts[q] : ok[q] || '']));
    const b2 = await readBanner(step, { parts, named: true, focusSame: false, keyPart: keysNow.part, key: keysNow.key }, ['moved']);
    if (b2) await endIt(step, b2);
    return;
  }
  await page.key('Escape');
  // An app's form closes when slk says so, on his Esc.
  await until(async () => !(await isOpen(k.layer)), 1500);
  if (await isOpen(k.layer)) return why.push(`${name}: his Esc left the ${k.layer} open`);
  await afterClose(`${name}: his Esc closed the ${k.layer}`, k.layer, c.text);
}
// textFirst: text that comes with no key (an IME or dictation), then his
// Enter, are his first input since the layer closed (or the width moved
// his keys). Where it must hold (slk moved, or the ground he put his
// keys in changed while it was open), it holds and slk is asked
// nothing; the hold is then read as any other. A hold that stands
// already takes the text alone (his Enter would act on the banner).
async function textFirst(step, mustHold) {
  const n = s.posts.length;
  const at = await js("(() => { const a = document.activeElement; return a?.id === 'held' ? 'the banner' : a?.matches?.('textarea, input') ? `a field in ${a.closest('#col-main') ? 'the thread' : a.closest('#col-chan') ? 'the channel' : 'neither column'}` : 'no field'; })()");
  await page.type('on it');
  if (at !== 'the banner') await page.key('Enter');
  await caughtUp();
  await frames();
  const r = s.posts.slice(n).filter((p) => p.type !== 'look');
  if (mustHold && !(await held())) why.push(`${step}: text with no key, then Enter (into ${at}), and no hold`);
  if (mustHold && r.length) why.push(`${step}: text with no key, then Enter (into ${at}): slk was asked ${JSON.stringify(r.map((p) => [p.type, p.channel, p.thread, p.text]))}`);
}
// afterClose: a layer of his just closed, by his act or by slk's answer
// to his request. Where the ground he last put his keys in changed while
// it was open (another target, or the thread closed), the page holds, its
// banner says what was under the layer changed, compares with that
// ground, and names the thread that closed; where it did not, no hold
// says so (one may still stand for a key of his before the page painted,
// under load: it is read as any other).
// nouns: what the banner calls each layer whose closing the walk checks.
const nouns = layerNouns;
async function afterClose(step, layer, text = false) {
  await caughtUp();
  await frames();
  const changed = !!groundWas && truthOf(groundWas.part) !== groundWas.target;
  if (text) await textFirst(step, changed);
  const h = await until(held, 600);
  if (!h) {
    if (changed) why.push(`${step}: the ${groundWas.part} he put his keys in changed while it was open, and no hold`);
    // What the banner he last ended said his next key acts on closed.
    left = null;
    return;
  }
  const b = await readBanner(step, { parts: changed ? { ...ok, [groundWas.part]: groundWas.target } : { ...ok }, named: false, focusSame: false, keyPart: groundWas?.part || '' }, changed ? ['under'] : null);
  if (b && !changed && b.cause === 'under') why.push(`${step}: nothing he put his keys in changed, and the banner says what was under it changed`);
  // The cause names the layer, and the thread he had put his keys in,
  // closed, is said as his.
  if (b?.cause === 'under' && !b.text.startsWith(`Keys held · What was under the ${nouns[layer]} changed while it was open.\n`)) why.push(`${step}: the cause line reads ${JSON.stringify(b.text.split('\n')[0])}`);
  if (b?.cause === 'under' && groundWas?.part === 'thread' && !truth.thread() && !b.text.split('\n').at(-1).includes('The thread you were in closed.')) why.push(`${step}: the thread he put his keys in closed, and the banner's last line reads ${JSON.stringify(b.text.split('\n').at(-1))}`);
  if (b) await endIt(step, b);
}
// walkWidth walks width cell c (W7): from his keys on a channel message
// or in the message box, the thread open at 1440, he opens a layer there
// (or none); his window goes to 760; slk changes the part under it
// before or after that, or nothing. With nothing else changed: under a
// layer that stays open (All keys, the jump box, a form) nothing holds,
// and from a message his keys go to the thread's column, where he put
// them; a layer the width closes (the emoji picker and the More menu:
// their message hides) or none holds his next key, for the page's size,
// since he did not close it and his next keys act somewhere else; from
// the box, closing the layer holds, for the size. With slk's change,
// every hold gives slk's cause, never the size.
const widthOpen = {
  none: async () => {},
  'all-keys': async () => { await press('?'); await until(() => isOpen('all-keys')); },
  jump: async () => { await press('Ctrl+P'); await until(() => isOpen('jump')); },
  form: async () => { await openFormAsked(); await page.click('.form-shade textarea'); },
  react: async () => { await press('r'); await until(() => isOpen('react')); },
  more: async () => { await press('M'); await until(() => isOpen('more')); },
};
const staysOpen = ['all-keys', 'jump', 'form'];
// typedAfter: after he ended the hold for the size, his key (i, which
// opens the thread's reply box, or Enter), then text that comes with no
// key (an IME or dictation), then his Enter: slk moved nothing, so
// nothing holds, and the text goes only to the thread his keys are in
// (its reply, after i).
async function typedAfter(name, key) {
  const step = `${name}: ${key}, then text with no key, then Enter`;
  const stands = async (what) => {
    await caughtUp();
    await frames();
    await sleep(150);
    if (!(await held())) return false;
    why.push(`${step}: ${what} held: ${JSON.stringify((await page.banner())?.text || '')}`);
    await page.endHold();
    return true;
  };
  const n = s.posts.length;
  await page.key(key);
  if (await stands(`his ${key}`)) return;
  await page.type('on it');
  if (await stands('the text')) return;
  await page.key('Enter');
  if (await stands('his Enter after the text')) return;
  await caughtUp();
  const r = s.posts.slice(n).filter((p) => p.type !== 'look');
  const there = (p) => ['draft', 'reply'].includes(p.type) && `T1 ${p.channel}/${p.thread}` === truth.thread();
  if (!r.every(there) || (key === 'i' && !r.some((p) => p.type === 'reply' && p.text === 'on it'))) why.push(`${step}: slk was asked ${JSON.stringify(r.map((p) => [p.type, p.channel, p.thread, p.text]))}, where his keys are in ${truth.thread()}`);
}
let narrowed = false;
async function walkWidth(c, name) {
  const moved = c.ms.length ? moves[c.ms[0]].part : '';
  // slkCause: a hold that comes with slk's change gives slk's cause, or
  // says more than one thing moved; the size only for a part slk's
  // change is not about, which its banner lists as changed too.
  // His choice's parts he has not approved read as what he approved (the
  // page's base).
  const chosen = () => Object.fromEntries(PARTS.map((q) => [q, (ok[q] || '') === (chose.parts[q] || '') || !truth[q]() ? chose.parts[q] : ok[q] || '']));
  const slkCause = (step, b) => {
    if (b && !['moved', 'under', 'several'].includes(b.cause) && !(b.cause === 'resize' && b.part !== moved)) why.push(`${step}: the cause is ${b.cause}, where slk changed the ${moved} his keys are in`);
  };
  const fromBox = c.k === 'the message box';
  await widthOpen[c.width]();
  await sleep(150);
  await onward(`${name}: opening the ${c.width}`);
  ok = now();
  const layer = c.width === 'none' ? '' : `layer ${c.width}`;
  if (layer && !(await isOpen(c.width))) return why.push(`${name}: the ${c.width} did not open`);
  chose = { parts: now(), focus: JSON.parse(await js('slk.keyboardAt()'))[1] };
  if (layer) keysNow = { part: layer, key: '' };
  // slk's change, by no one: a hold, with slk's cause.
  const change = async (when) => {
    const step = `${name}: slk's change ${when}`;
    s.push(...moves[c.ms[0]].make(keys[c.k]), { by: '' });
    standing = true;
    await caughtUp();
    await frames();
    if (!(await holdsOn())) return why.push(`${step}, and no hold`);
    // A layer that closed gives his keys back where they were under it.
    const back = keysNow.part.startsWith('layer ') && !(await isOpen(c.width));
    const b = await readBanner(step, { parts: chosen(), named: true, focusSame: false, keyPart: back ? '' : keysNow.part, key: keysNow.key });
    slkCause(step, b);
    if (b) await endIt(step, b);
  };
  if (c.order === 'change then resize') await change('before the width');
  await page.size(760, 900);
  narrowed = true;
  await caughtUp();
  await frames();
  await sleep(300);
  // With no layer, the width hid the box his keys were in.
  if (!layer && fromBox) keysNow = { ...keysNow, key: '' };
  // The width took his keys to the thread's column, under any layer:
  // that is where he put them when he approved its target and they were
  // not in a field there (landUnder).
  if (truth.thread() && !(await held()) && !groundWas?.field && ok.thread === truth.thread() && layer && (await isOpen(c.width))) {
    keysAt = 'thread';
    groundWas = { part: 'thread', target: truth.thread(), field: false };
  }
  if (c.order === 'resize then change') await change('after the width');
  const open = !!layer && (await isOpen(c.width));
  if (!c.ms.length) {
    if (open !== staysOpen.includes(c.width)) why.push(`${name}: the ${c.width || 'page'} is ${open ? 'open' : 'closed'} after the width changed`);
    if (!open) {
      // No layer, or the width closed it: his next key holds, for the size.
      if (c.text) await textFirst(name, true);
      if (!(await holdsOn())) return why.push(`${name}: the width moved his keys, and no hold`);
      const b = await readBanner(`${name}: his next key`, { parts: chose.parts, named: true, focusSame: false, keyPart: keysNow.part, key: keysNow.key }, ['resize']);
      if (b) await endIt(`${name}: his next key`, b);
      if (c.typed) await typedAfter(name, c.typed);
      return;
    }
    // His next key in the layer that stays open does not hold.
    if (await holdsOn()) {
      why.push(`${name}: the width moved what was under the ${c.width}, and his next key in it holds`);
      const b = await readBanner(name, { parts: chose.parts, named: true, focusSame: true, keyPart: keysNow.part, key: keysNow.key });
      if (b) await endIt(name, b);
    }
  } else {
    // His next key: a hold for slk's change, or for the width after he
    // ended slk's.
    for (let i = 0; i < 3 && (i ? await held() : await holdsOn()); i++) {
      const b = await readBanner(`${name}: standing`, { parts: chosen(), named: true, focusSame: false, keyPart: keysNow.part.startsWith('layer ') && !(await isOpen(c.width)) ? '' : keysNow.part, key: keysNow.key });
      if (b && !(c.order === 'change then resize' && b.cause === 'resize')) slkCause(`${name}: standing`, b);
      if (b) await endIt(`${name}: standing`, b);
    }
  }
  if (!(await isOpen(c.width))) return;
  // He closes the layer with his Esc (an app's form: slk closes it).
  const step = `${name}: his Esc closed the ${c.width}`;
  await page.key('Escape');
  await until(async () => !(await isOpen(c.width)), 1500);
  if (await isOpen(c.width)) return why.push(`${step}, and it is open`);
  await caughtUp();
  await frames();
  const h = await until(held, 600);
  const changed = !!groundWas && truthOf(groundWas.part) !== groundWas.target;
  const base = { parts: changed ? { ...ok, [groundWas.part]: groundWas.target } : { ...ok }, named: false, focusSame: false, keyPart: groundWas?.part || '' };
  if (!c.ms.length && fromBox) {
    // His keys were in the box, which the width took away: a hold, for
    // the size.
    if (!h) return why.push(`${step}: his keys were in the box the width hid, and no hold`);
    const b = await readBanner(step, base, ['resize']);
    if (b) await endIt(step, b);
  } else if (!c.ms.length) {
    if (h) {
      why.push(`${step}: the width alone moved his keys, where he put them, and a hold`);
      const b = await readBanner(step, base);
      if (b) await endIt(step, b);
    }
    left = null;
  } else if (h) {
    const b = await readBanner(step, base);
    slkCause(step, b);
    if (b) await endIt(step, b);
  } else left = null;
}
// holdThenEnd: a hold stands after a move by no one; he reads its banner
// and ends it.
async function holdThenEnd(step, c) {
  if (!(await holdsOn())) return why.push(`${step}: slk moved, and no hold`);
  const b = await readBanner(step, { parts: chose.parts, named: true, focusSame: !c.ms.includes('his message gone'), keyPart: keysNow.part, key: keysNow.key });
  if (b) await endIt(step, b);
}
// drawnIs checks the banner as drawn against the render of what slk shows
// now (nameOf), once the banner was drawn again and its quiet passed
// (wait), or as it stands (at his Esc).
async function drawnIs(step, part, base, wait) {
  if (wait) {
    await frames();
    await until(() => js('slk.heldPainted() > 0 && performance.now() >= slk.heldPainted() + 400'), 2000);
  }
  const want = nameOf(part, base);
  const norm = (x) => x.replace(/[“”]/g, '').replace(/\s+/g, ' ').trim();
  const drawn = norm(await js("document.getElementById('held')?.innerText || ''"));
  if (typeof want === 'string' && !drawn.includes(norm(want))) why.push(`${step}: the banner reads "${drawn}", where the render names "${want}"`);
}

// ---------- The walk ----------

// walk walks cells and checks every write and banner; least is the
// fewest cells the check must walk.
export const walk = (...a) => aiming(() => walkCells(...a));
async function walkCells(walked, least) {
  const t0 = Date.now();
  const slkProcess = s.process;
  for (const c of walked) {
    const name = cellName(c);
    why.length = 0;
    left = null;
    const k = keys[c.k];
    if (state.fileTwin) {
      state.fileTwin = false;
      s.push('thread');
    }
    if (lateConv) {
      lateConv = '';
      s.push('head');
    }
    if (narrowed) {
      narrowed = false;
      await page.size(1440, 900);
      await sleep(200);
    }
    await reset({ thread: true });
    await page.endHold();
    texts.clear();
    recorded.clear();
    for (const v of Object.values(now())) if (v) recorded.add(v);
    standing = false;
    formWaits = false;
    ok = now();
    keysAt = 'channel'; // the reset leaves his keys in the channel (table.mjs)
    if (c.pre) {
      await pres[c.pre](c.k);
      if (c.pre !== 'a form') keysAt = colOf(c.k);
      await onward(`${name}: after ${c.pre}`);
    }
    await k.enter();
    if (k.ground) keysAt = k.ground;
    await sleep(150);
    await onward(`${name}: entering`);
    ok = now();
    if (k.part === 'layer react') ok['layer react'] = 'his';
    if (k.fromTable) keysAt = (await js('slk.keysIn()'))?.part || '';
    groundWas = { part: keysAt, target: truthOf(keysAt), field: ['the reply box', 'the message box'].includes(c.k) || !!k.field };
    chose = { parts: now(), focus: JSON.parse(await js('slk.keyboardAt()'))[1] };
    keysNow = { part: k.part, key: c.k };
    // His keys on a message are on that message, whatever he opened and
    // closed in its column before.
    if (k.msg && !chose.focus.at?.startsWith(`msg ${k.msg} `)) why.push(`${name}: his keys are on ${k.msg}, and the place says ${JSON.stringify(chose.focus)}`);
    const n0 = s.posts.length;
    let h = false;
    if (c.alike) await walkAlike(c, name);
    else if (c.close) await walkUnder(c, name);
    else if (c.width) await walkWidth(c, name);
    else {
      // slk moves.
      const opts = c.counter === 'pinned' ? { by: '', place: s.place } : { by: '' };
      const make = (m) => moves[m].make(k);
      // his: the last move was his key in slk's terminal, approved.
      let his = false;
      if (c.ms.every((m) => moves[m].term) && c.order === 'one commit') his = await byTerminal(c.ms, k, opts, !!c.quiet);
      else if (c.order === 'one commit' && !c.reload) {
        s.push(...c.ms.flatMap(make), opts);
        standing = true;
      } else {
        for (const m of c.ms) {
          if (moves[m].term) {
            his = await byTerminal([m], k, opts);
            continue;
          }
          s.push(...make(m), opts);
          standing = true;
          his = false;
          await caughtUp();
          await frames();
          await sleep(120);
          formWaits = await formWaitsNow();
          if (c.order === 'each ended') await holdThenEnd(`${name}: after ${m}`, c);
        }
      }
      if (c.back) {
        // ... and back: thread A again.
        await caughtUp();
        await frames();
        state.th = '';
        s.push('head', 'thread', 'box', opts);
      }
      const causes = [];
      if (c.reload) {
        if (c.reload === 'a new slk') {
          s.process = 'f00dfacef00dface';
          ok = {};
        }
        await caughtUp();
        await page.cdp('Page.reload', {});
        await sleep(300);
        await until(() => js('typeof slk !== "undefined" && !!slk.chosen()').catch(() => false), 5000);
        await sleep(500);
        causes.push(c.reload === 'a new slk' ? 'restart' : 'reload');
      }
      await caughtUp();
      await frames();
      formWaits = await formWaitsNow();
      if (his && c.quiet) {
        // A key of his within the quiet after his terminal key's paint
        // (byTerminal pressed it) holds; its banner compares with where
        // his keys were before it.
        h = await held();
        if (!h) why.push(`${name}: a key of his within the quiet after his terminal key moved slk, and no hold`);
        else {
          const b = await readBanner(name, { parts: terminalWas, named: true, focusSame: true, keyPart: k.part, key: c.k }, ['terminal']);
          if (b) await endIt(name, b);
        }
      } else if (his) {
        // His terminal key moved slk: once its quiet passes, no hold.
        await page.seen();
        h = await held();
        if (h) {
          why.push(`${name}: his key in slk's terminal moved slk, and a hold`);
          const b = await readBanner(name, { parts: chose.parts, named: true, focusSame: true, keyPart: keysNow.part, key: keysNow.key });
          if (b) await endIt(name, b);
        }
      } else h = await holdsOn();
      // A form that waits, alone with slk's counter pinned, moves nothing.
      const waits = formWaits && c.counter === 'pinned' && c.ms.length === 1;
      const moved = !his && !c.back && !(c.order === 'each ended' && !standing) && !waits;
      if (moved && !h) why.push(`${name}: slk moved, and no hold`);
      if (waits && h) why.push(`${name}: a form that waits for Ctrl+O, and a hold`);
      if (h && !his) {
        // A message selected in a thread slk took away and brought back is
      // not selected again; a box is the box.
      const focusSame = !c.ms.includes('his message gone') && !(c.back && k.msg);
        const base = { parts: chose.parts, named: true, focusSame: focusSame && !c.reload, keyPart: keysNow.part, key: c.reload ? '' : keysNow.key };
        const b = await readBanner(name, base, causes.length ? causes : null);
        if (b && c.late && b.part === 'thread') {
          // The thread's conversation is renamed with no commit: the
          // banner is drawn again with the new name, which it reads at
          // the end of its quiet and at his Esc.
          lateConv = '#kiosk-ops';
          await js(`(() => { const w = document.querySelector('#head .where'); w.textContent = w.dataset.channel = ${JSON.stringify(lateConv)}; return 0; })()`);
          await drawnIs(`${name}: the conversation renamed with no commit, at the end of the quiet`, 'thread', base, true);
        } else if (c.late) why.push(`${name}: the banner names the ${b?.part}, not the thread`);
        if (b) {
          // A repeated Esc ends nothing; a fresh one does.
          await until(() => js('slk.heldPainted() > 0 && performance.now() >= slk.heldPainted() + 400'), 2000);
          await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, autoRepeat: true });
          await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
          if (!(await held())) why.push(`${name}: a repeated Esc ended the hold`);
          else {
            if (c.late && b.part === 'thread') await drawnIs(`${name}: the conversation renamed with no commit, at his Esc`, 'thread', base, false);
            await endIt(name, b);
          }
        }
      }
    }
    // He does nothing in the form his terminal key opened, and his Esc
    // closes it: the thread under it changed by that same key, so nothing
    // holds.
    if (c.escFirst) {
      if (!(await isOpen('form'))) why.push(`${name}: his terminal key opened no form`);
      else {
        await page.key('Escape');
        await until(async () => !(await isOpen('form')), 1500);
        await caughtUp();
        await frames();
        if (await isOpen('form')) why.push(`${name}: his Esc left the form open`);
        else if (await until(held, 600)) {
          why.push(`${name}: his Esc closed the form, and a hold: ${JSON.stringify((await page.banner())?.text?.slice(0, 160))}`);
          await page.endHold();
        }
      }
    }
    // The reader goes on: a write where his keys are (a cell of text with
    // no key wrote its own); the form closed, if one is open, and a write
    // where that leaves him; the other column, and a write there.
    const formBefore = await isOpen('form');
    if (!c.typed) await write(`${name}, a write where his keys are`);
    if (formBefore && !(await isOpen('form'))) {
      // His write closed the form (Submit): he goes on where that leaves
      // his keys.
      await caughtUp();
      await afterClose(`${name}, the form closed`, 'form');
      await write(`${name}, a write after the form closed`);
    } else if (await isOpen('form')) {
      await page.click('.form-shade textarea').catch(() => {});
      await page.key('Escape');
      await caughtUp();
      await sleep(150);
      await afterClose(`${name}, the form closed`, 'form');
      await write(`${name}, a write after the form closed`);
    }
    if (await js("document.activeElement?.matches?.('textarea, input')")) await page.key('Escape');
    const col = JSON.parse(await js('slk.keyboardAt()'))[1].part;
    // At 760 the thread's column alone shows: there is no other column.
    if ((col === 'thread' || col === 'channel') && !c.width) {
      // A part slk changed under a layer of his, which he has not been in
      // since: his keys arriving there hold, and the banner names it.
      const into = col === 'thread' ? 'channel' : 'thread';
      const unseen = c.close && truth[into]() && !sameTarget(into, truth[into](), ok[into] || '');
      await page.key(col === 'thread' ? 'h' : 'l');
      if (unseen) {
        await caughtUp();
        await frames();
        const b = (await holdsOn()) ? await page.banner() : null;
        if (!b) why.push(`${name}: his keys went into the ${into}, which slk changed under the ${k.layer || 'layer'}, and no hold`);
        else if (b.part !== into || !['moved', 'under'].includes(b.cause)) why.push(`${name}: his keys went into the ${into}, which slk changed under the ${k.layer || 'layer'}, and the banner names the ${b.part} for ${b.cause}`);
      }
      if (col === 'thread' || state.thread) keysAt = col === 'thread' ? 'channel' : 'thread';
      await onward(`${name}, the other column`);
      await write(`${name}, a write in the other column`);
    }
    checkWrites(n0, `${name} (all)`);
    console.log('INFO', JSON.stringify({ cell: name, held: h, why: [...why] }));
    if (why.length) bad.push({ cell: name, why: [...why] });
    if (c.reload === 'a new slk') s.process = slkProcess;
  }

  if (narrowed) {
    narrowed = false;
    await page.size(1440, 900);
    await sleep(200);
  }
  console.log('INFO', JSON.stringify({ cells: walked.length, holds: holdsSeen, writes, kinds: [...writeKinds], ms: Date.now() - t0 }));
  check(`every write lands where he approved its part, each hold's banner names his keys' part as slk shows it, the others it changed, and reads whole: ${walked.length} cells (${holdsSeen} holds, ${writes} writes: ${[...writeKinds].sort().join(', ')})`, walked.length >= least && !bad.length && writes > walked.length, bad);
  check(`(listed for reading) the walk's aim misses: ${aimMisses.length}`, true, aimMisses);
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
}

// staleEsc checks that an Esc at a banner whose words changed since it
// painted (a name that came later) ends nothing: he has not read the new
// one. Each try changes a name and presses Esc before the next frame.
export async function staleEsc() {
  why.length = 0;
  await reset({ thread: true });
  await sel(`m-${R}`);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: '' });
  await caughtUp();
  await holdsOn();
  let ended = 0;
  for (let i = 0; i < 5 && (await held()); i++) {
    await until(() => js('slk.heldPainted() > 0 && performance.now() >= slk.heldPainted() + 450'), 2000);
    await js(`(() => { const w = document.querySelector('#head .where'); w.textContent = w.dataset.channel = '#renamed-${i}'; return 0; })()`);
    await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    if (!(await held())) ended++;
  }
  check('an Esc at a banner whose words changed since it painted (5 tries, each before the next frame) ends nothing', ended === 0, { ended });
  await page.endHold();
}
