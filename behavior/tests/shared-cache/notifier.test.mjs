// 1.4 of the catalogue: one notifier among the slks of a data folder.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, exists, launchBadge } from './seat.mjs';

// notifying makes a world whose slks run a notify command and a status
// command of the test's: each run is written down with the title and
// body, or the unread state, slk gave it.
async function notifying(t) {
  const w = await world(t);
  const notify = await w.recorder('notify');
  const status = await w.recorder('status');
  await w.write(`${w.paths.config}/config.toml`, `[notifications]
enabled = true
on_mention = true
notify_command = '${notify.path} "$SLK_TITLE" "$SLK_BODY"'
status_command = '${status.path} "$SLK_UNREAD" "$SLK_MENTIONS"'
`);
  // ask posts a message in #launch that every slk of tuis would notify
  // for. It answers what the notification's body must end in (the
  // words after the mention: a slk that has just started may name the
  // author and the reader by their ids), and taken, which waits until
  // each slk's badge beside #launch is one more than it was: each has
  // taken the message in.
  const ask = async (words, tuis) => {
    const was = [];
    for (const tui of tuis) was.push(launchBadge(await tui.screen()));
    await w.workspace.post('launch', { from: 'ben', text: `<@${w.workspace.self}> ${words}` });
    const taken = async () => {
      for (const [i, tui] of tuis.entries()) await tui.until((s) => launchBadge(s) === was[i] + 1, `the badge ${was[i] + 1} beside #launch: the slk has taken the message in`);
    };
    return { body: new RegExp(`: @\\S+ ${words}$`), taken };
  };
  // notified checks the notify command's runs so far: one for each of
  // bodies, in order, under the conversation's name.
  const notified = async (bodies) => {
    const calls = await notify.calls();
    assert.equal(calls.length, bodies.length);
    calls.forEach(([title, body], i) => {
      assert.equal(title, 'Kiosk: #launch');
      assert.match(body, bodies[i]);
    });
  };
  return { w, notify, status, ask, notified };
}

async function slks(w, n) {
  const tuis = [];
  for (let i = 0; i < n; i++) tuis.push(await w.terminal());
  for (const tui of tuis) await connected(tui);
  return tuis;
}

behavior('shared-cache/one-notification-per-message-among-slks', 'with three terminal slks on one data folder, notify_command runs once for a message every one of them would notify for, and once for the next: one slk holds notify.lock in the data folder and the others stay quiet', async (t) => {
  const { w, notify, ask, notified } = await notifying(t);
  const tuis = await slks(w, 3);

  const first = await ask('the banner is up', tuis);
  await until(async () => (await notify.calls()).length >= 1, 'a run of the notify command for the first message');
  await first.taken();
  await stays(async () => (await notify.calls()).length === 1, 'one run of the notify command for the first message, with three slks', 1000);
  await notified([first.body]);
  assert.ok(await exists(w, `${w.paths.data}/notify.lock`), 'notify.lock is in the data folder');

  const second = await ask('and the lights too', tuis);
  await until(async () => (await notify.calls()).length >= 2, 'a run of the notify command for the second message');
  await second.taken();
  await stays(async () => (await notify.calls()).length === 2, 'one run of the notify command for the second message, with three slks', 1000);
  await notified([first.body, second.body]);
});

behavior('shared-cache/status-command-run-by-one-slk', 'with two terminal slks on one data folder, status_command runs once when the unread state changes: only the slk that holds notify.lock runs it', async (t) => {
  const { w, status, ask } = await notifying(t);
  const tuis = await slks(w, 2);
  // The runs that say how many mentions are unread: none until a
  // message comes.
  const saying = async (mentions) => (await status.calls()).filter((call) => call[1] === String(mentions)).length;

  const first = await ask('the banner is up', tuis);
  await until(async () => (await saying(1)) >= 1, 'a run of the status command for the new unread message');
  await first.taken();
  await stays(async () => (await saying(1)) === 1, 'one run of the status command for the new unread message, with two slks', 1000);

  const second = await ask('and the lights too', tuis);
  await until(async () => (await saying(2)) >= 1, 'a run of the status command for the second unread message');
  await second.taken();
  await stays(async () => (await saying(2)) === 1, 'one run of the status command for the second unread message, with two slks', 1000);
  assert.deepEqual((await status.calls()).filter((call) => call[1] !== '0'), [['1', '1'], ['1', '2']]);
});

behavior('shared-cache/another-slk-notifies-once-the-notifier-is-gone', 'when the slk that holds notify.lock is killed, the other slk notifies for the next message, and for the one after it', async (t) => {
  const { w, notify, ask, notified } = await notifying(t);
  // The first slk is alone when the first message comes: it notifies,
  // and holds the lock from then on.
  const [holder] = await slks(w, 1);
  const first = await ask('the banner is up', [holder]);
  await until(async () => (await notify.calls()).length === 1, 'the first slk\'s notification');
  await first.taken();
  const [other] = await slks(w, 1);
  // No badge is waited for here: the slk that started wrote Slack's
  // own count of #launch over the cache's, and both slks' badges read
  // the cache, so neither says anything sure about this one message.
  const second = await ask('and the lights too', []);
  await until(async () => (await notify.calls()).length >= 2, 'a notification for the second message, with two slks');
  await stays(async () => (await notify.calls()).length === 2, 'one notification for the second message, with two slks', 1000);

  await holder.stop('KILL');
  const third = await ask('doors at ten', [other]);
  await until(async () => (await notify.calls()).length >= 3, 'the other slk\'s notification once the notifier is gone');
  const fourth = await ask('bring the keys', [other]);
  await until(async () => (await notify.calls()).length >= 4, 'the other slk\'s notification for the message after that');
  await fourth.taken();
  await stays(async () => (await notify.calls()).length === 4, 'one notification a message', 1000);
  await notified([first.body, second.body, third.body, fourth.body]);
});

behavior('shared-cache/lock-that-cannot-be-taken-means-every-slk-notifies', 'in a data folder where notify.lock cannot be opened, every slk notifies for a message: duplicates, never silence', async (t) => {
  const { w, notify, ask, notified } = await notifying(t);
  // A folder sits where the lock file would be.
  await w.exec(['mkdir', '-p', `${w.paths.data}/notify.lock`]);
  const tuis = await slks(w, 2);

  const first = await ask('the banner is up', tuis);
  await first.taken();
  await until(async () => (await notify.calls()).length >= 2, 'a notification from each of the two slks');
  await stays(async () => (await notify.calls()).length === 2, 'two notifications for the one message, one from each slk', 1000);
  await notified([first.body, first.body]);
});
