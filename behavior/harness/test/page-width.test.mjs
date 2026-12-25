// What the page gives a test for the window's size: a width and a height
// set while the page is open.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile({ width: 1400, height: 900 });

test('the window of the page is made narrower and wider while it is open, and what the page shows is laid out in the width it has', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  const oldest = 'The kiosk screens arrive on Thursday.';
  await page.until((s) => /^#general$/m.test(s) && s.includes(oldest), '#general with its messages');
  // The bar of the message under the pointer sits at the message's right
  // end: in a window 1400 wide that is right of 1000.
  const more = async () => (await page.buttons()).find((b) => b.label === 'More for this message…' && b.near.includes(oldest));
  const furthest = async () => Math.max(...(await page.buttons()).map((b) => b.x));
  await page.hover(oldest);
  await page.until(async () => (await more())?.x > 1000, 'More on the message under the pointer, right of 1000 in a window 1400 wide');

  await page.size(700, 900);
  await page.until(async (s) => s.includes(oldest) && (await furthest()) < 700, 'the conversation with every button left of 700, in a window 700 wide');

  await page.size(1400, 900);
  await page.hover(oldest);
  await page.until(async () => (await more())?.x > 1000, 'More right of 1000 again, in a window 1400 wide again');
});
