// A Chrome beside a terminal: the page a terminal's slk serves, opened
// in the file's Chrome.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('a Chrome opens the page of a terminal\'s slk that was started with its page at 127.0.0.1, and the page shows what arrives while the terminal runs', async (t) => {
  const w = await world(t);
  const tui = await w.terminal({ page: '127.0.0.1' });
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');

  const app = await tui.openPage();
  assert.ok(app.wayIn.startsWith(`http://127.0.0.1:${w.page.port}/`), app.wayIn);
  const page = await chrome.open(w, app);
  await page.until((s) => s.includes('The kiosk screens arrive on Thursday.'), '#general with its messages');
  assert.ok((await page.url()).startsWith(`http://127.0.0.1:${w.page.port}/`), await page.url());

  const arriving = 'the crate is at the dock';
  await w.workspace.post('general', { from: 'ben', text: arriving });
  await page.until((s) => s.includes(arriving), 'the message that arrived');
  await tui.until((s) => s.includes(arriving), 'the same message in the terminal');

  // The doctor's lines on the page's port hold for this page too.
  const lines = (await w.examine({ full: false })).lines.filter((l) => l.includes(' page: '));
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => l.startsWith('PASS')), lines.join('\n'));
});

test('a Chrome is not sent to the page of a terminal at localhost, a name it does not resolve, and a terminal\'s page has no other name', async (t) => {
  const w = await world(t);
  await assert.rejects(w.terminal({ page: 'elsewhere.example' }), /page is true \(the terminal's page at localhost, as the launcher names it\) or '127\.0\.0\.1'/);
  const tui = await w.terminal({ page: true });
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');
  const app = await tui.openPage();
  assert.ok(app.wayIn.startsWith(`http://localhost:${w.page.port}/`), app.wayIn);
  await assert.rejects(chrome.open(w, app), /is a terminal's page at localhost, a name a test's Chrome does not resolve/);
});
