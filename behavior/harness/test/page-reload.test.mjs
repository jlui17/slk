// What the page gives a test for the browser's reload: the page loaded
// again, with what only the page held gone and what slk holds shown again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('the page is loaded again: a field the reader had opened and typed in is gone, the conversation is shown again, and the new page takes his keys', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  const oldest = 'The kiosk screens arrive on Thursday.';
  await page.until((s) => /^#general$/m.test(s) && s.includes(oldest), '#general with its messages');
  const jump = async () => (await page.fields()).find((f) => f.label.startsWith('Jump to '));
  // A key acts only on a page that has been still for a moment, so
  // Ctrl+P is pressed again until its field is there.
  const openJump = async () => {
    for (const end = Date.now() + 20_000; !(await jump())?.cursor; ) {
      assert.ok(Date.now() < end, `Ctrl+P never brought its field. Fields: ${JSON.stringify(await page.fields())}`);
      await page.key('p', { ctrl: true });
      await new Promise((r) => setTimeout(r, 500));
    }
  };

  await openJump();
  await page.type('lau');
  assert.equal((await jump()).text, 'lau');

  await page.reload();
  const text = await page.text();
  assert.ok(/^#general$/m.test(text) && text.includes(oldest), `the page that was loaded again shows #general with its messages. It shows:\n${text}`);
  assert.equal(await jump(), undefined, 'the field the reader had opened is gone with the page that held it');

  await openJump();
  assert.equal((await jump()).text, '', 'and a field opened on the new page holds nothing');
});
