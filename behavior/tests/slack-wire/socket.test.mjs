import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, of, statusBar } from './terminal.mjs';

behavior('slack-wire/socket-closed-before-redial', 'after a frame it cannot read, slk closes its end of the socket before it dials again: Slack never holds two', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  assert.equal(w.slack.openSockets, 1);

  for (const round of [2, 3]) {
    // A frame with a reserved bit set, which no client can read.
    await w.slack.sendBytes('c100');
    await w.slack.until(() => of(w.slack.requests, 'socket').length === round, `socket number ${round}, after the frame slk cannot read`);
    await connected(tui);
  }
  assert.equal(w.slack.mostSockets, 1, `Slack never held more than one socket of this slk, got ${w.slack.mostSockets} sockets open at once`);
  await stays(() => w.slack.openSockets === 1, 'one open socket', 1000);
});

behavior('slack-wire/reconnect-countdown-shown', 'while it waits to dial again the status bar says "Reconnecting in Ns", counting down, with the try\'s number from the second on, and "Connected" at hello', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);

  // Slack refuses every new socket, and ends the one that is open.
  await w.slack.answer('socket', () => w.slack.http(503));
  await w.slack.dropSockets();
  await tui.until((s) => /⟳ Reconnecting in \d+s/.test(statusBar(s)), '"⟳ Reconnecting in Ns" in the status bar');

  // By the fourth try the wait is two seconds or more: the number counts down.
  const seen = new Set();
  await tui.until((s) => {
    const m = statusBar(s).match(/⟳ Reconnecting in (\d+)s \(try (\d+)\)/);
    if (m) seen.add(`${m[2]}:${m[1]}`);
    return [...seen].some((at) => {
      const [attempt, seconds] = at.split(':').map(Number);
      return attempt >= 2 && seen.has(`${attempt}:${seconds + 1}`);
    });
  }, 'a wait that counts down by a second, in a try numbered 2 or more ("⟳ Reconnecting in Ns (try N)")', 40_000);

  await w.slack.answer('socket');
  const screen = await tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" once Slack says hello', 40_000);
  assert.doesNotMatch(statusBar(screen), /Reconnecting/);
});

behavior('slack-wire/reload-reconnects-now', 'Ctrl+R closes the socket and dials again at once, says "Reloading connections…", and asks Slack again for the unread counts and the open channel\'s messages', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  await w.slack.until(() => of(w.slack.requests, 'conversations.history').length === 1, 'the open channel\'s messages, at the boot');
  const before = w.slack.requests.length;
  const since = () => w.slack.requests.slice(before);

  await tui.keys('C-r');
  await tui.until((s) => statusBar(s).includes('Reloading connections…'), 'the notice "Reloading connections…"');
  await w.slack.until(() => of(since(), 'socket').length === 1, 'a new socket');
  await w.slack.until(() => of(since(), 'client.counts').length === 1 && of(since(), 'conversations.history').length === 1, 'the unread counts and the open channel\'s messages, asked again');
  await connected(tui);
  assert.equal(w.slack.openSockets, 1, 'the old socket is closed');
  assert.equal(of(since(), 'conversations.history')[0].fields.channel, w.workspace.channel('general').id, 'the open channel\'s messages');
  assert.doesNotMatch(statusBar(await tui.screen()), /Reconnecting in/, 'no countdown for it');
});

behavior('slack-wire/keepalive-ping', 'on a quiet socket slk sends {"type":"ping","id":1} between 15 and 25 seconds after it opened, and the pong keeps the socket up', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  const opened = of(w.slack.requests, 'socket')[0].at;

  const ping = await w.slack.until(() => w.slack.frames.find((f) => f.type === 'ping'), 'a ping on the socket', 27_000);
  const after = Date.now() - opened;
  assert.equal(ping.id, 1, 'the first ping is number 1');
  assert.ok(after >= 15_000, `no ping sooner than 15 s after the socket opened, got one after ${after} ms`);
  assert.deepEqual(w.slack.frames.filter((f) => f.type === 'ping').length, 1);
  await stays(() => w.slack.openSockets === 1 && of(w.slack.requests, 'socket').length === 1, 'the one socket, after the pong', 1000);
});

behavior.todo('slack-wire/healthy-socket-redials-fast', 'a socket that stayed up 60 seconds or more is dialed again within a second when it drops, as a first try', 'needs a socket that has been up for a minute: a real wait of 60 s in every run, and again under each mutant');
