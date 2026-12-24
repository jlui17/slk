// A test file that asks for a second Chrome gets a second browser of the
// reader's on the same app: its own profile, in by the way in, its own
// page.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();
const other = chromeForThisFile();

test('two Chromes show one app: the cursor the reader puts in one page\'s box is not in the other\'s, and a message sent from one shows in both', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const [first, second] = [await chrome.open(w, app), await other.open(w, app)];
  for (const page of [first, second]) await page.until((s) => /^#general$/m.test(s), '#general');
  const box = async (page) => (await page.fields()).find((f) => f.label === 'Message #general');
  // A key acts only on a page that has been still for a moment, so i is
  // pressed again until the cursor is in the box.
  for (const end = Date.now() + 20_000; !(await box(first))?.cursor; ) {
    assert.ok(Date.now() < end, `the cursor never came into the first page's box. Fields: ${JSON.stringify(await first.fields())}`);
    await first.key('i');
    await new Promise((r) => setTimeout(r, 500));
  }

  // The cursor is one page's: the other page's box has none.
  await first.type('Doors open at nine.');
  assert.equal((await box(first)).text, 'Doors open at nine.');
  assert.equal((await box(second)).cursor, null);

  await first.key('Enter');
  await w.slack.until(() => w.slack.sent('chat.postMessage').length, 'a chat.postMessage');
  assert.equal(w.slack.sent('chat.postMessage').length, 1);
  for (const [name, page] of [['first', first], ['second', second]]) await page.until((s) => s.includes('Doors open at nine.'), `the message in the ${name} page's conversation`);
});
