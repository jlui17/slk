// What the page gives a test for the clipboard: the text the page last
// copied, and a paste of text where the cursor is. The page's clipboard is
// a stand-in it gets before its own scripts run (tools/pagetest/lib.mjs),
// and the Mac's is neither read nor written: the Mac's count of its
// clipboard's changes stands still across each copy here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

// macChanges is how many times the Mac's clipboard has changed, which a
// write by any program on the Mac moves. It is a count: what the
// clipboard holds is not read.
const macChanges = () => Number(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); $.NSPasteboard.generalPasteboard.changeCount'], { encoding: 'utf8' }));

// untouched runs copy, a step in which the page copies, with the Mac's
// count read right before and right after. The person at this Mac may
// copy in the same moment, so a count that moved has the step run again,
// up to three times, each with a text of its own (copy is told which
// time this is): a copy that reached the Mac would move it every time.
async function untouched(what, copy) {
  for (let time = 0; ; time++) {
    const before = macChanges();
    await copy(time);
    if (macChanges() === before) return;
    assert.ok(time < 2, `the Mac's clipboard changed during ${what}, three times out of three: the page's copy reaches it`);
  }
}

test('what the page copies is read back from the test\'s own clipboard, a paste of text goes where the cursor is, and the Mac\'s clipboard does not change', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  const general = w.workspace.history('general'); // newest first
  await page.until((s) => /^#general$/m.test(s) && general.every((m) => s.includes(m.text)), '#general with its messages');
  assert.equal(await page.copied(), '', 'nothing is copied before the page copies');

  // y copies the text of the selected message. The selected message is
  // the one whose bar of buttons shows while the pointer is on none (the
  // bar's last button is labelled "More for this message…"): G
  // selects the newest, k the one above, j the one below. A key acts only
  // on a page that has been still for a moment, so the next key is
  // chosen from what the page shows now, until the copy is there.
  const selected = async () => {
    const near = (await page.buttons()).filter((b) => b.label === 'More for this message…').map((b) => b.near);
    return general.findIndex((m) => near.some((n) => n.includes(m.text)));
  };
  await untouched('the page\'s copy of a message\'s text', async (time) => {
    for (const end = Date.now() + 20_000; (await page.copied()) !== general[time].text; ) {
      const at = await selected();
      assert.ok(Date.now() < end, `the page never copied "${general[time].text}". It copied ${JSON.stringify(await page.copied())}, with message ${at} of the conversation selected (0 is the newest, -1 none). The page shows:\n${await page.text()}`);
      await page.key(at === time ? 'y' : at === -1 ? 'G' : at < time ? 'k' : 'j');
      await new Promise((r) => setTimeout(r, 500));
    }
  });
  // The page was told its write went through, as Chrome tells it.
  await page.until((s) => s.includes('Copied the text'), 'the page\'s word that it copied the text');

  const box = async () => (await page.fields()).find((f) => f.label === 'Message #general');
  const inBox = async () => ({ text: (await box()).text, cursor: (await box()).cursor });
  // With the cursor in no field a paste puts its text nowhere.
  await page.paste('lost words');
  assert.deepEqual(await inBox(), { text: '', cursor: null });

  for (const end = Date.now() + 20_000; !(await box()).cursor; ) {
    assert.ok(Date.now() < end, `the cursor never came into the box. Fields: ${JSON.stringify(await page.fields())}`);
    await page.key('i');
    await new Promise((r) => setTimeout(r, 500));
  }
  // Plain text is left to the browser by the page: it goes in where the
  // cursor is.
  await page.paste('Bring the trolley.');
  assert.deepEqual(await inBox(), { text: 'Bring the trolley.', cursor: [18, 18] });
  // A link pasted over a selection is the page's own edit: the selection
  // becomes the link's words.
  await page.key('Home', { shift: true });
  assert.deepEqual((await box()).cursor, [0, 18]);
  await page.paste('https://kiosk.example/trolley');
  const linked = '[Bring the trolley.](https://kiosk.example/trolley)';
  assert.deepEqual(await inBox(), { text: linked, cursor: [linked.length, linked.length] });

  // ⌘C copies what is selected, to the same clipboard.
  await untouched('⌘C on the box\'s selection', async (time) => {
    if (time) {
      await page.key('End');
      await page.type('!');
    }
    await page.key('Home', { shift: true });
    await page.key('c', { meta: true });
    assert.equal(await page.copied(), linked + '!'.repeat(time));
  });
  // ⌘V and ⌘X would do nothing here, so the door refuses them.
  await assert.rejects(page.key('v', { meta: true }), /page\.paste\(text\)/);
  await assert.rejects(page.key('x', { meta: true }), /no door cuts/);
});
