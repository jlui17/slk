// list: New message with two people picked, in Chrome, with the reader's
// keys and slk gui serving.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { served, shows } from './byhand.mjs';

const chrome = chromeForThisFile();

behavior('list/new-message-group-needs-the-open-button', 'in New message with two people picked, Enter in the field only moves the keyboard to the Open button, which names both, and asks slk and Slack nothing; Esc there puts the cursor back in the field; Enter on the button has Slack asked once for the group message with those two people, and the picker closes once slk shows it', async (t) => {
  const { w, app, r } = await served(t);
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes('Reminder: the floor plan'), '#general');
  const opens = () => w.slack.sent('conversations.open').map((q) => String(q.fields.users).split(',').sort().join(','));
  const inField = async () => (await page.fields()).some((f) => f.label === 'Find a person' && f.cursor);
  const picked = async () => (await page.buttons()).filter((b) => /^Remove /.test(b.label)).map((b) => b.label).sort();
  const openButton = async () => (await page.buttons()).find((b) => /^Open a group message with /.test(b.text) || /^Open a group message with /.test(b.label));
  const hint = async (label) => (await page.buttons()).some((b) => b.label === label);

  // He opens New message and picks the two people slk offers.
  await page.press('New message');
  await page.until(async (text) => (await inField()) && text.includes('ben') && text.includes('cleo'), 'New message open, the cursor in its field, offering ben and cleo');
  await page.key('Tab');
  await page.until(async () => (await picked()).length === 1, 'one person picked by Tab');
  await page.key('ArrowDown');
  await page.key('Tab');
  await page.until(async () => (await picked()).join() === 'Remove ben,Remove cleo', 'ben and cleo picked');
  const button = await until(openButton, 'the Open button naming both');
  assert.match(`${button.label} ${button.text}`, /Open a group message with (ben and cleo|cleo and ben)/, 'the Open button names everyone picked');
  const sent = (await r.outcomes()).length;

  // Enter in the field only moves to the Open button.
  await page.key('Enter');
  await stays(async () => (await r.outcomes()).length === sent && opens().length === 0, 'nothing sent to slk and no conversation asked of Slack by the first Enter', 1000);
  await page.until(async () => !(await inField()) && (await hint('↵\nOpen')), 'the keyboard on the Open button: the cursor out of the field and the key line offering Open');

  // Esc there goes back to the field.
  await page.key('Escape');
  await page.until(async () => (await inField()) && (await picked()).length === 2, 'the cursor back in the field after Esc, both people still picked');

  // Enter, then Enter on the button, opens the group.
  await page.key('Enter');
  await page.until(async () => !(await inField()) && (await hint('↵\nOpen')), 'the keyboard on the Open button again');
  assert.deepEqual(opens(), [], 'still no conversation asked of Slack before Enter on the button');
  await page.key('Enter');
  await w.slack.until(() => opens().length, 'Slack asked for the group message after Enter on the Open button');
  assert.deepEqual(opens(), ['U0BEN,U0CLEO'], 'Slack is asked once for the group message with the two people picked');
  await until(async () => /^G0/.test(await shows(r)), 'slk showing the group message');
  await page.until(async () => !(await page.fields()).some((f) => f.label === 'Find a person'), 'New message closed once slk opened the group');
  assert.equal((await r.outcomes()).length, sent + 1, 'the page sent slk one action in all: the open of the group');
});
