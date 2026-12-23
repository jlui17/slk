import assert from 'node:assert/strict';
import test from 'node:test';
import { world } from '../world.mjs';
import { saidBy } from '../terminal.mjs';

// The terminal driver and the fake's socket, end to end, as a test of
// the harness: the tests of slk's own behaviors are under behavior/tests.
test('a message Slack sends on the socket shows in the terminal, and a typed message goes to Slack once', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await tui.until((s) => s.includes(w.workspace.history('general')[0].text) && s.includes('Connected'), '#general open and slk connected');

  // Slack says someone posted in the open channel.
  const arriving = 'The courier just called: ten minutes away.';
  await w.workspace.post('general', { from: 'cleo', text: arriving });
  await tui.until((s) => saidBy(s, 'cleo', arriving), `cleo's message, "${arriving}"`);

  // The reader types a message and sends it.
  const typed = 'On my way down.';
  await tui.keys('i');
  await tui.type(typed);
  await tui.keys('Enter');
  // Slack hears of it, and the terminal shows it in the channel under the
  // reader's own name, with the message box empty again.
  await w.slack.until(() => w.slack.sent('chat.postMessage').length, 'a chat.postMessage');
  await tui.until((s) => saidBy(s, 'ana', typed) && s.includes('Message #general'), 'the typed message in the channel under ana\'s name');

  const sent = w.slack.sent('chat.postMessage');
  assert.equal(sent.length, 1, `exactly one chat.postMessage, got ${sent.length}`);
  assert.equal(sent[0].fields.channel, w.workspace.channel('general').id);
  assert.equal(sent[0].fields.text, typed);
  assert.equal(sent[0].fields.thread_ts, undefined, 'sent to the channel, not to a thread');
});
