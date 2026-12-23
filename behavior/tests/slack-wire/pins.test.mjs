import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asked, connected, of } from './terminal.mjs';

// overlay answers the rows of the pins and bookmarks overlay as text,
// each run of spaces as two.
const overlay = (screen) => {
  const lines = screen.split('\n');
  const top = lines.findIndex((line) => line.includes('Pins and bookmarks ·'));
  if (top < 0) return [];
  return lines.slice(top).map((line) => (line.match(/┃.?│(.*)│\s*┃\s*$/)?.[1] || '').trim().replace(/\s{2,}/g, '  ')).filter(Boolean);
};
// pinCount is the number of pins the conversation's header names.
const pinCount = (screen) => Number(screen.match(/📌 (\d+) pins?/)?.[1] ?? -1);

behavior('slack-wire/pins-and-bookmarks-reads', 'opening a conversation\'s pins sends one pins.list with channel and one bookmarks.list with channel_id, and shows the pins most recently pinned first and the bookmarks in Slack\'s rank order, a folder\'s links under its title and an entry with no link left out', async (t) => {
  const w = await world(t);
  const general = w.workspace.channel('general').id;
  const asker = w.workspace.history('general')[1];
  const link = (place) => `https://kiosk-behavior.slack.com/${place}`;
  // Slack lists the pins in no order of its own: the oldest, the newest, then the one between.
  await w.slack.answer('pins.list', () => ({ ok: true, items: [
    { type: 'message', created: 1700000100, created_by: asker.user, channel: general, message: { type: 'message', ts: asker.ts, user: asker.user, text: asker.text, permalink: link(`archives/${general}/p1`) } },
    { type: 'message', created: 1700000300, created_by: asker.user, channel: general, message: { type: 'message', subtype: 'bot_message', ts: '1700000200.000100', username: 'Dockbot', bot_id: 'B0DOCK', text: 'Dock 3 is free until noon.', permalink: link(`archives/${general}/p2`) } },
    { type: 'file', created: 1700000200, created_by: asker.user, file: { name: 'floor-plan.pdf', title: 'Floor plan', permalink: link('files/U0BEN/F0PLAN/floor-plan.pdf') } },
  ] }));
  // The bookmarks, by rank: a folder (a) with two links (a, b), a link (c), and the entry Slack lists for the pins (d).
  const bookmark = (id, title, rank, more = {}) => ({ id, channel_id: general, title, link: `https://example.com/${title.toLowerCase()}`, type: 'link', rank, ...more });
  await w.slack.adjust('bookmarks.list', (list) => ({ ...list, bookmarks: [
    bookmark('Bk3', 'Runbook', 'c'),
    bookmark('Bk1', 'Suppliers', 'a', { type: 'folder', link: '' }),
    bookmark('Bk2', 'Screens', 'b', { parent_id: 'Bk1' }),
    bookmark('Bk5', 'Cables', 'a', { parent_id: 'Bk1' }),
    bookmark('Bk4', '', 'd', { type: 'pinned_message', link: '' }),
  ] }));
  const tui = await w.terminal({ rows: 45 });
  await connected(tui);
  await tui.until((s) => s.includes('🔖 3 bookmarks'), 'the bookmarks\' number in the header, read when the channel opened');
  const before = w.slack.requests.length;
  const since = (method) => of(w.slack.requests.slice(before), method);

  await tui.keys('p');
  const order = (rows, marks) => marks.map((mark) => rows.findIndex((row) => row.includes(mark)));
  const ascending = (at) => at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1]));
  const screen = await tui.until((s) => ascending(order(overlay(s), ['Dock 3 is free until noon.', '[File] floor-plan.pdf', asker.text])), 'the pins most recently pinned first: the bot\'s message, the file, the oldest message');
  const rows = overlay(screen);
  assert.match(rows.find((row) => row.includes('Dock 3 is free')), /^▌?Dockbot /, 'a bot\'s message is under the name it posts by');
  assert.deepEqual(rows.slice(rows.indexOf('Bookmarks  3') + 1, -1), ['Suppliers', 'Cables  example.com/cables', 'Screens  example.com/screens', 'Runbook  example.com/runbook'], 'the folder\'s title, its links by rank, then the link after it; nothing for the entry with no link');

  await stays(() => since('pins.list').length === 1 && since('bookmarks.list').length === 1, 'one pins.list and one bookmarks.list for the opening', 1000);
  assert.deepEqual(asked(since('pins.list')[0]), { channel: general });
  assert.deepEqual(asked(since('bookmarks.list')[0]), { channel_id: general });
});

behavior('slack-wire/pins-bookmarks-refusals', 'a 429 on pins.list or bookmarks.list is said as a rate limit with the seconds of its Retry-After, an answer of ratelimited as one without, and any other refusal as "<method>: <code>"', async (t) => {
  const refused = async (key, answers, said) => {
    const w = await world(t);
    for (const [method, answer] of Object.entries({ 'pins.list': () => ({ ok: true, items: [] }), ...answers(w) })) await w.slack.answer(method, answer);
    const tui = await w.terminal();
    await connected(tui);
    await tui.keys(key);
    await tui.until((s) => overlay(s).includes(said), `the overlay saying "${said}"`);
  };
  await Promise.all([
    refused('p', (w) => ({ 'pins.list': () => w.slack.http(429, { 'Retry-After': '7' }, { ok: false, error: 'ratelimited' }) }), 'Slack is limiting requests right now. Wait 7 seconds, then press r to retry.'),
    refused('p', () => ({ 'pins.list': () => ({ ok: false, error: 'ratelimited' }) }), 'Slack is limiting requests right now. Wait a few seconds, then press r to retry.'),
    refused('B', () => ({ 'bookmarks.list': () => ({ ok: false, error: 'channel_not_found' }) }), 'Loading failed: bookmarks.list: channel_not_found. Press r to retry.'),
  ]);
});

behavior('slack-wire/pin-count-and-events', 'the number of pins in a conversation\'s header is the pin_count of its conversations.history answer, with no request of its own, and a pin_added or pin_removed frame that names the conversation moves it by one', async (t) => {
  const w = await world(t);
  const general = w.workspace.channel('general').id;
  await w.slack.adjust('conversations.history', (history) => ({ ...history, pin_count: 4 }));
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => pinCount(s) === 4, '"📌 4 pins" in the header, the pin_count of the messages\' answer');
  const frame = (type, more) => w.slack.send({ type, user: w.workspace.self, item: { type: 'message' }, event_ts: '1700000300.000100', ...more });

  await frame('pin_added', { channel_id: general });
  await tui.until((s) => pinCount(s) === 5, '"📌 5 pins", after the pin_added frame');
  // A frame that names no conversation changes nothing.
  await frame('pin_added', {});
  await stays(async () => pinCount(await tui.screen()) === 5, '"📌 5 pins", after a frame with no channel_id', 1000);
  await frame('pin_removed', { channel_id: general });
  await tui.until((s) => pinCount(s) === 4, '"📌 4 pins" again, after the pin_removed frame');

  assert.equal(of(w.slack.requests, 'pins.list').length, 0, 'no pins.list for the number');
  assert.deepEqual(of(w.slack.requests, 'conversations.history').map((r) => r.fields.limit), ['50'], 'and no read of its own beside the one of the messages');
});
