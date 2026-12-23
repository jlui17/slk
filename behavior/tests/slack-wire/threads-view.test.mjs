import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asked, connected, of, openChannel } from './terminal.mjs';
import { followed, LOAD_MORE, openThreadsView, REFRESH, roots, threadRows, threadsBadge, threadsPage } from './threads.mjs';

const VIEW = 'subscriptions.thread.getView';
const texts = (threads) => threads.map((root) => root.text);
// A frame that says the reader's followed threads changed.
const threadState = (unread) => ({ type: 'update_global_thread_state', has_unreads: unread > 0, mention_count: 0, unread_count_by_channel: unread ? { C0GENERAL: unread } : {} });

behavior('slack-wire/threads-page-opens-no-thread', 'a page of the Threads view that lands (the first, a later one, a refresh after a thread the reader read left the first page) opens no thread and marks none read, and the thread being read stays open beside the list', async (t) => {
  const w = await world(t, { workspace: followed(11) });
  // Newest first: Order 11 … Order 01, then the kiosk's own thread.
  const all = roots(w.workspace);
  // Slack lists unread threads first: nine are unread, so the first page
  // of eight holds unread threads only.
  let unread = all.slice(0, 9);
  await w.slack.answer(VIEW, (f) => {
    const listed = [...unread, ...all.filter((root) => !unread.includes(root))];
    return threadsPage(w.workspace, f.current_ts ? listed.slice(8) : listed.slice(0, 8), { hasMore: !f.current_ts, unread });
  });
  const tui = await w.terminal();
  await connected(tui);

  // The first page, and the next one, which the end of the list on screen asks for.
  await openThreadsView(tui);
  await tui.until((s) => s.includes(all[0].text) && s.includes(all[10].text), 'the rows of the first page and of the next');
  assert.equal(of(w.slack.requests, VIEW).length, 2, 'two pages landed');
  await stays(() => of(w.slack.requests, 'conversations.replies', 'subscriptions.thread.mark').length === 0, 'no thread opened and none marked read by the pages that landed', 1500);
  assert.doesNotMatch(await tui.screen(), /› Thread/, 'no thread is open beside the list');

  // The reader opens the first thread, which reads it.
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('Signed for order 11.'), 'the thread the reader opened, beside the list');
  await w.slack.until(() => of(w.slack.requests, 'subscriptions.thread.mark').length === 1, 'the reader\'s own thread marked read');
  const own = of(w.slack.requests, 'conversations.replies', 'subscriptions.thread.mark').length;

  // Read, it leaves Slack's first page, and Slack says the threads changed.
  unread = unread.slice(1);
  await w.slack.send(threadState(unread.length));
  await w.slack.until(() => of(w.slack.requests, VIEW).filter((r) => !r.fields.current_ts).length === 2, 'the first page asked for again');
  // The refreshed page on screen: its unread threads first, the one just read under them.
  const orders = (s) => threadRows(s).map((row) => row.text.match(/^Order \d\d/)?.[0]);
  await tui.until((s) => orders(s)[0] === 'Order 10' && orders(s).indexOf('Order 11') > orders(s).indexOf('Order 03'), 'the refreshed page\'s rows, the thread just read under the unread ones');
  await stays(() => of(w.slack.requests, 'conversations.replies', 'subscriptions.thread.mark').length === own, 'no other thread opened or marked read by the refresh', 1500);
  const screen = await tui.screen();
  assert.ok(screen.includes('› Thread') && screen.includes('Signed for order 11.'), 'the thread the reader is reading stays open beside the list');

  // Where the selection is, shown by a key (the selected row differs by
  // colour alone): back on the list, Enter opens the row it is on.
  const opened = of(w.slack.requests, 'conversations.replies').length;
  await tui.keys('h');
  await tui.keys('Enter');
  const again = await w.slack.until(() => of(w.slack.requests, 'conversations.replies')[opened], 'the thread Enter on the list opens');
  assert.equal(again.fields.ts, all[0].ts, 'the selection still on the thread the reader is reading: Enter on the list opens that thread, and no other');
});

behavior('slack-wire/threads-view-first-page-on-open', 'each opening of the Threads view asks Slack for one page (limit 8, fetch_threads_state, priority_mode all, no current_ts, the web client\'s reason for a refresh) and shows its followed threads in Slack\'s order, the unread ones marked', async (t) => {
  const w = await world(t, { workspace: followed(3) });
  const all = roots(w.workspace);
  await w.slack.answer(VIEW, () => threadsPage(w.workspace, all, { unread: all.slice(0, 2) }));
  const tui = await w.terminal();
  await connected(tui);

  const page = { fetch_threads_state: 'true', limit: '8', priority_mode: 'all' };
  await openThreadsView(tui);
  const screen = await tui.until((s) => threadRows(s).length === all.length, 'the page\'s threads as rows');
  assert.deepEqual(threadRows(screen), all.map((root, i) => ({ text: root.text, unread: i < 2 })), 'the followed threads in Slack\'s order, the two with a reply after the reader\'s read time marked unread');
  await stays(() => of(w.slack.requests, VIEW).length === 1, 'one subscriptions.thread.getView for the opening', 1000);
  assert.deepEqual(asked(of(w.slack.requests, VIEW)[0]), page, 'the first page, with no current_ts');
  assert.equal(of(w.slack.requests, VIEW)[0].fields._x_reason, REFRESH);

  // The reader goes to a channel and opens the view again.
  await openChannel(tui, 'launch');
  await tui.until((s) => s.includes('Launch checklist is ready for review.'), '#launch in front');
  await openThreadsView(tui);
  await w.slack.until(() => of(w.slack.requests, VIEW).length === 2, 'a page asked for at the second opening');
  assert.deepEqual(asked(of(w.slack.requests, VIEW)[1]), page, 'the first page again');
  assert.equal(of(w.slack.requests, VIEW)[1].fields._x_reason, REFRESH);
});

behavior('slack-wire/threads-view-next-page', 'near the end of the rows slk asks once for the next page, with current_ts the latest_reply of the last thread of the page before and the web client\'s reason for loading more; the list goes on where the cursor jumps forward, and ends when Slack says there are no more', async (t) => {
  const w = await world(t, { workspace: followed(12) });
  const all = roots(w.workspace);
  // Slack's order: the unread threads (Order 10 … 01), then the read ones
  // (Order 12, Order 11, the kiosk's thread), each part newest first.
  const unread = all.slice(2, 12);
  const listed = [...unread, all[0], all[1], all[12]];
  const pages = [listed.slice(0, 8), listed.slice(8, 11), listed.slice(11)];
  // A time Slack sends beside each page, which is no cursor.
  const maxTs = '1700000000.000001';
  // Later, Slack answers the third page with threads that end on the one
  // its cursor named, and says more follow.
  let stalled = false;
  await w.slack.answer(VIEW, (f) => {
    const n = f.current_ts === pages[0].at(-1).latest_reply ? 1 : f.current_ts === pages[1].at(-1).latest_reply ? 2 : 0;
    if (n === 2 && stalled) return { ...threadsPage(w.workspace, [pages[2][0], pages[1].at(-1)], { hasMore: true, unread }), max_ts: maxTs };
    return { ...threadsPage(w.workspace, pages[n], { hasMore: n < 2, unread }), max_ts: maxTs };
  });
  // A terminal too short for a page: the end of the rows is out of sight.
  const tui = await w.terminal({ rows: 20 });
  await connected(tui);
  await openThreadsView(tui);
  await tui.until((s) => s.includes(listed[0].text), 'the first page\'s rows');
  await stays(() => of(w.slack.requests, VIEW).length === 1, 'one page asked for while the reader is at the top of the rows', 1000);

  // Down to the last row of the first page.
  for (let i = 0; i < 7; i++) await tui.keys('j');
  await w.slack.until(() => of(w.slack.requests, VIEW).length >= 2, 'the next page asked for near the end of the rows');
  const second = of(w.slack.requests, VIEW)[1];
  assert.equal(second.fields.current_ts, pages[0].at(-1).latest_reply, 'current_ts is the latest_reply of the last thread of the page before');
  assert.equal(second.fields._x_reason, LOAD_MORE);
  assert.deepEqual(asked(second), { current_ts: pages[0].at(-1).latest_reply, fetch_threads_state: 'true', limit: '8', priority_mode: 'all' });

  // The second page ends on a read thread newer than every unread one:
  // the cursor jumps forward, and the list goes on.
  for (let i = 0; i < 3; i++) await tui.keys('j');
  await w.slack.until(() => of(w.slack.requests, VIEW).length >= 3, 'the third page asked for, where the cursor jumped forward');
  const third = of(w.slack.requests, VIEW)[2];
  assert.equal(third.fields.current_ts, pages[1].at(-1).latest_reply, 'current_ts is the latest_reply of the last thread of the second page');
  assert.ok(third.fields.current_ts > second.fields.current_ts, 'a later time than the cursor before');

  // To the end: Slack said there are no more.
  for (let i = 0; i < 2; i++) await tui.keys('j');
  const end = await tui.until((s) => s.includes('Who is on site to sign'), 'the last thread of the last page');
  const shown = threadRows(end).map((row) => listed.findIndex((root) => root.text.startsWith(row.text)));
  assert.deepEqual(shown.slice(-3), [10, 11, 12], 'the rows of the later pages are on screen, after the first page\'s');
  assert.deepEqual(shown, shown.slice().sort((a, b) => a - b), 'the new rows follow the old, in Slack\'s order');
  await stays(() => of(w.slack.requests, VIEW).length === 3, 'each page asked for once, and none after Slack said there are no more', 1500);
  assert.ok(of(w.slack.requests, VIEW).every((r) => r.fields.current_ts !== maxTs), 'Slack\'s max_ts is never sent back as the cursor');

  // The view opened again and walked again: the third page now ends on
  // the thread its own cursor named, so the next page would be asked
  // with the same cursor. The list ends there, though Slack said more follow.
  stalled = true;
  await openChannel(tui, 'launch');
  await tui.until((s) => s.includes('Launch checklist is ready for review.'), '#launch in front');
  await openThreadsView(tui);
  await w.slack.until(() => of(w.slack.requests, VIEW).length >= 4, 'the first page, at the second opening');
  await tui.until((s) => threadRows(s)[0]?.text.startsWith('Order 10'), 'the first page\'s rows again');
  for (let i = 0; i < 7; i++) await tui.keys('j');
  await w.slack.until(() => of(w.slack.requests, VIEW).length >= 5, 'the second page, at the second opening');
  for (let i = 0; i < 3; i++) await tui.keys('j');
  await w.slack.until(() => of(w.slack.requests, VIEW).length >= 6, 'the third page, at the second opening');
  assert.equal(of(w.slack.requests, VIEW)[5].fields.current_ts, pages[1].at(-1).latest_reply);
  // The page's one new thread is on screen once the reader is at the end: the page landed.
  for (let i = 0; i < 2; i++) await tui.keys('j');
  await tui.until((s) => threadRows(s).some((row) => row.text.startsWith('Order 11')), 'the row the third page added');
  await stays(() => of(w.slack.requests, VIEW).length === 6, 'no page asked for after the one whose cursor did not move', 1500);
});

behavior('slack-wire/threads-view-refresh-coalesced', 'with the Threads view open, changes Slack reports inside a second make slk ask for the first page again once, a second after the first of them; rows the new page does not hold stay; with the view closed nothing is asked', async (t) => {
  const w = await world(t, { workspace: followed(3) });
  const all = roots(w.workspace);
  let listed = all;
  // The whole list at first; then a first page that says more follow it.
  await w.slack.answer(VIEW, () => threadsPage(w.workspace, listed, { unread: listed.slice(0, 1), hasMore: listed.length < all.length }));
  const tui = await w.terminal();
  await connected(tui);
  await openThreadsView(tui);
  await tui.until((s) => threadRows(s).length === all.length, 'the page\'s threads as rows');
  assert.equal(of(w.slack.requests, VIEW).length, 1);

  // Three changes at once; Slack's first page no longer holds the oldest thread.
  listed = all.slice(0, 3);
  const sent = Date.now();
  await w.slack.send(threadState(2));
  await w.slack.send({ type: 'thread_subscribed', subscription: { type: 'thread', channel: 'C0GENERAL', thread_ts: all[0].ts, date_create: 1700000000, active: true, last_read: all[0].ts }, event_ts: '1700000001.000100' });
  await w.slack.send(threadState(3));
  await w.slack.until(() => of(w.slack.requests, VIEW).length >= 2, 'the first page asked for again');
  const waited = Date.now() - sent;
  assert.ok(waited >= 900, `the first page is asked again about a second after the first change, got ${waited} ms`);
  assert.equal(of(w.slack.requests, VIEW)[1].fields._x_reason, REFRESH);
  await stays(() => of(w.slack.requests, VIEW).length === 2, 'one subscriptions.thread.getView for the three changes', 2500);
  assert.deepEqual(threadRows(await tui.screen()).map((row) => row.text), texts(all), 'the row the new first page does not hold stays on screen');

  // The view closed: a channel is in front.
  await openChannel(tui, 'launch');
  await tui.until((s) => s.includes('Launch checklist is ready for review.'), '#launch in front');
  await w.slack.send(threadState(1));
  await tui.until((s) => threadsBadge(s) === '1', 'the change, on the Threads row\'s badge');
  await stays(() => of(w.slack.requests, VIEW).length === 2, 'no subscriptions.thread.getView with the view closed', 2000);
});

behavior('slack-wire/threads-view-failed-page-keeps-rows', 'when Slack fails a page of the Threads view, the rows already shown stay, the view says Slack did not send the list, and the page is asked for again at the next change', async (t) => {
  const w = await world(t, { workspace: followed(3) });
  const all = roots(w.workspace);
  let failing = false;
  await w.slack.answer(VIEW, () => (failing ? { ok: false, error: 'internal_error' } : threadsPage(w.workspace, all, { unread: all.slice(0, 1) })));
  const tui = await w.terminal();
  await connected(tui);
  await openThreadsView(tui);
  const before = await tui.until((s) => threadRows(s).length === all.length, 'the page\'s threads as rows');
  assert.doesNotMatch(before, /Threads list unavailable/);

  failing = true;
  await w.slack.send(threadState(2));
  await w.slack.until(() => of(w.slack.requests, VIEW).length === 2, 'the first page asked for again');
  const failed = await tui.until((s) => s.includes('Threads list unavailable — Slack could not be reached.'), 'the view saying "Threads list unavailable — Slack could not be reached."');
  assert.deepEqual(threadRows(failed), threadRows(before), 'the rows already shown stay');

  // The same page can be asked for again, and Slack sends it.
  failing = false;
  await w.slack.send(threadState(1));
  await w.slack.until(() => of(w.slack.requests, VIEW).length === 3, 'the same page asked for again');
  assert.deepEqual(asked(of(w.slack.requests, VIEW)[2]), asked(of(w.slack.requests, VIEW)[1]), 'the same page');
  const back = await tui.until((s) => !s.includes('Threads list unavailable'), 'the sentence gone once Slack sent the list');
  assert.deepEqual(threadRows(back), threadRows(before));
});

behavior('slack-wire/threads-badge-is-slacks-count', 'client.counts is asked with thread_counts_by_channel=true, the Threads badge is the sum of threads.unread_count_by_channel, an update_global_thread_state frame sets it, and such a frame that arrives while a reconnect\'s client.counts is unanswered stays', async (t) => {
  const w = await world(t);
  // What Slack counts: two followed threads with unread replies in one channel, one in the other.
  let counts = { C0GENERAL: 2, C0LAUNCH: 1 };
  let hold;
  let arrived = 0;
  await w.slack.adjust('client.counts', async (standard) => {
    const answer = { ...standard, threads: { has_unreads: true, mention_count: 0, unread_count_by_channel: counts } };
    arrived++;
    await hold;
    return answer;
  });
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => threadsBadge(s) === '3', 'the Threads badge 3, the sum of Slack\'s counts by channel');
  assert.equal(of(w.slack.requests, 'client.counts')[0].fields.thread_counts_by_channel, 'true');

  await w.slack.send({ type: 'update_global_thread_state', has_unreads: true, mention_count: 0, unread_count_by_channel: { C0GENERAL: 4, C0LAUNCH: 1 } });
  await tui.until((s) => threadsBadge(s) === '5', 'the Threads badge 5, from the frame');

  // The socket drops and comes back; Slack holds the reconnect's
  // client.counts back, and a frame arrives meanwhile.
  let letGo;
  hold = new Promise((resolve) => (letGo = resolve));
  await w.slack.dropSockets();
  await w.slack.until(() => arrived === 2 && w.slack.openSockets === 1, 'the reconnect\'s client.counts, asked and not yet answered');
  await w.slack.send({ type: 'update_global_thread_state', has_unreads: true, mention_count: 0, unread_count_by_channel: { C0GENERAL: 7 } });
  await tui.until((s) => threadsBadge(s) === '7', 'the Threads badge 7, from the frame');
  letGo();
  await w.slack.until(() => of(w.slack.requests, 'client.counts').length === 2, 'the reconnect\'s client.counts answered, after the frame');
  assert.equal(of(w.slack.requests, 'client.counts')[1].fields.thread_counts_by_channel, 'true');
  await stays(async () => threadsBadge(await tui.screen()) === '7', 'the frame\'s count, over the older answer', 1500);

  // A reload reconnects and asks again: Slack's count has moved.
  hold = undefined;
  counts = { C0LAUNCH: 2 };
  await tui.keys('C-r');
  await tui.until((s) => threadsBadge(s) === '2', 'the Threads badge 2, from the next reconnect\'s client.counts');
});

behavior.todo('slack-wire/threads-view-grid-fallback', 'a Grid workspace refused with team_is_restricted asks the same page on the person\'s organisation session', 'needs two sessions of one person (the workspace\'s and the organisation\'s): a world holds one workspace and one token');
