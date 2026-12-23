import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, of } from './terminal.mjs';

// openThread opens the thread of #general in slk's terminal and answers
// the world and the terminal: the thread's side is up, with its replies.
async function openThread(t) {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  // The message above the newest holds the thread.
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('# general › Thread') && s.includes('I will bring the mounting kit.'), 'the thread\'s side, with its newest reply');
  await w.slack.until(() => of(w.slack.requests, 'conversations.replies').length === 1, 'the thread\'s replies, asked once at its opening');
  return { w, tui };
}

behavior('slack-wire/reconnect-refetches-the-open-thread', 'when the socket comes back, slk asks once for the open thread\'s replies, and a reply sent while it was down appears', async (t) => {
  const { w, tui } = await openThread(t);
  const parent = w.workspace.history('general')[1];

  // The socket goes; while it is down, ben replies in the thread.
  await w.slack.adjust('event', () => null);
  await w.slack.dropSockets();
  await w.workspace.post('general', { from: 'ben', text: 'The loading dock opens at eight.', thread: parent.ts });
  await w.slack.adjust('event');

  await w.slack.until(() => of(w.slack.requests, 'socket').length === 2, 'the socket, dialed again');
  await tui.until((s) => s.includes('The loading dock opens at eight.'), 'the reply sent while the socket was down');
  await stays(() => of(w.slack.requests, 'conversations.replies').length === 2, 'one conversations.replies for the reconnect, after the one at the opening', 1500);
  assert.equal(of(w.slack.requests, 'conversations.replies')[1].fields.ts, parent.ts, 'for the open thread');
});

behavior('slack-wire/gone-thread-closes', 'when Slack answers the open thread\'s replies with thread_not_found, the thread closes and the conversation is in front', async (t) => {
  const { w, tui } = await openThread(t);

  await w.slack.answer('conversations.replies', () => ({ ok: false, error: 'thread_not_found' }));
  await w.slack.dropSockets();
  await w.slack.until(() => of(w.slack.requests, 'conversations.replies').length === 2, 'the thread\'s replies, asked again after the reconnect');
  const screen = await tui.until((s) => !s.includes('› Thread'), 'the thread\'s side gone');
  assert.match(screen, /Who is on site to sign for the delivery\?/, 'the conversation is in front, with the thread\'s first message in it');
  assert.equal(of(w.slack.requests, 'subscriptions.thread.mark', 'conversations.mark').filter((r) => r.at > of(w.slack.requests, 'conversations.replies')[1].at).length, 0, 'nothing is marked read for it');
});
