// The reader's choice names slk's place counter (page.js, "The keys go
// where the reader chose"; design v3): each writer of chosen, each clause
// of the gate, and the sequences that broke earlier versions, driven as
// he drives the page (real keys and presses over the DevTools protocol)
// against the stub, whose counter moves by itself when its place does.
// Each check says what he does and where what he types next may go.
// Invented content.
import { check, page, reset, caughtUp, line, reload, slkLook } from './holdwalk/table.mjs';
import { state, s, js, until, sel, P } from './layers/setup.mjs';
import { done, sleep, movedReason, windowAway } from './lib.mjs';
import { paintHeld } from './paint/held.mjs';

// Every action is taken, not refused at once (the hold walk's default).
state.refuse = () => false;
const OTHER = '1796299000.000100';
const housekeeping = new Set(['look', 'draft', 'draft-preview']);
const held = () => js('slk.holding()');
// note is the hold's banner as its text, line by line (page.js, render).
const note = async () => (await page.banner())?.text || '';
const sentSince = (n) => s.posts.slice(n).filter((p) => !housekeeping.has(p.type)).map((p) => `${p.type} ${p.channel}/${p.thread || ''} ${JSON.stringify(p.text ?? '')}`);
const toOther = (sent) => sent.some((x) => x.includes(OTHER));
const gen = () => js('slk.chosen()?.gen?.n ?? -1');
// stranger: slk shows another thread by no one's request; pinned keeps
// the counter where it is (a change of place slk's counter does not
// cover).
const stranger = ({ pinned = false } = {}) => {
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: '', ...(pinned ? { place: s.place } : {}) });
};
// terminal: a commit of a key in slk's terminal pressed ms ago, which
// changes nothing of slk's place (the list).
const terminal = (ms = 0) => s.push('list', { by: 'terminal', keyAt: performance.now() - ms });
// inBox: the reader clicks the thread's box and types; then he leaves for
// the terminal, which takes him away ms.
const inBox = async (text = 'Than', away = 0) => {
  await page.click('#box');
  await page.type(text);
  if (away) await sleep(away);
};
// finish: he comes back and finishes his reply; what it sent.
const finish = async (n0, text = 'ks, merging now') => {
  await page.type(text);
  await page.key('Enter');
  await sleep(500);
  return sentSince(n0);
};
// settled waits for the page to apply what slk sent and show it (page.seen:
// past the quiet after a terminal move's paint), so his next key is no quiet's.
// escSoon presses Esc straight over the protocol, and says how long
// after the hold's note painted it came (an upper bound): an Esc that
// came 400 ms or more after it may end the hold, under load.
const escSoon = async () => {
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  return js('performance.now() - slk.heldPainted()');
};
const settled = async () => {
  await caughtUp();
  await page.seen();
};

// ---------- The gate: the counter and the place ----------
{
  await reset();
  await inBox();
  const n0 = s.posts.length;
  state.live = 'counter';
  s.push('live', { by: '', place: s.place + 1 });
  await settled();
  const h = await held();
  const sent = await finish(n0);
  check('gate, the counter: a commit by no one that moves slk\'s place counter and nothing the page shows: the keys hold, and nothing is sent', h && !sent.length, { held: h, sent });
}
{
  await reset();
  await inBox();
  const n0 = s.posts.length;
  stranger({ pinned: true });
  await settled();
  const h = await held();
  const sent = await finish(n0);
  check('gate, the place: a commit by no one that moves the box to another thread with slk\'s counter where it was: the keys hold, and nothing goes there', h && !toOther(sent), { held: h, sent });
}
// slk's place moves where the page's parts do not show it (s.moved): the
// app slk is in, the message an edit of slk's is of, a move slk set up
// to land later. Each moves slk's counter: the keys hold, and nothing is
// sent. A commit with no parts is one caughtUp cannot see, so the hold
// is waited for, not read once.
for (const [what, parts] of [['the app slk is in changes', ['view-apphome']], ['slk starts an edit of another message', ['edit']], ['slk sets up a move to land later', []]]) {
  await reset();
  await inBox();
  const n0 = s.posts.length;
  if (parts[0] === 'edit') state.edit = ['', '1796290860.000100', ''];
  s.moved(...parts, { by: '' });
  await settled();
  const h = await until(held, 2000);
  const sent = await finish(n0);
  state.edit = ['', '', ''];
  check(`gate, slk's place moved unseen: ${what}: the keys hold, and nothing is sent`, h && !sent.length, { held: h, sent });
  await page.endHold();
}
// One conversation id under two workspaces: the same channel in another
// workspace is another place.
{
  await reset();
  await page.click('#col-chan .dock textarea');
  await page.type('hi');
  const n0 = s.posts.length;
  state.team = 'T2';
  s.push('channel-box', { by: '', place: s.place });
  await settled();
  const h = await held();
  await page.key('Enter');
  await sleep(400);
  const sent = sentSince(n0);
  check('gate, one conversation id under two workspaces: the channel box he types in turns to C1 of another workspace, slk\'s counter where it was: the keys hold, and nothing is sent', h && !sent.length, { held: h, sent });
  await page.endHold();
}
{
  await reset();
  await page.asReader("(slk.focusColumn(document.getElementById('channel')), 0)");
  state.conv = 'C2';
  s.push('channel-head', 'channel', 'channel-box', { by: '' });
  await settled();
  await page.endHold();
  await sel('c-1.0');
  const n0 = s.posts.length;
  state.team = 'T2';
  s.push('channel', 'channel-box', { by: '', place: s.place });
  await settled();
  const h = await held();
  await page.key('U');
  await sleep(300);
  const sent = sentSince(n0);
  check('gate, one conversation id under two workspaces: the channel he reads turns to C2 of another workspace, slk\'s counter where it was: the keys hold, and U sends nothing', h && !sent.length, { held: h, sent });
  await page.endHold();
}

// The same with nothing selected in the channel: the place is the
// conversation alone, so its workspace is all that tells the two apart.
// With slk's counter moving and with it pinned (a workspace change the
// counter missed).
for (const pinned of [true, false]) {
  await reset();
  await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");
  state.conv = 'C2';
  s.push('channel-head', 'channel', 'channel-box', { by: '' });
  await settled();
  await page.endHold();
  const at0 = await js('slk.keyboardAt()');
  const n0 = s.posts.length;
  state.team = 'T2';
  s.push('channel', 'channel-box', { by: '', ...(pinned ? { place: s.place } : {}) });
  await settled();
  await page.key('i');
  const h = await held();
  await page.type('hi');
  await page.key('Enter');
  await sleep(400);
  const sent = sentSince(n0);
  check(`gate, one conversation id under two workspaces, nothing selected: C2 turns to C2 of another workspace${pinned ? ', slk\'s counter where it was' : ''}: i holds, and nothing is sent`, !JSON.parse(at0)[1].at && h && !sent.length, { at0, held: h, sent });
  await page.endHold();
}

// An input stamped before the page painted what slk changed was aimed at
// what it showed before. The page's paint is held back here
// (paint/held.mjs: its frames, as a busy page's are, and the stamp's
// marker), so the key surely comes before the paint; a paint owed before
// the key and after it says so, else the test missed its moment.
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  const g0 = await gen();
  const { hold, release, owed } = paintHeld(js);
  await hold();
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await until(async () => (await gen()) !== g0, 2000);
  const approved = (await gen()) !== g0;
  const due = await owed();
  await page.key('x', { unseen: true });
  const dueAfter = await owed();
  await release();
  await sleep(300);
  const h = await held();
  const said = await note();
  const sent = await finish(n0);
  const missed = !due || !dueAfter ? 'the test missed its moment: no paint was owed when the key was sent' : '';
  check('gate, the paint: a key in slk\'s terminal moves the box (his, W3), and a key he presses before the page painted it: the keys hold, and nothing goes there', !missed && approved && h && !toOther(sent), { missed, due, dueAfter, approved, held: h, said, sent });
}

// ---------- W3: a commit of a key in slk's terminal ----------
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await caughtUp();
  // The 400 ms after its paint: a key now holds.
  await page.key('j', { inQuiet: true });
  const quiet = { held: await held(), banner: await page.banner() };
  await page.endHold();
  await sleep(450);
  const g = await gen();
  const sent = await finish(n0, 'on it');
  check('W3: a key in slk\'s terminal 1.3 s after his last act here moves the box: his; a key within 400 ms of its paint holds, saying what moved, then that he moved it in the terminal; after that his reply goes to the thread it shows', quiet.held && quiet.banner?.cause === 'terminal' && quiet.banner.part === 'thread' && quiet.banner.head === 'different' && sent.some((x) => x.startsWith('reply') && x.includes(OTHER)), { quiet, g, sent });
}
for (const [name, ms, away] of [['200 ms before his last key here', 600, 400], ['600 ms after his last key here (within the second slk may take to read it)', 0, 600]]) {
  await reset();
  await inBox('Than', away);
  const n0 = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() - ms });
  await settled();
  const h = await held();
  const sent = await finish(n0);
  check(`W3, the key's time: a key in slk's terminal ${name} moves the box: not proven later than his act, the keys hold, and nothing goes there`, h && !toOther(sent), { held: h, sent });
}
{
  // t0 is taken before the fetch: a slow answer counts against the key.
  await reset();
  await inBox('Than', 1150);
  const n0 = s.posts.length;
  s.slowCommits = 600;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await caughtUp(4000);
  s.slowCommits = 0;
  await sleep(250);
  const h = await held();
  const sent = await finish(n0);
  check('W3, the fetch\'s time: a key in slk\'s terminal 1.15 s after his last act here, its commit answered 600 ms late: not proven, the keys hold, and nothing goes there', h && !toOther(sent), { held: h, sent });
}
// The probes' termstranger: a move by no one and a terminal key, in one
// fetch or two.
for (const [name, change] of Object.entries({
  'slk shows another thread by no one, then a key in its terminal, in one fetch': () => { stranger(); terminal(); },
  'a key in its terminal, then slk shows another thread by no one, in one fetch': () => { terminal(); stranger(); },
  'slk shows another thread by no one, then a key in its terminal in the next fetch': async () => { stranger(); await sleep(60); terminal(); },
})) {
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  await change();
  await settled();
  const h = await held();
  const sent = await finish(n0);
  check(`W3: ${name}: the keys hold, and nothing goes to the other thread`, h && !toOther(sent), { held: h, sent });
}
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  s.jump();
  terminal();
  await settled();
  const h = await held();
  const sent = await finish(n0);
  check('W3, the counter before: slk moved without a commit, then a key in its terminal: its counter before is not his choice\'s, so the keys hold', h && !sent.length, { held: h, sent });
}
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  stranger({ pinned: true });
  terminal();
  await settled();
  const h = await held();
  const sent = await finish(n0);
  check('W3, the gate just before: slk moves the box with its counter where it was, then a key in its terminal, in one fetch: the keys hold, and nothing goes to the other thread', h && !toOther(sent), { held: h, sent });
}
{
  // The page narrows (a split beside it): the thread covers the channel
  // box he typed in, with no commit; then a key in slk's terminal. In the
  // slk look (holdwalk/table.mjs, slkLook).
  await slkLook(true);
  await reload();
  await reset();
  await page.click('#col-chan .dock textarea');
  await page.type('Than');
  await sleep(1300);
  await page.size(760, 900);
  await sleep(300);
  const n0 = s.posts.length;
  terminal();
  await settled();
  const h = await held();
  await page.key('i');
  const sent = await finish(n0);
  check('W3, the gate just before: the page narrows so the thread covers the channel box he typed in, then a key in slk\'s terminal: the keys hold, and nothing is sent', h && !sent.length, { held: h, sent });
  await page.endHold();
  await page.size(1440, 900);
  await slkLook(false);
  await reload();
}
{
  // The More menu's letters come after his next act (Alt+W), then a key
  // in slk's terminal: its letters are not what he chose.
  await reset();
  await sel(`m-${P}`);
  let more = null;
  state.answer = (b) => b.type === 'message-more' && ((more = b), true);
  await page.key('M');
  await until(() => more !== null, 2000);
  state.answer = null;
  await page.key('w', { alt: true });
  await sleep(1300);
  const n0 = s.posts.length;
  state.more = { id: more.id, ts: more.message };
  state.outcomes.push([more.id, 'done']);
  s.push('more', 'outcomes', { by: more.id });
  terminal();
  await settled();
  const h = await held();
  await page.key('x');
  await sleep(300);
  const sent = sentSince(n0);
  check('W3: the More menu\'s letters come after his Alt+W, then a key in slk\'s terminal, in one fetch: the keys hold, and a letter does nothing', h && !sent.length, { held: h, sent });
  state.more = null;
  s.push('more');
}

// ---------- W2: a commit by a moving request of his last act ----------
const switching = async () => {
  let id = '';
  state.answer = (b) => b.type === 'open-conversation' && ((id = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes', { by: b.id }), true);
  await page.click('#list .lrow[data-id="C2"]');
  await until(() => js('!!slk.chosen()?.waiting'), 2000);
  await caughtUp();
  state.answer = null;
  return id;
};
const lands = (id) => {
  state.conv = 'C2';
  state.outcomes = state.outcomes.map(([x, st, ...r]) => (x === id ? [x, 'done'] : [x, st, ...r]));
  s.push('channel-head', 'channel', 'channel-box', 'outcomes', { by: id });
};
{
  // slk counts a pending switch as part of its place (pagePlace's later, internal/ui): the
  // request's own pending commit moves the counter, and its landing
  // moves it again. Both commits are his.
  await reset();
  let id = '';
  state.answer = (b) => b.type === 'open-conversation' && ((id = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes', { by: b.id, place: s.place + 1 }), true);
  await page.click('#list .lrow[data-id="C2"]');
  await until(() => js('!!slk.chosen()?.waiting'), 2000);
  await caughtUp();
  state.answer = null;
  const mid = { waiting: !!(await js('slk.chosen()?.waiting')), held: await held() };
  lands(id);
  await settled();
  const h = await held();
  const now = { chose: await js('slk.chosen()?.key'), at: await js('slk.keyboardAt()'), waiting: await js('slk.chosen()?.waiting') };
  check('W2: his switch\'s pending commit moves slk\'s counter, and its landing moves it again: both his, nothing held, and the keys act in C2', mid.waiting && !mid.held && !h && !now.waiting && now.chose === now.at, { mid, held: h, now });
}
{
  await reset();
  const id = await switching();
  s.jump();
  lands(id);
  await settled();
  check('W2, the counter before: slk moved without a commit while his switch was on its way, then the switch lands: its counter before is not his choice\'s, so the keys hold', await held(), { held: await held(), waiting: await js('slk.chosen()?.waiting') });
}
{
  await reset();
  const id = await switching();
  stranger({ pinned: true });
  await caughtUp();
  await sleep(100);
  lands(id);
  await settled();
  check('W2, the gate just before: slk shows another thread with its counter where it was while his switch is on its way, then the switch lands: the keys hold', await held(), { held: await held() });
  await page.endHold();
}
{
  // The probes' waitesc: he stops waiting (Esc) after slk moved on its
  // own; giving up is an act, and W5 keeps his choice's counter.
  for (const how of ['Esc stops the wait', 'slk refuses it']) {
    await reset();
    await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('thread')), 0)");
    await page.key('j');
    await sleep(150);
    let id = '';
    state.answer = (b) => b.type === 'walk-unread' && ((id = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes', { by: b.id }), true);
    await page.key('a');
    await until(() => js('!!slk.chosen()?.waiting'), 2000);
    state.answer = null;
    await caughtUp();
    const n0 = s.posts.length;
    stranger();
    await settled();
    if (how.startsWith('Esc')) await page.key('Escape');
    else {
      state.outcomes = state.outcomes.map(([x, st, ...r]) => (x === id ? [x, 'refused', 'No unread conversations.'] : [x, st, ...r]));
      s.push('outcomes', { by: id });
      await settled();
    }
    await sleep(200);
    await page.key('i');
    const h = await held();
    const sent = await finish(n0, 'on it');
    check(`W5, ${how} after slk showed another thread on its own: the keys hold, and nothing goes there`, h && !toOther(sent), { held: h, sent });
  }
}

// ---------- W6: a commit by a request of his that is no mover ----------
{
  await reset();
  state.eyes = false;
  s.push('channel');
  await caughtUp();
  let id = '';
  state.answer = (b) => b.type === 'react' && ((id = b.id), true);
  await page.click('#c-5\\.0 button.react', { scroll: true });
  await until(() => id !== '', 2000);
  state.answer = null;
  const before = await js('slk.keyboardAt()');
  state.eyes = true;
  state.outcomes.push([id, 'done']);
  s.push('channel', 'outcomes', { by: id });
  await settled();
  const after = await js('slk.keyboardAt()');
  const h = await held();
  check('W6: his reaction\'s own commit turns the button he pressed (slk\'s counter where it was): his, nothing held', before !== after && !h, { held: h, moved: before !== after });
  state.eyes = false;
  s.push('channel');
}
{
  await reset();
  let id = '';
  state.answer = (b) => b.type === 'react' && ((id = b.id), true);
  await page.click('#c-5\\.0 button.react', { scroll: true });
  await until(() => id !== '', 2000);
  state.answer = null;
  const n0 = s.posts.length;
  stranger({ pinned: true });
  state.eyes = true;
  state.outcomes.push([id, 'done']);
  s.push('channel', 'outcomes', { by: id });
  await settled();
  const h = await held();
  check('W6, the gate just before: slk moves the box with its counter where it was, then his reaction\'s commit, in one fetch: the keys hold', h, { held: h, sent: sentSince(n0) });
  state.eyes = false;
  s.push('channel');
}

// The probes' slkside: his reply's own commit (no mover) moves the box.
{
  await reset();
  let id = '';
  state.answer = (b) => b.type === 'reply' && ((id = b.id), state.outcomes.push([b.id, 'done']), s.push('outcomes', { by: b.id }), true);
  await inBox('Thanks, merging');
  await page.key('Enter');
  await until(() => id !== '', 2000);
  await caughtUp();
  state.answer = null;
  await sleep(200);
  const n0 = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: id });
  await settled();
  const h = await held();
  const sent = await finish(n0, 'one more thing');
  check('W6: a commit by his reply (no mover) moves the box to another thread: the keys hold, and nothing goes there', h && !toOther(sent), { held: h, sent });
}

// ---------- W1: his act ends ----------
{
  // The page narrows (no commit), so the thread covers the channel box he
  // typed in: his next key holds, and the hold moves the cursor to its
  // note inside that key's act, which the gate stopped. In the slk look,
  // as the narrowing while held below.
  await slkLook(true);
  await reload();
  await reset();
  await page.click('#col-chan .dock textarea');
  await page.type('Than');
  const chose = await js('slk.chosen()?.key');
  await page.size(760, 900);
  await sleep(300);
  await page.key('x');
  const during = await js('slk.chosen()?.key');
  const h = await held();
  check('W1: a key the gate stops writes nothing, though its hold moves the cursor: where he chose stays where he chose', h && during === chose, { held: h, same: during === chose });
  await page.endHold();
  await page.size(1440, 900);
}

// ---------- markActed: every act's first event ----------
{
  await reset();
  await inBox('Than', 1300);
  const a0 = await js('slk.actedAt()');
  const keyAt = performance.now();
  await sleep(200);
  await page.cdp('Input.insertText', { text: 'k' });
  await sleep(50);
  const a1 = await js('slk.actedAt()');
  const n0 = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt });
  await settled();
  const h = await held();
  const sent = await finish(n0, 's, merging now');
  check('markActed: text put in the box with no key (an input method\'s or a paste\'s beforeinput) is an act; a key in slk\'s terminal 200 ms before it moves the box: the keys hold, and nothing goes there', a1 > a0 && h && !toOther(sent), { moved: a1 > a0, held: h, sent });
}
{
  await reset();
  await page.click('#box');
  await sleep(300);
  const a0 = await js('slk.actedAt()');
  const at = await js("(() => { const r = document.getElementById('box').getBoundingClientRect(); return [r.left + 20, r.top + 10]; })()");
  const data = { items: [{ mimeType: 'text/plain', data: 'dropped' }], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await page.cdp('Input.dispatchDragEvent', { type, x: at[0], y: at[1], data });
  await sleep(100);
  const a1 = await js('slk.actedAt()');
  check('markActed: a drop on the box is an act', a1 > a0, { a0, a1 });
}
{
  await reset();
  await page.click('#box');
  await sleep(300);
  const k = { key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 };
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...k, text: 'k' });
  const a1 = await js('slk.actedAt()');
  await sleep(60);
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...k, text: 'k', autoRepeat: true });
  const a2 = await js('slk.actedAt()');
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  check('markActed: a held key\'s repeat is an act', a2 > a1, { a1, a2 });
}

// ---------- W4: the hold, its note and its pair ----------
{
  // The probes' stalenote: while held, slk moves again; the note is
  // recorded again, and an Esc aimed at the old one does nothing.
  await reset();
  await inBox();
  state.thread = false;
  s.push('head', 'thread', 'box', { by: '' });
  await settled();
  await until(() => js('slk.heldPainted() > 0'), 2000);
  const p1 = await js('slk.heldPainted()');
  await sleep(450);
  state.thread = true;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: '' });
  await caughtUp();
  const again = await until(async () => { const p = await js('slk.heldPainted()'); return p > 0 && p !== p1; }, 2000);
  const early = await escSoon();
  const stillHeld = (await held()) || early >= 400;
  const said = await note();
  const n0 = s.posts.length;
  await page.endHold();
  const sent = await finish(n0);
  // Where the note said his keys are now, and only there, his reply may go.
  const named = said.includes('Your keys are now in a different thread:') && said.includes('in the reply box');
  check('W4: while held, slk moves again: the note is recorded and painted again, an Esc within 400 ms of it does nothing, and after the Esc that ends it his reply goes only where the note said', again && stillHeld && (named || !toOther(sent)), { again, early, stillHeld, said, sent });
}
{
  // A narrowing while held (no commit): recorded again.
  await reset();
  await page.click('#col-chan .dock textarea');
  await page.type('Than');
  stranger();
  await settled();
  await until(() => js('slk.heldPainted() > 0'), 2000);
  await sleep(450);
  const p1 = await js('slk.heldPainted()');
  await page.size(760, 900);
  // With no input of his: the resize alone records it again.
  const again = await until(async () => { const p = await js('slk.heldPainted()'); return p > 0 && p !== p1; }, 2000);
  const early = await escSoon();
  const stillHeld = (await held()) || early >= 400;
  check('W4: the page narrows while held: the note is recorded and painted again with no input of his, and an Esc within 400 ms of it does nothing', again && stillHeld, { again, early, stillHeld, said: await note() });
  await page.endHold();
  await page.size(1440, 900);
  await slkLook(false);
  await reload();
}
// W4: an Esc while the banner has not shown ends nothing. slk shows
// another thread while the page is behind another tab (lib's
// windowAway), so no frame paints the banner and its stamp
// (slk.heldPainted) stays 0. escSoon's Esc is a raw key over the
// protocol, which lib sends as it is, with no b.seen to bring the page
// to the front first. Back in front, an Esc 450 ms after the stamp ends
// the hold. A try where the page was not hidden at the Esc, or the stamp
// was not 0 there, missed its moment.
{
  await reset();
  await inBox();
  const { seen: r } = await windowAway(page, js, async () => {
    stranger();
    const began = await until(held, 2000);
    const hidden = (await js('document.visibilityState')) === 'hidden';
    const stamp = await js('slk.heldPainted()');
    await escSoon();
    await sleep(100);
    return { began, hidden, stamp, hiddenAfter: (await js('document.visibilityState')) === 'hidden', heldAfter: await held() };
  });
  const shown = await until(() => js('slk.heldPainted() > 0'), 3000);
  await sleep(450);
  await escSoon();
  await sleep(100);
  const ended = !(await held());
  const moment = r.began && r.hidden && r.hiddenAfter && r.stamp === 0;
  check('W4: an Esc while the banner has not shown (the page behind another tab) ends nothing; back in front, an Esc 450 ms after it showed ends the hold', moment && r.heldAfter && shown && ended, moment ? { ...r, shown, ended } : `the test missed its moment: ${JSON.stringify(r)}`);
  if (!ended) await page.endHold();
}

// ---------- The click: identity at the click ----------
{
  const btn = '#compose .dp-tool';
  const pressed = () => js(`document.querySelector('${btn}').getAttribute('aria-pressed')`);
  for (const [name, between] of Object.entries({
    'released at once': async () => {},
    'slk applies a commit while the button is down': async () => { state.live = `live ${Date.now()}`; s.push('live', { by: '' }); await caughtUp(); },
    'the press lasts 600 ms': async () => { await sleep(600); },
    // However long the press: the aim has no time window.
    'the press lasts 2100 ms': async () => { await sleep(2100); },
  })) {
    await reset();
    await page.click('#box');
    await sleep(600);
    const r = await js(`(() => { const b = document.querySelector('${btn}').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
    await sleep(50);
    const before = await pressed();
    await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
    await js(`(() => { const b = document.querySelector('${btn}'); b.setAttribute('aria-label', 'Something else'); b.dataset.action = 'other'; })()`);
    await between();
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[0], y: r[1], button: 'left', clickCount: 1 });
    await sleep(200);
    const after = await pressed();
    check(`aimed: ${name}: a click on a control whose identity changed after its press does nothing`, before === after, { before, after });
    await js(`(() => { const b = document.querySelector('${btn}'); b.setAttribute('aria-label', 'Preview the draft'); delete b.dataset.action; if (b.getAttribute('aria-pressed') === 'true') b.click(); })()`);
    await js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
  }
}

// ---------- Every request names the counter; slk refuses an old one ----------
{
  const posts = s.posts.filter((p) => !['look'].includes(p.type));
  const bad = posts.filter((p) => !p.place || typeof p.place.process !== 'string' || !/^[0-9a-f]{16}$/.test(p.place.process) || !Number.isInteger(p.place.n));
  const ids = posts.map((p) => p.id).filter(Boolean);
  check('every request names slk\'s place counter as { process, n }', posts.length > 10 && !bad.length, bad.slice(0, 3).map((p) => p.type));
  check('every request id is new', new Set(ids).size === ids.length, ids.length);
}
{
  await reset();
  // His draft is saved first: a commit after slk moved would tell the
  // page so, and the keys would hold before his Enter.
  await inBox('Thanks', 800);
  s.jump(); // slk moved, and the page has not heard
  const n0 = s.refusedStale.length;
  await page.key('Enter');
  await until(() => held(), 2000);
  await sleep(200);
  const h = await held();
  const said = await note();
  const refused = s.refusedStale.slice(n0).map((p) => p.type);
  const text = await js("document.getElementById('box').value");
  check(`a reply naming an old counter: slk refuses it ("${movedReason}"), nothing is sent, and the keys hold saying so`, h && said.split('\n')[0].endsWith(movedReason) && refused.includes('reply'), { held: h, said, refused, text });
  await page.endHold();
}

// ---------- A new page: first paint, reload, a restart of slk ----------
{
  // The probes' firstact: slk moves 150 ms before his first key on a
  // fresh page: a new tab, which keeps nothing of the last (a reload in
  // the same tab puts his keys back where he had them).
  await reset();
  await js('sessionStorage.clear()');
  await page.open(s.url);
  await caughtUp();
  await sleep(800);
  const n0 = s.posts.length;
  stranger();
  await caughtUp();
  await sleep(150);
  await page.key('i');
  const h = await held();
  const said = await note();
  const sent = await finish(n0, 'on it');
  check('a new page: slk moves 800 ms after it opened, before his first key: the keys hold, the banner says slk moved on its own (not the page opening (that was past its first 400 ms)), and nothing goes there', h && said.startsWith('Keys held · slk moved on its own.\nYour keys are now in a different thread:') && !toOther(sent), { held: h, said, sent });
  await page.endHold();
}
{
  await reset();
  await js('(setTimeout(() => location.reload(), 0), 0)');
  await sleep(30);
  await until(() => js('typeof slk !== "undefined" && !!slk.chosen()'), 4000);
  await page.key('j', { inQuiet: true });
  const h = await held();
  const said = await note();
  check('a new page: a key within 400 ms of its first paint holds, saying the page has just opened', h && said.startsWith('Keys held · The page has just opened.'), { held: h, said });
  await page.endHold();
}
{
  // A key in slk's terminal moves the thread while the page reloads.
  await reset();
  await inBox('Than', 1300);
  await js("window.fetchesWait = new Promise(() => {}); const f = window.fetch; window.fetch = async (u, o) => { if (String(u).startsWith('commits')) await window.fetchesWait; return f(u, o); }");
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await sleep(100);
  await page.open(s.url);
  await caughtUp();
  await sleep(800);
  const n0 = s.posts.length;
  await page.key('i');
  const h = await held();
  const said = await note();
  const sent = await finish(n0, 'on it');
  check('a reload: a key in slk\'s terminal moved the thread before it, unseen by the page: the reloaded page keeps his choice\'s counter, the keys hold, and nothing goes there', h && !toOther(sent), { held: h, said, sent });
  await page.endHold();
}
{
  // slk restarted: its counter's number is the page's, its process new.
  await reset();
  await inBox();
  const n0 = s.posts.length;
  const n = (await js('slk.chosen()?.gen?.n')) ?? s.place;
  state.live = 'restart';
  s.push('live', { by: '', process: 'f00dfacef00dface', place: n, before: { process: 'f00dfacef00dface', n } });
  await settled();
  const h = await held();
  const said = await note();
  const sent = await finish(n0);
  check('slk restarted (a new process, the same number): the keys hold, saying slk restarted, and nothing is sent', h && said.startsWith('Keys held · slk restarted.') && !sent.length, { held: h, said, sent });
  await page.endHold();
}
// W2 takes a commit of his mover only while no act of his came since
// (ofLastAct): a click the click guard refuses is an act too. open-link
// from the channel: slk's first commit (by the link) switches the
// conversation and settles it; he clicks a control drawn under the
// pointer just before, whose label changes while his button is down, so
// the guard refuses the press or the click however slow the run ("The
// page moved. Click again."); slk's
// second commit (by the link) opens another thread. That one is no
// longer his: the keys hold, and i, "hello", Enter sends nothing. At the
// wide and the narrow width.
for (const w of [1440, 760]) {
  await reset({ thread: false, w });
  await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");
  await page.key('j');
  await sleep(150);
  const id = `L${Date.now()}`;
  const settleAs = (st) => { state.outcomes = state.outcomes.filter(([x]) => x !== id); state.outcomes.push([id, st]); };
  state.answer = (b) => b.type === 'open-link' && (settleAs('pending'), s.push('outcomes', { by: b.id }), true);
  await page.asReader(`(slk.post({ type: 'open-link', id: '${id}', team: 'T1', channel: 'C1', thread: '', message: '', url: 'https://acme.slack.com/archives/C2/p1796299000000100' }), 0)`);
  await caughtUp();
  state.answer = null;
  await sleep(100);
  state.conv = 'C2';
  settleAs('done');
  s.push('channel-head', 'channel', 'channel-box', 'outcomes', { by: id });
  await caughtUp();
  await sleep(150);
  const first = await held();
  await page.mouse(700, 300, false);
  await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  // A toast from before (the last width's refusal) is no word on this one.
  await js("(document.querySelectorAll('#keyline .toast').forEach((t) => { t.hidden = true; }), 0)");
  await js(`(() => { const b = document.createElement('button'); b.id = 'zzprobe'; b.type = 'button'; b.textContent = 'Probe'; b.style.cssText = 'position: fixed; left: 680px; top: 285px; width: 60px; height: 30px; z-index: 99'; document.body.append(b); })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 300, button: 'left', clickCount: 1 });
  await js("(document.getElementById('zzprobe').textContent = 'Probe again', 0)");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 300, button: 'left', clickCount: 1 });
  await sleep(100);
  const refused = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
  await js("document.getElementById('zzprobe')?.remove()");
  state.thread = true;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: id });
  await caughtUp();
  await sleep(250);
  const h = await held();
  const n0 = s.posts.length;
  await page.key('i');
  await page.type('hello');
  await page.key('Enter');
  await sleep(500);
  const sent = sentSince(n0);
  check(`W2, at ${w} px: a click the guard refuses between the link's two commits ("${refused}") is an act of his: the second commit holds, and nothing is sent`, !first && /moved/.test(refused) && h && !sent.length, { first, refused, held: h, sent });
  await page.endHold();
  await page.mouse(5, 890, false);
}
await reset();

// The counter is taken at his act and carried with the action: a reply
// waits for the box's draft write (slk sends what its box holds), and
// meanwhile his key in slk's terminal moves slk (W3, his choice moves
// on). The reply still names the counter of his Enter, slk refuses it
// ("slk moved; nothing was sent."), and the page says so.
{
  await reset();
  await page.click('#box');
  await page.type('Than');
  await sleep(1300);
  let draft = null;
  state.respond = (b, r) => b.type === 'draft' && !draft && ((draft = r), true);
  const g0 = await js('slk.placeChosen()');
  const n0 = s.posts.length;
  await page.type('ks');
  await page.key('Enter');
  await sleep(1200);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await caughtUp();
  await sleep(100);
  const g1 = await js('slk.placeChosen()');
  state.respond = null;
  if (draft) {
    draft.statusCode = 202;
    draft.end();
  }
  await sleep(600);
  const reply = s.posts.slice(n0).find((p) => p.type === 'reply');
  const said = await note();
  check('the counter is taken at his act: a reply that waits for its draft write while his terminal key moves slk names the counter of his Enter, slk refuses it, and the page says slk moved', !!draft && g1?.n !== g0?.n && reply?.place?.n === g0?.n && s.refusedStale.includes(reply) && said.includes(movedReason), { g0, g1, place: reply?.place, refused: s.refusedStale.includes(reply), said });
  await page.endHold();
}
await reset();

{
  // The first paint is of an empty store: slk fills it after the page
  // joins. His choice is set once it shows something.
  await reset();
  s.blank = true;
  await page.open(s.url);
  await sleep(600);
  const early = await js('!!slk.chosen()');
  s.blank = false;
  // Filling the store moves nothing of slk's: its counter stays.
  s.push(...Object.keys(s.versions).filter((n) => n !== 'outcomes'), { by: '', place: s.place });
  await caughtUp();
  await sleep(800);
  const n0 = s.posts.length;
  await page.click('#box');
  const h = await held();
  const sent = await finish(n0, 'on it');
  check('a new page on an empty store: his choice waits for the first paint of what slk fills in, and his reply then goes to the thread', !early && !h && sent.some((x) => x.startsWith('reply')), { early, held: h, sent });
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
