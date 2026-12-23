// Group C of tui-reading: cards (Slack's attachments), their folding,
// and plans with their tasks and turning marks. The screen is read as
// text: a mark's shape is looked at, its colour is not.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { LONG, bodies, body, channelPane, reading, richText, rowOf, rowWith, section, settled, text, threadPane, times, under } from './drawn-screen.mjs';

const UTC = { TZ: 'UTC' };
const TURNING = '[◐◓◑◒]';

// A card with `lines` lines of text, as a bot posts one.
const card = (lines, more = {}) => ({ id: 1, color: '36a64f', title: 'Delivery note', text: Array.from({ length: lines }, (_, i) => `line ${i + 1} of ${lines}`).join('\n'), fallback: 'Delivery note', ...more });
const BOX_TOP = `╭${'─'.repeat(118)}╮`;
const BOX_BOTTOM = `╰${'─'.repeat(118)}╯`;
// inBox is a row of a card's box without its sides.
const inBox = (row) => row.replace(/^│ /, '').replace(/ *│$/, '');

// Slack's plan block and its tasks.
const task = (id, title, status, more = {}) => ({ type: 'task_card', task_id: id, title, status, ...more });
const plan = (title, tasks) => ({ type: 'plan', block_id: 'plan', title, tasks });
const kiosks = () => plan('Install the kiosks', [task('t1', 'Unpack the crates', 'complete'), task('t2', 'Mount the screens', 'in_progress')]);
const says = (s) => richText(section(text(s)));

// Slack's event for a message edited in place: the message as it is now.
const edit = (w, m, now) => w.slack.send({ type: 'message', subtype: 'message_changed', hidden: true, channel: 'C0GENERAL', ts: `${Number(m.ts) + 30}`, event_ts: `${Number(m.ts) + 30}`, message: { ...m, ...now }, previous_message: m });

// Slack's preview of a message of #launch posted at `ts`.
const linkTo = (ts, more = '') => `https://kiosk-behavior.slack.com/archives/C0LAUNCH/p${ts.replace('.', '')}${more}`;
const preview = (url, ts, more = {}) => ({ id: 1, is_msg_unfurl: true, channel_id: 'C0LAUNCH', channel_name: 'launch', author_id: 'U0CLEO', author_name: 'Cleo Marsh', author_subname: 'cleo', text: 'Launch checklist is ready for review.', ts, from_url: url, original_url: url, footer: 'Posted in #launch', fallback: 'Launch checklist is ready for review.', mrkdwn_in: ['text'], ...more });
const LAUNCH = [{ id: 'C0LAUNCH', name: 'launch', messages: [] }];
const OLD = '1700000000.000100'; // 14 November 2023, 22:13:20 UTC

behavior('tui-reading/attachment-is-a-round-box', 'a legacy attachment is a round-cornered box the width of the text, with any pretext above the box and its title, text and footer inside it, whether it has a colour of its own or not', async (t) => {
  const messages = [
    { from: 'ben', text: 'Delivery update.', slack: { attachments: [{ id: 1, color: '36a64f', pretext: 'Pretext above the card', title: 'Delivery note', text: 'Six crates.\nTwo pallets.', footer: 'Kiosk bot', fallback: 'Delivery note' }] } },
    { from: 'cleo', text: 'A plain card.', slack: { attachments: [{ id: 1, title: 'Plain note', text: 'No colour here.', fallback: 'Plain note' }] } },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 40, shows: 'No colour here.' });
  const pane = channelPane(screen);
  const rows = pane.rows.slice(rowOf(pane, 'Delivery update.'), rowOf(pane, 'Kiosk bot') + 2).map(body);
  assert.deepEqual(rows.slice(0, 3), ['Delivery update.', 'Pretext above the card', BOX_TOP], 'the pretext is above the box, and the box is round-cornered and as wide as the text, 120 cells');
  assert.ok(rows.slice(3, -1).every((r) => r.startsWith('│ ') && r.endsWith('│') && r.length === 120), 'every row of the card is inside the box\'s sides');
  assert.deepEqual(rows.slice(3, -1).map(inBox), ['Delivery note', 'Six crates.', 'Two pallets.', 'Kiosk bot'], 'the box holds the title, the text and the bot\'s footer');
  assert.equal(rows.at(-1), BOX_BOTTOM, 'and the box is closed under them');
  assert.deepEqual(bodies(pane, 'A plain card.', 'No colour here.').concat(under(pane, 'No colour here.')), ['A plain card.', BOX_TOP, `│ Plain note${' '.repeat(107)}│`, `│ No colour here.${' '.repeat(102)}│`, BOX_BOTTOM], 'an attachment with no colour is the same box');
});

behavior('tui-reading/linked-message-card-has-a-header', 'the card of a linked Slack message is headed by the author, then "#channel" ("Thread in #channel" for a message of a thread), then the message\'s time, today\'s as the time alone and older ones with the date, in the configured clock format, in place of Slack\'s footer; a channel slk cannot name is left out', async (t) => {
  const now = Math.floor(Date.now() / 1000);
  const today = `${now}.000100`;
  const reply = '1700000300.000100';
  const elsewhere = 'https://kiosk-behavior.slack.com/archives/C0NOWHERE/p1700000000000100';
  const messages = [
    { from: 'ben', text: `Old <${linkTo(OLD)}>`, slack: { attachments: [preview(linkTo(OLD), OLD)] } },
    { from: 'cleo', text: `Reply <${linkTo(reply, `?thread_ts=${OLD}&cid=C0LAUNCH`)}>`, slack: { attachments: [preview(linkTo(reply, `?thread_ts=${OLD}&cid=C0LAUNCH`), reply, { thread_ts: OLD })] } },
    { from: 'ben', text: `Elsewhere <${elsewhere}>`, slack: { attachments: [preview(elsewhere, OLD, { channel_id: 'C0NOWHERE', channel_name: undefined })] } },
    { from: 'cleo', text: `Today <${linkTo(today)}>`, slack: { attachments: [preview(linkTo(today), today)] } },
  ];
  // header is the first row inside the box under the message that holds text.
  const header = (screen, what) => { const pane = channelPane(screen); return inBox(body(pane.rows[rowOf(pane, what) + 2])); };
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, env: UTC, channels: LAUNCH, shows: 'Today ' });
  assert.equal(header(screen, 'Old ↳'), 'Cleo Marsh · #launch · Nov 14 2023, 10:13 PM', 'the header is the author, the channel and the message\'s time, an older message\'s with its date');
  assert.equal(header(screen, 'Reply ↳'), 'Cleo Marsh · Thread in #launch · Nov 14 2023, 10:18 PM', 'a message of a thread reads "Thread in #channel"');
  assert.equal(header(screen, 'Elsewhere ↳'), 'Cleo Marsh · Nov 14 2023, 10:13 PM', 'a channel slk cannot name is left out');
  const posted = new Date(now * 1000);
  const clock = `${posted.getUTCHours() % 12 || 12}:${String(posted.getUTCMinutes()).padStart(2, '0')} ${posted.getUTCHours() < 12 ? 'AM' : 'PM'}`;
  assert.equal(header(screen, 'Today ↳'), `Cleo Marsh · #launch · ${clock}`, 'a message of today shows the time alone');
  assert.ok(!screen.includes('Posted in #launch'), 'Slack\'s footer is not drawn');

  const military = await reading(t, { messages: messages.slice(0, 1), cols: 200, rows: 30, env: UTC, channels: LAUNCH, shows: 'Old ', config: { 'config.toml': '[appearance]\ntimestamp_format = "15:04"\n' } });
  assert.equal(header(military.screen, 'Old ↳'), 'Cleo Marsh · #launch · Nov 14 2023, 22:13', 'the time is in the configured clock format');
});

behavior('tui-reading/long-card-folds', 'a card whose body runs to 6 lines or more shows its first 3 lines, the last ending in " …", and a row "▸ N more lines · z to expand"; opened, it shows everything and a row "▾ z to collapse"; a shorter card has no fold row', async (t) => {
  const messages = [
    { from: 'ben', text: 'A short card.', slack: { attachments: [card(5)] } },
    { from: 'cleo', text: 'A long card.', slack: { attachments: [card(6)] } },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 50, shows: 'A long card.' });
  const boxed = (s, first) => { const pane = channelPane(s); return pane.rows.slice(rowOf(pane, first) + 2, pane.rows.findIndex((r, i) => i > rowOf(pane, first) && r.includes('╰'))).map((r) => inBox(body(r))); };
  assert.deepEqual(boxed(screen, 'A short card.'), ['Delivery note', 'line 1 of 5', 'line 2 of 5', 'line 3 of 5', 'line 4 of 5', 'line 5 of 5'], 'a card of 5 lines shows them all and has no fold row');
  assert.deepEqual(boxed(screen, 'A long card.'), ['Delivery note', 'line 1 of 6', 'line 2 of 6', 'line 3 of 6 …', '▸ 3 more lines · z to expand'], 'a card of 6 lines shows its first 3, the last ending in " …", and a row "▸ N more lines · z to expand"');

  await tui.keys('z');
  const opened = await tui.until((s) => s.includes('z to collapse'), 'the row "▾ z to collapse", once z opened the cursor\'s card');
  assert.deepEqual(boxed(opened, 'A long card.'), ['Delivery note', 'line 1 of 6', 'line 2 of 6', 'line 3 of 6', 'line 4 of 6', 'line 5 of 6', 'line 6 of 6', '▾ z to collapse'], 'opened, the card shows everything and a row "▾ z to collapse"');
  assert.ok(!boxed(opened, 'A short card.').some((r) => /z to/.test(r)), 'the short card still has no fold row');
});

behavior('tui-reading/z-folds-the-selected-message', 'z opens every long card and every plan of the cursor\'s message together and closes them again, in the channel pane and in the thread pane for the parent and for a reply; each pane keeps its own state, so a message opened in the thread pane stays folded in the channel pane; a message with nothing to fold is unchanged', async (t) => {
  const messages = [
    { from: 'ben', text: 'Nothing to fold here.' },
    { from: 'cleo', text: 'the plan and its note', slack: { blocks: [kiosks()], attachments: [card(7)] }, replies: [{ from: 'ben', text: 'The reply\'s note.', slack: { attachments: [card(9)] } }] },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 70, shows: 'Install the kiosks' });
  const open = (s) => s.includes('Install the kiosks ▾') && s.includes('line 7 of 7') && s.includes('▾ z to collapse') && s.includes('Unpack the crates');
  const shut = (s) => s.includes('Install the kiosks ▸') && s.includes('▸ 4 more lines · z to expand') && !s.includes('line 7 of 7') && !s.includes('Unpack the crates');
  assert.ok(shut(screen), 'at first the plan and the long card of the cursor\'s message are folded');
  await tui.keys('z');
  await tui.until(open, 'the plan and the long card of the cursor\'s message both open after z');
  await tui.keys('z');
  await tui.until(shut, 'the plan and the long card both folded again after a second z');

  // z on a message with nothing to fold, then back to the first one.
  await tui.keys('k');
  const onPlain = await tui.until((s) => /ben {2}\w{3} \w{3} \d+, /.test(s), 'the cursor on the plain message above');
  await tui.keys('z');
  await tui.keys('j');
  const back = await tui.until((s) => /cleo {2}\w{3} \w{3} \d+, /.test(s), 'the cursor back on the message with the plan');
  assert.ok(shut(back), 'z on a message with nothing to fold opened nothing');
  assert.equal(rowWith(channelPane(back), 'Nothing to fold here.'), rowWith(channelPane(onPlain), 'Nothing to fold here.'), 'and left that message as it was');

  // The thread pane: its parent, then its reply, each opened and closed.
  const inThread = (s) => threadPane(s).rows.join('\n');
  await tui.keys('Enter');
  await settled(tui, 'The reply\'s note.');
  await tui.keys('g', 'g');
  await tui.keys('z');
  const parentOpen = await tui.until((s) => open(inThread(s)), 'the parent\'s plan and long card open in the thread pane after z on the parent there');
  assert.ok(shut(channelPane(parentOpen).rows.join('\n')), 'the same message stays folded in the channel pane: each pane keeps its own state');
  assert.ok(!inThread(parentOpen).includes('line 9 of 9'), 'and the reply\'s card stays folded');
  await tui.keys('z');
  await tui.until((s) => shut(inThread(s)), 'the parent\'s plan and long card folded again in the thread pane after a second z on the parent there');
  await tui.keys('G');
  await tui.keys('z');
  await tui.until((s) => inThread(s).includes('line 9 of 9'), 'the reply\'s long card open in the thread pane after z on the reply');
  await tui.keys('z');
  await tui.until((s) => !inThread(s).includes('line 9 of 9') && inThread(s).includes('▸ 6 more lines · z to expand'), 'the reply\'s long card folded again in the thread pane after a second z on the reply');
});

behavior('tui-reading/fold-survives-an-edit', 'a message whose plan the reader opened stays open when the message is edited in place and draws the new content, and a folded one stays folded, in the channel pane and in the thread pane', async (t) => {
  const messages = [
    { from: 'cleo', text: 'the thread', slack: { blocks: [plan('Wire the lobby', [task('w1', 'Run the cables', 'in_progress')])] }, replies: [{ from: 'ben', text: 'the reply', slack: { blocks: [plan('Book the van', [task('v1', 'Call the driver', 'in_progress')])] } }] },
    { from: 'ben', text: 'the plan left folded', slack: { blocks: [plan('Print the banners', [task('b1', 'Proof the artwork', 'in_progress')])] } },
    { from: 'cleo', text: 'the plan opened', slack: { blocks: [kiosks()] } },
  ];
  const { w, tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Install the kiosks' });
  await tui.keys('z');
  await tui.until((s) => s.includes('Install the kiosks ▾') && s.includes('Mount the screens'), 'the cursor\'s plan open');
  const [opened, folded, parent] = w.workspace.history('general');
  await edit(w, opened, { blocks: [plan('Install the kiosks today', [task('t1', 'Unpack the crates', 'complete'), task('t2', 'Mount the screens', 'complete'), task('t3', 'Test the touch screens', 'in_progress')])] });
  await edit(w, folded, { blocks: [plan('Print the banners twice', [task('b1', 'Proof the artwork', 'complete'), task('b2', 'Send to the printer', 'in_progress')])] });
  const after = await tui.until((s) => s.includes('Install the kiosks today') && s.includes('Print the banners twice'), 'both plans with their new titles');
  const pane = channelPane(after);
  assert.match(body(rowWith(pane, 'Install the kiosks')), /▾$/, 'the opened plan stays open after the edit');
  assert.deepEqual(bodies(pane, 'Unpack the crates', 'Test the touch screens').filter((r) => r !== '│').map((r) => r.slice(2)), ['Unpack the crates', 'Mount the screens', 'Test the touch screens'], 'and draws the new content');
  assert.match(body(rowWith(pane, 'Print the banners twice')), /▸$/, 'the folded plan stays folded');
  assert.ok(!after.includes('Send to the printer') && !after.includes('Proof the artwork'), 'and draws none of its tasks');

  // The thread pane: a reply whose plan the reader opened there, and
  // the parent, whose plan stays folded there.
  await tui.keys('k');
  await tui.keys('k');
  await tui.until((s) => /cleo {2}\w{3} \w{3} \d+, /.test(s), 'the cursor on the message with the thread');
  await tui.keys('Enter');
  await settled(tui, 'Book the van');
  await tui.keys('G');
  await tui.keys('z');
  await tui.until((s) => threadPane(s).rows.some((r) => r.includes('Call the driver')), 'the reply\'s plan open in the thread pane');
  const [, reply] = w.workspace.thread('general', parent.ts);
  await edit(w, reply, { blocks: [plan('Book the van today', [task('v1', 'Call the driver', 'complete'), task('v2', 'Load the crates', 'in_progress')])] });
  await edit(w, parent, { blocks: [plan('Wire the lobby twice', [task('w1', 'Run the cables', 'complete'), task('w2', 'Test the sockets', 'in_progress')])] });
  const thread = threadPane(await tui.until((s) => threadPane(s).rows.some((r) => r.includes('Book the van today')) && threadPane(s).rows.some((r) => r.includes('Wire the lobby twice')), 'both plans with their new titles in the thread pane'));
  assert.match(body(rowWith(thread, 'Book the van today')), /▾$/, 'in the thread pane the reply\'s opened plan stays open after the edit');
  assert.ok(rowOf(thread, 'Call the driver') > 0 && rowOf(thread, 'Load the crates') > 0, 'and draws the new content');
  assert.match(body(rowWith(thread, 'Wire the lobby twice')), /▸$/, 'in the thread pane the parent\'s folded plan stays folded after the edit');
  assert.ok(rowOf(thread, 'Run the cables') < 0 && rowOf(thread, 'Test the sockets') < 0, 'and draws none of its tasks');
});

behavior('tui-reading/plan-draws-as-a-header', 'a plan that has not been opened is one header with no box: a status mark, the title, and ▸ after the title\'s last word, wrapping with that word; a plan with no title has the mark and the chevron alone; a plan with no tasks has no chevron and does not fold; no plan draws "[unsupported block: …]"', async (t) => {
  const messages = [
    { from: 'ben', text: 'no title', slack: { blocks: [plan('', [task('t1', 'Untitled work', 'complete')])] } },
    { from: 'cleo', text: 'long title', slack: { blocks: [plan(`${LONG} Finally`, [task('t1', 'Long work', 'complete')])] } },
    { from: 'ben', text: 'no tasks', slack: { blocks: [plan('Empty plan', [])] } },
    { from: 'cleo', text: 'usual', slack: { blocks: [kiosks()] } },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Install the kiosks' });
  const pane = channelPane(screen);
  assert.match(body(rowWith(pane, 'Install the kiosks')), new RegExp(`^${TURNING} Install the kiosks ▸$`), 'the plan is a status mark, its title, and ▸ after the title\'s last word');
  const usual = rowOf(pane, 'Install the kiosks');
  assert.ok(/cleo {2}/.test(pane.rows[usual - 1]) && !pane.rows[usual + 1].trim(), 'the header is the message\'s only row: no box around it, and no task under it');
  assert.ok(!screen.includes('Unpack the crates') && !screen.includes('Mount the screens'), 'no task is drawn while the plan is not opened');
  assert.equal(under(pane, 'ben  ').trim() && body(pane.rows[rowOf(pane, 'ben  ') + 1]), '● ▸', 'a plan with no title has the mark and the chevron alone');
  const long = bodies(pane, 'The delivery van', 'Finally');
  assert.ok(long.length === 2 && long[0].startsWith('● The delivery van') && long[1].endsWith('before the lobby opens. Finally ▸') && long.every((r) => r.length <= 120), `a long title wraps, and the chevron stays with its last word. The rows: ${JSON.stringify(long)}`);
  assert.equal(body(rowWith(pane, 'Empty plan')), '○ Empty plan', 'a plan with no tasks has no chevron');
  assert.ok(!screen.includes('[unsupported block'), 'no plan draws "[unsupported block: …]"');

  // z on the plan with no tasks, then on the one under it.
  await tui.keys('k');
  await tui.until((s) => /ben {2}\w{3} \w{3} \d+, /.test(s), 'the cursor on the plan with no tasks');
  await tui.keys('z');
  await tui.keys('j');
  await tui.keys('z');
  const after = channelPane(await tui.until((s) => s.includes('Install the kiosks ▾'), 'the usual plan open'));
  assert.equal(body(rowWith(after, 'Empty plan')), '○ Empty plan', 'z did not fold or open the plan with no tasks');
  assert.ok(!under(after, 'Empty plan'), 'and nothing is drawn under it');
});

behavior('tui-reading/plan-header-mark-follows-its-tasks', 'a plan\'s header mark is in progress while any task is in progress or pending; else failed (✗) if any task failed; else complete (●) when the plan has tasks and every one is complete; else pending (○), which is also what a plan with no tasks or with a status slk does not know shows', async (t) => {
  const of = (title, ...statuses) => ({ from: 'ben', text: title, slack: { blocks: [plan(title, statuses.map((s, i) => task(`t${i}`, `task ${i}`, s)))] } });
  const messages = [
    of('One running', 'complete', 'in_progress'),
    of('One waiting', 'complete', 'pending'),
    of('Running beside a failure', 'error', 'in_progress'),
    of('One failed', 'complete', 'error'),
    of('All done', 'complete', 'complete'),
    of('No tasks'),
    of('An odd status', 'complete', 'weird'),
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, shows: 'An odd status' });
  const pane = channelPane(screen);
  const mark = (title) => body(rowWith(pane, title))[0];
  assert.match(mark('One running'), new RegExp(TURNING), 'a plan with a task in progress is in progress');
  assert.match(mark('One waiting'), new RegExp(TURNING), 'a plan with a pending task is in progress');
  assert.match(mark('Running beside a failure'), new RegExp(TURNING), 'a plan with a task in progress is in progress though another failed');
  assert.equal(mark('One failed'), '✗', 'with nothing in progress or pending, a failed task makes the plan failed');
  assert.equal(mark('All done'), '●', 'a plan whose every task is complete is complete');
  assert.equal(mark('No tasks'), '○', 'a plan with no tasks is pending');
  assert.equal(mark('An odd status'), '○', 'a plan with a status slk does not know is pending');
});

behavior('tui-reading/open-plan-shows-its-tasks', 'an opened plan draws each task as a row with its own mark and its title, the marks joined by a │ connector, and under a task\'s title its details, its output and "Sources: " with its sources; a task on its own draws the same with no connector; a task\'s parts are drawn only while the plan is open', async (t) => {
  const mounting = { details: says('with the mounting kit'), output: says('two of six done'), sources: [{ type: 'url', url: 'https://example.test/a', text: 'Source A' }, { type: 'url', url: 'https://example.test/b', text: 'Source B' }] };
  const messages = [
    { from: 'ben', text: 'a task alone', slack: { blocks: [task('t9', 'A task on its own', 'complete', { output: says('its output') })] } },
    { from: 'cleo', text: 'the plan', slack: { blocks: [plan('Install the kiosks', [task('t1', 'Unpack the crates', 'complete'), task('t2', 'Mount the screens', 'in_progress', mounting), task('t3', 'Order spares', 'pending')])] } },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Install the kiosks' });
  assert.ok(!['Unpack the crates', 'with the mounting kit', 'two of six done', 'Sources:'].some((part) => screen.includes(part)), 'no part of a task is drawn while the plan is folded');
  assert.deepEqual(bodies(channelPane(screen), 'A task on its own', 'its output'), ['● A task on its own', '  its output'], 'a task on its own draws its mark, its title and its output under the title, with no connector');

  await tui.keys('z');
  const pane = channelPane(await tui.until((s) => s.includes('Order spares'), 'the plan open'));
  const rows = bodies(pane, 'Install the kiosks', 'Order spares').map((r) => r.replace(new RegExp(`^${TURNING}`), '◐'));
  assert.deepEqual(rows, ['◐ Install the kiosks ▾', '', '● Unpack the crates', '│', '◐ Mount the screens', '│ with the mounting kit', '│ two of six done', '│ Sources: Source A, Source B', '│', '○ Order spares'], 'each task is a row with its mark and title, the marks joined by │, and a task\'s details, output and sources come under its title');
});

behavior('tui-reading/task-status-has-a-shape', 'each status of a task has a shape of its own: in progress one of ◐ ◓ ◑ ◒, complete ●, failed ✗, pending ○; a status slk does not know draws as pending', async (t) => {
  const messages = [{ from: 'ben', text: 'the plan', slack: { blocks: [plan('Every status', [task('t1', 'is running', 'in_progress'), task('t2', 'is done', 'complete'), task('t3', 'has failed', 'error'), task('t4', 'is waiting', 'pending'), task('t5', 'is odd', 'weird')])] } }];
  const { tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Every status' });
  await tui.keys('z');
  const pane = channelPane(await tui.until((s) => s.includes('is odd'), 'the plan open'));
  const mark = (title) => body(rowWith(pane, title))[0];
  assert.match(mark('is running'), new RegExp(TURNING), 'a task in progress is one of ◐ ◓ ◑ ◒');
  assert.equal(mark('is done'), '●', 'a complete task is ●');
  assert.equal(mark('has failed'), '✗', 'a failed task is ✗');
  assert.equal(mark('is waiting'), '○', 'a pending task is ○');
  assert.equal(mark('is odd'), '○', 'a status slk does not know draws as pending');
});

behavior('tui-reading/task-title-cannot-restyle-the-screen', 'a task\'s title with a newline, a tab, an escape sequence or Slack markup in it is drawn as plain characters on one row: control characters become spaces, runs of whitespace one space, markup is not read, and the rows around it keep their layout', async (t) => {
  const messages = [{ from: 'ben', text: 'the plan', slack: { blocks: [plan('Install the kiosks', [task('t1', 'Unpack the crates', 'complete'), task('t2', 'Test the\ntouch\t \tscreens \u001b[31mred *bold* <@U0BEN> &amp; done', 'pending'), task('t3', 'Order spares', 'error')])] } }];
  const { tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Install the kiosks' });
  await tui.keys('z');
  const pane = channelPane(await tui.until((s) => s.includes('Order spares'), 'the plan open'));
  assert.deepEqual(bodies(pane, 'Unpack the crates', 'Order spares'), ['● Unpack the crates', '│', '○ Test the touch screens [31mred *bold* <@U0BEN> &amp; done', '│', '✗ Order spares'], 'the title is one row of plain characters, and the rows around it keep their places');
  assert.ok(pane.rows.every((r) => r.length === pane.width), 'every row of the pane keeps its width');
});

// markAt is the first character of the body of the row that holds
// title: a plan's or a task's mark.
const markAt = (pane, title) => body(rowWith(pane, title))[0];

behavior('tui-reading/plan-mark-turns', 'the mark of a plan in progress turns in place through ◐ ◓ ◑ ◒ as time passes, and so does the mark of a task in progress when the plan is open; pending, complete and failed marks stay still, and so does a ◐ that is part of other text', async (t) => {
  const messages = [
    { from: 'ben', text: 'A plain ◐ in text.' },
    { from: 'cleo', text: 'done', slack: { blocks: [plan('All done', [task('d1', 'Finished work', 'complete')])] } },
    { from: 'ben', text: 'running', slack: { blocks: [plan('Install the kiosks', [task('t1', 'Unpack the crates', 'complete'), task('t2', 'Mount the screens', 'in_progress'), task('t3', 'Order spares', 'pending'), task('t4', 'Book the van', 'error')])] } },
  ];
  const { tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Install the kiosks' });
  await tui.keys('z');
  const first = await tui.until((s) => s.includes('Book the van'), 'the plan in progress open');
  // The screen read back to back, each read with the clock before and
  // after it, until the header's mark has shown all four shapes and has
  // changed six times between two reads less than 200 ms apart: a turn
  // takes 250 ms, so no turn fell unseen between two such reads.
  // Depends on speed: a read is one docker exec, and on a machine too
  // busy to read twice in 200 ms (seen at a load of 40 on 18 cores) this
  // fails for want of such reads. It then passes alone at low load.
  const ORDER = '◐◓◑◒';
  const reads = [];
  const header = new Set();
  const close = [];
  for (const end = Date.now() + 20_000; close.length < 6 || header.size < 4;) {
    const before = Date.now();
    const s = await tui.screen();
    const read = { s, before, after: Date.now(), shape: ORDER.indexOf(markAt(channelPane(s), 'Install the kiosks')) };
    assert.ok(read.shape >= 0, `the header's mark is one of ◐ ◓ ◑ ◒ on every read. The screen:\n${s}`);
    const last = reads.at(-1);
    if (last && last.shape !== read.shape && read.after - last.before < 200) close.push((read.shape - last.shape + 4) % 4);
    reads.push(read);
    header.add(read.shape);
    assert.ok(Date.now() < end, `the header's mark showing each of ◐ ◓ ◑ ◒ and changing six times between two reads less than 200 ms apart, within 20 s. It showed ${[...header].map((i) => ORDER[i]).join(' ')} and changed ${close.length} times between such reads, in ${reads.length} reads`);
  }
  const screens = reads.map((read) => read.s);
  const still = (s) => { const p = channelPane(s); return [rowOf(p, 'Install the kiosks'), p.rows[rowOf(p, 'Install the kiosks')].indexOf('▌'), markAt(p, 'Unpack the crates'), markAt(p, 'Order spares'), markAt(p, 'Book the van'), markAt(p, 'All done'), body(rowWith(p, 'A plain')), body(rowWith(p, 'Install the kiosks')).slice(1)].join('|'); };
  assert.ok(screens.every((s) => still(s) === still(first)), 'the header turns in place, and the complete, pending and failed marks and a ◐ in other text stay as they were on every screen');
  assert.equal(still(first).split('|').slice(2).join('|'), '●|○|✗|●|A plain ◐ in text.| Install the kiosks ▾', 'the still marks are ●, ○ and ✗');
  // A change between two reads less than a turn apart is one turn: 1 is
  // the next shape along ◐ ◓ ◑ ◒, 2 the one after it, 3 the one before.
  assert.deepEqual(close, close.map(() => 1), 'the header\'s mark turns through ◐ ◓ ◑ ◒ in that order: each change between two reads less than 200 ms apart is to the next shape (1), not the one after it (2) or the one before (3)');
  const taskMarks = new Set(screens.map((s) => markAt(channelPane(s), 'Mount the screens')));
  assert.ok(taskMarks.size >= 3 && [...taskMarks].every((m) => '◐◓◑◒'.includes(m)), `the mark of the task in progress turns too. It showed: ${[...taskMarks].join(' ')}`);
});

behavior('tui-reading/plan-inside-a-card-is-limited', 'a plan nested in a card\'s blocks draws its header and chevron, stays folded at z in a card too short to fold, opens and folds together with a card long enough to fold, and its in-progress mark stays a still ◐ while the mark of a message\'s own plan turns', async (t) => {
  const inCard = (title, taskTitle, lines = []) => [{ id: 1, color: '36a64f', blocks: [...lines, plan(title, [task('n1', taskTitle, 'in_progress')])] }];
  const messages = [
    { from: 'ben', text: 'a plan of its own', slack: { blocks: [plan('Top plan', [task('t1', 'Top task', 'in_progress')])] } },
    { from: 'cleo', text: 'A short card.', slack: { attachments: inCard('Short nested plan', 'Short nested task') } },
    { from: 'ben', text: 'A long card.', slack: { attachments: inCard('Long nested plan', 'Long nested task', [says('l1\nl2\nl3\nl4\nl5\nl6\nl7')]) } },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 60, shows: 'A long card.' });
  const pane = channelPane(screen);
  assert.match(rowWith(pane, 'Short nested plan'), /│ ◐ Short nested plan ▸ +│/, 'a plan nested in a card draws its header, with its mark and a chevron, folded');
  assert.ok(!screen.includes('Short nested task'), 'and none of its tasks');
  assert.ok(screen.includes('z to expand') && !screen.includes('Long nested plan'), 'the long card starts folded, its nested plan under the fold');

  // z on the long card opens the card and its plan together, and z
  // again folds both.
  await tui.keys('z');
  const opened = channelPane(await tui.until((s) => s.includes('Long nested task'), 'the long card and its nested plan open after z'));
  assert.match(rowWith(opened, 'Long nested plan'), /│ ◐ Long nested plan ▾ +│/, 'the nested plan of an opened long card is open');
  assert.match(rowWith(opened, 'Long nested task'), /│ ◐ Long nested task +│/, 'with its task in progress');
  assert.ok(rowOf(opened, 'z to collapse') > rowOf(opened, 'Long nested task'), 'in the opened card');
  await tui.keys('z');
  await tui.until((s) => s.includes('z to expand') && !s.includes('Long nested plan'), 'the long card and its nested plan folded again after a second z');
  await tui.keys('z');
  await tui.until((s) => s.includes('Long nested task'), 'the long card open again');

  // z on the short card, which has nothing to fold: its plan stays
  // folded. Then every read until the top plan's mark has shown all
  // four shapes, which is a second of turning.
  await tui.keys('k');
  await tui.until((s) => /cleo {2}\w{3} \w{3} \d+, /.test(s), 'the cursor on the short card\'s message');
  await tui.keys('z');
  const top = new Set();
  const nested = new Set();
  const short = new Set();
  await tui.until((s) => {
    const p = channelPane(s);
    top.add(markAt(p, 'Top plan'));
    for (const what of ['Short nested plan', 'Long nested plan', 'Long nested task']) nested.add(`${what} ${(rowWith(p, what) ?? '').replace(/^[^│]*│ (.) .*$/, '$1')}`);
    short.add(`${/Short nested plan ▸/.test(s) ? 'folded' : 'not folded'}, ${s.includes('Short nested task') ? 'its task drawn' : 'no task'}`);
    return ['◐', '◓', '◑', '◒'].every((m) => top.has(m));
  }, 'the mark of the message\'s own plan having shown each of ◐ ◓ ◑ ◒');
  assert.deepEqual([...short], ['folded, no task'], 'a plan nested in a card too short to fold stays folded after z on its message');
  assert.deepEqual([...nested].sort(), ['Long nested plan ◐', 'Long nested task ◐', 'Short nested plan ◐'], 'the in-progress marks of nested plans and of their tasks stay a still ◐ while the top plan\'s mark turns');
});

behavior('tui-reading/a-turn-equals-a-redraw', 'a turn of a plan\'s mark changes nothing else on the screen: from turn to turn the screens differ only in the cells of the marks in progress, in the channel pane and the thread pane, on the cursor\'s message and on another, open or folded', async (t) => {
  const messages = [
    { from: 'ben', text: 'A plain ◐ in text.' },
    { from: 'cleo', text: 'another message', slack: { blocks: [plan('Print the banners', [task('b1', 'Proof the artwork', 'in_progress')])] } },
    { from: 'ben', text: 'the cursor\'s message', slack: { blocks: [kiosks()] }, replies: [{ from: 'cleo', text: 'a reply', slack: { blocks: [plan('Book the van', [task('v1', 'Call the driver', 'in_progress')])] } }] },
  ];
  const { tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Install the kiosks' });
  await tui.keys('z');
  await tui.until((s) => s.includes('Mount the screens'), 'the cursor\'s plan open');
  await tui.keys('Enter');
  await settled(tui, 'Book the van');
  const screens = [];
  const seen = new Set();
  const seenInThread = new Set();
  await tui.until((s) => { screens.push(s); seen.add(markAt(channelPane(s), 'Print the banners')); seenInThread.add(markAt(threadPane(s), 'Book the van')); return seen.size === 4 && seenInThread.size === 4; }, 'each of the four shapes on a mark of the channel pane and on a mark of the thread pane, with the thread open beside the channel');
  const first = screens[0];
  assert.equal(times(first.replace(/[◓◑◒]/g, '◐'), '◐'), 6, 'six ◐ are on screen: the folded plan of another message, the open plan of the cursor\'s message and its task, the same plan folded in the thread pane, the reply\'s plan, and one in plain text');
  // Where two screens differ, both hold a turning mark there.
  for (const s of screens) {
    const differs = [...s].map((c, i) => [c, first[i]]).filter(([a, b]) => a !== b);
    assert.ok(s.length === first.length && differs.every(([a, b]) => '◐◓◑◒'.includes(a) && '◐◓◑◒'.includes(b)), `from turn to turn the screens differ only in the cells of the marks in progress. Other cells that differ: ${JSON.stringify(differs.filter(([a, b]) => !('◐◓◑◒'.includes(a) && '◐◓◑◒'.includes(b))).slice(0, 10))}`);
  }
  assert.ok(screens.every((s) => body(rowWith(channelPane(s), 'A plain')) === 'A plain ◐ in text.'), 'and the ◐ in plain text never turns');
  // A redraw at one frame draws every mark in that frame's shape: the
  // five marks of a screen, the ◐ of the plain text aside, are one
  // shape. One read can land between the cells of a turn as the
  // terminal takes them, so it is two reads in a row that must not show
  // two shapes.
  const plain = first.indexOf('A plain ◐') + 8;
  const marks = [...first].map((c, i) => i).filter((i) => '◐◓◑◒'.includes(first[i]) && i !== plain);
  const shapes = screens.map((s) => marks.map((i) => s[i]).join(' '));
  const mixed = shapes.map((shown) => new Set(shown.split(' ')).size > 1);
  assert.ok(!mixed.some((m, i) => m && mixed[i + 1]), `the marks in progress of the channel pane and of the thread pane show one shape: no two reads in a row show two. The reads: ${shapes.join(' | ')}`);
});
