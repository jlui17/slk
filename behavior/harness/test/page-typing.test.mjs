// What the page gives a test for typing: the fields a reader could type
// in, by label, with what each holds and where its cursor is; text typed
// where the cursor is; a click that puts the cursor in a field.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('text typed in the page goes to the field that holds the cursor, the field is read back by its label, and Enter sends it to Slack', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  await page.until((s) => /^#general$/m.test(s), '#general');
  const box = async () => (await page.fields()).find((f) => f.label === 'Message #general');
  // A key acts only on a page that has been still for a moment, so i is
  // pressed again until the cursor is in the box.
  const cursorInBox = async (press) => {
    for (const end = Date.now() + 20_000; !(await box())?.cursor; ) {
      assert.ok(Date.now() < end, `the cursor never came into the box. Fields: ${JSON.stringify(await page.fields())}`);
      await press();
      await new Promise((r) => setTimeout(r, 500));
    }
  };

  // The box is there with nothing in it and no cursor: text typed now
  // would be keys to the page, so the door refuses it.
  assert.deepEqual({ text: (await box()).text, cursor: (await box()).cursor }, { text: '', cursor: null });
  await assert.rejects(page.type('lost words'), /no field holds the cursor/);

  await cursorInBox(() => page.key('i'));
  await page.type('The lift is out until noon.');
  assert.deepEqual({ text: (await box()).text, cursor: (await box()).cursor }, { text: 'The lift is out until noon.', cursor: [27, 27] });

  // A key in the field is the field's: Home, then text typed at the start.
  await page.key('Home');
  await page.type('Heads up. ');
  assert.deepEqual({ text: (await box()).text, cursor: (await box()).cursor }, { text: 'Heads up. The lift is out until noon.', cursor: [10, 10] });

  // Esc takes the cursor out and the text stays; a click on the field
  // puts it back.
  await page.key('Escape');
  await page.until(async () => !(await box()).cursor, 'the box without the cursor');
  assert.equal((await box()).text, 'Heads up. The lift is out until noon.');
  await cursorInBox(() => page.pressField('Message #general'));

  await page.key('Enter');
  await w.slack.until(() => w.slack.sent('chat.postMessage').length, 'a chat.postMessage');
  const sent = w.slack.sent('chat.postMessage');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].fields.text, 'Heads up. The lift is out until noon.');
  assert.equal(sent[0].fields.channel, w.workspace.channel('general').id);
  await page.until(async (s) => s.includes('Heads up. The lift is out until noon.') && (await box()).text === '', 'the message in the conversation and the box empty');
});
