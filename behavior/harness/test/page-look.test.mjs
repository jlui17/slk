// What the page gives a test for its look: the slk look or the T3 look,
// chosen before the page opens.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('a page opens in the look the test asks for, and with none asked in the look slk has: its own first look, then the one a page chose last', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const general = (s) => /^#general$/m.test(s) && s.includes('The kiosk screens arrive on Thursday.');
  // The T3 look's list of pinned threads, which the slk look does not show.
  const pinned = 'Nothing pinned yet';
  const t3 = (page) => page.until((s) => general(s) && s.includes(pinned), '#general in the T3 look, with its pinned list');
  const slk = (page) => page.until((s) => general(s) && !s.includes(pinned), '#general in the slk look, with no pinned list');

  // None asked in a new world: the page's own first look.
  await t3(await chrome.open(w, app));
  await slk(await chrome.open(w, app, { look: 'slk' }));
  // None asked: the look slk has, which the page before chose.
  await slk(await chrome.open(w, app));
  const page = await chrome.open(w, app, { look: 't3' });
  await t3(page);
  // The reader's own switch is slk's look too: the next page with no
  // look asked opens in it.
  await page.key('e', { ctrl: true });
  await slk(page);
  await slk(await chrome.open(w, app));

  await assert.rejects(chrome.open(w, app, { look: 'dusk' }), /^Error: look is 'slk' or 't3', the page's two looks, or left out for the look slk has, not "dusk"$/);
});
