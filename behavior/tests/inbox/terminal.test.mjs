// inbox: what the page's Inbox may do while the terminal is busy, and
// what a read of the Activity feed leaves alone. slk runs in a terminal,
// driven by its keys and read by its screen; the page's requests are made
// by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { BUSY, doneMarks, esc, inboxRows, inTerminal, mode, pick, rowOf, shows } from './byhand.mjs';

// busyTwice makes the terminal busy in two ways in turn, writing a
// message and with a picker open, and calls during(state) in each; after
// each it holds the terminal to what it was, to the character, and slk to
// #general.
async function busyTwice(s, during) {
  const { tui, r, general } = s;
  const check = async (state) => {
    const screen = await tui.screen();
    await during(state);
    assert.equal(await shows(r), general.id, `${state}: slk still shows #general`);
    await stays(async () => (await tui.screen()) === screen, `${state}: the terminal as it was`, 500);
  };
  await tui.keys('i');
  await tui.type('half a thought');
  await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes('half a thought') && /Drafts 1/.test(screen), 'half a message in the terminal\'s box, counted among the drafts');
  await check('writing');
  await esc(tui);
  await tui.keys('C-t');
  await tui.until((screen) => screen.includes('Switch Channel'), 'the finder');
  await check('picker');
  await esc(tui);
  await tui.until((screen) => !screen.includes('Switch Channel'), 'the finder closed');
}

// asked is a terminal's slk on #general with two rows that wait in the
// page's Inbox: a mention in #launch and one in #general.
async function asked(t) {
  const s = await inTerminal(t);
  const { w, r, general, launch } = s;
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  await w.workspace.post('general', { from: 'cleo', text: '<@U0ANA> and the keys?' });
  s.rows = { launch: await rowOf(r, launch.id, 'sign for the banner'), general: await rowOf(r, general.id, 'and the keys') };
  await s.tui.until((screen) => screen.includes('and the keys?'), 'the mention in #general on the terminal');
  return s;
}

behavior('inbox/done-taken-while-terminal-busy', 'while the terminal is writing a message or has a picker open, an inbox-done on a waiting row is done and its mark is written; the terminal shows what it showed, with its half-written text and its picker untouched', async (t) => {
  const s = await asked(t);
  const { w, r, rows } = s;
  const row = { writing: rows.launch, picker: rows.general };
  await busyTwice(s, async (state) => {
    const id = await r.act({ type: 'inbox-done', ...pick(row[state]) });
    assert.deepEqual(await r.settled(id), { id, state: 'done', reason: '' }, `${state}: the done is taken`);
    await until(async () => !(await inboxRows(r)).some((x) => x.key === row[state].key && x.group === 'waiting'), `${state}: the row gone from Waiting`);
    assert.ok((await doneMarks(w)).includes(`${row[state].channel}  ${row[state].ask}`), `${state}: the mark is written`);
  });
  assert.equal((await doneMarks(w)).length, 2, 'both marks are kept');
});

behavior('inbox/open-refused-while-terminal-busy', 'while the terminal is writing a message or has a picker open, an inbox-open is refused with the terminal\'s reason ("slk is writing a message in the terminal. Send it or press Esc there first." or "slk has a prompt or picker open. Close it there first."); slk and the terminal show what they showed', async (t) => {
  const s = await asked(t);
  const { r, launch, rows } = s;
  await busyTwice(s, async (state) => {
    assert.equal(await r.refused({ type: 'inbox-open', ...pick(rows.launch) }, `the inbox-open of a row in another conversation while the terminal is ${state}`), BUSY[state], `${state}: the open is refused in that state's words`);
    assert.equal(await r.refused({ type: 'inbox-open', ...pick(rows.general) }, `the inbox-open of a row in the conversation slk shows while the terminal is ${state}`), BUSY[state], `${state}: the open of a row in the conversation slk shows is refused too`);
    assert.equal((await inboxRows(r)).length, 2, `${state}: the Inbox keeps its rows`);
  });
  // With the terminal free the same open is taken.
  await r.act({ type: 'inbox-open', ...pick(rows.launch) });
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch once the terminal is free');
});

// One item of Slack's Activity feed: a mention of the reader in a message.
const mention = (channel, m, n) => ({ is_unread: true, is_bot: false, feed_ts: `${1700000000 + n}.000100`, key: `at_user-${channel}-${m.ts}`, item: { type: 'at_user', message: { ts: m.ts, channel, author_user_id: m.user, thread_ts: m.thread_ts || '' } } });

behavior('inbox/feed-read-leaves-terminal-alone', 'when the page has slk read the Activity feed with inbox-fetch and the feed now holds other items in another order, the terminal\'s Activity view shows the list it showed, and its next key (U) acts on the item that was selected; the Inbox shows the mention the read brought, with its text', async (t) => {
  const READ = t.name.match(/inbox-\w+etch/)[0];
  const data = kiosk();
  data.channels[1].messages.push({ from: 'ben', text: '<@U0ANA> the banner is up.' });
  data.channels[0].messages.push({ from: 'cleo', text: '<@U0ANA> bring the keys.' });
  data.channels[0].messages.find((m) => m.replies).replies.push({ from: 'ben', text: '<@U0ANA> sign here, please.' });
  let feed = [];
  let reads = 0;
  const { w, tui, r } = await inTerminal(t, { workspace: data }, (world) =>
    world.slack.answer('activity.feed', () => {
      reads++;
      return { ok: true, items: feed, response_metadata: { next_cursor: '' } };
    }));
  const banner = mention('C0LAUNCH', w.workspace.history('launch')[0], 2);
  const keys = mention('C0GENERAL', w.workspace.history('general')[0], 1);
  const sign = mention('C0GENERAL', w.workspace.channel('general').messages.find((m) => m.text.includes('sign here')), 3);

  // The terminal's Activity view, with its second item selected.
  feed = [banner, keys];
  await tui.keys('C-a');
  await tui.until((screen) => screen.includes('the banner is up.') && screen.includes('bring the keys.'), 'the terminal\'s Activity view with its two items');
  await tui.keys('j');
  const before = await tui.screen();
  assert.ok(!(await r.part('inbox')).includes('sign here, please.'), 'the Inbox does not hold the mention in the thread yet');

  // The feed now holds a third item, first, and the two in the other order.
  feed = [sign, { ...keys, feed_ts: '1700000002.500100' }, banner];
  const had = reads;
  await w.slack.sync();
  const bodies = w.slack.sent('messages.list').length;
  await r.act({ type: READ });
  await until(() => reads === had + 1, 'slk reading the Activity feed for the page');
  await w.slack.until(() => w.slack.sent('messages.list').length > bodies, 'slk reading the messages the feed names');
  await stays(async () => (await tui.screen()) === before, 'the terminal\'s Activity view as it was', 1000);
  const row = await rowOf(r, 'C0GENERAL', 'sign here, please.', w.workspace.history('general').find((m) => m.reply_count || m.thread_ts)?.ts);
  assert.ok(row.words.includes('ben'), `the Inbox shows the mention the read brought, with who wrote it: ${row.words}`);
  assert.equal(await tui.screen(), before, 'the terminal\'s Activity view is as it was once the Inbox shows the read');

  // The next key there acts on the item that was selected.
  await tui.keys('U');
  const marked = await w.slack.until(() => w.slack.requests.find((q) => /^activity\.mark/.test(q.method)), 'slk telling Slack of the mark the U key made');
  assert.deepEqual(JSON.parse(marked.fields.entries).map((e) => e.key), [keys.key], 'U acted on the item the terminal had selected');
});
