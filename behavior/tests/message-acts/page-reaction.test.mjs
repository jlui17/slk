import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';

const chrome = chromeForThisFile();

behavior('message-acts/react-click-adds-or-takes-off', 'a click on a reaction someone else left adds the reader\'s own: Slack gets one reactions.add, and the page counts it and marks it as his', async (t) => {
  const w = await world(t);
  const general = w.workspace.channel('general');
  const newest = w.workspace.history('general')[0];
  const author = w.workspace.user(newest.user).name;
  const app = await w.gui();
  const page = await chrome.open(w, app);

  // The page shows the channel list and the open channel's newest message
  // under its author's name.
  const text = await page.until((s) => s.includes(`${author}\n\n${newest.text}\n`) && /^launch$/m.test(s), `#general with ${author}'s "${newest.text}", and #launch in the list`);
  assert.match(text, /^#general$/m, 'the open channel is named');
  assert.match(text, /^general$/m, 'the channel list names general');

  // cleo reacted with :eyes:. The reader clicks that reaction to add his own.
  const eyes = async () => (await page.buttons()).find((c) => c.label === ':eyes:' && c.near.includes(newest.text));
  assert.deepEqual({ text: (await eyes()).text, pressed: (await eyes()).pressed }, { text: '👀\n1', pressed: false });
  await page.press(':eyes:', { near: newest.text });

  // Slack hears of it, and the page counts two, his among them.
  await w.slack.until(() => w.slack.sent('reactions.add').length, 'a reactions.add');
  await page.until(async () => (await eyes())?.pressed && (await eyes()).text === '👀\n2\nyou', 'the :eyes: reaction pressed, counting two, marked "you"');

  const sent = w.slack.sent('reactions.add');
  assert.equal(sent.length, 1, `exactly one reactions.add, got ${sent.length}`);
  assert.equal(sent[0].fields.channel, general.id);
  assert.equal(sent[0].fields.timestamp, newest.ts);
  assert.equal(sent[0].fields.name, 'eyes');
});
