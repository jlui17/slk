// The paint guard and his own request (page.js, paintGuardOf): a commit
// of his own request that changed only what his act declared does not
// hold his next key in the landing it declared, even one he presses
// before the page painted it, as type-ahead acts in slk's terminal.
// What the commit changed beyond the declaration, or to another target
// than his request named, holds, and the banner names it. The page's
// paint is held back here (paint-held.mjs: its frames, as a busy page's
// are, and the stamp's marker), slk's answer is applied, and his next key
// or press comes before the paint: each cell reads that a paint was owed
// before its input and after it, else the test missed its moment.
//
// First every row of the page's groundMoves table, sent from his act, so
// a row added later gets its cells: his own answer as declared, with
// another target than named, with one more part changed, the same change
// by no request, and a press in place of the key. Then the acts he does
// with real keys whose landing comes with slk's answer (the layers they
// open, which no row declares), with the openers that drop a key pressed
// before the answer listed for the report. Invented content.
import fs from 'node:fs';
import path from 'node:path';
import { check, page, reset } from './holdwalk/table.mjs';
import { state, s, js, until, sel, press, P, M, blur, openFormAsked, layers } from './layers/setup.mjs';
import { done, sleep, fixture, movers, deadlineIn, windowAway } from './lib.mjs';
import { paintHeld } from './paint-held.mjs';

// Every row runs up to fourteen cells.
deadlineIn(2_400_000);

state.refuse = () => false;
const assets = process.env.PAGE_TEST_ASSETS || path.join(import.meta.dirname, '..', '..', 'internal', 'gui', 'assets');
const housekeeping = new Set(['look', 'draft', 'draft-preview']);
const held = () => js('slk.holding()');
const { hold: holdPaint, release: releasePaint, owed: paintOwed } = paintHeld(js);
const missedOwed = 'the test missed its moment: no paint was owed when the input was sent';
// HELD: paint-held's hold is in force (its sheet adopted, the frames'
// callbacks its own).
const HELD = '(!!window.__paintHeld && document.adoptedStyleSheets.includes(window.__paintHeld.sheet) && window.requestAnimationFrame !== window.__paintHeld.own)';
const unowedPaint = "the page owes no paint for slk's answer it applied, which the row declares one for, with the hold in force";
const shortcutsHTML = fs.readFileSync(fixture('apps', 'shortcuts.html'), 'utf8');
const formHTML = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const cardOf = (id) => `<div class="pcard" data-id="${id}" data-team="T1" data-user="U1" data-name="Ines Okafor" data-email="false" data-huddle="false" data-url="https://tidewater.slack.com/team/U1"><div class="pc-head"><h2 class="pc-name">Ines Okafor</h2></div><p class="pc-sub">@ines</p><dl class="pc-details"><dt>Local time</dt><dd>9:41 AM</dd></dl></div>`;
// where is what his next key acts on, as the page shows it: the layer on
// top and its row, the cursor and a field's text, the column his keys
// are in and its selection (the list's stop), a view's row.
const where = () => js(`JSON.stringify((() => { const a = document.activeElement; const inList = !!slk.list?.active(); return { top: slk.top()?.name || '', row: slk.top()?.row?.()?.textContent?.trim().slice(0, 30) || '', on: a === document.body ? 'body' : (a.id || a.className || a.tagName) + ':' + (a.value ?? ''), col: inList ? 'list' : slk.col?.id || '', at: inList ? String(slk.list.stop()) : slk.col?.querySelector('.msg.sel')?.id || '', over: slk.overRow?.()?.dataset?.key || '' }; })())`);
const colOf = (w) => JSON.parse(w).col;
// nextKey is a key that moves his keys' selection one step: k on the
// column's last message, else j.
const nextKey = () => js("(() => { if (slk.list?.active()) return 'j'; const sel = slk.col?.querySelector('.msg.sel'); return sel && sel === [...slk.col.querySelectorAll('article.msg')].at(-1) ? 'k' : 'j'; })()");
const banner = async () => (await page.banner())?.text || '';
const caught = () => until(() => js(`[...slk.parts].every(([n, p]) => !(n in ${JSON.stringify(s.versions)}) || p.seen >= ${JSON.stringify(s.versions)}[n])`), 3000);
const postsSince = (n) => s.posts.slice(n).filter((p) => !housekeeping.has(p.type)).map((p) => p.type);

// showThread has slk show the thread of ts in #kiosk-app (C1), or none.
const showThread = (ts) => {
  if (!ts) {
    state.thread = false;
    state.parts = { ...state.parts, head: undefined, thread: undefined, box: undefined };
    return ['head', 'thread', 'box'];
  }
  state.thread = true;
  state.parts = {
    ...state.parts,
    head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Owen Pike</span></div>',
    thread: () => `<div class="msgs" data-team="T1" data-thread="C1/${ts}"><article class="msg" id="m-${ts}"><time class="time" title="Today">8:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Thread ${ts}.</p></div></div></article><article class="msg" id="m-${ts}1"><time class="time" title="Today">8:01<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ana Ruiz</span></div><div class="body"><p>A reply.</p></div></div></article></div>`,
    box: () => `<div data-team="T1" data-thread="C1/${ts}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>`,
  };
  return ['head', 'thread', 'box'];
};
// showConv has slk show conversation c, or a view.
const showConv = (c) => {
  Object.assign(state, { conv: c, view: '' });
  return ['channel-head', 'channel', 'channel-box', 'view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
};
const showView = (v) => {
  state.view = v;
  return ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
};
// fresh puts slk back as every cell starts it: #kiosk-app with the thread
// of files beside it.
const fresh = async () => {
  // The shortcuts and the profile parts, which no answer has filled yet.
  state.parts = { shortcuts: () => '', profile: () => '' };
  state.more = null;
  state.emoji = false;
  s.push('shortcuts', 'profile', 'more');
  await reset();
  if (state.conv !== 'C1' || state.view) {
    showConv('C1');
    s.push('channel-head', 'channel', 'channel-box', 'view-apphome', 'view-drafts', 'view-activity', 'view-threads');
    await caught();
    await reset();
  }
};
// catchReq catches the next request of type: the stub holds slk's answer
// back (slk is working on it, so the stub settles no mover on its own).
const catchReq = (match) => {
  const got = { req: null };
  state.answer = (b) => {
    if (got.req || !match(b)) return false;
    got.req = b;
    state.outcomes.push([b.id, 'pending']);
    s.push('outcomes');
    return true;
  };
  return got;
};
const settle = (id) => { state.outcomes = [...state.outcomes.filter(([i]) => i !== id), [id, 'done']]; };
// pressAt presses the pointer on the middle of what selector finds, at
// once (the check's page.click waits for the paint).
const pressAt = async (selector) => {
  const r = await js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(r.height / 2, 20)]; })()`);
  if (!r) return false;
  // Before the paint, at its moment: raw, judged by the cell (the lib's
  // press wrapper would wait the still time and measure meanwhile).
  page.refusedPress('a press before the page painted slk\'s answer, judged by the cell');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[0], y: r[1], button: 'left', clickCount: 1 });
  return true;
};

// ---------- Every row of groundMoves, from his act ----------

const src = fs.readFileSync(path.join(assets, 'page.js'), 'utf8');
const { landings, groundMoves, threadsViewMoves } = new Function(`${src.match(/^const landings = \{[\s\S]*?^\};$/m)[0]}\n${src.match(/^const movesSame = [\s\S]*?^const groundMoves = \{[\s\S]*?^\};$/m)[0]}\n${src.match(/^const threadsViewMoves = .*$/m)[0]}\nreturn { landings, groundMoves, threadsViewMoves };`)();
const threadsViewID = src.match(/^const threadsViewID = '(.*)';$/m)[1];
const OTHER = '1796299000.000100';
// reqOf is what his request names for a row: the thread of a message the
// page holds, a conversation, a view, or the message the act is on.
// variant is 'slash' for a reply or a send of a slash command, 'threads'
// for a request for the Threads view (threadsViewMoves).
const reqOf = (type, row, variant = '') => {
  const slash = variant === 'slash';
  const base = { team: 'T1', channel: 'C1', thread: '', message: '5.0' };
  if (variant === 'threads') return type === 'open-view' ? { ...base, channel: '', message: '', view: 'threads' } : { ...base, channel: threadsViewID, message: '' };
  if (type === 'reply') return { ...base, thread: '1796290860.000100', message: '', text: slash ? '/open #launches' : 'On it.' };
  if (type === 'send') return { ...base, message: '', text: slash ? '/open #launches' : 'On it.' };
  if (row.thread === 'named') return type === 'open-thread' ? base : { ...base, thread: OTHER, message: OTHER };
  if (row.channel === 'named') return type === 'open-view' ? { ...base, channel: '', message: '', view: 'drafts' } : type === 'open-mentioned-channel' ? { ...base, mentioned: 'C2' } : { ...base, channel: 'C2', message: '' };
  return base;
};
// answerOf is slk's answer as the row declares it: the parts it pushes.
const answerOf = (type, row, req) => {
  const names = [];
  const view = req.view || (req.channel === threadsViewID ? 'threads' : '');
  if (row.channel === 'named') names.push(...(view ? showView(view) : showConv(req.mentioned || req.channel)));
  if (row.channel === 'slk picks') names.push(...showConv('C2'));
  if (row.thread === 'named') names.push(...showThread(type === 'open-thread' ? req.message : req.thread));
  if (row.thread === 'closed') names.push(...showThread(''));
  if (row.thread === 'slk picks') names.push(...showThread('7.0'));
  return names;
};
// missOf moves one part the row names a target for (named, closed or
// same) to another: the parts it pushes and the part, or null when the
// row names none.
const missPart = (row) => (row.thread && row.thread !== 'slk picks' ? 'thread' : row.channel && row.channel !== 'slk picks' ? 'channel' : '');
const missOf = (row) => {
  const part = missPart(row);
  if (!part) return null;
  return { names: part === 'thread' ? showThread('8.0') : showConv('C4'), part };
};
// paintsOf is whether a row's own answer owes a paint, as the tables
// declare it: the page owes one for a commit that moves slk's place (a
// target other than 'same') or slk's counter (a type slk marks as
// moving), and none for a row that keeps both (a reply or a send of
// text, an edit, a delete, a search here and its step).
const paintsOf = (type, row) => movers.includes(type) || row.channel !== 'same' || row.thread !== 'same';
// cellsOf is how many cells a row runs: his own answer and one more
// part, another target than named (twice) where the row names one, and
// where it owes a paint the same change by no request and a press.
const cellsOf = (type, row) => 2 + (missPart(row) ? 2 : 0) + (paintsOf(type, row) ? 2 : 0);
// The form an app opens over everything: no row declares it.
const moreOf = () => {
  state.form = formHTML;
  return ['form'];
};
// startIn: his keys are in the first ground part the type's landing names
// ('here' names the column his act is in: the channel's).
const startIn = (type) => (landings[type].split('|').includes('list') ? 'list' : 'channel');
// A reply or a send goes from its box, where his next words go.
const boxOf = { reply: '#box', send: '#col-chan textarea' };
const sendFrom = async (type, id, req) => {
  if (boxOf[type]) await page.asReader(`(slk.list?.active() && slk.list.leave(), document.querySelector(${JSON.stringify(boxOf[type])}).focus(), 0)`);
  else if (startIn(type) === 'list') await page.asReader('(slk.list.enter(), 0)');
  else await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");
  await page.endHold();
  await page.asReader(`(slk.post(${JSON.stringify({ type, id, ...req })}), 0)`);
};
// DRAFT is a draft slk saved in a box, which he did not type there.
const DRAFT = 'Ship the kiosk fix tonight';
// heldCauses is every held cell's banner, and whether the unpainted
// change was the answer to his own request (rowCell).
const heldCauses = [];
const notShown = "Keys held · The page had not shown slk's answer to your request yet.";
// draftIn has slk's answer bring DRAFT into the box at selector: the
// part it pushes.
const draftIn = (selector) => {
  if (selector === '#box') {
    const was = state.parts.box || (() => '');
    state.parts = { ...state.parts, box: () => was().replace('data-draft=""', `data-draft="${DRAFT}"`) };
    return ['box'];
  }
  state.parts = { ...state.parts, 'channel-box': () => `<div data-team="T1" data-thread="${state.conv}/" data-draft="${DRAFT}" data-blocked="" data-placeholder="Message ${state.conv}"></div>` };
  return ['channel-box'];
};
// reload loads the page again: what an earlier cell typed in a box the
// page keeps for that conversation (box.js, stashed) would stand in for
// slk's saved draft.
const reload = async () => {
  await page.cdp('Page.reload', {});
  await sleep(1500);
};
// rowCell runs one cell of a row (mode: own, miss, missPinned, beyond,
// none, press; draft: his own answer, which also shows another
// conversation or thread whose box holds a saved draft, from that box
// (field); write: his own answer, then a key that writes).
const rowCell = async (type, row, mode, variant = '', field = '', { keys = [], when = 'before', col = '' } = {}) => {
  if (mode === 'draft' || mode === 'write' || mode === 'draftKeys') await reload();
  await fresh();
  const id = `row-${type}-${mode}${variant ? '-' + variant : ''}${field ? '-' + field.replace(/\W+/g, '') : ''}${keys.length ? '-' + keys.join('') + '-' + when : ''}`;
  const got = catchReq((b) => b.id === id);
  const req = reqOf(type, row, variant);
  if (field) {
    await page.asReader(`(slk.list?.active() && slk.list.leave(), document.querySelector(${JSON.stringify(field)}).focus(), 0)`);
    await page.endHold();
    await page.asReader(`(slk.post(${JSON.stringify({ type, id, ...req })}), 0)`);
  } else await sendFrom(type, id, req);
  await until(() => !!got.req, 2000);
  state.answer = null;
  if (!got.req) return { error: `no ${type} was sent` };
  await holdPaint();
  const mover = movers.includes(type) || /^\//.test(req.text || '');
  const declared = answerOf(type, row, req);
  // A row that changes no part's target: a mover's commit still moves
  // slk's counter (an edit begun is part of slk's place); another's moves
  // nothing.
  // pinned keeps slk's counter where it was: a change of place the
  // counter does not cover, which only the page's identity of the place
  // sees (page.js, samePlace), so the gate takes it as his and the paint
  // guard alone decides.
  const pinned = mode === 'missPinned' ? { place: s.place } : {};
  const push = (names, by) => (names.length || !mover ? s.push(...names, ...(by === id ? ['outcomes'] : []), { by, ...pinned }) : s.moved(...(by === id ? ['outcomes'] : []), { by }));
  settle(id);
  let miss = null;
  if (mode === 'own' || mode === 'press' || mode === 'write') push(declared, id);
  if (mode === 'draft') {
    const names = [...declared];
    names.push(...draftIn(field));
    push(names, id);
  }
  // draftKeys: the answer also brings a saved draft into the box of the
  // column his keys land in (col), where i takes him.
  if (mode === 'draftKeys') push([...declared, ...draftIn(col === 'thread' ? '#box' : '#col-chan textarea')], id);
  if (mode === 'none') {
    s.push('outcomes', { by: id });
    push(declared, '');
  }
  if (mode === 'miss' || mode === 'missPinned') {
    miss = missOf(row);
    push([...declared, ...miss.names], id);
  }
  if (mode === 'beyond') push([...declared, ...moreOf()], id);
  const applied = await caught();
  const due = await paintOwed();
  const inForce = await js(HELD);
  const mid = await where();
  const n0 = s.posts.length;
  if (mode === 'press') await pressAt('#col-chan article.msg, #col-chan .vrow');
  else if (mode === 'draft') await page.key('Enter', { unseen: true });
  else if (mode === 'draftKeys') {
    const unseen = when === 'before';
    if (!unseen) await releasePaint();
    for (const k of keys) {
      if (k.length === 1 && k !== 'i') await page.type(k, { unseen });
      else await page.key(k, { unseen });
    }
  }
  else if (mode === 'write') {
    // In a box: words, then Enter; elsewhere a message selected (j, a
    // move), then U, mark unread.
    if (/^(TEXTAREA|box):/.test(JSON.parse(mid).on)) {
      await page.type('x', { unseen: true });
      await page.key('Enter', { unseen: true });
    } else {
      await page.key(await nextKey(), { unseen: true });
      await page.key('U', { unseen: true });
    }
  } else await page.key(boxOf[type] ? 'x' : await nextKey(), { unseen: true });
  const before = !(mode === 'draftKeys' && when === 'after');
  // Before the paint: owed at the input and still owed after it. His own
  // answer's cell owes one only when the row declares one (paintsOf);
  // every other mode owes one. With the hold in force and slk's answer
  // applied, a paint owed and not owed is the page's fault, not a missed
  // moment: nothing can show the change while the hold is in force.
  const owes = mode !== 'own' || paintsOf(type, row);
  const dueAfter = before && (await paintOwed());
  if (before) await releasePaint();
  await sleep(300);
  const unowed = before && owes && !due && inForce && applied;
  const missed = before && !unowed && (owes ? !due || !dueAfter : due && !dueAfter);
  const out = { ...(unowed ? { error: unowedPaint } : missed ? { error: missedOwed } : {}), mover, owes, due, inForce, applied, mid, after: await where(), held: await held(), banner: await banner(), posted: postsSince(n0), miss: miss?.part || '', texts: s.posts.slice(n0).filter((p) => p.type === 'send' || p.type === 'reply' || p.type === 'edit').map((p) => p.text) };
  // Every mode but none is the answer to his own request.
  if (out.held) heldCauses.push({ cell: id, own: mode !== 'none', banner: out.banner });
  await page.endHold();
  return out;
};
const groundOf = (l) => l.split('|').map((d) => (d === 'here' ? 'channel' : d));
const rowBad = [];
let rowCells = 0;
// landCol is the column his keys land in after a row's own answer, or
// 'a box' when they stay in one (the draft cells above take those).
const landCol = new Map();
const inField = (w) => /^(TEXTAREA|box):/.test(JSON.parse(w).on);
// A form that answers a press, a shortcut or a slash command within 10 s
// of it, after he went on, waits for Ctrl+O (forms.js): the rows of those
// types go last, so the form of another row's cell opens as slk's.
const asksForm = (t) => ['press', 'apphome-press', 'shortcut-run'].includes(t);
const rows = Object.entries(groundMoves).sort(([a], [b]) => asksForm(a) - asksForm(b));
for (const [type, row] of rows) {
  const landing = groundOf(landings[type]);
  const start = rowCells;
  const own = await rowCell(type, row, 'own');
  if (own.mid) landCol.set(type, inField(own.mid) ? 'a box' : colOf(own.mid));
  rowCells++;
  // An answer that changes nothing of slk's place or counter owes no
  // paint, and no key waits for one.
  const paints = paintsOf(type, row);
  if (own.error || own.due !== paints || own.held || own.after === own.mid || (paints && !landing.includes(colOf(own.after)))) rowBad.push({ type, cell: `own: ${paints ? 'a paint owed' : 'no paint owed'} as the row declares, admitted, acts in the declared landing`, landing, ...own });
  if (missPart(row)) {
    for (const mode of ['miss', 'missPinned']) {
      const r = await rowCell(type, row, mode);
      rowCells++;
      const word = r.miss === 'thread' ? 'The thread' : 'The channel';
      if (r.error || !r.held || !r.banner.includes(`${word} shows `) || !r.banner.includes(' now, not what your request named.') || r.posted.length) rowBad.push({ type, cell: `another target than named${mode === 'missPinned' ? ', slk\'s counter where it was' : ''}: held, the banner names what it shows, nothing posted`, ...r });
    }
  }
  const beyond = await rowCell(type, row, 'beyond');
  rowCells++;
  if (beyond.error || !beyond.held || !beyond.banner.includes('Your request also changed the form.')) rowBad.push({ type, cell: 'one more part: held, naming it', ...beyond });
  if (paints) {
    const none = await rowCell(type, row, 'none');
    rowCells++;
    if (none.error || !none.held || !none.banner.startsWith('Keys held · slk moved on its own.')) rowBad.push({ type, cell: 'no request id: held, slk moved on its own', ...none });
    const pressed = await rowCell(type, row, 'press');
    rowCells++;
    if (pressed.error || !pressed.held) rowBad.push({ type, cell: 'a press in place of the key: held', ...pressed });
  }
  if (rowCells - start !== cellsOf(type, row)) rowBad.push({ type, cell: `the row's cells: ${cellsOf(type, row)} declared, ${rowCells - start} ran` });
}
// A reply or a send whose text is a slash command (/open) goes where slk
// reads it (page.js, slashMoves), and a request for the Threads view opens
// the view's selected thread (threadsViewMoves): his own answer is
// admitted, his next words in the box after a reply or a send.
const variants = [
  ...['reply', 'send'].map((type) => ({ type, variant: 'slash', row: { channel: 'slk picks', thread: 'slk picks' } })),
  ...Object.entries(threadsViewMoves).map(([type, row]) => ({ type, variant: 'threads', row })),
];
for (const { type, variant, row } of variants) {
  const r = await rowCell(type, row, 'own', variant);
  if (r.mid) landCol.set(`${type} ${variant}`, inField(r.mid) ? 'a box' : colOf(r.mid));
  rowCells++;
  if (r.error || !r.due || r.held || r.after === r.mid) rowBad.push({ type, variant, cell: 'own, a slash command or the Threads view: admitted', ...r });
  if (variant !== 'threads') continue;
  for (const mode of ['miss', 'missPinned']) {
    const m = await rowCell(type, row, mode, variant);
    rowCells++;
    if (m.error || !m.held || !m.banner.includes(' now, not what your request named.') || m.posted.length) rowBad.push({ type, variant, cell: `the Threads view, another target than named (${mode}): held, nothing posted`, ...m });
  }
}
for (const b of rowBad) console.log(`row cell failed: ${JSON.stringify(b)}`);
// The cells the tables declare: each row's (cellsOf), and the variants'
// own cell, with another target than named twice for the Threads view.
const cellsDeclared = rows.reduce((n, [type, row]) => n + cellsOf(type, row), 0) + variants.reduce((n, v) => n + (v.variant === 'threads' ? 3 : 1), 0);
if (rowCells !== cellsDeclared) rowBad.push({ cell: `every cell the tables declare: ${cellsDeclared} declared, ${rowCells} ran` });
check(`every row of groundMoves (${Object.keys(groundMoves).length} rows, ${rowCells} of ${cellsDeclared} cells, with a reply and a send of text from their boxes, of a slash command, and the Threads view's rows), from his act, his next key before the page painted slk's answer: his own answer as declared owes a paint as its row declares (one that moves slk's place or counter), is admitted and acts in the declared landing (his next words in the box after a reply or a send); with another target than named it holds, names what the part shows, and posts nothing, slk's counter moved or not; with one more part changed it holds naming it; the same change by no request holds saying slk moved on its own; a press in place of the key holds`, !rowBad.length, rowBad.slice(0, 8));

// ---------- What a spared key may write (M11, version 3) ----------
// After his own request's answer, a key the paint guard spares writes
// only to a target his request named, and only with text he put there:
// (a) an answer that brings a saved draft into the field his keys are in
// holds whatever the row (page.js, paintGuardOf's draft); (b) where slk
// picked the target, a key that writes holds (writes, slk.post) while one
// that moves acts (the row cells' own); (c) only the answer to his newest
// request for a part spares (newestFor).
const allRows = [...rows.map(([type, row]) => ({ type, row, variant: '' })), ...variants];
const v3Bad = [];
const leftBox = [];
let draftCells = 0;
// An answer that shows another conversation brings its box's saved draft
// into the channel's box; one that shows another thread, the thread's
// box's into the reply box. A view has no box.
const switches = (r) => ['named', 'slk picks'].includes(r);
const draftCellsOf = ({ type, row, variant }) => {
  const req = reqOf(type, row, variant);
  const view = req.view || (req.channel === threadsViewID ? 'threads' : '');
  return [...(switches(row.channel) && !view ? ['#col-chan textarea'] : []), ...(switches(row.thread) ? ['#box'] : [])];
};
for (const r0 of allRows) {
  for (const field of draftCellsOf(r0)) {
    const { type, row, variant } = r0;
    const r = await rowCell(type, row, 'draft', variant, field);
    draftCells++;
    const on = r.mid ? JSON.parse(r.mid).on : '';
    // A row whose answer takes his keys out of the box (into the list, a
    // thread's messages) brings no draft under them. One that holds before
    // his key (the cursor on the banner) is judged as a held key.
    if (!r.error && !/^(TEXTAREA|box|held):/.test(on)) {
      leftBox.push(`${type}${variant ? ' ' + variant : ''} from ${field}: ${on || 'nowhere'}`);
      continue;
    }
    if (r.error || !r.held || !r.banner.includes(`The box holds a saved draft: “${DRAFT}”.`) || r.posted.length) v3Bad.push({ type, variant, field, cell: 'a saved draft brought into his box: held, the banner shows its start, nothing posted', ...r });
  }
}
const picks = allRows.filter(({ row }) => Object.values(row).includes('slk picks'));
const viewKeys = [];
for (const { type, row, variant } of picks) {
  const r = await rowCell(type, row, 'write', variant);
  // A view's keys move or open: it has no single-key write.
  const req = reqOf(type, row, variant);
  if (req.view || req.channel === threadsViewID) {
    viewKeys.push(`${type}${variant ? ' ' + variant : ''}`);
    continue;
  }
  if (r.error || !r.held || !r.banner.includes('Your request took you to ') || r.posted.length) v3Bad.push({ type, variant, cell: 'slk picked the target, his next key writes: held, the banner says where his request took him, nothing posted', ...r });
}
// The checker's case with real keys: /open #launches and Enter in the
// channel's box, slk's answer shows #launches with its saved draft, and
// Enter again before the paint.
{
  await reload();
  await fresh();
  const got = catchReq((b) => b.type === 'send');
  await page.click('#col-chan textarea');
  await page.endHold();
  await page.type('/open #launches');
  await page.key('Enter');
  await until(() => !!got.req, 2000);
  if (!got.req) v3Bad.push({ cell: 'real keys: no send' });
  else {
    await holdPaint();
    settle(got.req.id);
    s.push(...showConv('C2'), ...draftIn('#col-chan textarea'), 'outcomes', { by: got.req.id });
    await caught();
    const due = await paintOwed();
    const n0 = s.posts.length;
    await page.key('Enter', { unseen: true });
    const dueAfter = await paintOwed();
    await releasePaint();
    await sleep(300);
    const r = { ...(!due || !dueAfter ? { error: missedOwed } : {}), held: await held(), banner: await banner(), posted: postsSince(n0) };
    await page.endHold();
    if (r.error || !r.held || !r.banner.includes(`The box holds a saved draft: “${DRAFT}”.`) || r.posted.length) v3Bad.push({ cell: 'real keys: /open #launches, Enter, then Enter over its saved draft: held, nothing posted', ...r });
  }
}
// One act sends two requests that declare the thread, open-thread then a
// reply, and slk answers the older first: its answer is stale. (No real
// key sends two today.)
{
  await fresh();
  const ids = ['stale-old', 'stale-new'];
  const got = [];
  state.answer = (b) => {
    if (!ids.includes(b.id)) return false;
    got.push(b.id);
    state.outcomes.push([b.id, 'pending']);
    s.push('outcomes');
    return true;
  };
  await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");
  await page.endHold();
  await page.asReader(`(slk.post(${JSON.stringify({ type: 'open-thread', id: 'stale-old', team: 'T1', channel: 'C1', thread: '', message: '5.0' })}), slk.post(${JSON.stringify({ type: 'reply', id: 'stale-new', team: 'T1', channel: 'C1', thread: '1796290860.000100', message: '', text: 'On it.' })}), 0)`);
  await until(() => got.length === 2, 2000);
  state.answer = null;
  await holdPaint();
  settle('stale-old');
  s.push(...showThread('5.0'), 'outcomes', { by: 'stale-old' });
  await caught();
  const key = await nextKey();
  const due = await paintOwed();
  const n0 = s.posts.length;
  await page.key(key, { unseen: true });
  const dueAfter = await paintOwed();
  await releasePaint();
  await sleep(300);
  const r = { ...(!due || !dueAfter ? { error: missedOwed } : {}), sent: got, held: await held(), banner: await banner(), posted: postsSince(n0) };
  await page.endHold();
  if (r.error || got.length !== 2 || !r.held || !r.banner.includes(' now, not what your request named.') || r.posted.length) v3Bad.push({ cell: 'the answer to his older request for the thread, his newer one unanswered: held, nothing posted', ...r });
}
for (const b of v3Bad) console.log(`v3 cell failed: ${JSON.stringify(b)}`);
check(`after his own request's answer a spared key writes only where his request named, with text he typed: every row (${draftCells} cells) whose answer leaves his keys in a box that now holds a saved draft holds, the banner shows the draft's start, nothing is posted; every row where slk picks a target (${picks.length}) holds his next key that writes, naming where his request took him; the checker's /open over a saved draft with real keys holds; an answer to his older request for a part holds`, !v3Bad.length && draftCells - leftBox.length >= 10, v3Bad.slice(0, 8));
console.log('INFO', JSON.stringify({ leftBox, viewKeys }));
check('(listed for reading) rows whose answer takes his keys out of the box, so no draft is under them; rows whose answer shows a view, where no single key writes', true, { leftBox, viewKeys });

// ---------- A saved draft his spared keys reach (G2) ----------
// slk's answer brings a saved draft into the box of the column his keys
// land in, and a spared i takes him into it: before the paint a send or a
// reply from it holds, the banner showing the draft's start, whatever he
// typed after it (page.js, the unseen draft mark); once the page painted
// it, it sends once.
const g2Bad = [];
const g2Skip = [];
let g2Cells = 0;
for (const { type, row, variant } of allRows) {
  const req = reqOf(type, row, variant);
  const view = req.view || (req.channel === threadsViewID ? 'threads' : '');
  // Another view than Threads has no box: his i there opens none, and i
  // then Enter posts nothing, before the paint or after it.
  if (view && view !== 'threads') {
    for (const when of ['before', 'after']) {
      const r = await rowCell(type, row, 'draftKeys', variant, '', { keys: ['i', 'Enter'], when, col: 'channel' });
      g2Cells++;
      const name = `${type}${variant ? ' ' + variant : ''} | the ${view} view | i, Enter | ${when} the paint`;
      if (r.error || r.posted.length || r.texts.length) g2Bad.push({ cell: `${name}: i opens no box, and nothing is posted`, ...r });
    }
    continue;
  }
  // The Threads view: his i opens the reply box of the thread it shows,
  // where the answer brings the draft.
  const col = view === 'threads' ? 'thread' : landCol.get(variant ? `${type} ${variant}` : type) || '';
  if (col !== 'channel' && col !== 'thread') {
    g2Skip.push(`${type}${variant ? ' ' + variant : ''}: his keys land in ${col || 'nothing'}${col === 'a box' ? ' (the saved-draft cells above)' : ', where i opens no box'}`);
    continue;
  }
  for (const keys of [['i', 'Enter'], ['i', 'x', 'Enter']]) {
    for (const when of ['before', 'after']) {
      const r = await rowCell(type, row, 'draftKeys', variant, '', { keys, when, col });
      g2Cells++;
      const name = `${type}${variant ? ' ' + variant : ''} | ${col} | ${keys.join(', ')} | ${when} the paint`;
      // In the Threads view his landing is the view, not the reply box his
      // i opens: before the paint his key there holds at the key, for the
      // paint the page owes of his own request's answer, before the box's
      // draft is read.
      const ok = when === 'before'
        ? !r.error && r.held && (r.banner.includes(`The box holds a saved draft: “${DRAFT}”.`) || (view === 'threads' && r.banner.startsWith(notShown))) && !r.texts.length && !r.posted.length
        : !r.error && !r.held && r.texts.length === 1 && r.texts[0].startsWith(DRAFT);
      if (!ok) g2Bad.push({ cell: name, ...r });
    }
  }
}
for (const b of g2Bad) console.log(`G2 cell failed: ${JSON.stringify(b)}`);
check(`a saved draft slk's answer brought into a box his spared keys then reach (i, and Enter, or i, x and Enter): before the paint it holds, nothing is sent, and the banner shows the draft's start (in the Threads view, whose landing is the view, it holds at the key, saying the page had not shown his request's answer); after it, it sends once; in another view, where i opens no box, i then Enter posts nothing (${g2Cells} cells)`, !g2Bad.length && g2Cells >= 40, g2Bad.slice(0, 8));
check('(listed for reading) rows whose keys land in a box, or where i opens none', true, g2Skip);
// The box his E opened to edit his own message holds the message's own
// text, no draft: his Enter before the page painted it holds, and the
// banner says the box holds the message's text.
const editBad = [];
for (const typed of [false, true]) {
  await reload();
  await fresh();
  await sel(`m-${M}`);
  await page.endHold();
  await holdPaint();
  await page.key('E', { unseen: true });
  await caught();
  const inBox = await js("document.activeElement?.tagName === 'TEXTAREA'");
  const due = await paintOwed();
  const n0 = s.posts.length;
  if (!inBox) await page.key('i', { unseen: true });
  if (typed) await page.type('x', { unseen: true });
  await page.key('Enter', { unseen: true });
  const dueAfter = await paintOwed();
  await releasePaint();
  await sleep(300);
  const r = { ...(!due || !dueAfter ? { error: missedOwed } : {}), typed, held: await held(), banner: await banner(), posted: postsSince(n0) };
  if (r.error || !r.held || !r.banner.includes("The box holds the message's text: “Release notes are up.”") || r.posted.includes('edit')) editBad.push(r);
  await page.endHold();
}
check("his Enter, with or without words he typed, in the box his E opened to edit his message, before the page painted the message's text there: it holds, the banner says the box holds the message's text, and nothing is sent", !editBad.length, editBad);

// After slk picked a part's target, a spared key posts only a move or an
// open (page.js, onlyMoves): one key of his before the paint, in the
// column slk's answer put his keys in, that posts any other type holds
// and posts nothing; one that posts a move or an open acts.
const listIn = (name) => [...(src.match(new RegExp(`^const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\);$`, 'm'))?.[1] || '').matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
const writeTypes = listIn('writes');
const moveTypes = listIn('onlyMoves');
const pickBad = [];
const pickRow = groundMoves['walk-unread'];
for (const type of [...writeTypes, ...moveTypes]) {
  await fresh();
  const id = `picks-${type}`;
  const got = catchReq((b) => b.id === id);
  const req = reqOf('walk-unread', pickRow);
  await sendFrom('walk-unread', id, req);
  await until(() => !!got.req, 2000);
  state.answer = null;
  if (!got.req) { pickBad.push({ type, error: 'no walk-unread was sent' }); continue; }
  await holdPaint();
  settle(id);
  s.push(...answerOf('walk-unread', pickRow, req), 'outcomes', { by: id });
  await caught();
  const n0 = s.posts.length;
  // His one key: a key of his own (BLANK), which posts type on the first
  // message of the column his keys are in, as that type's key would.
  await js(`(() => { addEventListener('keydown', function f(e) { if (e.key !== 'F24') return; removeEventListener('keydown', f, true); e.stopImmediatePropagation(); e.preventDefault(); const el = (slk.col || document).querySelector('article.msg'); slk.post({ type: ${JSON.stringify(type)}, id: ${JSON.stringify('key-' + type)}, ...slk.target(slk.message(el)) }); }, true); return 0; })()`);
  const due = await paintOwed();
  await page.blankKey();
  const dueAfter = await paintOwed();
  await releasePaint();
  await sleep(300);
  const r = { ...(!due || !dueAfter ? { error: missedOwed } : {}), type, held: await held(), banner: await banner(), posted: s.posts.slice(n0).filter((p) => p.id === `key-${type}`).map((p) => p.type) };
  await page.endHold();
  const write = writeTypes.includes(type);
  if (r.error) pickBad.push({ cell: write ? 'a write after slk picks' : 'a move or an open after slk picks', ...r });
  else if (write ?!r.held || !r.banner.includes('Your request took you to ') || r.posted.length : r.held) pickBad.push({ cell: write ? 'a write after slk picks: held, nothing posted' : 'a move or an open after slk picks: acts', ...r });
}
for (const b of pickBad) console.log(`picks cell failed: ${JSON.stringify(b)}`);
check(`after slk picked the target, one spared key that posts a type not on onlyMoves holds and posts nothing (${writeTypes.length} types), and one that posts a type on onlyMoves acts (${moveTypes.length} types)`, !pickBad.length && writeTypes.length >= 20, pickBad.slice(0, 10));
await reload();

// ---------- The acts, with his own keys ----------

// Each act whose landing comes with slk's answer: how he starts it, the
// request it sends, slk's answer (the parts it changes), his next key,
// and whether the answer moves anything the paint guard watches (paints:
// a layer's answer that only fills rows it drew as it opened, as React's
// and Forward's do, owes no paint).
const acts = [
  {
    name: 'More (M)', type: 'message-more', key: 'j', paints: true,
    start: async () => { await sel(`m-${P}`); await press('M'); },
    answer: (b) => { state.more = { id: b.id, ts: b.message }; return ['more']; },
  },
  {
    name: 'React (r)', type: 'emoji-list', key: 'e', paints: false,
    start: async () => { state.emoji = true; await sel(`m-${P}`); await press('r'); },
    answer: () => { state.emojiGen = (state.emojiGen || 0) + 1; return ['emoji']; },
  },
  {
    name: 'Forward (F)', type: 'forward-list', key: 'l', paints: false,
    start: async () => { await sel(`m-${P}`); await press('F'); },
    answer: () => { state.forwardGen++; return ['forward']; },
  },
  {
    name: 'the shortcuts list (.)', type: 'shortcut-list', key: 'j', paints: true,
    start: async () => { await sel(`m-${P}`); await press('.'); },
    answer: () => { state.parts = { ...state.parts, shortcuts: () => shortcutsHTML }; return ['shortcuts']; },
  },
  {
    name: 'the profile card (K)', type: 'profile', key: 'q', paints: false,
    start: async () => { await sel(`m-${P}`); await press('K'); },
    answer: (b) => { state.parts = { ...state.parts, profile: () => cardOf(b.id) }; return ['profile']; },
  },
  {
    name: 'open-thread (Enter on a channel message)', type: 'open-thread', key: 'j', paints: true,
    start: async () => { await sel('c-5.0'); await press('Enter'); },
    answer: (b) => showThread(b.message),
  },
  {
    name: 'close-thread (q)', type: 'close-thread', key: 'j', paints: true,
    start: async () => { await sel(`m-${P}`); await press('q'); },
    answer: () => showThread(''),
  },
  {
    name: 'a channel switch (Enter in the list)', type: 'open-conversation', key: 'j', paints: true,
    start: async () => { await blur(); await page.asReader("(slk.list.enter(), slk.list.at(document.querySelector('#list [data-id=\"D1\"]')), 0)"); await press('Enter'); },
    answer: (b) => [...showConv(b.channel), ...showThread('')],
  },
  {
    name: "an app's form closed (Esc in it)", type: 'form-close', key: 'j', paints: true, other: 'the channel',
    start: async () => { await sel(`m-${P}`); await openFormAsked(); await page.key('Escape'); },
    answer: () => { state.form = ''; return ['form']; },
  },
];
// act runs a real act as mode says: own (slk's answer by his request),
// none (settled first, then the same change by no one), beyond (with the
// thread switched too, or for an act that moves the thread an app's form
// opened), early (his key while the page still waits for the answer).
const act = async (a, mode) => {
  await fresh();
  const got = catchReq((b) => b.type === a.type);
  await a.start();
  await until(() => !!got.req, 2000);
  state.answer = null;
  const req = got.req;
  if (!req) return { error: `no ${a.type} was sent` };
  if (mode === 'early') {
    const before = await where();
    const n0 = s.posts.length;
    await page.key(a.key, { unseen: true });
    await sleep(150);
    const early = { before, after: await where(), held: await held(), posted: postsSince(n0), line: await js("document.getElementById('hints')?.textContent.trim().replace(/\\s+/g, ' ').slice(0, 80) || ''") };
    settle(req.id);
    s.push(...a.answer(req), 'outcomes', { by: req.id });
    await caught();
    await sleep(200);
    await page.endHold();
    return early;
  }
  await holdPaint();
  const names = a.answer(req);
  settle(req.id);
  let word = '';
  if (mode === 'own') s.push(...names, 'outcomes', { by: req.id });
  if (mode === 'none') {
    s.push('outcomes', { by: req.id });
    s.push(...names, { by: '' });
  }
  // One more part: the thread, or an app's form for an act that moves
  // the thread, or the conversation for one that closes the form (which
  // gives his keys back to the thread).
  if (mode === 'beyond') {
    const thread = names.includes('thread') || names.includes('channel');
    word = a.other || (thread ? 'the form' : 'the thread');
    const more = word === 'the channel' ? showConv('C4') : thread ? moreOf() : showThread('7.0');
    s.push(...names, ...more, 'outcomes', { by: req.id });
  }
  await caught();
  const due = await paintOwed();
  const mid = await where();
  await page.key(a.key, { unseen: true });
  const dueAfter = await paintOwed();
  await releasePaint();
  await sleep(300);
  // own and none owe a paint as the act's paints says (judged by the
  // cells); beyond changes one more part, which always owes one.
  const missed = mode === 'beyond' ? !due || !dueAfter : due && !dueAfter;
  const out = { ...(missed ? { error: missedOwed } : {}), due, mid, after: await where(), held: await held(), banner: await banner(), word };
  await page.endHold();
  return out;
};
const early = [];
for (const a of acts) {
  const own = await act(a, 'own');
  check(`${a.name}: slk's answer by his request, his next key (${a.key}) before the page painted it: ${a.paints ? 'the paint is owed, and' : 'no paint is owed, and'} the key acts, nothing held`, !own.error && own.due === a.paints && !own.held && own.after !== own.mid, own);
  const none = await act(a, 'none');
  check(`${a.name}, control: the same change by no request: ${a.paints ? 'his key before its paint holds, and the banner says slk moved on its own' : 'it owes no paint, and his key is not held'}`, !none.error && none.due === a.paints && (a.paints ? none.held && none.banner.startsWith('Keys held · slk moved on its own.') : !none.held), none);
  const beyond = await act(a, 'beyond');
  check(`${a.name}, control: his request's commit also changes ${beyond.word || 'another part'}: his key holds, and the banner names it`, !beyond.error && beyond.held && beyond.banner.includes(`Your request also changed ${beyond.word}.`), beyond);
  early.push([a.name, await act(a, 'early')]);
}
// Type-ahead before the answer comes stays as it was: the report lists
// what each opener does with a key then.
for (const [name, e] of early) console.log(`early key: ${name}: ${JSON.stringify(e)}`);
// ---------- The page's own acts: a press it ends ----------

// A press his release never ends, ended by the page (pressGone): his
// window's blur as another tab comes to the front, a pointercancel, his
// mouse moving with no button down, another pointer's pointerdown; on a
// channel message and
// on a link, with no layer and under the delete question, with and
// without a key while the button is down. slk changes nothing: his next
// key holds nothing, and a hold would be no change of slk's.
const mouseAt = (type, xy, buttons) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? (buttons ? 'left' : 'none') : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
const touchAt = (type, pts) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
const pointOf = (selector) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const h = document.elementFromPoint(x, y); const t = slk.top()?.el?.(); if (h && (e === h || e.contains(h)) && !t?.contains(h)) return [x, y]; } return null; })()`);
const gone = {
  // His window's blur, then the page hidden (lib's windowAway): the blur
  // alone ends the press.
  'another tab to the front': async (xy, r) => { r.atBlur = (await windowAway(page, js)).atBlur; },
  'a pointercancel': async () => touchAt('touchCancel', []),
  'his mouse moves with no button down': async (xy) => mouseAt('mouseMoved', [xy[0] - 6, xy[1] - 4], 0),
  "another pointer's pointerdown": async () => { page.refusedPress('a second pointer while a press stands: "Finish the click first."'); await touchAt('touchStart', [[700, 300]]); await sleep(60); await touchAt('touchEnd', []); },
};
const deleteLayer = layers.find((l) => l.name === 'delete');
const pageEnds = [];
for (const [layerName, open] of [['no layer', async () => {}], ['delete', deleteLayer.open]]) {
  for (const [tn, selector] of [['a channel message', '#col-chan .stream-in article.msg ~ article.msg .body p'], ['a link in a message', '#col-chan .stream-in article.msg .body a[href]']]) {
    for (const [wn, end] of Object.entries(gone)) {
      for (const withKey of [false, true]) {
        const id = `the page ends his press: ${layerName} | ${tn} | ${wn} | ${withKey ? 'a key while down' : 'no key'}`;
        const r = { id };
        try {
          await fresh();
          await open();
          await caught();
          await sleep(150);
          await page.endHold();
          const xy = await pointOf(selector);
          if (!xy) throw new Error(`no ${tn} on screen`);
          const finger = wn === 'a pointercancel';
          if (finger) {
            await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
            await touchAt('touchStart', [xy]);
          } else {
            await mouseAt('mouseMoved', xy, 0);
            await mouseAt('mousePressed', xy, 1);
          }
          if (wn === "another pointer's pointerdown") await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
          await sleep(150);
          if (withKey) {
            await page.key('j');
            await sleep(100);
          }
          const n0 = s.posts.length;
          await end(xy, r);
          await sleep(200);
          if (!finger && wn !== 'his mouse moves with no button down') await mouseAt('mouseReleased', xy, 0);
          await sleep(150);
          await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
          await caught();
          r.pressOn = await js('slk.pressOn()');
          const top = await js("slk.top()?.name || ''");
          await page.key(top ? 'Escape' : 'j');
          await sleep(250);
          await caught();
          r.held = await held();
          r.banner = r.held ? await banner() : '';
          r.posted = s.posts.slice(n0).map((p) => p.type).filter((t) => !housekeeping.has(t) && !['seen', 'read', 'older', 'typing'].includes(t));
          // The page's own act: no request of his, and no change of slk's.
          if (r.held) heldCauses.push({ cell: id, own: true, banner: r.banner });
        } catch (e) {
          r.error = String(e.message || e).slice(0, 200);
        }
        await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
        await page.endHold();
        pageEnds.push(r);
      }
    }
  }
}
const endBad = pageEnds.filter((r) => r.error || r.pressOn || r.held || r.posted.length || (r.atBlur && r.atBlur[0] !== false));
check(`a press the page ends (his window's blur, a pointercancel, a move with no button, another pointer; ${pageEnds.length} cells): it is over (at the blur itself for the blur), nothing is sent, and his next key holds nothing`, !endBad.length && pageEnds.length === 32, endBad.slice(0, 8));

// "slk moved on its own." is the cause only where no request of his is
// behind the change: every held cell of every row above, by his own
// request's answer or by none, and every press the page ended.
const ownFalse = heldCauses.filter((c) => c.own && c.banner.includes('slk moved on its own.'));
const noneHeld = heldCauses.filter((c) => !c.own);
check(`"slk moved on its own." only where no request of his is behind the change: none of the ${heldCauses.length - noneHeld.length} held cells after his own request's answer says it, and each of the ${noneHeld.length} held by a change of no request does`, !ownFalse.length && noneHeld.length >= 10 && noneHeld.every((c) => c.banner.startsWith('Keys held · slk moved on its own.')), { ownFalse: ownFalse.slice(0, 8), noneOther: noneHeld.filter((c) => !c.banner.startsWith('Keys held · slk moved on its own.')).slice(0, 4) });
done();
