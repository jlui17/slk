// Where what he types next goes after slk moved (page.js, "Keys go where
// the reader chose, and follow slk without a word"): each kind of commit
// (by no one, by a key in slk's terminal, by a request of his), the
// counter alone or the place, and the sequences that broke earlier
// versions, driven as he drives the page (real keys and presses over the
// DevTools protocol) against the stub, whose counter moves by itself when
// its place does. The page says nothing of slk's move and holds no key.
// A reply typed on in a box slk pointed at another thread is not sent the
// first time (the one send guard: the box says so); one in a box that
// writes where it did, or that his own key in slk's terminal or his own
// request moved, or that he opened himself after the change, is sent
// where the box says. Invented content.
import { check, page, reset, caughtUp, line, reload, slkLook, said, nextKey } from './holdwalk/table.mjs';
import { state, s, js, until, sel, P } from './layers/setup.mjs';
import { done, sleep, movedReason } from './lib.mjs';

// Every action is taken, not refused at once (the hold walk's default).
state.refuse = () => false;
const OTHER = '1796299000.000100';
const housekeeping = new Set(['look', 'draft', 'draft-preview']);
const held = () => js('slk.holding()');
// boxNote is what the reply box says under it (box.js: a send that was
// not sent, and why).
const boxNote = () => js("(() => { const n = slk.boxes.find((x) => x.area.id === 'box')?.note; return n && n.getClientRects().length ? n.textContent : ''; })()");
// refusedWords is what the page shows of a reply slk did not take: the
// line over the reply box (box.js, said) and the cause on the message of
// his that was not sent (unsentEl).
const refusedWords = () => js("(() => { const shown = (n) => !!n && n.getClientRects().length > 0; const over = slk.boxes.find((x) => x.area.id === 'box')?.dock.querySelector('.box-said'); return { overBox: shown(over) ? over.firstChild.textContent : '', onMessage: [...document.querySelectorAll('.unsent-msgs .msg.failed')].filter(shown).map((m) => m.innerText.replace(/\\s+/g, ' ')) }; })()");
const sentSince = (n) => s.posts.slice(n).filter((p) => !housekeeping.has(p.type)).map((p) => `${p.type} ${p.channel}/${p.thread || ''} ${JSON.stringify(p.text ?? '')}`);
const toOther = (sent) => sent.some((x) => x.includes(OTHER));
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
// outcome: what the page says of slk's move before he goes on, what his
// finished reply sent, and what the box says after; where the box kept
// the reply back, what his second Enter then sent.
const outcome = async (n0, text) => {
  const before = await said();
  const sent = await finish(n0, text);
  const note = await boxNote();
  let second = null;
  if (/^Not sent/.test(note)) {
    const n1 = s.posts.length;
    await page.key('Enter');
    await sleep(500);
    second = sentSince(n1);
  }
  return { before, sent, note, second };
};
// keptBack: nothing was said before he sent, nothing was sent, the box
// says where the reply would go (the one send guard), and his second
// Enter sends it there, once.
const keptBack = (o) => !o.before.length && !o.sent.length && /^Not sent: this box now replies to .+\. Press Enter again to send\.$/.test(o.note) && o.second?.length === 1 && o.second[0].startsWith(`reply C1/${OTHER} `);
// wentTo: nothing was said, and the reply went once, to thread ts, as text.
const wentTo = (o, ts, text) => !o.before.length && !o.note && o.sent.length === 1 && o.sent[0] === `reply C1/${ts} ${JSON.stringify(text)}`;
// settled waits for the page to apply what slk sent and show it.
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
  const o = await outcome(n0);
  check('the counter: a commit by no one that moves slk\'s place counter and nothing the page shows: the page says nothing, and his reply goes to the thread he typed it in', wentTo(o, P, 'Thanks, merging now'), o);
}
{
  await reset();
  await inBox();
  const n0 = s.posts.length;
  stranger({ pinned: true });
  await settled();
  const o = await outcome(n0);
  check('the place: a commit by no one that moves the box to another thread with slk\'s counter where it was: the page says nothing, and his reply is not sent the first time: the box says where it would go', keptBack(o), o);
}
// slk's place moves where the page's parts do not show it (s.moved): the
// app slk is in, the message an edit of slk's is of, a move slk set up
// to land later. Each moves slk's counter and leaves the box writing
// where it did: the page says nothing, and his reply goes to its thread.
for (const [what, parts] of [['the app slk is in changes', ['view-apphome']], ['slk starts an edit of another message', ['edit']], ['slk sets up a move to land later', []]]) {
  await reset();
  await inBox();
  const n0 = s.posts.length;
  if (parts[0] === 'edit') state.edit = ['', '1796290860.000100', ''];
  s.moved(...parts, { by: '' });
  await settled();
  await sleep(300);
  const o = await outcome(n0);
  state.edit = ['', '', ''];
  check(`slk's place moved unseen: ${what}: the page says nothing, and his reply goes to the thread he typed it in`, wentTo(o, P, 'Thanks, merging now'), o);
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
  const before = await said();
  const box = await js("document.querySelector('#col-chan .dock textarea').value");
  await page.key('Enter');
  await sleep(400);
  const sent = sentSince(n0);
  check('one conversation id under two workspaces: the channel box he types in turns to C1 of another workspace, slk\'s counter where it was: the page says nothing, what he typed stays with the conversation he typed it for (the box shows the other\'s own text, none), and his Enter sends nothing', !before.length && box === '' && !sent.length, { before, box, sent });
}
{
  await reset();
  await page.asReader("(slk.focusColumn(document.getElementById('channel')), 0)");
  state.conv = 'C2';
  s.push('channel-head', 'channel', 'channel-box', { by: '' });
  await settled();
  await sel('c-1.0');
  const n0 = s.posts.length;
  state.team = 'T2';
  s.push('channel', 'channel-box', { by: '', place: s.place });
  await settled();
  const before = await said();
  await page.key('U');
  await sleep(300);
  const marks = s.posts.slice(n0).filter((q) => !housekeeping.has(q.type)).map((q) => `${q.type} ${q.team} ${q.channel}/${q.thread || ''}`);
  console.log(`INFO the channel he reads turns to C2 of another workspace, then U: ${JSON.stringify(marks)}`);
  check('one conversation id under two workspaces: the channel he reads turns to C2 of another workspace, slk\'s counter where it was: the page says nothing, and U names the workspace the page shows, never the one it showed before', !before.length && !(await said()).length && marks.every((m) => m.startsWith('mark-unread T2 C2/')), { before, marks });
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
  const at0 = await js('slk.keyboardAt()');
  const n0 = s.posts.length;
  state.team = 'T2';
  s.push('channel', 'channel-box', { by: '', ...(pinned ? { place: s.place } : {}) });
  await settled();
  const before = await said();
  await page.key('i');
  await page.type('hi');
  await page.key('Enter');
  await sleep(400);
  const sent = s.posts.slice(n0).filter((q) => !housekeeping.has(q.type)).map((q) => `${q.type} ${q.team} ${q.channel}/${q.thread || ''} ${JSON.stringify(q.text ?? '')}`);
  check(`one conversation id under two workspaces, nothing selected: C2 turns to C2 of another workspace${pinned ? ', slk\'s counter where it was' : ''}: the page says nothing, his i opens the box of the conversation shown, and his message goes to it, in the workspace shown`, !JSON.parse(at0)[1].at && !before.length && !(await said()).length && JSON.stringify(sent) === JSON.stringify(['send T2 C2/ "hi"']), { at0, before, sent });
}

// ---------- W3: a commit of a key in slk's terminal ----------
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await caughtUp();
  const o = await outcome(n0, 'on it');
  check('a key in slk\'s terminal 1.3 s after his last act here moves the box: his; the page says nothing, and his reply goes at once to the thread it shows', wentTo(o, OTHER, 'on it'), o);
}
for (const [name, ms, away] of [['200 ms before his last key here', 600, 400], ['600 ms after his last key here (within the second slk may take to read it)', 0, 600]]) {
  await reset();
  await inBox('Than', away);
  const n0 = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() - ms });
  await settled();
  const o = await outcome(n0);
  check(`the key's time: a key in slk's terminal ${name} moves the box: not proven later than his act, so his reply is not sent the first time: the box says where it would go`, keptBack(o), o);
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
  const o = await outcome(n0);
  check('the fetch\'s time: a key in slk\'s terminal 1.15 s after his last act here, its commit answered 600 ms late: not proven, so his reply is not sent the first time: the box says where it would go', keptBack(o), o);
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
  const o = await outcome(n0);
  check(`${name}: his reply is not sent the first time: the box says where it would go`, keptBack(o), o);
}
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  s.jump();
  terminal();
  await settled();
  const o = await outcome(n0);
  check('the counter before: slk moved without a commit, then a key in its terminal, the box writing where it did: the page says nothing, and his reply goes to the thread he typed it in', wentTo(o, P, 'Thanks, merging now'), o);
}
{
  await reset();
  await inBox('Than', 1300);
  const n0 = s.posts.length;
  stranger({ pinned: true });
  terminal();
  await settled();
  const o = await outcome(n0);
  check('slk moves the box with its counter where it was, then a key in its terminal, in one fetch: his reply is not sent the first time: the box says where it would go', keptBack(o), o);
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
  const before = await said();
  await page.key('i');
  const at = await js("document.activeElement?.id || document.activeElement?.className || ''");
  const sent = await finish(n0);
  check('the page narrows so the thread covers the channel box he typed in, then a key in slk\'s terminal: the page says nothing, his i opens the reply box, the box of the column that shows, and what he types there goes to its thread', !before.length && at === 'box' && JSON.stringify(sent) === JSON.stringify([`reply C1/${P} "ks, merging now"`]), { before, at, sent });
  await page.size(1440, 900);
  await slkLook(false);
  await reload();
}
{
  // The More menu's letters come after his next act (Alt+W), then a key
  // in slk's terminal: the page says nothing, the menu he asked for with
  // M opens, and his next letter is the menu's (x is no row of this
  // message's menu, so it sends nothing; a letter that is a row acts).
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
  const words = await said();
  const open = await js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
  await page.key('x');
  await sleep(300);
  const sent = sentSince(n0);
  check('W3: the More menu\'s letters come after his Alt+W, then a key in slk\'s terminal, in one fetch: the page says nothing, the menu he asked for opens, and x, no row of it, sends nothing', !words.length && open.includes('more') && !sent.length && !(await said()).length, { words, open, sent });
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
  {
    const got = { said: await said(), waiting: await js('slk.chosen()?.waiting || ""'), key: await nextKey() };
    check('his switch, the counter before: slk moved without a commit while his switch was on its way, then the switch lands: the page says nothing, the wait is over, and his next key acts', !got.said.length && !got.waiting && got.key.acted, got);
  }
}
{
  await reset();
  const id = await switching();
  stranger({ pinned: true });
  await caughtUp();
  await sleep(100);
  lands(id);
  await settled();
  {
    const got = { said: await said(), waiting: await js('slk.chosen()?.waiting || ""'), key: await nextKey() };
    check('his switch: slk shows another thread with its counter where it was while his switch is on its way, then the switch lands: the page says nothing, the wait is over, and his next key acts', !got.said.length && !got.waiting && got.key.acted, got);
  }
}
{
  // The probes' waitesc: he stops waiting (Esc) after slk moved on its
  // own; giving up is an act. His i then opens the reply box of the
  // thread slk shows, and what he types there goes to it.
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
    const before = await said();
    await page.key('i');
    const sent = await finish(n0, 'on it');
    check(`${how} after slk showed another thread on its own: the page says nothing of slk moving, his i opens the reply box of the thread slk shows, and his reply goes there`, !before.length && JSON.stringify(sent.filter((x) => x.startsWith('reply'))) === JSON.stringify([`reply C1/${OTHER} "on it"`]), { before, sent });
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
  {
    const got = { said: await said(), key: await nextKey(), sent: sentSince(n0) };
    check('slk moves the box with its counter where it was, then his reaction\'s commit, in one fetch: the page says nothing, and his next key acts', !got.said.length && got.key.acted, got);
  }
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
  const o = await outcome(n0, 'one more thing');
  check('a commit by his reply (no request that moves his keys) moves the box to another thread: not his move, so his next reply is not sent the first time: the box says where it would go', keptBack(o), o);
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
  const o = await outcome(n0, 's, merging now');
  check('markActed: text put in the box with no key (an input method\'s or a paste\'s beforeinput) is an act; a key in slk\'s terminal 200 ms before it moves the box: not proven later than his act, so his reply is not sent the first time: the box says where it would go', a1 > a0 && keptBack(o), { moved: a1 > a0, ...o });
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
  // page so, and his Enter would name slk's counter as it is.
  await inBox('Thanks', 800);
  s.jump(); // slk moved, and the page has not heard
  const n0 = s.refusedStale.length;
  await page.key('Enter');
  await until(async () => (await boxNote()) !== '', 2000);
  await sleep(200);
  const note = await boxNote();
  const refused = s.refusedStale.slice(n0).map((p) => p.type);
  const text = await js("document.getElementById('box').value");
  console.log('INFO a reply naming an old counter: ' + JSON.stringify({ note, refused, text, shown: await refusedWords(), said: await said() }));
  const shown = await refusedWords();
  check(`a reply naming an old counter: slk refuses it, nothing is sent, the line over the box says slk's words ("Not sent. ${movedReason}") and the box keeps his text`, shown.overBox === `Not sent. ${movedReason}` && refused.includes('reply') && text === 'Thanks', { shown, note, refused, text });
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
  const before = await said();
  await page.key('i');
  const sent = await finish(n0, 'on it');
  check('a new page: slk moves 800 ms after it opened, before his first key: the page says nothing, his i opens the reply box of the thread slk shows, and his reply goes there', !before.length && JSON.stringify(sent) === JSON.stringify([`reply C1/${OTHER} "on it"`]), { before, sent });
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
  const before = await said();
  await page.key('i');
  const sent = await finish(n0, 'on it');
  check('a reload: a key in slk\'s terminal moved the thread before it, unseen by the page: the reloaded page says nothing, his i opens the reply box of the thread it shows, and his reply goes there', !before.length && JSON.stringify(sent) === JSON.stringify([`reply C1/${OTHER} "on it"`]), { before, sent });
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
  const o = await outcome(n0);
  check('slk restarted (a new process, the same number), the box writing where it did: the page says nothing, and his reply goes to the thread he typed it in, naming the new process', wentTo(o, P, 'Thanks, merging now'), o);
}
// W2 takes a commit of his mover only while no act of his came since
// (ofLastAct): a click the click guard refuses is an act too. open-link
// from the channel: slk's first commit (by the link) switches the
// conversation and settles it; he clicks a control drawn under the
// pointer just before, whose label changes while his button is down, so
// the guard refuses the press or the click however slow the run ("The
// page moved. Click again."); slk's
// second commit (by the link) opens another thread. The page says
// nothing of it; his i opens the box of the column his keys are in, and
// "hello", Enter is sent from it once. At the wide and the narrow width.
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
  const before = (await said()).filter((x) => !x.startsWith('The page moved'));
  const n0 = s.posts.length;
  await page.key('i');
  const at = await js("document.activeElement?.id || (document.activeElement?.closest('#col-chan') ? 'the channel box' : document.activeElement?.tagName)");
  await page.type('hello');
  await page.key('Enter');
  await sleep(500);
  const sent = sentSince(n0);
  console.log(`INFO at ${w} px, after the link's second commit: i put the cursor in ${at}, sent ${JSON.stringify(sent)}`);
  check(`at ${w} px: a click the guard refuses between the link's two commits ("${refused}"), then the second commit opens another thread: the page says nothing of slk moving, his i opens a box, and his message is sent from it once, where that box writes`, !first && /moved/.test(refused) && !before.length && sent.length === 1 && sent[0] === (at === 'box' ? `reply C1/${OTHER} "hello"` : 'send C2/ "hello"'), { first, refused, before, at, sent });
  await page.mouse(5, 890, false);
}
await reset();

// The counter is taken at his act and carried with the action: a reply
// waits for the box's draft write (slk sends what its box holds), and
// meanwhile his key in slk's terminal moves slk (W3, his choice moves
// on). The reply still names the counter of his Enter, slk refuses it
// ("slk moved; nothing was sent."), and the box says so.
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
  // The box shows the thread slk went to, so the reply's own thread is
  // not on the page and nothing says the refusal now: the words are kept
  // for that thread, and when slk shows it again its box holds them under
  // slk's reason.
  const away = { words: [...(await said()), await boxNote()].join(' '), shown: await refusedWords(), box: await js("document.getElementById('box').value") };
  state.th = '';
  s.push('head', 'thread', 'box', { by: '' });
  await caughtUp();
  await sleep(300);
  const back = { shown: await refusedWords(), box: await js("document.getElementById('box').value") };
  console.log('INFO the counter is taken at his act: ' + JSON.stringify({ away, back }));
  check('the counter is taken at his act: a reply that waits for its draft write while his terminal key moves slk names the counter of his Enter, slk refuses it, nothing goes to the thread slk shows now, and his words are in the box of the thread they were for, under slk\'s reason, when slk shows it again', !!draft && g1?.n !== g0?.n && reply?.place?.n === g0?.n && s.refusedStale.includes(reply) && away.box === '' && back.box === 'Thanks' && back.shown.overBox === `Not sent. ${movedReason}`, { g0, g1, place: reply?.place, refused: s.refusedStale.includes(reply), away, back });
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
