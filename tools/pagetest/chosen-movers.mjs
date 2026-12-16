// A commit of the reader's request that moves slk's place counter is his
// only when the request was sent as one that may move it (page.js,
// slk.watchTyping, sentRequests; the wire, fix8's wire.md, "by"). slk can
// carry out in a request's answer a change someone else set up (a thread
// Slack deleted, closed once his reply's upload ends): that commit names
// the request, but the move is not his. Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, until } from './layers/setup.mjs';
import { done, sleep, nonMovers } from './lib.mjs';

const held = () => js('slk.holding()');
const waiting = () => js('slk.chosen()?.waiting || ""');
const settled = async () => {
  await caughtUp();
  await sleep(150);
  return { held: await held(), waiting: await waiting(), same: (await js('slk.chosen()?.key || ""')) === (await js('slk.keyboardAt()')) };
};
const back = async () => {
  await page.endHold();
  Object.assign(state, { conv: 'C1', th: '' });
};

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
