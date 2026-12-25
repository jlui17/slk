// What the page gives a test for a file: one picked in the dialog a
// button opens, one in a paste, one dropped. A file is a name and its
// text; the door takes no path.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('a file picked with the box\'s Attach button, one pasted and one dropped each stand in the box by name; a drop where the page takes none drops nothing, and a press that opens no file dialog picks nothing', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  await page.until((s) => /^#general$/m.test(s) && s.includes('The kiosk screens arrive on Thursday.'), '#general with its messages');
  await page.pressField('Message #general');

  await page.pick('Attach a file', [{ name: 'floor-plan.txt', text: 'the kiosk stands by the east door\n' }]);
  await page.until((s) => s.includes('floor-plan.txt'), 'the picked file in the box');

  await page.pressField('Message #general');
  await page.pasteFiles([{ name: 'delivery-note.txt', text: 'two crates, signed for at nine\n' }]);
  await page.until((s) => s.includes('delivery-note.txt') && s.includes('floor-plan.txt'), 'the pasted file beside the picked one');

  await page.drop([{ name: 'mounting-kit.txt', text: 'four brackets\n' }, { name: 'cables.txt', text: 'two of three metres\n' }], 'The kiosk screens arrive on Thursday.');
  await page.until((s) => ['floor-plan.txt', 'delivery-note.txt', 'mounting-kit.txt', 'cables.txt'].every((name) => s.includes(name)), 'the two dropped files beside the others');

  // A drop where the page takes none (the list of channels): nothing is
  // dropped, and it says so.
  await assert.rejects(page.drop([{ name: 'never-dropped.txt', text: '' }], 'launch'), /^Error: the page took no drop at "launch": nothing was dropped$/);
  assert.ok(!(await page.text()).includes('never-dropped.txt'));

  // A button that opens no file dialog: nothing is picked, and it says so.
  await page.hover('The kiosk screens arrive on Thursday.');
  await assert.rejects(page.pick('More for this message…', [{ name: 'never.txt', text: '' }], { near: 'The kiosk screens arrive on Thursday.' }), /^Error: the press on "More for this message…" opened no file dialog: nothing was picked$/);
  assert.ok(!(await page.text()).includes('never.txt'));
});
