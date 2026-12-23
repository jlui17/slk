import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, statusBar } from './terminal.mjs';

// shown waits until the channel shows text under "Only visible to you"
// with its button, and none of gone. A message with a button opens the
// app's prompt over the channel: Escape closes it each time it is up.
async function shown(tui, text, gone, what) {
  let screen = '';
  try {
    return await until(async () => {
      screen = await tui.screen();
      if (statusBar(screen).includes('CONFIRM')) return void (await tui.keys('Escape'));
      return screen.includes(text) && screen.includes('[ Shuffle ]') && !gone.some((old) => screen.includes(old)) && screen;
    }, what, 15_000);
  } catch (e) {
    throw new Error(`${e.message}. The screen:\n${screen}`);
  }
}

behavior('slack-wire/ephemeral-replacement-delivered', 'when an app replaces a message only the reader sees, the new one is shown in place of the one with the same time, with its button, whichever level of the frame says is_ephemeral, and nothing of it is in the cache', async (t) => {
  const w = await world(t);
  // slk asks who the bot is, for the name over its message.
  await w.slack.answer('bots.info', (fields) => ({ ok: true, bot: { id: fields.bot, name: 'giphy', app_id: 'A0GIPHY', deleted: false, icons: {} } }));
  const tui = await w.terminal({ rows: 40 });
  await connected(tui);
  const general = w.workspace.channel('general').id;
  const ts = `${Number(w.workspace.history('general')[0].ts.split('.')[0]) + 60}.000100`;
  const gif = (text) => ({ bot_id: 'B0GIPHY', username: 'giphy', text, ts, attachments: [{ id: 1, callback_id: 'gif', fallback: text, actions: [{ id: '1', name: 'shuffle', text: 'Shuffle', type: 'button', value: 'next' }] }] });
  const [one, two, three] = ['One screen.', 'Two screens.', 'Three screens.'];

  await w.slack.send({ type: 'message', channel: general, is_ephemeral: true, ...gif(one) });
  const first = await shown(tui, one, [], 'the message only the reader sees, with its button');
  assert.match(first, /Only visible/, 'it says only the reader sees it');

  // The app replaces it twice: Slack says is_ephemeral inside message, then at the top.
  await w.slack.send({ type: 'message', subtype: 'message_changed', channel: general, message: { is_ephemeral: true, ...gif(two) } });
  await shown(tui, two, [one], 'the replacement in place of the first, with its button');
  await w.slack.send({ type: 'message', subtype: 'message_changed', channel: general, is_ephemeral: true, message: gif(three) });
  await shown(tui, three, [one, two], 'the second replacement in place of the first one\'s');

  assert.deepEqual(await w.cache(`select ts, text from messages where ts = '${ts}' or text in ('${one}', '${two}', '${three}')`), [], 'the cache holds no row of it');
});
