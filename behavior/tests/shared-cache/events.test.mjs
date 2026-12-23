// 1.3 of the catalogue: several slks on one cache, each given every
// event of the socket, and what they leave in the file together.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';
import { connected, launchBadge, mention, of, openGeneral, openLaunch } from './seat.mjs';

// slks starts n slks on the world's one data folder, each connected.
async function slks(w, n) {
  const tuis = [];
  for (let i = 0; i < n; i++) tuis.push(await w.terminal());
  for (const tui of tuis) await connected(tui);
  return tuis;
}

behavior('shared-cache/reaction-kept-once-per-user-however-many-slks', 'with three slks on one cache, a reaction added, removed, added again and told twice leaves the reactions row with its user once and count 1 after each add and no row after the remove, and a row stored with one user repeated is cut back to one entry per user at the next event', async (t) => {
  const w = await world(t);
  const tuis = await slks(w, 3);
  const message = w.workspace.history('general')[0];
  const ben = w.workspace.user('ben').id;
  const cleo = w.workspace.user('cleo').id;
  const row = async (emoji) => (await w.cache(`select user_ids, count from reactions where message_ts = '${message.ts}' and emoji = '${emoji}'`)).map((r) => ({ users: JSON.parse(r.user_ids), count: r.count }));
  const frame = (type, emoji) => ({ type, user: ben, reaction: emoji, item: { type: 'message', channel: w.workspace.channel('general').id, ts: message.ts }, item_user: message.user, event_ts: message.ts, ts: message.ts });
  const everySlkShows = async (text, what) => {
    for (const tui of tuis) await tui.until((s) => s.includes(text), what);
  };
  const noSlkShows = async (text, what) => {
    for (const tui of tuis) await tui.until((s) => !s.includes(text), what);
  };

  await w.workspace.react('general', message.ts, { from: 'ben', name: 'tada' });
  await everySlkShows('🎉 1', 'the added reaction on every slk\'s screen');
  await stays(async () => JSON.stringify(await row('tada')) === JSON.stringify([{ users: [ben], count: 1 }]), 'the user once with count 1 after the add, with three slks', 1000);

  await w.slack.send(frame('reaction_added', 'tada'));
  await stays(async () => JSON.stringify(await row('tada')) === JSON.stringify([{ users: [ben], count: 1 }]), 'the user once with count 1, after the same add came twice', 1000);

  await w.slack.send(frame('reaction_removed', 'tada'));
  await noSlkShows('🎉', 'the reaction gone from every slk\'s screen');
  assert.deepEqual(await row('tada'), [], 'no row after the remove');

  await w.slack.send(frame('reaction_added', 'tada'));
  await everySlkShows('🎉 1', 'the reaction added again on every slk\'s screen');
  assert.deepEqual(await row('tada'), [{ users: [ben], count: 1 }], 'after the second add the row holds the user once, with count 1');

  // A row an earlier build stored with one user repeated: cleo's :eyes:
  // three times over.
  assert.deepEqual(await row('eyes'), [{ users: [cleo], count: 1 }]);
  const stored = await w.exec(['sqlite3', `${w.paths.data}/cache.db`, `update reactions set user_ids = '["${cleo}","${cleo}","${cleo}"]', count = 3 where message_ts = '${message.ts}' and emoji = 'eyes'`], { allowFail: true });
  assert.equal(stored.code, 0, stored.stderr);
  await w.slack.send(frame('reaction_added', 'eyes'));
  await everySlkShows('👀 2', 'the second :eyes: on every slk\'s screen');
  assert.deepEqual(await row('eyes'), [{ users: [cleo, ben], count: 2 }], 'the repeated user is cut back to one entry, and the count by the repeats');
});

behavior('shared-cache/unlisted-reaction-removal-takes-one-off-not-one-per-slk', 'off a grid, a reaction_removed by a user who is not in the stored list takes one off the stored count, however many slks receive it, and a removal by another such user takes one more', async (t) => {
  const w = await world(t);
  const tuis = await slks(w, 3);
  const message = w.workspace.history('general')[0];
  const [ana, ben, cleo] = ['ana', 'ben', 'cleo'].map((name) => w.workspace.user(name).id);
  const row = async () => (await w.cache(`select user_ids, count from reactions where message_ts = '${message.ts}' and emoji = 'eyes'`)).map((r) => ({ users: JSON.parse(r.user_ids), count: r.count }));
  const removed = (user) => ({ type: 'reaction_removed', user, reaction: 'eyes', item: { type: 'message', channel: w.workspace.channel('general').id, ts: message.ts }, item_user: message.user, event_ts: message.ts, ts: message.ts });
  // Every slk takes the socket's events in their order: once each shows
  // a reaction added after a removal, each has applied the removal.
  const everySlkHasApplied = async (name, drawn) => {
    await w.workspace.react('general', message.ts, { from: 'ben', name });
    for (const tui of tuis) await tui.until((s) => s.includes(drawn), `the :${name}: that came after the removal, on every slk's screen`);
  };

  // A busy reaction as Slack stores it: thirty people, the list cut
  // short to one of them.
  assert.deepEqual(await row(), [{ users: [cleo], count: 1 }]);
  const stored = await w.exec(['sqlite3', `${w.paths.data}/cache.db`, `update reactions set count = 30 where message_ts = '${message.ts}' and emoji = 'eyes'`], { allowFail: true });
  assert.equal(stored.code, 0, stored.stderr);

  await w.slack.send(removed(ben));
  await everySlkHasApplied('tada', '🎉 1');
  assert.deepEqual(await row(), [{ users: [cleo], count: 29 }], 'one off the stored count of 30 for one removal by a user the list does not name, with three slks');

  await w.slack.send(removed(ana));
  await everySlkHasApplied('rocket', '🚀 1');
  assert.deepEqual(await row(), [{ users: [cleo], count: 28 }], 'one more off for a removal by another user the list does not name');
});

behavior('shared-cache/mention-badged-once-however-many-slks', 'a message that mentions the user, received by four slks on one cache, adds one to its conversation\'s mention_count and one row to counted_mentions, and the badge says 1; once the conversation is read, the same message applied late badges nothing, and the next message badges 1', async (t) => {
  const w = await world(t);
  const tuis = await slks(w, 4);
  const launch = w.workspace.channel('launch').id;
  const count = async () => (await w.cache(`select mention_count from channels where id = '${launch}'`))[0].mention_count;
  const counted = async () => (await w.cache(`select ts from counted_mentions where channel_id = '${launch}' order by ts`)).map((r) => r.ts);
  const badgeOnEvery = async (n, what) => {
    for (const tui of tuis) await tui.until((s) => launchBadge(s) === n, what);
  };
  let event;
  await w.slack.adjust('event', (sent) => (event = sent));

  const first = await w.workspace.post('launch', { from: 'ben', text: `<@${w.workspace.self}> the banner is up` });
  await badgeOnEvery(1, 'the badge 1 beside #launch on every slk\'s screen');
  await stays(async () => (await count()) === 1, 'mention_count 1 for the one message, with four slks', 1000);
  assert.deepEqual(await counted(), [first.ts], 'one row of counted_mentions, for the message');

  // The conversation is read in one slk, which goes back to #general.
  await openLaunch(tuis[0]);
  await until(async () => (await count()) === 0, 'the conversation read: mention_count back to 0');
  await openGeneral(tuis[0]);
  await tuis[0].until((s) => launchBadge(s) === 0, 'no badge beside #launch in the slk that read it');

  // The same message, applied late.
  assert.equal(event.ts, first.ts);
  await w.slack.send(event);
  await stays(async () => (await count()) === 0, 'no badge for the same message applied after the read', 1000);
  assert.deepEqual(await counted(), [first.ts], 'its row of counted_mentions outlived the read');

  const next = await w.workspace.post('launch', { from: 'cleo', text: `<@${w.workspace.self}> and the lights too` });
  await tuis[0].until((s) => launchBadge(s) === 1, 'the badge 1 for the next message in the slk that read the conversation');
  await stays(async () => (await count()) === 1, 'mention_count 1 for the next message', 1000);
  assert.deepEqual(await counted(), [first.ts, next.ts]);
});

behavior('shared-cache/counted-mentions-kept-a-day', 'when a message is counted in a conversation, that conversation\'s counted_mentions rows more than 24 hours older than the message, by ts, are deleted; rows inside the day stay, and so do rows of other conversations whatever their age', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  const now = Math.floor(Date.now() / 1000);
  const hoursAgo = (h) => `${now - h * 3600}.000100`;
  const rows = async () => (await w.cache('select channel_id, ts from counted_mentions order by channel_id, ts')).map((r) => `${r.channel_id} ${r.ts}`);
  const [general, launch] = ['general', 'launch'].map((name) => w.workspace.channel(name).id);
  const holds = async (want, what) => {
    const sorted = [...want].sort();
    await until(async () => JSON.stringify(await rows()) === JSON.stringify(sorted), what);
  };

  await w.slack.send(mention(w, 'launch', hoursAgo(50), 'the first ask'));
  await holds([`${launch} ${hoursAgo(50)}`], 'the first counted message of #launch');
  await w.slack.send(mention(w, 'general', hoursAgo(120), 'an ask elsewhere, five days ago'));
  await holds([`${launch} ${hoursAgo(50)}`, `${general} ${hoursAgo(120)}`], 'a counted message of another conversation');

  // 20 hours after the first: inside its day.
  await w.slack.send(mention(w, 'launch', hoursAgo(30), 'the second ask'));
  await holds([`${launch} ${hoursAgo(50)}`, `${launch} ${hoursAgo(30)}`, `${general} ${hoursAgo(120)}`], 'the row 20 hours older than the counted message kept');

  // 30 hours after the first and 10 after the second.
  await w.slack.send(mention(w, 'launch', hoursAgo(20), 'the third ask'));
  await holds([`${launch} ${hoursAgo(30)}`, `${launch} ${hoursAgo(20)}`, `${general} ${hoursAgo(120)}`], 'the row 30 hours older than the counted message deleted, the one 10 hours older and the other conversation\'s kept');
});

behavior('shared-cache/one-slks-reconnect-leaves-the-others-cache-fresh', 'a slk\'s first open of a conversation another slk synced a few seconds ago reads one message of its history, for the pin count, and its next open reads nothing; after one of the two slks reconnects, channels.synced_at is untouched; the slk that stayed connected draws the conversation from the cache and asks Slack nothing, the one that reconnected asks for its history once, and draws it from the cache again after that', async (t) => {
  const w = await world(t);
  const [stayed, reconnects] = await slks(w, 2);
  const launch = w.workspace.channel('launch').id;
  const asked = () => of(w.slack.requests, 'conversations.history').filter((r) => r.fields.channel === launch);
  const syncedAt = async () => (await w.cache(`select synced_at from channels where id = '${launch}'`))[0].synced_at;

  // The first slk to open #launch reads its history and syncs it. The
  // other's first open draws it from the cache: that slk has no pin
  // count for the conversation yet, and reads one message of its
  // history for it. Its next open reads nothing.
  await openLaunch(stayed);
  await until(async () => (await syncedAt()) > 0, '#launch synced into the cache');
  await openGeneral(stayed);
  const first = asked().length;
  await openLaunch(reconnects);
  await w.slack.until(() => asked().length === first + 1, 'one conversations.history at the other slk\'s first open of #launch');
  assert.equal(asked().at(-1).fields.limit, '1', 'the read at a slk\'s first open of a conversation the cache holds is of one message');
  await openGeneral(reconnects);
  await openLaunch(reconnects);
  await stays(() => asked().length === first + 1, 'no conversations.history at a slk\'s second open of a conversation the cache holds', 1000);
  await openGeneral(reconnects);
  const synced = await syncedAt();

  // One slk drops its socket and dials again; the other's stays up.
  const sockets = of(w.slack.requests, 'socket').length;
  const counts = of(w.slack.requests, 'client.counts').length;
  await reconnects.keys('C-r');
  await w.slack.until(() => of(w.slack.requests, 'socket').length === sockets + 1 && of(w.slack.requests, 'client.counts').length === counts + 1, 'one slk\'s new socket and its catching up');
  await connected(reconnects);
  assert.equal(await syncedAt(), synced, 'channels.synced_at of #launch is untouched by the reconnect');

  const before = asked().length;
  await openLaunch(stayed);
  await stays(() => asked().length === before, 'no conversations.history from the slk that stayed connected', 1500);

  await openLaunch(reconnects);
  await w.slack.until(() => asked().length === before + 1, 'conversations.history for #launch from the slk that reconnected');
  assert.ok(asked().at(-1).at / 1000 - synced < 30, `the cache was still fresh when it asked: synced ${Math.round(asked().at(-1).at / 1000 - synced)} s before`);
  await until(async () => (await syncedAt()) > synced, '#launch synced again');

  await openGeneral(reconnects);
  await openLaunch(reconnects);
  await stays(() => asked().length === before + 1, 'one conversations.history for the reconnect, and none once the conversation is synced after it', 1500);
});

// A huddle's room, as Slack names it on the huddle's message.
const room = (id) => ({ id, name: '', created_by: 'U0BEN', date_start: 1700000000, date_end: 0, participants: ['U0BEN'], participant_history: ['U0BEN'], channels: ['C0GENERAL'], has_ended: false, call_family: 'huddle' });

// Of the entry, two things have no test here: a message whose raw_json
// is not JSON, and a message that cannot be written. slk makes raw_json
// itself from what Slack said, and nothing Slack says makes a row the
// table refuses.
behavior('shared-cache/history-batch-writes-what-single-writes-would', 'a page of history written to the cache leaves a row for each message of the page; written again, a message already there is updated and keeps its created_at, beside the rows of the messages that are new; a huddle\'s message written again without its room keeps the room it had, and a newer room replaces it', async (t) => {
  const workspace = kiosk();
  workspace.channels[0].messages.push({ from: 'ben', text: 'A huddle happened.', slack: { subtype: 'huddle_thread', room: room('R0ONE') } });
  const w = await world(t, { workspace });
  // What Slack says of a message of the page, from here on.
  let said = (m) => m;
  await w.slack.adjust('conversations.history', (standard) => ({ ...standard, messages: standard.messages.map((m) => said(m)) }));
  const tui = await w.terminal();
  await connected(tui);
  const general = w.workspace.channel('general').id;
  const rows = async () => w.cache(`select ts, user_id, text, created_at from messages where channel_id = '${general}' and thread_ts in ('', ts) order by ts`);
  const page = [...w.workspace.history('general')].reverse();
  await until(async () => (await rows()).length === page.length, 'a row for each message of the page');
  const first = await rows();
  assert.deepEqual(first.map((r) => [r.ts, r.user_id, r.text]), page.map((m) => [m.ts, m.user, m.text]), 'each row holds its message\'s time, author and text');

  // Slack's side moves on while slk hears nothing: the oldest message
  // is edited, and a new one is posted.
  await w.slack.adjust('event', () => null);
  const added = await w.workspace.post('general', { from: 'cleo', text: 'Doors open at ten.' });
  const edited = page[0];
  said = (m) => (m.ts === edited.ts ? { ...m, text: 'The kiosk screens arrive on Friday.', edited: { user: m.user, ts: added.ts } } : m);
  // The cache's clock is past the second the rows were written in, so
  // a row written anew would say so.
  await until(async () => (await w.cache('select cast(strftime(\'%s\', \'now\') as integer) as now'))[0].now > Math.max(...first.map((r) => r.created_at)), 'the cache\'s clock past the second the page was written in');

  await tui.keys('C-r');
  await until(async () => (await rows()).some((r) => r.ts === added.ts), 'the page written again, with the row of the new message');
  const second = await rows();
  const [was, is] = [first, second].map((all) => all.find((r) => r.ts === edited.ts));
  assert.equal(is.text, 'The kiosk screens arrive on Friday.', 'the message already there is updated');
  assert.equal(is.created_at, was.created_at, 'the updated message keeps its created_at');
  assert.ok(second.find((r) => r.ts === added.ts).created_at > was.created_at, 'the new message is written at its own time');
  assert.deepEqual(second.filter((r) => r.ts !== edited.ts && r.ts !== added.ts), first.filter((r) => r.ts !== edited.ts), 'the other rows are as they were');

  // The huddle's message, which the first slk stored with the room
  // Slack named. A slk started now never saw that room: Slack leaves it
  // out of the page from here on, and that slk writes the page again.
  const huddle = page.at(-1);
  const stored = async () => (await w.cache(`select json_extract(raw_json, '$.room.id') as room from messages where ts = '${huddle.ts}'`))[0].room;
  assert.equal(await stored(), 'R0ONE', 'the huddle\'s message is stored with its room');
  await tui.stop();
  said = (m) => (m.ts === huddle.ts ? { ...m, room: undefined } : m);
  const later = await w.terminal();
  await connected(later);
  // writtenAgain has the slk write the page once more, and waits for a
  // message posted meanwhile: its row is there once the page is.
  const writtenAgain = async (text) => {
    const posted = await w.workspace.post('general', { from: 'cleo', text });
    await later.keys('C-r');
    await until(async () => (await rows()).some((r) => r.ts === posted.ts), `the page written again by the later slk, with the row of "${text}"`);
  };
  await writtenAgain('Doors open at eleven.');
  assert.equal(await stored(), 'R0ONE', 'the huddle\'s message written again without its room keeps the room it had');

  said = (m) => (m.ts === huddle.ts ? { ...m, room: room('R0TWO') } : m);
  await writtenAgain('Doors open at noon.');
  assert.equal(await stored(), 'R0TWO', 'a newer room replaces the room the huddle\'s message had');
});
