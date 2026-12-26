// views: the page's Drafts view and an app's Home in Chrome, with the
// reader's keys and clicks, and slk gui serving.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { actions, button, confirm, draft, draftRows, header, publish, served, shows, slackHoldsDrafts, slackHoldsRelay, withRelay } from './byhand.mjs';

const chrome = chromeForThisFile();

const QUESTION = 'Delete this draft? It goes away from Slack on every device and cannot be brought back.';
const LAUNCH = 'Paint dries by noon.';
const DOCK = 'Bay two is full.';
const LOBBY = 'The lobby sign is up.';
const ANSWERS = ['Delete\n↵', 'Keep\nEsc'];

// draftsOnThePage is slk gui with two drafts Slack holds, read by hand
// (r) and shown in Chrome (page), where the reader pressed the list's
// Drafts row: the page shows Drafts and the keyboard is in the list.
async function draftsOnThePage(t) {
  const data = kiosk();
  data.channels.push({ id: 'C0DOCK', name: 'loading-dock', messages: [{ from: 'ben', text: 'Pallets wait at bay two.' }] });
  let held;
  const s = await served(t, { workspace: data }, async (w) => {
    held = await slackHoldsDrafts(w, [draft('Dr0LAUNCH', 'C0LAUNCH', LAUNCH), draft('Dr0DOCK', 'C0DOCK', DOCK)]);
  });
  const page = await chrome.open(s.w, s.app);
  await page.until(async (text) => text.includes('Reminder: the floor plan') && (await page.buttons()).some((b) => b.label === 'Drafts\n2'), '#general, and Drafts with its count of 2 in the list');
  await page.press('Drafts\n2');
  await page.until((text) => text.includes(LAUNCH) && text.includes(DOCK), 'the Drafts view with its two drafts');
  return { ...s, held, page };
}

// The buttons a question under the draft with these words shows.
const answersUnder = async (page, words) => (await page.buttons()).filter((b) => ANSWERS.includes(b.label) && b.near.includes(words)).map((b) => b.label);
const asksUnder = (page, words, what) => page.until(async (text) => text.includes(QUESTION) && (await answersUnder(page, words)).join() === ANSWERS.join(), what);
const asksNothing = (page, what) => page.until((text) => !text.includes(QUESTION), what);

// intoTheView moves the keyboard from the list into the view and selects
// its first draft.
async function intoTheView(page, words) {
  await page.key('l');
  await page.key('g');
  await page.key('g');
  await page.until(async () => (await page.buttons()).some((b) => b.label === 'Delete draft' && b.near.includes(words)), 'the keyboard in the view, on its first draft, which shows its delete button');
}

behavior('views/drafts-delete-asks-first', 'in the page\'s Drafts view d, or a click on the draft\'s delete button, asks under that draft "Delete this draft? It goes away from Slack on every device and cannot be brought back." with Delete and Keep, and sends nothing; Esc, n, another key, and Enter once Tab moved to Keep (also after the view was drawn again meanwhile) keep the draft; y and Enter each have Slack asked once to delete that draft', async (t) => {
  const { w, r, held, page } = await draftsOnThePage(t);
  await intoTheView(page, LAUNCH);
  const before = (await r.outcomes()).length;
  const d = async () => {
    await page.key('d');
    await asksUnder(page, LAUNCH, 'the question under the first draft, with Delete and Keep, after d');
  };

  // Esc, n and a key that means nothing keep the draft.
  for (const [key, name] of [['Escape', 'Esc'], ['n', 'n'], ['x', 'a key that answers nothing (x)']]) {
    await d();
    await page.key(key);
    await asksNothing(page, `the question closed by ${name}`);
    await stays(() => held.deletes.length === 0, `no delete asked of Slack after ${name}`, 600);
  }

  // Tab moves to Keep, where Enter keeps the draft.
  await d();
  await page.key('Tab');
  await page.key('Enter');
  await asksNothing(page, 'the question closed by Enter after Tab moved to Keep');

  // The view drawn again while Keep has the focus: Enter still keeps.
  await d();
  await page.key('Tab');
  held.drafts = [...held.drafts, draft('Dr0LOBBY', 'C0GENERAL', LOBBY)];
  await r.settled(await r.act({ type: 'open-view', view: 'drafts' }), 'slk reading Slack\'s drafts again');
  const redrawn = await page.until((text) => text.includes(LOBBY), 'the view drawn again with a third draft');
  assert.ok(redrawn.includes(QUESTION), 'the question is still open after the view was drawn again');
  await page.key('Enter');
  await asksNothing(page, 'the question closed by Enter on Keep after the view was drawn again');
  assert.deepEqual(held.deletes, [], 'Slack was asked to delete no draft by any key that keeps it');

  // y answers yes: Slack is asked to delete that draft.
  await d();
  await page.key('y');
  await w.slack.until(() => held.deletes.length, 'a drafts.delete after y');
  await page.until((text) => !text.includes(LAUNCH), 'the deleted draft gone from the page');
  assert.deepEqual(held.deletes.map((f) => f.draft_id), ['Dr0LAUNCH'], 'y at the question has Slack asked to delete the draft it was under, once');
  assert.equal((await r.outcomes()).length, before + 2, 'through all of that slk took two actions: the test\'s own reading of the drafts again, and the one delete');

  // A click on a draft's delete button asks under that draft, and Enter
  // answers yes.
  // The page's card that says "Draft deleted" lies over the first row's
  // button, in the window's top right corner, until it goes by itself.
  await page.until((text) => !text.includes('Draft deleted'), 'the page\'s word about the deleted draft gone');
  await page.key('g');
  await page.key('g');
  const row = await until(async () => (await page.buttons()).find((b) => b.label === 'Delete draft'), 'a draft that shows its delete button');
  const clicked = [[DOCK, 'Dr0DOCK'], [LOBBY, 'Dr0LOBBY']].find(([words]) => row.near.includes(words));
  await page.press('Delete draft', { near: clicked[0] });
  await asksUnder(page, clicked[0], 'the question under the draft whose delete button was clicked');
  await stays(() => held.deletes.length === 1, 'nothing sent to Slack by the click that asks', 800);
  await page.key('Enter');
  await w.slack.until(() => held.deletes.length === 2, 'a second drafts.delete after Enter');
  assert.deepEqual(held.deletes.map((f) => f.draft_id), ['Dr0LAUNCH', clicked[1]], 'Enter at the question has Slack asked to delete the draft whose button was clicked');
});

behavior('views/keys-only-while-keyboard-in-view', 'with the page showing Drafts, d and Enter do nothing of the view\'s while the keyboard is in the channel list or All keys is open over the view, and a d typed while the command line is open goes into its field: no question shows, Slack is asked to delete nothing and slk stays on Drafts with both drafts; with the keyboard in the view the same d asks and the same Enter opens the draft', async (t) => {
  const { r, held, page } = await draftsOnThePage(t);
  const nothing = (where) => stays(async () => !(await page.text()).includes(QUESTION) && held.deletes.length === 0 && (await draftRows(r))?.length === 2, `no question, no delete and slk still on Drafts with both drafts after d and Enter ${where}`, 1200);

  // The keyboard in the list, where the reader's click on Drafts left it.
  await page.key('d');
  await page.key('Enter');
  await nothing('with the keyboard in the list');
  // And back in the list once a draft is selected in the view.
  await intoTheView(page, LAUNCH);
  await page.key('h');
  await page.until(async () => (await page.buttons()).some((b) => b.label === '/\nFilter'), 'the keyboard back in the channel list (Filter in the key line)');
  await page.key('d');
  await page.key('Enter');
  await nothing('with the keyboard back in the list and a draft selected in the view');

  // The keyboard in the view, under All keys.
  await intoTheView(page, LAUNCH);
  await page.key('?');
  await page.until(async () => (await page.buttons()).some((b) => b.label === 'Esc\nClose'), 'All keys open');
  await page.key('d');
  await page.key('Enter');
  await nothing('under All keys');
  await page.key('Escape');
  await page.until(async () => !(await page.buttons()).some((b) => b.label === 'Esc\nClose'), 'All keys closed');

  // The cursor in the command line's field.
  await page.key(':');
  await page.until(async () => (await page.fields()).some((f) => f.label === 'slk\'s command line' && f.cursor), 'the command line open with the cursor in it');
  await page.type('d');
  await page.until(async () => (await page.fields()).some((f) => f.label === 'slk\'s command line' && f.text === 'd'), 'the d in the command line\'s field');
  await stays(async () => !(await page.text()).includes(QUESTION) && held.deletes.length === 0, 'no question and no delete after a d typed into the command line', 800);
  await page.key('Escape');
  await page.until(async () => !(await page.fields()).some((f) => f.label === 'slk\'s command line'), 'the command line closed');

  // The same keys with the keyboard in the view and nothing over it.
  await page.key('d');
  await asksUnder(page, LAUNCH, 'the question under the first draft once the keyboard is in the view');
  await page.key('Escape');
  await asksNothing(page, 'the question closed by Esc');
  await page.key('Enter');
  await until(async () => (await shows(r)) === 'C0LAUNCH', 'slk showing #launch, the first draft\'s conversation, after Enter in the view');
  assert.deepEqual(held.deletes, [], 'Slack was asked to delete no draft');
});

behavior('views/home-question-ends-on-redraw', 'a question open under a button of an app\'s Home stays when the app publishes the Home again with that button as it was drawn; when the button changed the question closes and the page says nothing of it, the next Enter, which is the button\'s key again, sends nothing and asks again in the new words, and only the yes to that reaches Slack', async (t) => {
  const blocks = (head, label, body) => [header(head, 'head'), actions('acts', button('Refresh', 'refresh'), button(label, 'close', { confirm: confirm('Close them?', body, 'Close them', 'Keep') }))];
  const OLD = 'This closes every open report.';
  const NEW = 'This closes five open reports.';
  let held;
  const { w, app } = await served(t, { workspace: withRelay(kiosk()) }, async (world) => {
    held = await slackHoldsRelay(world, blocks('Reports', 'Close 4 reports', OLD));
  });
  const page = await chrome.open(w, app);
  await page.until(async (text) => text.includes('Reminder: the floor plan') && (await page.buttons()).some((b) => b.label === 'relay'), '#general, and the app in the list');
  await page.press('relay');
  await page.until((text) => text.includes('Close 4 reports'), 'the app\'s Home');

  // The keyboard goes into the Home, to its second button, and Enter asks.
  await page.key('l');
  await page.key('g');
  await page.key('g');
  await page.key('j');
  await page.key('Enter');
  await page.until((text) => text.includes('Close them?') && text.includes(OLD), 'the button\'s question in the app\'s words');
  assert.deepEqual(held.presses, [], 'Slack heard of no press when the question opened');

  // The Home published again with the button as it was: the question stays.
  await publish(w, held, blocks('Reports of today', 'Close 4 reports', OLD));
  const same = await page.until((text) => text.includes('Reports of today'), 'the Home drawn again with another heading');
  assert.ok(same.includes('Close them?') && same.includes(OLD), 'the question is still open after a redraw that left its button as drawn');

  // The button changed: the question closes.
  await publish(w, held, blocks('Reports of today', 'Close 5 reports', NEW));
  await page.until((text) => text.includes('Close 5 reports') && !text.includes('Close them?'), 'the Home drawn again with the button changed, and no question');

  assert.ok(!/Keys held|on its own/.test(await page.text()) && !(await page.buttons()).some((b) => /Go on$/.test(b.label)), 'the page says nothing of the Home changing under the question, and offers nothing to go on from');

  // The next Enter is the button's key again: it asks, in the new words,
  // and sends nothing.
  await page.key('Enter');
  const again = await page.until((text) => text.includes('Close them?'), 'the question asked again by the Enter that followed the change');
  assert.ok(again.includes(NEW) && !again.includes(OLD), 'the question asked again is in the app\'s new words');
  assert.deepEqual(held.presses, [], 'Slack heard of no press before the yes');
  await page.key('Enter');
  await w.slack.until(() => held.presses.length, 'the press reaching Slack after the yes');
  assert.deepEqual(held.presses.map((f) => JSON.parse(f.actions)[0].action_id), ['close'], 'Slack heard of one press, of the changed button');
});

// untilPressed presses until came(text) holds: a key or a click acts only
// on what has been still for a moment, so one that came too soon is made
// again.
async function untilPressed(page, press, came, what) {
  for (let tries = 1; ; tries++) {
    await press();
    try {
      return await page.until(came, what, 4000);
    } catch (e) {
      if (tries === 8) throw e;
    }
  }
}

behavior('views/session-panel-same-after-reload', 'after turns of a Claude Code session whose replies came piece by piece and showed so, one of them between calls, and while the next turn waits for a permission, the panel shows the same as it does once the page is loaded again and has it whole from slk', async (t) => {
  const w = await world(t, { claude: true });
  const page = await chrome.open(w, await w.gui());
  const offers = async (label) => (await page.buttons()).some((b) => b.label === label || b.text === label);
  await page.until((text) => /^#general$/m.test(text), '#general');
  await untilPressed(page, () => page.press('2 replies'), (text) => text.includes('I will bring the mounting kit.'), 'the thread');
  await untilPressed(page, () => page.key('f'), () => offers('Unpin'), 'the thread pinned');
  await untilPressed(page, () => page.press('Who is on site to sign for the delivery?'), () => offers('Claude Code'), 'the pinned thread\'s own view');
  await untilPressed(page, () => page.key('s'), () => offers('Follow this thread'), 'the panel');

  // The host says when it has each message and when each turn ends,
  // whatever the page shows of them: his words show in the box too.
  const client = w.claude.client();
  await client.ask({ op: 'hello', since: {} });
  const had = () => client.events.filter((e) => e.prompt).length;
  const ended = () => client.events.filter((e) => e.line?.type === 'result').length;
  const asks = ['write slowly about the kiosk', 'write between calls about the pier', 'write markdown about the bikes'];
  // The panel, from his first message to the command that waits. What
  // stands under that says where the keyboard is, which a reload moves.
  const shown = (text) => text.slice(text.indexOf(asks[0]), text.lastIndexOf('make build'));
  for (const [i, words] of asks.entries()) {
    await page.type(words);
    await untilPressed(page, () => page.key('Enter'), () => had() > i, `his message ${i + 1} taken`);
    // A page that takes no piece shows the reply whole at the turn's end
    // all the same, so the first reply is looked at half written.
    if (i === 0) await page.until((text) => text.includes('The timings, before and after') && !text.includes('I will run the cache tests next.'), 'the first reply half written');
    await client.until(() => ended() > i, `turn ${i + 1} ending`, 60_000);
    await page.until((text) => !text.includes('Working'), `turn ${i + 1} ended`);
  }
  await page.type('please ask about the ramp');
  await untilPressed(page, () => page.key('Enter'), () => had() > asks.length, 'his last message taken');
  await page.until((text) => text.includes('Waits for you') && text.lastIndexOf('make build') > text.indexOf('please ask about the ramp'), 'the turn that waits for a permission');
  client.close();

  const stood = shown(await page.text());
  assert.ok([...asks, 'I will run the cache tests next.', 'please ask about the ramp'].every((words) => stood.includes(words)), 'what is compared holds his messages and the replies');
  await stays(async () => shown(await page.text()) === stood, 'the panel at rest while the turn waits', 1000);
  await page.reload();
  await page.until((text) => shown(text) === stood, 'the panel as it stood before the reload');
});

behavior.todo('views/drafts-delete-question-ends', 'the delete question under a draft closes when that draft\'s row stops showing (a narrower window hides its column) or the reader clicks another draft, and an Enter after it deletes nothing', 'not written for the click on another draft: a row of Drafts became a button (7b1a79e119f) after this file, so the door\'s press reaches it now. For the narrower window the door is there, but it does not reach the case: at 760 px beside an open thread the Slack view keeps the keyboard\'s column on screen, which is the Drafts view with its question, so nothing is hidden. The column gives way to the thread only in the thread view of a pinned thread, whose sidebar is the pinned list, with no Drafts row to press.');
behavior.todo('views/home-select-mouse-choice', 'a choice from the list the browser shows for a select of a Home is sent at once if the select is still the control it was when the reader opened it and he did nothing else since; if the page changed meanwhile nothing is sent, the select goes back to what it showed, and the page says "The page changed before your choice came. Nothing was sent: choose again."', 'no door: a choice from the browser\'s own list of a select. Headless Chrome does not draw that list, so no press can pick from it.');
