// What the fake Slack tells a test of a request slk made and Slack has
// not answered yet: it is listed as asked at once, and as sent only when
// its answer has gone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { world } from '../world.mjs';

test('a request whose answer the test holds back is listed as asked while it waits and as sent once it is answered, and a failed wait names it', async (t) => {
  const w = await world(t);
  let letGo;
  const held = new Promise((r) => (letGo = r));
  await w.slack.answer('conversations.history', async () => { await held; });
  try {
    const tui = await w.terminal();
    const asked = await w.slack.until(() => w.slack.asked('conversations.history')[0], 'slk asking for the channel\'s messages');
    assert.equal(asked.fields.channel, w.workspace.channel('general').id);
    assert.equal(w.slack.sent('conversations.history').length, 0, 'not sent, in the harness\'s word, until it is answered');
    assert.ok(w.slack.asked().length > w.slack.requests.length, 'every request made is asked; the answered ones are fewer by the one held');
    await assert.rejects(w.slack.until(() => false, 'nothing', 50), /asked and not yet answered: conversations\.history$/m);

    letGo();
    await w.slack.until(() => w.slack.sent('conversations.history').length === 1, 'the answer gone');
    assert.equal(w.slack.asked('conversations.history').length, 1, 'answered, it is still one request');
    await tui.until((s) => s.includes(w.workspace.history('general')[0].text), 'the channel\'s messages on screen');
    await w.slack.sync();
    assert.equal(w.slack.asked().length, w.slack.requests.length, 'with nothing held, every request asked is answered');
  } finally {
    letGo();
  }
});
