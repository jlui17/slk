// A modifier pressed and let go alone, in a real Chrome: what the page
// hears of page.key('Shift'), 'Control', 'Meta', 'Alt' and 'CapsLock'.
//
// This file holds its Chrome's driver itself, as chromeForThisFile does
// for a file of an area, to listen in the page with script of its own.
// A file of an area has no such door: it may not load lib.mjs (the
// static check), and page.mjs hands it the page and never the driver.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { openPage, shotsFolder } from '../page.mjs';
import { repo, world } from '../world.mjs';

let b;
let shots;
before(async () => {
  shots = shotsFolder();
  process.env.PAGE_TEST_SHOTS = shots;
  const { browser } = await import(path.join(repo, 'tools/pagetest/lib.mjs'));
  b = await browser({ width: 1400, height: 900, loopbackNames: ['t3slack-agent.localhost'] });
});
after(async () => {
  await b?.cdp('Browser.close').catch(() => {});
  if (shots) fs.rmSync(shots, { recursive: true, force: true });
});

test('a modifier pressed and let go alone reaches the page as one keydown and one keyup with its key and code, and types nothing where the cursor is', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  // Every key event and every event of typing, heard at the window:
  // [type, key or what was typed, code, where on the keyboard, which
  // modifiers it says are down]. The listeners are in the document before
  // the page's scripts, so they hear a key the page's own first listener
  // stops.
  await b.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__behaviorHeard = [];
    for (const type of ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'textInput']) {
      window.addEventListener(type, (e) => window.__behaviorHeard.push([type, e.key ?? e.data ?? '', e.code ?? '', e.location ?? '', ['shiftKey', 'ctrlKey', 'metaKey', 'altKey'].filter((m) => e[m]).join(' ')]), true);
    }`,
  });
  const heard = () => b.js('window.__behaviorHeard.splice(0)');
  const page = await openPage(b, w, app);
  await page.until((s) => /^#general$/m.test(s), '#general');
  await page.pressField('Message #general');
  await page.type('Doors at nine.');
  const box = async () => {
    const { text, cursor } = (await page.fields()).find((f) => f.label === 'Message #general');
    return { text, cursor };
  };
  assert.deepEqual(await box(), { text: 'Doors at nine.', cursor: [14, 14] });

  await heard(); // what the typing above made

  // Each of the five, the others whatever one of them did: what the page
  // heard, and the box after it.
  const got = {};
  for (const key of ['Shift', 'Control', 'Meta', 'Alt', 'CapsLock']) {
    const pressed = await page.key(key).then(() => 'pressed', (e) => `refused: ${e.message.split('\n')[0]}`);
    got[key] = { pressed, heard: await heard(), box: await box() };
  }
  const still = { pressed: 'pressed', box: { text: 'Doors at nine.', cursor: [14, 14] } };
  assert.deepEqual(got, {
    Shift: { ...still, heard: [['keydown', 'Shift', 'ShiftLeft', 1, 'shiftKey'], ['keyup', 'Shift', 'ShiftLeft', 1, '']] },
    Control: { ...still, heard: [['keydown', 'Control', 'ControlLeft', 1, 'ctrlKey'], ['keyup', 'Control', 'ControlLeft', 1, '']] },
    Meta: { ...still, heard: [['keydown', 'Meta', 'MetaLeft', 1, 'metaKey'], ['keyup', 'Meta', 'MetaLeft', 1, '']] },
    Alt: { ...still, heard: [['keydown', 'Alt', 'AltLeft', 1, 'altKey'], ['keyup', 'Alt', 'AltLeft', 1, '']] },
    CapsLock: { ...still, heard: [['keydown', 'CapsLock', 'CapsLock', 0, ''], ['keyup', 'CapsLock', 'CapsLock', 0, '']] },
  });

  // The listening itself is sound: a letter is heard going down, typed
  // and coming up, and stands in the box.
  await page.key('x');
  assert.deepEqual([(await heard()).map(([type, key]) => `${type} ${key}`), (await box()).text], [['keydown x', 'keypress x', 'beforeinput x', 'textInput x', 'input x', 'keyup x'], 'Doors at nine.x']);
});
