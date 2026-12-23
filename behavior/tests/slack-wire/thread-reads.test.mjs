import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';
import { asked, connected, held, of } from './terminal.mjs';

const PALLETS = [1, 2, 3, 4, 5, 6, 7].map((n) => `Pallet ${n} is in.`);
const COUNT = 'Count the pallets as they come in.';

behavior('slack-wire/long-thread-in-order', 'a thread Slack sends in pages, newest page first and each led by the first message, shows each message once, oldest first', async (t) => {
  const data = kiosk();
  data.channels[0].messages.push({ from: 'cleo', text: COUNT, replies: PALLETS.map((text) => ({ from: 'ben', text })) });
  const w = await world(t, { workspace: data });
  // Slack's pages: replies 5 to 7, then 2 to 4, then the first, the thread's first message leading each.
  const pages = { '': [[4, 7], 'older-1'], 'older-1': [[1, 4], 'older-2'], 'older-2': [[0, 1], ''] };
  await w.slack.adjust('conversations.replies', (all, fields) => {
    const [[from, to], next] = pages[fields.cursor || ''];
    return { ...all, messages: [all.messages[0], ...all.messages.slice(1).slice(from, to)], has_more: next !== '', response_metadata: { next_cursor: next } };
  });
  const tui = await w.terminal({ rows: 50 });
  await connected(tui);

  // The newest message of #general holds the thread.
  await tui.keys('Enter');
  const thread = (screen) => {
    const lines = screen.split('\n');
    const head = lines.find((line) => line.includes('# general › Thread'));
    if (!head) return [];
    const side = lines.map((line) => line.slice(head.indexOf('# general › Thread') - 2));
    return side.flatMap((line) => [COUNT, ...PALLETS].filter((text) => line.includes(text)));
  };
  await tui.until((s) => thread(s).join('\n') === [COUNT, ...PALLETS].join('\n'), 'the thread\'s eight messages each once, the first at the top and the newest reply at the bottom');
  assert.deepEqual(of(w.slack.requests, 'conversations.replies').map((r) => r.fields.cursor || ''), ['', 'older-1', 'older-2'], 'Slack\'s three pages, each asked once');
});

const BANNER = 'Who brings the banner?';
const KEYS = 'Who locks up?';

// notifying is a world whose reader is told of replies in followed
// threads by a command that only writes its calls down, with two threads
// in #launch the cache knows nothing of: Slack says the reader follows
// the banner's, and not the keys'.
async function notifying(t, lookup = (root) => root) {
  const data = kiosk();
  data.channels[1].messages.push({ from: 'cleo', text: BANNER, replies: [{ from: 'ben', text: 'I have it.' }] }, { from: 'cleo', text: KEYS, replies: [{ from: 'ben', text: 'Not me.' }] });
  const w = await world(t, { workspace: data, config: {} });
  const notify = await w.recorder('notify');
  await w.write(`${w.paths.config}/config.toml`, `[notifications]\nenabled = true\non_thread_reply = true\nnotify_command = '${notify.path} "$SLK_TITLE" "$SLK_BODY"'\n`);
  const [keys, banner] = w.workspace.history('launch');
  // The lookup's answer: the thread's first message, as Slack says it for this reader.
  await w.slack.adjust('conversations.replies', (all, fields) => (fields.limit === '2' ? lookup({ ...all, messages: all.messages.slice(0, 1).map((m) => ({ ...m, subscribed: m.ts === banner.ts, last_read: m.ts })) }) : all));
  const tui = await w.terminal();
  await connected(tui);
  const lookups = () => of(w.slack.requests, 'conversations.replies').filter((r) => r.fields.limit === '2');
  const reply = (root, text) => w.workspace.post('launch', { from: 'ben', text, thread: root.ts });
  return { w, tui, notify, banner, keys, lookups, reply };
}

behavior('slack-wire/thread-reply-notify-lookup', 'a reply in a thread the cache has no row for makes slk ask Slack once for the thread\'s first message, notify when that says the reader follows it, and ask nothing for the thread\'s further replies', async (t) => {
  const { w, notify, banner, keys, lookups, reply } = await notifying(t);
  const launch = w.workspace.channel('launch').id;

  await reply(banner, 'Banner is in the van.');
  await w.slack.until(async () => (await notify.calls()).length === 1, 'the notification of the reply in the followed thread');
  const [[title, body]] = await notify.calls();
  assert.equal(title, 'Kiosk: #launch');
  assert.match(body, /: Banner is in the van\.$/);
  assert.deepEqual(lookups().map(asked), [{ channel: launch, ts: banner.ts, latest: banner.ts, inclusive: '1', limit: '2', include_all_metadata: '0' }], 'one conversations.replies for the thread\'s first message alone');
  assert.deepEqual(await w.cache(`select thread_ts, last_read, active from thread_subscriptions where channel_id = '${launch}'`), [{ thread_ts: banner.ts, last_read: banner.ts, active: 1 }], 'the followed thread\'s read time is in the cache');

  await reply(banner, 'And the stand for it.');
  await w.slack.until(async () => (await notify.calls()).length === 2, 'the notification of the thread\'s next reply');
  await stays(() => lookups().length === 1, 'one lookup for the thread, however many replies', 1500);

  // A thread Slack says the reader does not follow: asked once, never notified.
  await reply(keys, 'I can lock up.');
  await w.slack.until(() => lookups().length === 2, 'the lookup of the other thread');
  assert.equal(lookups()[1].fields.ts, keys.ts);
  await reply(keys, 'The key is at the desk.');
  await stays(async () => lookups().length === 2 && (await notify.calls()).length === 2, 'no notification and no second lookup for the thread the reader does not follow', 1500);

  // A thread the cache has a row for, written from a frame of Slack's:
  // the row answers, and Slack is not asked. Asked, Slack would say the
  // reader does not follow it.
  const van = await w.workspace.post('launch', { from: 'cleo', text: 'Who drives the van?' });
  const follows = (active) => ({ type: active ? 'thread_subscribed' : 'thread_unsubscribed', subscription: { type: 'thread', channel: launch, thread_ts: van.ts, date_create: van.ts.split('.')[0], active, last_read: van.ts } });
  const row = async () => (await w.cache(`select active from thread_subscriptions where channel_id = '${launch}' and thread_ts = '${van.ts}'`))[0]?.active;
  await w.slack.send(follows(true));
  await w.slack.until(async () => (await row()) === 1, 'the row of the thread Slack\'s frame says the reader follows');
  await reply(van, 'I do.');
  await w.slack.until(async () => (await notify.calls()).length === 3, 'the notification of the reply in the thread whose row says the reader follows it');
  assert.match((await notify.calls())[2][1], /: I do\.$/);

  // The row says the reader left the thread: its next reply does not
  // notify. The reply after it, in the thread Slack said the reader
  // follows, does: slk had handled the one before by then.
  await w.slack.send(follows(false));
  await w.slack.until(async () => (await row()) === 0, 'the row saying the reader no longer follows the thread');
  await reply(van, 'We leave at six.');
  await reply(banner, 'The banner is up.');
  await w.slack.until(async () => (await notify.calls()).length === 4, 'the notification of the later reply in the followed thread');
  assert.match((await notify.calls())[3][1], /: The banner is up\.$/, 'no notification of the reply in the thread whose row says the reader does not follow it');
  await stays(async () => lookups().length === 2 && (await notify.calls()).length === 4, 'no lookup for the thread the cache has a row for, and no notification after its row said the reader left it', 1000);
});

behavior('slack-wire/event-reads-give-up-after-10s', 'a lookup Slack takes and never answers is given up after 10 seconds: the frames behind it are handled then, the reply does not notify, and the thread\'s next reply asks again', async (t) => {
  const first = held();
  let askedAt;
  const { w, tui, notify, banner, lookups, reply } = await notifying(t, async (answer) => {
    if (askedAt) return answer;
    askedAt = Date.now();
    await first.back;
    return answer;
  });
  try {
    await reply(banner, 'Banner is in the van.');
    await w.slack.until(() => askedAt, 'the lookup, asked');
    // The frame behind the lookup: a message in the channel on screen.
    await w.workspace.post('general', { from: 'cleo', text: 'The van is outside.' });
    await tui.until((s) => s.includes('The van is outside.'), 'the next frame\'s message, once slk gave the lookup up after 10 s', 13_000);
    const waited = Date.now() - askedAt;
    assert.ok(waited >= 9000, `the lookup is not given up before its 10 s, got ${waited} ms`);
    assert.deepEqual(await notify.calls(), [], 'the reply whose lookup was given up does not notify');

    await reply(banner, 'And the stand for it.');
    await w.slack.until(() => lookups().length === 2, 'a second lookup, for the thread\'s next reply');
    await w.slack.until(async () => (await notify.calls()).length === 1, 'the notification of that reply, its lookup answered');
  } finally {
    first.letGo();
  }
});
