// Where the reader chose, as slk's commits say who made them (page.js,
// slk.watchTyping; a commit's by, Commit in internal/gui). A commit made by a request
// of his last act is his: the keys act where it leaves them. Anyone
// else's commit that moves his place holds the keys, also when a commit
// of his request comes after it in the same fetch, and a commit of his
// request that moves slk's place counter is his only when the request was
// sent as one that may move it. A snapshot is no one's.
// A commit of a key in slk's terminal is his only when that key came
// after his last act in the page. Commits pushed together are fetched
// together. Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, until } from './layers/setup.mjs';
import fs from 'node:fs';
import { done, sleep, fixture, nonMovers } from './lib.mjs';

const held = () => js('slk.holding()');
const waiting = () => js('slk.chosen()?.waiting || ""');
const chosenKey = () => js('slk.chosen()?.key || ""');
const placeKey = () => js('slk.keyboardAt()');
const settled = async () => {
  await caughtUp();
  await sleep(150);
  return { held: await held(), waiting: await waiting(), same: (await chosenKey()) === (await placeKey()) };
};
// switching has the reader click C2 in the list, which slk leaves pending;
// it resolves to the request's id once the page waits for it.
async function switching() {
  await reset();
  let id = '';
  state.answer = (b) => b.type === 'open-conversation' && ((id = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes', { by: b.id }), true);
  await page.click('#list .lrow[data-id="C2"]');
  await until(() => js('!!slk.chosen()?.waiting'), 2000);
  await caughtUp();
  state.answer = null;
  return id;
}
// lands is the commit of slk's that shows C2 and settles id done.
const lands = (id) => {
  state.conv = 'C2';
  state.outcomes = state.outcomes.map(([x, st, ...r]) => (x === id ? [x, 'done'] : [x, st, ...r]));
  s.push('channel-head', 'channel', 'channel-box', 'outcomes', { by: id });
};
// stranger is slk showing another thread in the thread column, by no one.
const stranger = () => {
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: '' });
};
const back = async () => {
  await page.endHold();
  Object.assign(state, { conv: 'C1', th: '' });
};

// ---------- His switch, in the commits of his request ----------
{
  const id = await switching();
  lands(id);
  s.push('channel', { by: id }); // the messages landing, a commit later
  const got = await settled();
  check('his switch lands in two commits of his request (the move, then the messages): nothing held, and the keys act there', !got.held && !got.waiting && got.same, got);
  await back();
}
// A request is his act's only until his next act that moves something:
// a later commit of his switch, after he went on, is anyone's.
{
  const id = await switching();
  lands(id);
  await settled();
  await page.key('j');
  await sleep(100);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: id });
  const got = await settled();
  check('his switch landed and he went on (j); a later commit of that switch shows another thread: it is not his last act\'s, and the keys hold', got.held && !got.waiting, got);
  await back();
}
{
  const id = await switching();
  lands(id);
  stranger();
  s.push('channel', { by: id });
  const got = await settled();
  check('his switch lands, slk shows another thread by no one\'s request, then his request\'s next commit: the keys hold', got.held && !got.waiting, got);
  await back();
}
{
  const id = await switching();
  stranger();
  lands(id);
  const got = await settled();
  check('slk shows another thread by no one\'s request just before his switch lands, in the same fetch: the keys hold', got.held && !got.waiting, got);
  await back();
}
{
  const id = await switching();
  lands(id);
  stranger();
  const got = await settled();
  check('his switch lands and slk shows another thread right after, in the same fetch: the keys hold', got.held && !got.waiting, got);
  await back();
}
// The commit that settles his request but is made by no one's (slk said
// done in a commit not its own) ends the wait where he chose.
{
  const id = await switching();
  state.conv = 'C2';
  state.outcomes = state.outcomes.map(([x, st, ...r]) => (x === id ? [x, 'done'] : [x, st, ...r]));
  s.push('channel-head', 'channel', 'channel-box', 'outcomes', { by: '' });
  const got = await settled();
  check('his switch settled done in a commit by no one: the wait ends, and the keys hold', got.held && !got.waiting, got);
  await back();
}

// ---------- A plain request of his ----------
// He presses a card's button (no request that moves the keys); slk's
// answer to it, in its own commit, shows another thread: his.
const press = async (answer) => {
  await reset();
  state.answer = (b) => b.type === 'press' && (answer(b), true);
  await page.click('#c-7\\.0 button.press:not([data-confirm-title])', { scroll: true });
  await caughtUp();
  await sleep(150);
  state.answer = null;
  return settled();
};
{
  const got = await press((b) => {
    state.th = 'other';
    state.outcomes.push([b.id, 'done']);
    s.push('head', 'thread', 'box', 'outcomes', { by: b.id });
  });
  check('his press, and slk\'s answer to it in its own commit shows another thread: nothing held', !got.held && got.same, got);
  await back();
}
{
  const got = await press((b) => {
    s.push('live', { by: '' });
    state.th = 'other';
    state.outcomes.push([b.id, 'done']);
    s.push('head', 'thread', 'box', 'outcomes', { by: b.id });
    state.conv = 'C2';
    s.push('channel-head', 'channel', 'channel-box', { by: '' });
  });
  check('his press answered in its own commit, with a commit by no one just before (moving nothing of his) and one just after that shows another conversation, in one fetch: the keys hold for the last', got.held, got);
  await back();
}
{
  const got = await press((b) => {
    state.outcomes.push([b.id, 'failed', 'Slack did not take it.']);
    s.push('outcomes', { by: b.id });
    state.th = 'other';
    s.push('head', 'thread', 'box', { by: '' });
  });
  check('his press fails in its own commit, and a commit by no one right after it shows another thread, in one fetch: the keys hold', got.held, got);
  await back();
}

// ---------- A snapshot ----------
// The page falls behind slk's log (its fetches wait) while slk lands his
// switch: what it gets is a snapshot, by no one, and the keys hold.
{
  const id = await switching();
  await js("window.fetchesWait = new Promise((r) => (window.letFetches = r)); if (!window.fetchWatched) { window.fetchWatched = true; const f = window.fetch; window.fetch = async (u, o) => { if (String(u).startsWith('commits')) await window.fetchesWait; return f(u, o); }; }");
  for (let i = 0; i < 17; i++) {
    state.live = `live ${i}`;
    s.push('live', { by: '' });
  }
  lands(id);
  await sleep(100);
  await js('window.letFetches()');
  const got = await settled();
  check('the page falls more than 16 commits behind while his switch lands: the snapshot is no one\'s, and the keys hold', got.held && !got.waiting, got);
  await js("window.fetchesWait = null");
  await back();
}

// ---------- A refusal that moved nothing ----------
// slk refuses his switch in its own commit. With slk's place counter the
// same in that commit and every one since his click, nothing moved: the
// keys act where he was. Otherwise, or when the page cannot tell, they
// hold with slk's reason.
const refuse = (id, ...extra) => {
  state.outcomes = state.outcomes.map(([x, st, ...r]) => (x === id ? [x, 'refused', 'The check refused it.'] : [x, st, ...r]));
  return ['outcomes', ...extra];
};
{
  const id = await switching();
  s.push(...refuse(id), { by: id });
  const got = await settled();
  check('his switch refused in its own commit, slk\'s place as it was: nothing held, and the keys act where he was', !got.held && !got.waiting && got.same, got);
  await back();
}
{
  const id = await switching();
  s.push(...refuse(id), { by: id, place: s.place + 1 });
  const got = await settled();
  check('his switch refused in its own commit that moved slk\'s place: the keys hold', got.held, got);
  await back();
}
{
  const id = await switching();
  state.live = 'between';
  s.push('live', { by: '', place: s.place + 1 }); // moves slk's place, nothing on the page
  s.push(...refuse(id), { by: id });
  const got = await settled();
  check('his switch refused in its own commit, slk\'s place moved by a commit between: the keys hold', got.held, got);
  await back();
}
{
  const id = await switching();
  await js("window.fetchesWait = new Promise((r) => (window.letFetches = r)); 0");
  for (let i = 0; i < 17; i++) {
    state.live = `live ${i}`;
    s.push('live', { by: '' });
  }
  s.push(...refuse(id), { by: id });
  await sleep(100);
  await js('window.letFetches()');
  const got = await settled();
  // The snapshot's counter is slk's: nothing moved slk's place meanwhile
  // (design version 3), so the refusal leaves the keys where he was.
  check('his switch refused after the page fell behind to a snapshot whose counter is the one at his click: nothing held, and the keys act where he was', !got.held && !got.waiting && got.same, got);
  await js("window.fetchesWait = null");
  await back();
}
{
  const id = await switching();
  state.form = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
  s.push(...refuse(id, 'form'), { by: id });
  const got = await settled();
  check('his switch refused in its own commit, slk\'s place as it was, but a form opened in it: the keys hold', got.held, got);
  state.form = '';
  s.push('form', { by: '' });
  await back();
}

// ---------- A key in slk's terminal ----------
{
  await reset();
  // A terminal key is proven later than his last act in the page only
  // with a second to spare (page.js, W3).
  await sleep(1300);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() - 40 });
  const got = await settled();
  check('a key in slk\'s terminal shows another thread, with nothing of his in the page since: nothing held', !got.held && got.same, got);
  await back();
}
{
  await reset();
  await page.click('#box');
  await page.type('on it');
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() - 5000 });
  const got = await settled();
  check('a key in slk\'s terminal from before he typed in the page shows another thread as he types: the keys hold', got.held, got);
  await back();
}
{
  await reset();
  await sleep(300);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal' });
  const got = await settled();
  check('a commit of slk\'s terminal that says no age shows another thread: the keys hold', got.held, got);
  await back();
}

// ---------- A commit of his request moves the counter only as a mover ----------
// A commit of the reader's request that moves slk's place counter is his
// only when the request was sent as one that may move it (page.js,
// moverCommit, sentRequests). slk can carry out in a request's answer a
// change someone else set up (a thread Slack deleted, closed once his
// reply's upload ends): that commit names the request, but the move is
// not his.
// Every type slk does not mark as moving, posted by his act, then a
// commit by it that moves the counter and shows another thread: the keys
// hold.
// A mover the check moves later it marks pending as it comes, as slk
// does while it works on it: the stub settles a mover that moved nothing
// in its first 50 ms otherwise, and a later move by it is the split order.
const sends = async (type, { pending = false } = {}) => {
  let id = '';
  state.answer = (b) => b.type === type && ((id = b.id), pending && (state.outcomes.push([id, 'pending']), s.push('outcomes', { by: id })), true);
  // It names a message the page shows: an action on a message naming none
  // never reaches slk (slk.post, shownMessage).
  const target = await js("JSON.stringify(slk.target(slk.message(document.querySelector('#channel article.msg'))))");
  await page.asReader(`slk.post({ type: ${JSON.stringify(type)}, id: newID(), ...${target} })`);
  await until(() => id !== '', 2000);
  if (!id) throw new Error(`${type} never reached slk`);
  state.answer = null;
  return id;
};
{
  const kept = [];
  await reset();
  for (const type of nonMovers) {
    const id = await sends(type);
    state.th = 'other';
    s.push('head', 'thread', 'box', { by: id, place: s.place + 1 });
    const got = await settled();
    if (!got.held) kept.push({ type, ...got });
    // Back to the thread of files by no one's request, and the hold that
    // starts ended, as he would end it.
    await page.endHold();
    state.th = '';
    s.push('head', 'thread', 'box', { by: '' });
    await caughtUp();
    await sleep(50);
    await page.endHold();
  }
  check(`each of the ${nonMovers.length} types slk does not mark as moving, his request's commit moving slk's place counter and showing another thread: the keys hold`, nonMovers.length > 30 && !kept.length, kept);
}
{
  await reset();
  const id = await sends('react');
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: id });
  const got = await settled();
  // Showing another thread moves slk's place, so the stub's counter
  // moves with it (as slk's does): no writer takes a non-mover's move.
  check('a request not marked as moving, its commit changing what he is in (slk\'s place counter moves with it): the keys hold', got.held, got);
  await back();
}
{
  await reset();
  const id = await sends('open-thread', { pending: true });
  state.th = 'other';
  state.outcomes = state.outcomes.filter(([x]) => x !== id);
  state.outcomes.push([id, 'done']);
  s.push('head', 'thread', 'box', 'outcomes', { by: id, place: s.place + 1 });
  const got = await settled();
  check('a request marked as moving, its commit moving slk\'s place counter: it is his, nothing held', !got.held && !got.waiting && got.same, got);
  await back();
}

// A snapshot's place counter is slk's: a request sent after one is
// measured against it.
{
  await reset();
  await js("window.fetchesWait = new Promise((r) => (window.letFetches = r)); if (!window.fetchWatched) { window.fetchWatched = true; const f = window.fetch; window.fetch = async (u, o) => { if (String(u).startsWith('commits')) await window.fetchesWait; return f(u, o); }; }");
  for (let i = 0; i < 17; i++) {
    state.live = `live ${i}`;
    s.push('live', { by: '' });
  }
  await sleep(100);
  await js('window.letFetches()');
  await caughtUp();
  const id = await sends('react');
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: id });
  const got = await settled();
  check('after a snapshot, a request not marked as moving, its commit changing what he is in (slk\'s place counter moves with it): the keys hold', got.held, got);
  await back();
}

await reset();
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
