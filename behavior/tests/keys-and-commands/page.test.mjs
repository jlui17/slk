// keys-and-commands: the page's keys, its key line and a header's menu in
// Chrome, with the reader's keys and clicks, and slk gui serving.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { served, shows } from './byhand.mjs';

const chrome = chromeForThisFile();

const FIRST = 'The kiosk screens arrive on Thursday.';
const ASKED = 'Who is on site to sign for the delivery?';
const NEWEST = 'Reminder: the floor plan is pinned in the lobby.';
const OWN = 'I can cover the late shift.';

// The kiosk with a message of the reader's own as #general's newest.
const withOwn = () => {
  const data = kiosk();
  data.channels[0].messages.push({ from: 'ana', text: OWN });
  return data;
};

// A request's own fields, without what Slack's client adds to every one.
const own = (fields) => Object.fromEntries(Object.entries(fields).filter(([k]) => !/^(token|fp|slack_route|_x_.*)$/.test(k)));

// selected waits until the message with these words is the selected one:
// the one that shows its own row of buttons.
const selected = (page, words) => page.until(async () => (await page.buttons()).some((b) => b.label === 'React…' && b.near.includes(words)), `the message "${words}" selected`);
const keys = async (page, ...ks) => {
  for (const k of ks) await page.key(k);
};
const hasButton = async (page, label) => (await page.buttons()).some((b) => b.label === label);
// What the page says of slk moving by itself, and what it offers to go
// on from: nothing, since no key is held when slk moves.
const saidOfSlkMoving = async (page) => [...((await page.text()).match(/Keys held|on its own/g) || []), ...(await page.buttons()).map((b) => b.label).filter((label) => /Go on$/.test(label))];
// What the page shows and where the cursor is: its text, and each field
// with what it holds and whether the cursor is in it.
const shown = async (page) => `${await page.text()}\n${(await page.fields()).map((f) => `FIELD ${f.label}: "${f.text}"${f.cursor ? ' with the cursor' : ''}`).join('\n')}`;
const editing = async (page) => (await page.fields()).some((f) => f.text === OWN && f.cursor);
// What changed from one reading of the page to another, for a failure.
const changed = (was, is) => `Gone: ${was.split('\n').filter((l) => !is.split('\n').includes(l)).slice(0, 10).join(' | ') || 'nothing'}\nNew: ${is.split('\n').filter((l) => !was.split('\n').includes(l)).slice(0, 10).join(' | ') || 'nothing'}`;

behavior('keys-and-commands/hint-is-a-button-for-its-key', 'a click on the key line\'s "U Mark unread" asks Slack what the U key asks for the message selected at the click, which is another request for another message; a click on a hint while the reader writes leaves the cursor and his words in the box; and the hints of two keys ("j k Move", "h l Columns") show in the line and are no buttons', async (t) => {
  const { w, app } = await served(t);
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(NEWEST), '#general');
  const marks = () => w.slack.sent('conversations.mark').map((q) => own(q.fields));
  const marked = async (how, what) => {
    const before = marks().length;
    await how();
    await w.slack.until(() => marks().length > before, what);
    return marks()[before];
  };

  // The hints of two keys are in the line and are no buttons.
  const line = await page.until((text) => text.includes('j\nk\nMove') && text.includes('h\nl\nColumns'), 'the key line showing "j k Move" and "h l Columns"');
  assert.ok(line.includes('i\nWrite'), 'the same line shows the one-key hint "i Write"');
  const two = (await page.buttons()).filter((b) => /(^|\n)(Move|Columns)$/.test(b.label)).map((b) => b.label.replace(/\n/g, ' '));
  assert.deepEqual(two, [], 'a hint of two keys is no button');

  // The line draws its hints for the newest message; he moves to the one
  // above and clicks the hint.
  await keys(page, 'k', 'G');
  await selected(page, NEWEST);
  await page.key('k');
  await selected(page, ASKED);
  const clickAbove = await marked(() => page.press('U\nMark unread'), 'Slack asked to mark unread after the click with the message above selected');
  await keys(page, 'G');
  await selected(page, NEWEST);
  const keyNewest = await marked(() => page.key('U'), 'Slack asked to mark unread after U with the newest message selected');
  await keys(page, 'G');
  await selected(page, NEWEST);
  const clickNewest = await marked(() => page.press('U\nMark unread'), 'Slack asked to mark unread after the click with the newest message selected');
  await keys(page, 'G', 'k');
  await selected(page, ASKED);
  const keyAbove = await marked(() => page.key('U'), 'Slack asked to mark unread after U with the message above selected');
  assert.deepEqual(clickAbove, keyAbove, 'the click on the hint asks Slack what U asks, with the message above the newest selected');
  assert.deepEqual(clickNewest, keyNewest, 'the click on the hint asks Slack what U asks, with the newest message selected');
  assert.notDeepEqual(clickAbove, clickNewest, 'the hint\'s click is for the message selected at the click: another message, another request');

  // A click on a hint while he writes leaves the cursor in his box.
  await page.key('i');
  await page.until(async () => (await page.fields()).some((f) => f.label === 'Message #general' && f.cursor), 'the cursor in #general\'s message box');
  await page.type('half');
  await page.press('@\nMention');
  const box = await until(async () => (await page.fields()).find((f) => f.label === 'Message #general' && f.text !== 'half'), 'the box changed by the click on the Mention hint');
  assert.ok(box.cursor, 'after a click on a hint of the key line the cursor is still in the message box');
  assert.ok(box.text.startsWith('half'), `the box still holds what he typed: "${box.text}"`);
});

behavior('keys-and-commands/message-keys-do-nothing-in-the-list', 'with the reader\'s own message selected and the keyboard moved to the channel list with h, the keys D, r, E, i, q and b change nothing on the page, put the cursor in no field and send slk nothing, though E in the conversation opened the message for editing; in the list the : key still opens the command line, l and h still move between the columns, and Enter sends slk one action, which opens the list\'s row', async (t) => {
  const { w, app, r } = await served(t, { workspace: withOwn() });
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(OWN), '#general');
  await keys(page, 'k', 'G');
  await selected(page, OWN);

  // In the conversation E opens his message for editing.
  await page.key('E');
  await page.until(() => editing(page), 'the message open for editing after E in the conversation');
  await page.key('Escape');
  await page.until(async () => !(await editing(page)), 'the edit closed by Esc');
  await selected(page, OWN);

  // In the list the message's keys do nothing.
  await page.key('h');
  await page.until(() => hasButton(page, '/\nFilter'), 'the keyboard in the list, whose key line offers Filter');
  const before = await shown(page);
  const sent = (await r.outcomes()).length;
  const asked = w.slack.requests.length;
  await keys(page, 'D', 'r', 'E', 'i', 'q', 'b');
  let after = before;
  await stays(async () => (after = await shown(page)) === before && (await r.outcomes()).length === sent, 'the page as it was, the cursor in no field and nothing sent to slk after D, r, E, i, q and b in the list', 1500).catch((err) => {
    throw new Error(`${err.message}\n${changed(before, after)}`);
  });
  assert.equal(w.slack.requests.length, asked, 'Slack was asked nothing by those keys');

  // : opens the command line there, and l and h move between the columns.
  await page.key(':');
  await page.until(async () => (await page.fields()).some((f) => f.label === 'slk\'s command line' && f.cursor), 'the command line open from the list');
  await page.key('Escape');
  await page.until(async () => !(await page.fields()).some((f) => f.label === 'slk\'s command line'), 'the command line closed');
  await page.key('l');
  await page.until(() => hasButton(page, 'i\nWrite'), 'the keyboard in the conversation after l');
  await page.key('h');
  await page.until(() => hasButton(page, '/\nFilter'), 'the keyboard in the list again after h');
  assert.equal((await r.outcomes()).length, sent, 'none of that sent slk an action');

  // Enter opens the list's row, and only that.
  await keys(page, 'j', 'Enter');
  await until(async () => (await shows(r)) === 'C0LAUNCH', 'slk showing #launch, the list\'s next row, after j and Enter');
  await stays(async () => (await r.outcomes()).length === sent + 1, 'one action sent to slk by Enter in the list', 800);
});

behavior('keys-and-commands/all-keys-takes-every-key', 'while All keys is open over the reader\'s own selected message, the keys r, D, E, Enter and j change nothing on the page, put the cursor in no field and send slk nothing, and once it is closed the same message is still selected and E opens it for editing', async (t) => {
  const { w, app, r } = await served(t, { workspace: withOwn() });
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(OWN), '#general');
  await keys(page, 'k', 'G');
  await selected(page, OWN);
  await page.key('?');
  await page.until(() => hasButton(page, 'Esc\nClose'), 'All keys open');

  const before = await shown(page);
  const sent = (await r.outcomes()).length;
  const asked = w.slack.requests.length;
  await keys(page, 'r', 'D', 'E', 'Enter', 'j');
  let after = before;
  await stays(async () => (after = await shown(page)) === before && (await r.outcomes()).length === sent, 'the page as it was, the cursor in no field and nothing sent to slk after r, D, E, Enter and j under All keys', 1500).catch((err) => {
    throw new Error(`${err.message}\n${changed(before, after)}`);
  });
  assert.equal(w.slack.requests.length, asked, 'Slack was asked nothing by those keys');

  await page.key('Escape');
  await page.until(async () => !(await hasButton(page, 'Esc\nClose')), 'All keys closed by Esc');
  await selected(page, OWN);
  assert.equal((await r.outcomes()).length, sent, 'closing All keys sent slk nothing');
  await page.key('E');
  await page.until(() => editing(page), 'the message open for editing after E once All keys is closed');
});

behavior('keys-and-commands/header-menu-is-for-the-place-it-opened-on', 'the conversation header\'s menu, opened on #general: with nothing changed Enter on its first row stars #general; the reader\'s press on a row of the list closes the menu and sends slk nothing; when slk shows another conversation, or a view over the conversation, under the open menu, the page says nothing of slk moving, the menu is closed, and Enter, which is his key where the keyboard is now, stars nothing: Slack is asked to star #general once and no other conversation ever', async (t) => {
  const { w, app, r } = await served(t);
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(NEWEST), '#general');
  const stars = () => ['stars.add', 'stars.remove'].flatMap((method) => w.slack.sent(method).map((q) => `${method} ${q.fields.channel}`));
  const menuOpen = (text) => text.includes('Copy the huddle link') && text.includes('Reload connections');
  const open = async () => {
    await page.press('slk\'s commands');
    await page.until(menuOpen, 'the header\'s menu open, with its rows');
  };

  // Nothing changed: Enter on the first row stars the conversation.
  await open();
  await page.key('Enter');
  await w.slack.until(() => stars().length, 'Slack asked to star after Enter on the menu\'s first row');
  await page.until((text) => !menuOpen(text), 'the menu closed by its row\'s run');
  assert.deepEqual(stars(), ['stars.add C0GENERAL'], 'with nothing changed, Enter on the first row stars #general');

  // His own press outside: a row of the list.
  await open();
  const sent = (await r.outcomes()).length;
  await page.press('#\nlaunch');
  await page.until((text) => !menuOpen(text), 'the menu closed by his press on a row of the list');
  await stays(async () => (await r.outcomes()).length === sent && (await shows(r)) === 'C0GENERAL', 'nothing sent to slk and slk still on #general after his press outside the menu', 1200);

  // slk shows another conversation under the open menu.
  await open();
  await r.settled(await r.act({ type: 'open-conversation', channel: 'C0LAUNCH' }), 'slk showing #launch on its own');
  await page.until((text) => text.includes('Launch checklist is ready for review.'), '#launch on the page');
  await page.until((text) => !menuOpen(text), 'the menu that opened on #general closed over #launch');
  assert.deepEqual(await saidOfSlkMoving(page), [], 'the page says nothing of slk moving under the menu');
  await page.key('Enter');
  await stays(() => stars().length === 1, 'no star asked of Slack by Enter after the conversation changed under the menu', 1200);

  // slk puts a view over the conversation under the open menu.
  await r.settled(await r.act({ type: 'open-conversation', channel: 'C0GENERAL' }), 'slk back on #general');
  await page.until((text) => text.includes(NEWEST), '#general on the page again');
  await open();
  await r.settled(await r.act({ type: 'open-view', view: 'drafts' }), 'slk showing Drafts on its own');
  await page.until((text) => !text.includes(NEWEST), 'Drafts over the conversation on the page');
  await page.until((text) => !menuOpen(text), 'the menu that opened on #general closed under the view');
  assert.deepEqual(await saidOfSlkMoving(page), [], 'the page says nothing of slk putting a view over the conversation');
  await page.key('Enter');
  await stays(() => stars().length === 1, 'no star asked of Slack by Enter after a view came over the conversation', 1200);
  assert.deepEqual(stars(), ['stars.add C0GENERAL'], 'Slack was asked to star #general once, and no other conversation');
});

behavior.todo('keys-and-commands/agent-mark-sends-what-the-row-said', 'when slk takes a thread\'s agent mark away while the thread\'s menu shows "Unmark agent thread", Enter on that row posts what the row said and the menu closes at once; slk refuses it with "This thread\'s agent mark changed in slk. The menu shows it now." and changes nothing, and the menu opened again shows the mark slk has', 'no door: a press on one of two buttons with the same label that sit in no message. With a thread open the page shows two buttons labelled "slk\'s commands", the conversation header\'s and the thread header\'s, and the page\'s door tells buttons apart by their label and the message they sit in; the thread\'s menu opens by that button alone.');
behavior.todo('keys-and-commands/actions-row-runs-what-its-key-runs-then', 'Enter or a click on a row of the list of actions closes the list, moves the keyboard to the row\'s part first when it is another part, and runs the act of the same name on what is selected then, exactly what the row\'s key would do at that moment, also when slk showed another thread under the open list; a held Enter runs it once; a row no longer offered runs nothing and a note says so', 'not written: the list of actions (Ctrl+K, "Run an action") came to main after this file\'s tests were written. The page\'s doors reach it: a key, the field\'s text, its rows as buttons.');
