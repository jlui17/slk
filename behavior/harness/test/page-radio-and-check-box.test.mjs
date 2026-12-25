// What the page gives a test for a radio button and a check box: each is
// listed with the buttons, by its label and with whether it is checked,
// and is pressed as a reader presses it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

// An invented app's form, as Slack sends it: three questions, each a
// group of radio buttons, two of them with the same two answers.
const plain = (text) => ({ type: 'plain_text', text, emoji: true });
const option = (label, value) => ({ text: plain(label), value });
const question = (id, label, options) => ({ type: 'input', block_id: id, label: plain(label), optional: false, dispatch_action: false, element: { type: 'radio_buttons', action_id: id, options } });
const form = (team) => ({
  id: 'V0TICKET', team_id: team, type: 'modal', private_metadata: '', callback_id: 'ticket', state: { values: {} }, hash: '1.ticket',
  blocks: [question('urgency', 'Urgency', [option('Low', 'low'), option('High', 'high')]), question('site', 'On site', [option('Yes', 'yes'), option('No', 'no')]), question('paid', 'Paid for', [option('Yes', 'yes'), option('No', 'no')])],
  title: plain('File a ticket'), submit: plain('File'), close: plain('Discard'), clear_on_close: false, notify_on_close: false, previous_view_id: null,
  root_view_id: 'V0TICKET', app_id: 'A0DESK', external_id: '', app_installed_team_id: team, bot_id: 'B0DESK',
});

test('a radio button of an app\'s form is pressed by its label and its question\'s, shows as checked, and is what slk sends', async (t) => {
  const w = await world(t);
  const team = w.workspace.team.id;
  await w.slack.answer('apps.actions.list', () => ({ ok: true, app_actions: [{ app_id: 'A0DESK', app_name: 'Desk', actions: [{ action_id: '111', name: 'File a ticket', description: 'File a ticket about a message.', type: 'message_action' }] }] }));
  for (const method of ['apps.actions.v2.execute', 'views.submit']) await w.slack.answer(method, () => ({ ok: true }));
  const app = await w.gui();
  const page = await chrome.open(w, app);
  await page.until((s) => /^#general$/m.test(s) && s.includes('The kiosk screens arrive on Thursday.'), '#general with its messages');

  // The newest message's shortcuts, the one shortcut run, and the form
  // Slack opens in answer.
  await page.key('G');
  await page.key('.');
  await page.until((s) => s.includes('Message shortcuts') && s.includes('File a ticket'), 'the message shortcuts with File a ticket');
  await page.key('Enter');
  await w.slack.until(() => w.slack.sent('apps.actions.v2.execute').length === 1, 'the shortcut\'s run');
  const view = form(team);
  await w.slack.send({
    type: 'view_opened', view_id: view.id, root_view_id: view.id, previous_view_id: null, client_token: w.slack.sent('apps.actions.v2.execute')[0].fields.client_token, title: view.title, submit: view.submit, close: view.close,
    view_type: view.type, app_id: view.app_id, app_installed_team_id: team, view, channel_id: null, event_ts: '1700000000.000200',
  });
  await page.until((s) => s.includes('Urgency') && s.includes('Paid for'), 'the form with its questions');

  const radios = async () => (await page.buttons()).filter((c) => c.group).map((c) => `${c.group}: ${c.label}${c.checked ? ' (checked)' : ''}`);
  assert.deepEqual(await radios(), ['Urgency: Low', 'Urgency: High', 'On site: Yes', 'On site: No', 'Paid for: Yes', 'Paid for: No']);

  await page.press('High');
  await page.until(async () => (await radios()).includes('Urgency: High (checked)'), 'High checked');
  await page.press('Low');
  await page.until(async () => (await radios()).includes('Urgency: Low (checked)'), 'Low checked');
  assert.ok((await radios()).includes('Urgency: High'), 'one radio button of a group is checked at a time');

  // Two questions have a Yes: the label alone names no one thing.
  await assert.rejects(page.press('Yes'), /^Error: 2 buttons labelled "Yes" are on screen, not one\. Buttons there: /);
  await assert.rejects(page.press('Yes', { group: 'No such question' }), /^Error: 0 buttons labelled "Yes" in the group "No such question" are on screen, not one\./);
  await page.press('Yes', { group: 'Paid for' });
  await page.press('No', { group: 'On site' });
  await page.until(async () => (await radios()).join(', ') === 'Urgency: Low (checked), Urgency: High, On site: Yes, On site: No (checked), Paid for: Yes (checked), Paid for: No', 'the three answers');

  await page.press('File');
  await w.slack.until(() => w.slack.sent('views.submit').length === 1, 'the form sent');
  const values = JSON.parse(w.slack.sent('views.submit')[0].fields.state).values;
  assert.deepEqual(Object.fromEntries(Object.entries(values).map(([id, v]) => [id, v[id].selected_option.value])), { urgency: 'low', site: 'no', paid: 'yes' });
});

test('the reply box\'s check box is pressed by its label, shows as checked, and the reply goes to the channel too', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const page = await chrome.open(w, app);
  await page.until((s) => /^#general$/m.test(s) && s.includes('Who is on site to sign for the delivery?'), '#general with its messages');
  await page.press('2 replies');
  await page.until((s) => s.includes('I will bring the mounting kit.'), 'the thread');
  const reply = (await page.fields()).find((f) => /repl/i.test(f.label));
  assert.ok(reply, `the thread's box. Fields: ${JSON.stringify(await page.fields())}`);
  await page.pressField(reply.label);

  const also = async () => (await page.buttons()).find((c) => c.label === 'Also send to #general');
  await page.until(async () => (await also())?.checked === false, 'the check box Also send to #general, not checked');
  await page.press('Also send to #general');
  await page.until(async () => (await also()).checked === true, 'the check box checked');
  await page.press('Also send to #general');
  await page.until(async () => (await also()).checked === false, 'the check box not checked again');
  await page.press('Also send to #general');
  await page.until(async () => (await also()).checked === true, 'the check box checked');

  await page.pressField(reply.label);
  await page.type('the kit is in the van');
  await page.key('Enter');
  await w.slack.until(() => w.slack.sent('chat.postMessage').length === 1, 'the reply sent');
  const sent = w.slack.sent('chat.postMessage')[0].fields;
  assert.deepEqual([sent.text, sent.reply_broadcast], ['the kit is in the van', 'true']);
});
