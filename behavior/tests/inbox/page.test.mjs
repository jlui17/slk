// inbox: what the Inbox's keys and key line hints do in a browser. slk
// gui serves the page to one Chrome, which the test drives by keys and
// presses and reads by its text and its buttons; slk and its cache are
// read by hand beside it.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { kiosk } from '../../harness/world.mjs';
import { doneMarks, inboxRows, rowOf, served, shows } from './byhand.mjs';

const chrome = chromeForThisFile();

const OPEN = '↵\nOpen';
const DONE = 'e\nMark done';
const BACK = 'Esc\nBack';
// A waiting row's own Mark done button, which shows on the selected row
// alone while the mouse is on none.
const ROW_DONE = 'Mark done (e)';
const hasButton = async (page, label) => (await page.buttons()).some((b) => b.label === label);
const hasField = async (page, label) => (await page.fields()).some((f) => label.test(f.label));

// What slk holds that an Inbox key could change: the rows done by hand,
// the conversation it shows, each row's group, and (with sent) how many
// acts of the reader it has answered.
const state = async ({ w, r }, sent = true) =>
  `${(await doneMarks(w)).join(', ') || 'no row marked done'}; slk shows ${await shows(r)}; rows: ${(await inboxRows(r)).map((row) => `${row.group} ${row.channel}`).join(', ')}${sent ? `; ${(await r.outcomes()).length} acts answered` : ''}`;

// unchanged holds slk to what it held (state's words) for a moment.
async function unchanged(s, was, what, sent = true) {
  let now;
  await stays(async () => (now = await state(s, sent)) === was, what, 800).catch((err) => {
    throw new Error(`${err.message}\nBefore: ${was}\nAfter:  ${now}`);
  });
}

// inboxOpen opens the page of s on #general, shows the Inbox over it
// (words are on a row of it) and puts the keyboard in it with l. The
// keyboard coming into the Inbox starts on its first row, the row with
// first: that row's own Mark done button shows, and no other row's.
async function inboxOpen(s, words, first = words) {
  const page = await chrome.open(s.w, s.app);
  await page.until((text) => text.includes('Reminder: the floor plan is pinned in the lobby.'), '#general');
  await page.press((await page.buttons()).find((b) => /^Inbox/.test(b.label)).label);
  await page.until((text) => text.includes('Waiting for you') && text.includes(words), 'the Inbox over the conversation, with its rows');
  await page.key('l');
  await page.until(() => hasButton(page, BACK), 'the keyboard in the Inbox (Back in the key line)');
  await page.until(async () => {
    const own = (await page.buttons()).filter((b) => b.label === ROW_DONE);
    return own.length === 1 && own[0].near.includes(first) && (await hasButton(page, DONE));
  }, `the first row selected as the keyboard came in: Mark done in the key line, and a Mark done button of its own on the row with "${first}" alone`);
  return page;
}

// twoWait is a served slk on #general whose Inbox holds two rows that
// wait, ben's mention in #launch above cleo's in #general, on a page with
// the keyboard on the first.
async function twoWait(t) {
  const s = await served(t);
  const { w, r, general, launch } = s;
  await w.workspace.post('general', { from: 'cleo', text: '<@U0ANA> is the kit packed?' });
  await rowOf(r, general.id, 'is the kit packed');
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  await rowOf(r, launch.id, 'sign for the banner');
  assert.deepEqual((await inboxRows(r)).map((row) => `${row.group} ${row.channel}`), [`waiting ${launch.id}`, `waiting ${general.id}`], 'the two rows that wait, the newer ask first');
  return { ...s, page: await inboxOpen(s, 'sign for the banner') };
}

// The two layers a test opens over the Inbox: the key that opens each and
// the field it shows.
const LAYERS = [
  { name: 'All keys', open: (page) => page.key('?'), field: /^Search keys$/ },
  { name: 'Jump', open: (page) => page.key('p', { ctrl: true }), field: /^Jump to / },
];
const MODIFIERS = ['ctrl', 'alt', 'meta'];

behavior('inbox/keys-stand-aside', 'with the Inbox shown and its first row selected, Enter, e and j under All keys, e under Jump, e and j with the keyboard in the channel list, and e and Enter with Ctrl, Alt or Cmd held open no row, mark none done and leave the selection where it was: Enter then opens the row that was selected, the Inbox goes and the keyboard is in the conversation slk opened', async (t) => {
  const s = await twoWait(t);
  const { page, w, r, launch } = s;

  // All keys.
  await page.key('?');
  await page.until(() => hasField(page, /^Search keys$/), 'All keys open over the Inbox');
  let was = await state(s);
  for (const key of ['Enter', 'e', 'j']) await page.key(key);
  await unchanged(s, was, 'no row opened and none marked done after Enter, e and j under All keys');
  await page.key('Escape');
  await page.until(async () => !(await hasField(page, /^Search keys$/)) && (await hasButton(page, DONE)), 'All keys closed and the keyboard on the Inbox\'s row again');

  // Jump: what is typed goes into its field.
  await page.key('p', { ctrl: true });
  await page.until(() => hasField(page, /^Jump to /), 'Jump open over the Inbox');
  was = await state(s, false);
  await page.key('e');
  await unchanged(s, was, 'no row opened and none marked done after e under Jump', false);
  await page.key('Backspace');
  await page.key('Escape');
  await page.until(async () => !(await hasField(page, /^Jump to /)) && (await hasButton(page, DONE)), 'Jump closed and the keyboard on the Inbox\'s row again');

  // The keyboard in the channel list.
  await page.key('h');
  await page.until(() => hasButton(page, '/\nFilter'), 'the keyboard in the channel list (Filter in the key line)');
  was = await state(s);
  for (const key of ['e', 'j']) await page.key(key);
  await unchanged(s, was, 'no row opened and none marked done after e and j with the keyboard in the list');
  await page.key('l');
  await page.until(() => hasButton(page, DONE), 'the keyboard on the Inbox\'s row again after l');

  // A modifier held. Ctrl+E is a key of the page's own, the look's
  // switch, which slk answers as an act: the acts are not counted here.
  was = await state(s, false);
  for (const held of MODIFIERS) await page.key('e', { [held]: true });
  for (const held of ['alt', 'meta']) await page.key('Enter', { [held]: true });
  await unchanged(s, was, 'no row opened and none marked done after e and Enter with Ctrl, Alt or Cmd held', false);
  assert.ok(await hasButton(page, DONE), 'the keyboard still on the Inbox\'s row after the keys with a modifier held');

  // The selection is where it was, and with nothing in the way the keys act.
  await page.key('Enter');
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch after Enter: the row selected before the keys that stood aside');
  await page.until((text) => !text.includes('Waiting for you') && text.includes('Launch checklist is ready for review.'), 'the Inbox gone and #launch on the page once slk opened the row');
  assert.deepEqual(await doneMarks(w), [], 'no row was marked done');
  await page.key('i');
  await page.until(async () => (await page.fields()).some((f) => f.label === 'Message #launch' && f.cursor), 'the keyboard in the conversation slk opened: i puts the cursor in #launch\'s box');
});

behavior('inbox/done-only-on-a-row-the-reader-sees', 'with a waiting row selected, the key line offers no Mark done and e marks nothing done while All keys or Jump is open over the Inbox or the keyboard is in the channel list, nor does e with Ctrl, Alt or Cmd held; a click on Mark done then marks the selected row alone, and the selection goes on to the next row that waits; on the row now done the key line offers no Mark done and e sends slk nothing', async (t) => {
  const s = await twoWait(t);
  const { page, w, r, general, launch } = s;
  const [first, second] = await inboxRows(r);

  for (const layer of LAYERS) {
    await layer.open(page);
    await page.until(() => hasField(page, layer.field), `${layer.name} open over the Inbox`);
    assert.ok(!(await hasButton(page, DONE)), `no Mark done in the key line while ${layer.name} is open`);
    const was = await state(s, false);
    await page.key('e');
    await unchanged(s, was, `nothing marked done after e under ${layer.name}`, false);
    await page.key('Backspace');
    await page.key('Escape');
    await page.until(async () => !(await hasField(page, layer.field)) && (await hasButton(page, DONE)), `${layer.name} closed and the keyboard on the Inbox's row again`);
  }

  await page.key('h');
  await page.until(() => hasButton(page, '/\nFilter'), 'the keyboard in the channel list (Filter in the key line)');
  assert.ok(!(await hasButton(page, DONE)), 'no Mark done in the key line while the keyboard is in the list');
  let was = await state(s);
  await page.key('e');
  await unchanged(s, was, 'nothing marked done after e with the keyboard in the list');
  await page.key('l');
  await page.until(() => hasButton(page, DONE), 'the keyboard on the Inbox\'s row again after l');

  // Ctrl+E is a key of the page's own, the look's switch, which slk
  // answers as an act: the acts are not counted here.
  was = await state(s, false);
  for (const held of MODIFIERS) await page.key('e', { [held]: true });
  await unchanged(s, was, 'nothing marked done after e with Ctrl, Alt or Cmd held', false);

  // The hint marks the selected row, and only it.
  await page.press(DONE);
  await until(async () => (await doneMarks(w)).length > 0, 'a mark in slk\'s cache after a click on Mark done');
  assert.deepEqual(await doneMarks(w), [`${launch.id}  ${first.ask}`], 'the click marked the selected row done, with the ask it showed, and no other');
  // The done row is out of Waiting: under New in Slack while #launch is unread.
  const groups = async () => (await inboxRows(r)).map((row) => `${row.group} ${row.channel}`).join(', ');
  await until(async () => [`waiting ${general.id}, new ${launch.id}`, `waiting ${general.id}, earlier ${launch.id}`].includes(await groups()), 'the done row out of Waiting, below the row that still waits').catch(async (err) => {
    throw new Error(`${err.message}\nThe Inbox's rows: ${await groups()}`);
  });
  await page.until(() => hasButton(page, DONE), 'the selection gone on to the next row that waits (Mark done in the key line)');

  // The row that no longer waits.
  await page.key('j');
  await page.until(async () => (await hasButton(page, OPEN)) && !(await hasButton(page, DONE)), 'the done row selected: Open in the key line and no Mark done');
  was = await state(s);
  await page.key('e');
  await unchanged(s, was, 'nothing sent to slk and nothing marked done after e on a row that does not wait');

  // The row that waits, selected and on screen: e marks it.
  await page.key('k');
  await page.until(() => hasButton(page, DONE), 'the waiting row selected again');
  await page.key('e');
  await until(async () => (await doneMarks(w)).length === 2, 'a second mark after e on the waiting row');
  assert.deepEqual(await doneMarks(w), [`${general.id}  ${second.ask}`, `${launch.id}  ${first.ask}`], 'e marked the waiting row done, with the ask it showed');
});

behavior('inbox/redraw-keeps-selection', 'with a row of the Inbox selected, a new row slk draws above it leaves the selection on the same conversation: Enter opens the row that was selected, not the row that arrived; when the selected row goes (Slack deleted its ask and the conversation was read on another device) no row is selected, the key line offers neither Open nor Mark done, and Enter and e send slk nothing', async (t) => {
  const s = await served(t);
  const { w, r, general, launch } = s;
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  await rowOf(r, launch.id, 'sign for the banner');
  const page = await inboxOpen(s, 'sign for the banner');

  // A row arrives above the selected one.
  await w.workspace.post('general', { from: 'cleo', text: '<@U0ANA> is the kit packed?' });
  await rowOf(r, general.id, 'is the kit packed');
  await page.until((text) => text.includes('is the kit packed') && text.indexOf('is the kit packed') < text.indexOf('sign for the banner'), 'the new row drawn above the selected one');
  await page.key('Enter');
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch after Enter: the row that was selected, not the row that arrived above it');
  await page.until((text) => !text.includes('Waiting for you') && text.includes('Launch checklist is ready for review.'), 'the Inbox gone and #launch on the page');

  // The selected row goes.
  await page.press((await page.buttons()).find((b) => /^Inbox/.test(b.label)).label);
  await page.until((text) => text.includes('Waiting for you') && text.includes('is the kit packed'), 'the Inbox again, with both rows');
  await page.key('l');
  await page.until(() => hasButton(page, BACK), 'the keyboard in the Inbox again');
  await page.key('g');
  await page.key('g');
  await page.until(() => hasButton(page, DONE), 'the first row, #general\'s, selected');
  const ask = w.workspace.history('general').find((m) => m.text.includes('is the kit packed'));
  const later = `${Number(ask.ts.split('.')[0]) + 5}.000200`;
  await w.slack.send({ type: 'message', subtype: 'message_deleted', hidden: true, channel: general.id, deleted_ts: ask.ts, event_ts: later, ts: later });
  // With its ask deleted the row stays for the conversation's mention
  // badge, until the conversation is read: here on another device.
  await w.slack.send({ type: 'channel_marked', channel: general.id, ts: later, unread_count_display: 0, mention_count: 0 });
  await until(async () => !(await inboxRows(r)).some((row) => row.channel === general.id), 'the row gone from slk\'s Inbox once Slack deleted its ask and the conversation was read elsewhere').catch(async (err) => {
    throw new Error(`${err.message}\nThe Inbox's rows: ${JSON.stringify(await inboxRows(r))}\nslk's copy of the message: ${JSON.stringify(await w.cache(`SELECT * FROM messages WHERE ts = '${ask.ts}'`))}`);
  });
  await page.until(async (text) => !text.includes('is the kit packed') && !(await hasButton(page, OPEN)) && !(await hasButton(page, DONE)), 'the row gone from the page and no row selected: neither Open nor Mark done in the key line');
  t.diagnostic(`the page's last lines once the selected row is gone: ${(await page.text()).replace(/\n+/g, ' | ').slice(-260)}`);
  const was = await state(s);
  await page.key('Enter');
  await page.key('e');
  await unchanged(s, was, 'nothing sent to slk after Enter and e with no row selected');
  assert.ok((await page.text()).includes('Waiting for you'), 'the Inbox still shows after Enter with no row selected');
});

// Eight channels, each with a mention of the reader: more rows than a low
// window shows at once.
const BAYS = ['bay-one', 'bay-two', 'bay-three', 'bay-four', 'bay-five', 'bay-six'];
const manyChannels = (k) => {
  for (const [i, name] of BAYS.entries()) k.channels.push({ id: `C0BAY${i + 1}`, name, messages: [{ from: 'ben', text: `Nothing new at ${name}.` }] });
  return k;
};

behavior('inbox/hint-acts-only-on-its-row', 'with the Inbox\'s last row selected and the window then made so low that the row is off screen, a click on the key line\'s Mark done or Open sends slk nothing, and neither does e; with the window high again and the row on screen, a click on Mark done marks that row done', async (t) => {
  const s = await served(t, { workspace: manyChannels(kiosk()) });
  const { w, r, launch } = s;
  // The oldest ask, so the last row: #launch's.
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  await rowOf(r, launch.id, 'sign for the banner');
  for (const name of BAYS) {
    await w.workspace.post(name, { from: 'cleo', text: `<@U0ANA> who has the key to ${name}?` });
    await rowOf(r, w.workspace.channel(name).id, `who has the key to ${name}`);
  }
  const rows = await inboxRows(r);
  assert.equal(rows.at(-1).channel, launch.id, 'the last row is #launch\'s, the oldest ask');
  const page = await inboxOpen(s, 'sign for the banner', `who has the key to ${BAYS.at(-1)}`);
  await page.key('G');
  // A row's own button (the mention in its text) is on screen only while
  // the row is.
  const rowOnScreen = async () => (await page.buttons()).some((b) => (b.near || '').includes('sign for the banner'));
  await page.until(async () => (await rowOnScreen()) && (await hasButton(page, DONE)) && (await hasButton(page, OPEN)), 'the last row selected and on screen, with Open and Mark done in the key line');

  await page.size(1400, 420);
  await stays(() => true, 'a moment for the page to lay itself out in the lower window', 800);
  assert.ok(!(await rowOnScreen()), 'the selected row is off screen in the window made lower (the test needs it so)');
  assert.ok((await hasButton(page, DONE)) && (await hasButton(page, OPEN)), 'the key line still offers Open and Mark done for the row');
  let was = await state(s);
  await page.press(DONE);
  await unchanged(s, was, 'nothing sent to slk after a click on Mark done with its row off screen');
  await page.key('e');
  await unchanged(s, was, 'nothing sent to slk after e with the selected row off screen');
  await page.press(OPEN);
  await unchanged(s, was, 'nothing sent to slk after a click on Open with its row off screen');

  await page.size(1400, 900);
  await page.until(() => rowOnScreen(), 'the selected row on screen again in the high window');
  await page.press(DONE);
  await until(async () => (await doneMarks(w)).length > 0, 'a mark in slk\'s cache after a click on Mark done with its row on screen');
  assert.deepEqual(await doneMarks(w), [`${launch.id}  ${rows.at(-1).ask}`], 'the click marked the selected row done, and no other');
});

behavior('inbox/deleted-ask-leaves', 'when Slack deletes a message that mentioned the reader, the conversation\'s mention badge goes down by that mention at once, the conversation still unread: with another mention left, the row stays in Waiting on that one; with none left, the row leaves the Inbox; slk\'s parts and the page both show it', async (t) => {
  const s = await served(t);
  const { w, r, launch } = s;
  // #launch's mention badge in the list, '0' with none.
  const badge = async () => (await r.part('list')).split('<button type="button" class="lrow').find((row) => row.includes(` data-id="${launch.id}"`))?.match(/class="pill[^"]*" aria-label="(\d+) mentions?"/)?.[1] || '0';
  const rowsOfLaunch = async () => (await inboxRows(r)).filter((row) => row.channel === launch.id);
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  await rowOf(r, launch.id, 'sign for the banner');
  await w.workspace.post('launch', { from: 'cleo', text: '<@U0ANA> and the paint, today?' });
  await rowOf(r, launch.id, 'and the paint');
  const older = w.workspace.history('launch').find((m) => m.text.includes('sign for the banner'));
  const newer = w.workspace.history('launch').find((m) => m.text.includes('and the paint'));
  await until(async () => (await badge()) === '2', '#launch\'s badge of 2 mentions in the list');
  const page = await inboxOpen(s, 'and the paint');
  const listRow = async () => (await page.buttons()).find((b) => b.label.startsWith('#\nlaunch'))?.label.replace(/\n/g, ' ');
  assert.equal(await listRow(), '# launch 2', 'the page\'s list shows #launch with its 2 mentions');

  const deleted = (m) => {
    const at = `${Number(m.ts.split('.')[0]) + 5}.000200`;
    return w.slack.send({ type: 'message', subtype: 'message_deleted', hidden: true, channel: launch.id, deleted_ts: m.ts, event_ts: at, ts: at });
  };
  // What slk holds, for a failure.
  const holds = async (err) => {
    const copies = await w.cache(`SELECT text, is_deleted FROM messages WHERE channel_id = '${launch.id}' ORDER BY ts`);
    throw new Error(`${err.message}\nslk holds: #launch's badge ${await badge()}; the Inbox's rows of #launch ${JSON.stringify(await rowsOfLaunch())}; its copies of #launch's messages ${JSON.stringify(copies)}`);
  };

  // The newer mention deleted: the older one holds the row.
  await deleted(newer);
  await until(async () => {
    const [row, ...more] = await rowsOfLaunch();
    return row && !more.length && row.group === 'waiting' && row.ask === older.ts && row.words.includes('sign for the banner') && (await badge()) === '1';
  }, 'the row in Waiting on the mention that is left, and #launch\'s badge down to 1 mention').catch(holds);
  await page.until(async (text) => text.includes('sign for the banner') && !text.includes('and the paint') && (await listRow()) === '# launch 1', 'the page showing the row with the mention that is left, and #launch with 1 mention in its list');

  // The last mention deleted: nothing holds the row.
  await deleted(older);
  await until(async () => (await rowsOfLaunch()).length === 0 && (await badge()) === '0', 'the row gone from the Inbox and #launch\'s mention badge gone, with the conversation not read').catch(holds);
  await page.until(async (text) => !text.includes('sign for the banner') && (await listRow()) === '# launch', 'the page showing no row for #launch in the Inbox and no mention count on #launch in its list');
});

behavior.todo('inbox/open-closes-inbox-unless-reader-went-on', 'when the reader typed in the reply box, moved in the Inbox, pressed another key that posts or opened Jump between his Enter on a row and slk\'s answer to it, his keys stay where he put them, the thread shows all the same, and his next key is held as for any move slk makes on its own', 'no door: holding back slk\'s answer to an action. slk answers an inbox-open at once (it asks Slack nothing first), so no key of the test\'s can come between the Enter and the answer; that the Inbox goes and the keyboard is in what slk opened when the reader did nothing since is held by inbox/keys-stand-aside.');
