import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, of, openChannel, statusBar } from './terminal.mjs';

behavior('slack-wire/rejected-socket-backs-off', 'sockets Slack ends right after hello, and a dial it refuses, are each dialed again after a longer wait than the last: between half a second and 1, then 1 and 2, 2 and 4, 4 and 8', async (t) => {
  const w = await world(t);
  const sockets = () => of(w.slack.requests, 'socket');
  // Slack refuses the fourth dial outright.
  let dials = 0;
  await w.slack.answer('socket', () => (++dials === 4 ? w.slack.http(503) : undefined));
  const tui = await w.terminal();

  // Each of the first three sockets is ended as soon as it is open.
  for (const n of [1, 2, 3]) {
    await w.slack.until(() => sockets().length === n && w.slack.openSockets === 1, `socket number ${n}, open`);
    await w.slack.dropSockets();
  }
  await w.slack.until(() => sockets().length === 5, 'the fifth dial, after the one Slack refused', 20_000);
  await connected(tui);

  // From one dial to the next: the wait, and the moment the socket was open.
  const at = sockets().map((s) => s.at);
  const waits = at.slice(1).map((time, i) => time - at[i]);
  const between = [[500, 1000], [1000, 2000], [2000, 4000], [4000, 8000]];
  const grown = waits.every((ms, i) => ms >= between[i][0] && ms <= between[i][1] + 1500);
  assert.ok(grown, `each wait is longer than the one before, between ½ and 1 s, then 1 and 2, 2 and 4, 4 and 8: got ${waits.join(', ')} ms from one dial to the next`);
});

behavior('slack-wire/retry-after-on-error-frame', 'after an error frame that carries retry_after, inside error or at the top, slk dials again no sooner than that many seconds, where its own wait was a second or two', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);

  const frames = [
    { type: 'error', error: { msg: 'Ratelimited', code: 17, retry_after: 5 } },
    { type: 'error', error: { msg: 'Ratelimited', code: 17 }, retry_after: 5 },
  ];
  for (const [i, frame] of frames.entries()) {
    await w.slack.send(frame);
    const closed = Date.now();
    await w.slack.dropSockets();
    const dial = await w.slack.until(() => of(w.slack.requests, 'socket')[i + 1], `dial number ${i + 2}, after the error frame`, 12_000);
    const waited = dial.at - closed;
    assert.ok(waited >= 4800, `slk waits the 5 s of retry_after ${i ? 'at the top of the frame' : 'inside error'} before it dials again, got ${waited} ms`);
    assert.ok(waited < 8000, `and not long after them, got ${waited} ms`);
    await connected(tui);
  }
});

behavior('slack-wire/reconnect-leaves-the-shared-cache-alone', 'a reconnect leaves the cache\'s sync times as they were, and the slk that reconnected asks once for a conversation it synced before the reconnect when that is next opened, and not again after', async (t) => {
  const w = await world(t);
  const launch = w.workspace.channel('launch').id;
  // A read of one message is the pin count's, not the conversation's.
  const fetched = () => of(w.slack.requests, 'conversations.history').filter((r) => r.fields.channel === launch && r.fields.limit !== '1').length;
  const syncedAt = async () => (await w.cache(`select synced_at from channels where id = '${launch}'`))[0]?.synced_at;
  const open = async (name) => {
    await openChannel(tui, name);
    await tui.until((s) => statusBar(s).includes(`#${name}`), `#${name} in front`);
  };
  const tui = await w.terminal();
  await connected(tui);

  await open('launch');
  await w.slack.until(() => fetched() === 1, '#launch, asked for at its first opening');
  const before = await w.slack.until(syncedAt, 'the time #launch was synced, in the cache');
  await open('general');
  await open('launch');
  await stays(() => fetched() === 1, 'no second request for #launch, synced a moment ago', 1000);
  await open('general');

  const counts = of(w.slack.requests, 'client.counts').length;
  await w.slack.dropSockets();
  await w.slack.until(() => of(w.slack.requests, 'client.counts').length === counts + 1, 'the catch-up after the reconnect');
  await connected(tui);
  assert.equal(await syncedAt(), before, 'the cache says #launch was synced when it was, not that it never was');

  await open('launch');
  await w.slack.until(() => fetched() === 2, 'one request for #launch at its next opening, synced before the reconnect');
  await open('general');
  await open('launch');
  await stays(() => fetched() === 2, 'no request for #launch synced after the reconnect', 1000);
});

behavior.todo('slack-wire/silent-socket-ended-after-60s', 'a socket on which Slack has sent nothing for 60 seconds, pongs included, is ended and dialed again', 'needs 60 s of silence on the socket: a real wait of a minute in every run, and again under each mutant');
