// conversation: the question the page asks before it loads an image slk
// holds back, in Chrome, with the reader's keys and clicks and slk gui
// serving.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { served } from './byhand.mjs';

const chrome = chromeForThisFile();

// One grey pixel, a PNG.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mOor68HAAL+AX6E2KOJAAAAAElFTkSuQmCC', 'base64');
const HOST = 'pictures.example';
// A message with one picture hosted outside Slack.
const pictured = (words, name) => ({ from: 'ben', text: words, slack: { blocks: [{ type: 'section', text: { type: 'mrkdwn', text: words } }, { type: 'image', image_url: `https://${HOST}/${name}.png`, alt_text: name }] } });
const BOARD = 'The board outside.';
const BANNER = 'The banner by the door.';
const LIFT = 'The sign by the lift.';
const QUESTION = `Load images? 1 image from ${HOST}. Not hosted by Slack: loading tells that server your IP address and when you read this.`;

behavior('conversation/load-images-ask', 'a click on Load, or I on the selected message, of an image slk holds back opens a question under the message before anything loads: "Load images? 1 image from <host>. Not hosted by Slack: loading tells that server your IP address and when you read this."; another key cancels and loads nothing; y has slk load that image from its host, and the next image from the same host is still held; a has slk load it and every later image from that host without asking', async (t) => {
  const data = kiosk();
  data.channels[0].messages.push(pictured(BOARD, 'board'));
  const { w, app } = await served(t, { workspace: data, hosts: [HOST] });
  await w.slack.answer(HOST, () => w.slack.http(200, { 'Content-Type': 'image/png' }, PIXEL));
  const loaded = () => w.slack.requests.filter((q) => q.host === HOST).map((q) => q.path);
  const page = await chrome.open(w, app);
  const flat = (text) => text.replace(/\s+/g, ' ');
  const heldUnder = async (words) => (await page.buttons()).some((b) => b.label === 'Load' && b.near.includes(words));
  await page.until(async (text) => text.includes(BOARD) && (await heldUnder(BOARD)), '#general with the picture held back and its Load button');
  assert.ok(flat(await page.text()).includes(`Not loaded · from ${HOST}`), 'the held picture\'s line names its host');
  const asks = (words, what) => page.until(async (text) => flat(text).includes(QUESTION) && (await page.buttons()).some((b) => /^Load/.test(b.label) && b.label !== 'Load' && b.near.includes(words)), what);
  const asksNothing = (what) => page.until((text) => !flat(text).includes('Load images?'), what);

  // A click on Load asks first, and a key that answers nothing cancels.
  await page.press('Load', { near: BOARD });
  await asks(BOARD, 'the question under the message after a click on Load');
  await page.key('x');
  await asksNothing('the question closed by a key that answers nothing');
  await stays(() => loaded().length === 0, 'nothing asked of the picture\'s host by the click on Load and the key that cancels', 1000);

  // I on the selected message asks, and y loads that image.
  await page.key('k');
  await page.key('G');
  await page.until(async () => (await page.buttons()).some((b) => b.label === 'React…' && b.near.includes(BOARD)), 'the message with the picture selected');
  await page.key('I');
  await asks(BOARD, 'the question under the message after I');
  assert.deepEqual(loaded(), [], 'nothing is asked of the picture\'s host while the question is open');
  await page.key('y');
  await w.slack.until(() => loaded().length, 'slk asking the picture\'s host after y');
  await page.until(async () => !(await heldUnder(BOARD)), 'the picture no longer held back on the page');
  assert.deepEqual(loaded(), ['/board.png'], 'y has slk load the image the question named, once');

  // The next image from that host is still held; a trusts the host.
  await w.workspace.post('general', pictured(BANNER, 'banner'));
  await page.until(async (text) => text.includes(BANNER) && (await heldUnder(BANNER)), 'the next picture from the same host held back after a y');
  await stays(() => loaded().length === 1, 'nothing more asked of the host for a picture that is held', 800);
  await page.press('Load', { near: BANNER });
  await asks(BANNER, 'the question under the second message');
  await page.key('a');
  await w.slack.until(() => loaded().includes('/banner.png'), 'slk asking the host for the second picture after a');
  await page.until(async () => !(await heldUnder(BANNER)), 'the second picture no longer held back');

  // From then on that host's images load without a question.
  await w.workspace.post('general', pictured(LIFT, 'lift'));
  await w.slack.until(() => loaded().includes('/lift.png'), 'slk loading a later picture from the trusted host without being asked');
  const text = await page.until((s) => s.includes(LIFT), 'the third message on the page');
  assert.ok(!(await heldUnder(LIFT)) && !flat(text).includes('Load images?'), 'the later picture from the trusted host is not held and nothing is asked');
  assert.deepEqual(loaded(), ['/board.png', '/banner.png', '/lift.png'], 'each picture was loaded once, in the order the reader let them');
});
