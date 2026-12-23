// The entries of group D of tui-reading that show at a paste: a picture
// pasted into the message box, the keys of its thumbnail row, and a
// paste from a clipboard that is slow to read (drawn-clipboard.mjs).
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { channelPane, keepsDrafts, kioskWith, settled } from './drawn-screen.mjs';
import { DIAGONAL, STRIPES } from './drawn-pictures.mjs';
import { clipboard } from './drawn-clipboard.mjs';

const MESSAGES = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
// Two pictures larger than a thumbnail may be drawn: 800 by 100 pixels
// and 100 by 400, each blue on its left half and yellow on its right.
const WIDE = 'iVBORw0KGgoAAAANSUhEUgAAAyAAAABkCAIAAADxM8PYAAACGklEQVR42u3WQQkAMAzAwPhXN0etiX0KB6chpBqAE+YFcEKSDRgsAIMFGCwAgwVgsACDBWCwAAwWYLAADBaAwQIMFoDBAjBYgMECMFgABgswWAAGC8BgAQYLwGABGCzAYAEYLMBgARgsAIMFGCwAgwVgsACDBWCwAAwWYLAADBaAwQIMFoDBAjBYgMECMFgABgswWAAGC8BgAQYLwGABSDZgsAAMFmCwAAwWgMECDBaAwQIwWIDBAjBYAAYLMFgABgvAYAEGC8BgARgswGABGCwAgwUYLACDBWCwAIMFYLAAgwVgsAAMFmCwAAwWgMECDBaAwQIwWIDBAjBYAAYLMFgABgvAYAEGC8BgARgswGABGCwAgwUYLACDBWCwAIMFYLAAgwVgsAAMFmCwAAwWgMECDBaAwQIwWIDBAjBYAAYLMFgABgvAYAEGC8BgARgswGABGCwAgwUYLACDBRgsAIMFYLAAgwVgsAAMFmCwAAwWgMECDBaAwQIwWIDBAjBYAAYLMFgABgvAYAEGC8BgARgswGABGCwAgwUYLACDBRgsAIMFYLAAgwVgsAAMFmCwAAwWgMECDBaAwQIwWIDBAjBYAAYLMFgABgvAYAEGC8BgARgswGABGCzAYAEYLACDBRgsAIMFYLAAgwVgsAAMFmCwAAwWgMECDBaAwQIwWIDBAjBYAAYLMFgABgvAYAEGC8BgARgswGAB/LbIKFUrlrGAyAAAAABJRU5ErkJggg==';
const TALL = 'iVBORw0KGgoAAAANSUhEUgAAAGQAAAGQCAIAAADX9FK4AAACLElEQVR42u3QQQ0AMAgAsfOvbo5Axng0qYJWc9C8DkqWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUuWLFmyZMmSJUvWbwu6gSqWwyEw9gAAAABJRU5ErkJggg==';

// thumbnails is the pasted pictures drawn above a pane's message box:
// each as { column, width, rows }, left to right, from the runs of half
// blocks (▀) on the pane's rows.
function thumbnails(pane) {
  const found = new Map();
  for (const row of pane.rows) for (const m of row.matchAll(/▀+/g)) {
    const at = found.get(m.index) || { column: m.index, width: m[0].length, rows: 0 };
    at.rows++;
    found.set(m.index, at);
  }
  return [...found.values()].sort((a, b) => a.column - b.column);
}
// chips counts the attachment chips of a screen: one 📎 a file.
const chips = (screen) => screen.split('📎').length - 1;
// The status bar names the mode: INSERT while a box has the keys.
const writing = (s) => /^ *INSERT /m.test(s);
// The hint beside the thumbnails: one while the keys are the text's,
// another while a thumbnail has them.
const TO_SELECT = '↑ select';
const SELECTED = 'enter view · ⌫ remove · esc back';

// pasting starts slk on #general with a clipboard that holds `held`,
// and a Slack that takes a draft and an upload (the fake has neither).
// People's pictures are off: they are half blocks too, and here every
// half block on screen is a pasted picture's.
async function pasting(t, held) {
  const w = await world(t, { workspace: kioskWith(MESSAGES), config: { 'config.toml': '[appearance]\nshow_avatars = false\n' } });
  await keepsDrafts(w);
  let files = 0;
  await w.slack.answer('files.getUploadURLExternal', () => ({ ok: true, file_id: `F0FILE${++files}`, upload_url: `https://files.slack.com/upload/v1/F0FILE${files}` }));
  await w.slack.answer('files.slack.com', () => w.slack.http(200, { 'Content-Type': 'text/plain' }, 'OK'));
  await w.slack.answer('files.completeUploadExternal', (f) => ({ ok: true, files: JSON.parse(f.files) }));
  const clip = await clipboard(w, held);
  const tui = await w.terminal({ cols: 160, rows: 48, env: clip.env });
  const screen = await settled(tui, 'arrive on Thursday.');
  assert.ok(!screen.includes('▀') && chips(screen) === 0, 'no picture and no attachment is on screen before a paste');
  return { w, tui, clip };
}
// sentToSlack counts what slk sent Slack that posts a message or a file.
const sentToSlack = (w) => w.slack.requests.filter((r) => ['chat.postMessage', 'files.getUploadURLExternal', 'files.completeUploadExternal'].includes(r.method)).length;

behavior('tui-reading/pasted-pictures-show-above-the-box', 'a picture pasted into a message box shows as a thumbnail in a row above the attachment chips, one per pasted picture side by side, at most 8 rows and 32 cells each, and the row is gone once the attachment is removed or the message is sent', async (t) => {
  const { w, tui, clip } = await pasting(t, { picture: WIDE });
  await tui.keys('i');
  await tui.keys('C-v');
  const one = await tui.until((s) => s.includes('▀') && chips(s) === 1, 'the pasted picture as a thumbnail, with its attachment chip');
  const pane = channelPane(one);
  const rowsOf = (p, what) => p.rows.map((r, i) => (r.includes(what) ? i : -1)).filter((i) => i >= 0);
  assert.ok(Math.min(...rowsOf(pane, '▀')) > rowsOf(pane, 'arrive on Thursday.')[0] && Math.max(...rowsOf(pane, '▀')) < rowsOf(pane, '📎')[0], 'the thumbnail is under the messages and above the attachment chip');
  assert.ok(pane.rows.slice(rowsOf(pane, '📎')[0] + 1).every((r) => r.trimStart().startsWith('▌')), 'and the chip is right above the box');
  const [wide] = thumbnails(pane);
  assert.ok(thumbnails(pane).length === 1 && wide.width === 32 && wide.rows <= 8, `a picture 800 pixels wide is drawn 32 cells wide, no wider, and at most 8 rows tall. It is ${wide.width} cells by ${wide.rows} rows`);

  await clip.holds({ picture: TALL });
  await tui.keys('C-v');
  const two = channelPane(await tui.until((s) => chips(s) === 2 && thumbnails(channelPane(s)).length === 2, 'a second thumbnail beside the first, and a second chip'));
  const [first, tall] = thumbnails(two);
  assert.deepEqual([first.column, first.width, first.rows], [wide.column, wide.width, wide.rows], 'the first thumbnail stays as it was');
  assert.ok(tall.column > first.column + first.width && tall.rows === 8 && tall.width <= 32, `a picture 400 pixels tall is drawn 8 rows tall, no taller, beside the first. It is ${tall.width} cells by ${tall.rows} rows, at cell ${tall.column}`);
  assert.ok(Math.max(...rowsOf(two, '▀')) < rowsOf(two, '📎')[0], 'the row of thumbnails is above the chips');

  // Removed: each picture goes with its thumbnail, and the row with the last.
  await tui.keys('Up');
  await tui.until((s) => s.includes(SELECTED), 'the last thumbnail selected');
  await tui.keys('BSpace');
  const left = channelPane(await tui.until((s) => chips(s) === 1, 'one attachment chip, the second picture removed'));
  assert.deepEqual(thumbnails(left).map((p) => p.width), [32], 'the removed picture\'s thumbnail is gone, and the other stays');
  await tui.keys('BSpace');
  const none = await tui.until((s) => chips(s) === 0, 'no attachment chip, both pictures removed');
  assert.ok(!none.includes('▀') && !none.includes(TO_SELECT) && !none.includes(SELECTED), 'the row of thumbnails is gone once the attachments are removed');

  // Sent: the row goes with the message.
  await tui.keys('C-v');
  await tui.until((s) => s.includes('▀') && chips(s) === 1, 'a thumbnail again, after another paste');
  await tui.type('Here is the floor plan.');
  await tui.until((s) => s.includes('Here is the floor plan.'), 'the caption in the box');
  await tui.keys('Enter');
  await w.slack.until(() => w.slack.sent('files.completeUploadExternal').length, 'the picture shared with Slack (files.completeUploadExternal)');
  await tui.until((s) => !s.includes('▀') && chips(s) === 0, 'the row of thumbnails gone once the message is sent');
});

behavior('tui-reading/thumbnail-row-takes-the-keys', 'with pasted pictures in the message box, Up from the first row of text selects the last thumbnail, and while one is selected every key belongs to the row: Left and Right move, Enter shows the picture and sends nothing, Backspace removes it, Down or Esc goes back to the text', async (t) => {
  const { w, tui, clip } = await pasting(t, { picture: WIDE });
  await tui.keys('i');
  await tui.type('Look');
  await tui.keys('C-v');
  await tui.until((s) => chips(s) === 1, 'the first picture attached');
  await clip.holds({ picture: TALL });
  await tui.keys('C-v');
  const pasted = await tui.until((s) => chips(s) === 2 && thumbnails(channelPane(s)).length === 2, 'two thumbnails above the box');
  assert.ok(pasted.includes(TO_SELECT) && !pasted.includes('▸'), 'while the keys are the text\'s the hint reads "↑ select" and no thumbnail is marked');
  // selected is which thumbnail the mark ▸ stands before, counted from 0.
  const selected = (s) => {
    const pane = channelPane(s);
    const row = pane.rows.find((r) => r.includes('▸') && r.includes('▀'));
    return row === undefined ? -1 : thumbnails(pane).findIndex((p) => p.column === row.indexOf('▸') + 1);
  };

  await tui.keys('Up');
  const up = await tui.until((s) => s.includes(SELECTED), 'the hint "enter view · ⌫ remove · esc back" after Up from the first row of text');
  assert.equal(selected(up), 1, 'Up selects the last thumbnail, marked ▸');
  await tui.keys('Left');
  await tui.until((s) => selected(s) === 0, 'the mark on the first thumbnail after Left');
  await tui.keys('Left');
  await tui.keys('Right');
  await tui.until((s) => selected(s) === 1, 'the mark on the last thumbnail after Left at the first one, which stops there, and Right');
  // A key that is none of the row's does nothing, and is not typed.
  await tui.keys('q');

  // Enter shows the picture, and sends nothing.
  await tui.keys('Enter');
  const shown = await tui.until((s) => s.includes('Esc/q close'), 'the picture shown full screen after Enter on its thumbnail');
  assert.match(shown, /slk-paste-\S+\.png {2}• {2}100x400/, 'the picture shown is the selected one, 100 by 400 pixels');
  await tui.keys('Escape');
  const back = await tui.until((s) => !s.includes('Esc/q close') && s.includes(SELECTED), 'the box again, a thumbnail still selected, once the full-screen view is closed');
  assert.equal(selected(back), 1, 'closing the view returns to the same thumbnail');
  assert.ok(chips(back) === 2 && /▌ +Look +┃/.test(back), 'both pictures are still attached, and the text is as it was: "q" was not typed');
  assert.equal(sentToSlack(w), 0, 'Enter on a thumbnail sent Slack no message and no file');

  // Backspace removes the selected picture and selects the one before.
  await tui.keys('BSpace');
  const removed = await tui.until((s) => chips(s) === 1, 'one attachment chip after Backspace on a thumbnail');
  assert.deepEqual([thumbnails(channelPane(removed)).map((p) => p.width), selected(removed)], [[32], 0], 'the selected picture is removed, and the one before it is selected');
  assert.match(removed, /▌ +Look +┃/, 'Backspace took no character of the text');

  // Down goes back to the text, and so does Esc: the box keeps the keys.
  await tui.keys('Down');
  await tui.until((s) => s.includes(TO_SELECT) && selected(s) === -1, 'the hint "↑ select" and no mark, after Down');
  await tui.type('!');
  await tui.until((s) => /▌ +Look! +┃/.test(s), 'the text taking the keys again: "Look!"');
  await tui.keys('Up');
  await tui.until((s) => selected(s) === 0, 'the thumbnail selected again by Up');
  await tui.keys('Escape');
  const after = await tui.until((s) => s.includes(TO_SELECT) && selected(s) === -1, 'the hint "↑ select" and no mark, after Esc');
  assert.ok(writing(after) && chips(after) === 1, 'Esc on a thumbnail goes back to the text: the box still has the keys and the picture');
  assert.equal(sentToSlack(w), 0, 'and no key of the row sent Slack a message or a file');
});

behavior('tui-reading/slow-paste-does-not-freeze-the-keys', 'while a slow clipboard reader is read, the status bar says "Pasting from clipboard…" at once and slk keeps reading keys; a second paste meanwhile is dropped, and a read that lands after the user left insert mode is dropped', async (t) => {
  // The clipboard takes 3 seconds to answer.
  const { tui, clip } = await pasting(t, { picture: DIAGONAL, wait: 3 });
  const reads = async (what) => (await clip.log()).filter((l) => l === what).length;

  // A read that lands after the reader left the box.
  await tui.keys('i');
  await tui.keys('C-v');
  await tui.until((s) => s.includes('Pasting from clipboard…'), 'the status bar saying "Pasting from clipboard…" while the clipboard is read');
  await tui.keys('Escape');
  await tui.until((s) => !writing(s) && s.includes('Pasting from clipboard…'), 'the box left while the clipboard is still being read');
  await until(async () => (await reads('answered /image')) === 1, 'the clipboard\'s answer, with the picture');
  const landed = await tui.until((s) => !s.includes('Pasting from clipboard…'), 'the status gone once the read landed');
  assert.ok(!landed.includes('▀') && chips(landed) === 0, 'a read that lands after the reader left insert mode attaches nothing');
  await tui.keys('i');
  const again = await tui.until(writing, 'the box focused again');
  assert.ok(!again.includes('▀') && chips(again) === 0, 'and the box holds no picture when the reader comes back to it');

  // A read in flight: the keys are read, and a second paste is dropped.
  await tui.keys('C-v');
  await tui.until((s) => s.includes('Pasting from clipboard…'), 'the status bar saying "Pasting from clipboard…" for the next paste');
  await tui.type('still typing');
  await tui.keys('C-v');
  await tui.type('.');
  const during = await tui.until((s) => s.includes('still typing.'), 'what was typed while the clipboard is read, in the box');
  assert.ok(during.includes('Pasting from clipboard…') && !during.includes('▀'), 'slk read the keys while the clipboard was still being read');
  const pasted = await tui.until((s) => s.includes('▀') && !s.includes('Pasting from clipboard…'), 'the picture attached and the status gone, once the read landed');
  assert.equal(chips(pasted), 1, 'the picture is attached once');
  assert.equal(await reads('asked /image'), 2, 'the clipboard was read once for each of the two pastes slk took: the paste pressed while one was being read was dropped');
  await stays(async () => chips(await tui.screen()) === 1, 'one attached picture', 500);
});
