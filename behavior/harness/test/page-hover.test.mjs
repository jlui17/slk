// What the page gives a test for a pointer that rests: on the thing that
// shows a text, and on a button, with no press.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('a pointer rested on a message of the page shows that message\'s bar of buttons, on one message at a time, and a pointer rested on a button presses nothing', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  const [oldest, asked] = ['The kiosk screens arrive on Thursday.', 'Who is on site to sign for the delivery?'];
  await page.until((s) => /^#general$/m.test(s) && s.includes(oldest) && s.includes(asked), '#general with its messages');
  // The bar of the message under the pointer has More (its label is
  // "More for this message…"); a message's own
  // text does not show it.
  const more = async (near) => (await page.buttons()).filter((b) => b.label === 'More for this message…' && b.near.includes(near)).length;
  assert.equal(await more(oldest), 0, 'no bar on a message the pointer is not on');

  await page.hover(oldest);
  await page.until(async () => (await more(oldest)) === 1, `More on the message "${oldest}", which the pointer rests on`);
  assert.equal(await more(asked), 0);

  await page.hover(asked);
  await page.until(async () => (await more(asked)) === 1 && (await more(oldest)) === 0, `More on the message "${asked}" and no more on "${oldest}"`);

  // A text two places show, and one none shows, name no place to rest on.
  await assert.rejects(page.hover('general'), /places show "general", not one/);
  await assert.rejects(page.hover('no such words'), /0 places show "no such words", not one/);

  // On a button: the pointer is on the newest message's reaction, so the
  // bar is that message's, and nothing was pressed.
  const newest = w.workspace.history('general')[0].text;
  await page.hoverButton(':eyes:', { near: newest });
  await page.until(async () => (await more(newest)) === 1 && (await more(asked)) === 0, `More on the message "${newest}", whose reaction the pointer rests on`);
  assert.equal(w.slack.sent('reactions.add').length, 0, 'a pointer that rests presses nothing');
  assert.equal((await page.buttons()).find((b) => b.label === ':eyes:' && b.near.includes(newest)).pressed, false);
});
