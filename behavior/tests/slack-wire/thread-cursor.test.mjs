import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';
import { connected, of } from './terminal.mjs';

const DOOR = ['The side door.', 'It is locked until nine.', 'Then the front one.'];

behavior('slack-wire/thread-read-cursor-cache', 'a thread_marked frame puts the thread\'s read time into the cache\'s thread_subscriptions, and the thread\'s "new" line is drawn after the reply read to when it is next opened', async (t) => {
  const data = kiosk();
  data.channels[0].messages.push({ from: 'cleo', text: 'Which door do we use?', replies: DOOR.map((text, i) => ({ from: i === 1 ? 'cleo' : 'ben', text })) });
  const w = await world(t, { workspace: data });
  const general = w.workspace.channel('general').id;
  const root = w.workspace.history('general')[0];
  const replies = w.workspace.thread('general', root.ts).slice(1);
  // The thread's first message says nothing of the reader's place here: the frame alone does.
  await w.slack.adjust('conversations.replies', (all) => ({ ...all, messages: all.messages.map(({ last_read, subscribed, ...m }) => m) }));
  const tui = await w.terminal({ rows: 40 });
  await connected(tui);
  const row = () => w.cache(`select thread_ts, last_read, active from thread_subscriptions where channel_id = '${general}' and thread_ts = '${root.ts}'`);
  assert.deepEqual(await row(), [], 'no row for the thread before Slack says where the reader is');

  await w.slack.send({ type: 'thread_marked', subscription: { type: 'thread', channel: general, thread_ts: root.ts, date_create: root.ts.split('.')[0], active: true, last_read: replies[0].ts } });
  await w.slack.until(async () => (await row()).length, 'the thread\'s row in thread_subscriptions');
  assert.deepEqual(await row(), [{ thread_ts: root.ts, last_read: replies[0].ts, active: 1 }], 'with the read time the frame named');

  // The newest message of #general holds the thread.
  await tui.keys('Enter');
  await tui.until((s) => {
    const lines = s.split('\n');
    const [read, line, unread] = [DOOR[0], '── new', DOOR[1]].map((mark) => lines.findIndex((l) => l.includes(mark)));
    return s.includes('# general › Thread') && read >= 0 && read < line && line < unread;
  }, 'the thread with its "new" line after the reply read to and before the next');
  assert.equal(of(w.slack.requests, 'conversations.replies').length, 1);
});
