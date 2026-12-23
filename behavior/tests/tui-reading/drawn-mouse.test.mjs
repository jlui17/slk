// The entries of groups A to C of tui-reading that show at the mouse: a
// click on what is drawn in a message, a click on a fold row, and a
// click, a middle click and the wheel beside the message box. A click is
// what the terminal reports to slk for one (drawn-screen.mjs).
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { LONG, bar, cellOf, cells, channelPane, click, coloured, copied, drag, keepsDrafts, kioskWith, reading, richText, rowOf, rowWith, section, settled, text, threadPane, wheel } from './drawn-screen.mjs';
import { servePictures } from './drawn-pictures.mjs';

// A plain click on a message moves the cursor to it and opens no thread.
const CLICK_SELECTS = { 'config.toml': '[appearance]\nclick_opens_thread = false\n' };

const card = (lines) => ({ id: 1, color: '36a64f', title: 'Delivery note', text: Array.from({ length: lines }, (_, i) => `line ${i + 1} of ${lines}`).join('\n'), fallback: 'Delivery note' });
const task = (id, title, status) => ({ type: 'task_card', task_id: id, title, status });
const plan = (title) => ({ type: 'plan', block_id: 'plan', title, tasks: [task('t1', 'Unpack the crates', 'complete'), task('t2', 'Mount the screens', 'complete')] });
// A message of an app's, with a button to press.
const asks = (question, label) => ({ bot_id: 'B0KIOSK', app_id: 'A0KIOSK', blocks: [{ type: 'section', block_id: 'q', text: { type: 'mrkdwn', text: question } }, { type: 'actions', block_id: 'acts', elements: [{ type: 'button', action_id: 'approve', text: { type: 'plain_text', text: label }, value: 'yes' }] }] });
const eyes = { reactions: [{ name: 'eyes', users: ['U0BEN'], count: 1 }] };
const FILES = 'https://files.slack.com';
const picture = { id: 'F0DIAG', name: 'diag.png', title: 'diag.png', mimetype: 'image/png', filetype: 'png', url_private: `${FILES}/files-pri/T0KIOSK-F0DIAG/diag.png`, thumb_360: `${FILES}/files-tmb/T0KIOSK-F0DIAG/diag_360.png`, thumb_360_w: 360, thumb_360_h: 360, original_w: 360, original_h: 360, size: 4000 };

// cursorOn says whether the cursor is on a message of name's: the
// cursor's message alone shows its long date on its name row.
const cursorOn = (screen, name) => new RegExp(`${name} {2}\\w{3} \\w{3} \\d+, `).test(screen);

// clicking starts slk on #general with messages, with a browser that
// records what it is asked to open and a Slack that takes a button's
// press (the fake has no blocks.actions).
async function clicking(t, { messages, cols, rows, shows }) {
  const w = await world(t, { workspace: kioskWith(messages), config: CLICK_SELECTS });
  await servePictures(w);
  await w.slack.answer('blocks.actions', () => ({ ok: true }));
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ cols, rows, env: { BROWSER: browser.path } });
  await settled(tui, shows);
  return { w, tui, browser };
}

behavior('tui-reading/clicks-land-where-things-are-drawn', 'a click acts on the link, "copy" label, reaction pill, button, fold row, plan header or picture drawn under the pointer, in a centred pane and in a pane so narrow that a row wraps again, and a click where the thing was before the column moved does nothing', async (t) => {
  const messages = [
    { from: 'ben', text: 'Run this:\n```\nsudo kiosk start\n```' },
    { from: 'cleo', text: 'Thanks, both of you.', slack: eyes },
    { from: 'ben', text: 'approve', slack: asks('Approve the order?', 'Approve') },
    { from: 'cleo', text: 'The floor plan is here: <https://example.test/floor|the floor plan>' },
    { from: 'ben', text: 'A long card.', slack: { attachments: [card(7)] } },
    { from: 'cleo', text: 'the plan', slack: { blocks: [plan('Install the kiosks')] } },
    { from: 'ben', text: 'A picture.', slack: { files: [picture] } },
  ];
  const { w, tui, browser } = await clicking(t, { messages, cols: 200, rows: 70, shows: 'A picture.' });
  // The posted picture is wider than a person's, which is four cells.
  const first = await tui.until((s) => s.includes('▀▀▀▀▀'), 'the picture drawn');
  const left = bar(channelPane(first), 'A picture.');
  assert.ok(left >= 4, `the pane is centred, its column ${left} cells in`);
  // before is the cell a thing had before the column moved: as many
  // cells left of it as the pane's margin.
  const before = ([column, row]) => [column - left, row];
  const now = async (what, at) => cellOf(await tui.screen(), what, at);

  // The "copy" label.
  let cell = await now('copy', { dx: 1 });
  await click(tui, before(cell));
  await tui.until((s) => cursorOn(s, 'ben'), 'the cursor on the message with the code, after a click where its "copy" label was before the column moved');
  await stays(async () => !(await tui.screen()).includes('Copied'), 'the status bar without "Copied", after a click where the "copy" label was before the column moved', 400);
  await click(tui, cell);
  await tui.until((s) => s.includes('Copied 16 chars'), 'the status bar saying "Copied 16 chars" after a click on the "copy" label where it is drawn');

  // The reaction pill.
  cell = await now('👀');
  await click(tui, before(cell));
  await tui.until((s) => cursorOn(s, 'cleo'), 'the cursor on the message with the reaction, after a click where its pill was before the column moved');
  await click(tui, cell);
  await w.slack.until(() => w.slack.sent('reactions.add').length, 'a reactions.add after a click on the reaction pill where it is drawn');
  assert.equal(w.slack.sent('reactions.add')[0].fields.name, 'eyes', 'the click added the reaction of the pill');

  // The button.
  cell = await now('[ Approve ]', { dx: 2 });
  await click(tui, before(cell));
  await click(tui, cell);
  await w.slack.until(() => w.slack.sent('blocks.actions').length, 'a blocks.actions after a click on the button where it is drawn');
  assert.equal(JSON.parse(w.slack.sent('blocks.actions')[0].fields.actions)[0].action_id, 'approve', 'the click pressed the button');

  // The link.
  cell = await now('the floor plan', { dx: 2 });
  await click(tui, before(cell));
  await click(tui, cell);
  let opened;
  await w.slack.until(async () => (opened = await browser.calls()).length, 'the browser asked to open the link after a click on it where it is drawn');
  assert.deepEqual(opened, [['https://example.test/floor']], 'the click opened the link, once');

  // The fold row and the plan header.
  await click(tui, await now('▸ 4 more lines · z to expand', { dx: 2 }));
  await tui.until((s) => s.includes('▾ z to collapse') && s.includes('line 7 of 7'), 'the card open after a click on its fold row where it is drawn');
  await click(tui, await now('Install the kiosks ▸', { dx: 2 }));
  await tui.until((s) => s.includes('Install the kiosks ▾') && s.includes('Mount the screens'), 'the plan open after a click on its header where it is drawn');

  // The picture.
  cell = await now('▀▀▀▀▀', { dx: 2 });
  await click(tui, before(cell));
  await click(tui, cell);
  await tui.until((s) => s.includes('diag.png  •'), 'the full-screen preview after a click on the picture where it is drawn');
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('diag.png  •'), 'the preview closed');

  // Each wrong click was one slk took before the right one, and none of
  // them acted.
  await stays(() => w.slack.sent('reactions.add').length === 1 && w.slack.sent('reactions.remove').length === 0 && w.slack.sent('blocks.actions').length === 1, 'one reaction added and one press sent: the clicks where the pill and the button were before the column moved did nothing', 400);
  assert.equal((await browser.calls()).length, 1, 'the click where the link was before the column moved opened nothing');

  // A pane so narrow that the text above each thing wraps: each is hit
  // on the row it is drawn on, and a click one row above it is a click
  // on the message.
  const narrowMessages = [
    { from: 'ben', text: LONG, slack: { attachments: [card(7)] } },
    { from: 'cleo', text: 'the plan', slack: { blocks: [richText(section(text(LONG))), plan('Install the kiosks')] } },
    { from: 'ben', text: 'approve', slack: asks(LONG, 'Approve') },
    { from: 'cleo', text: LONG, slack: eyes },
    { from: 'ben', text: 'The last word.' },
  ];
  const narrow = await clicking(t, { messages: narrowMessages, cols: 100, rows: 70, shows: 'The last word.' });
  const pane = channelPane(await narrow.tui.screen());
  assert.ok(bar(pane, 'The last word.') === 0 && rowOf(pane, 'lobby opens.') - rowOf(pane, 'The delivery van') >= 3, 'the narrow pane has no margin, and the long text wraps over several rows');
  const there = async (what, at) => cellOf(await narrow.tui.screen(), what, at);
  const above = ([column, row]) => [column, row - 1];

  cell = await there('▸ 4 more lines · z to expand', { dx: 2 });
  await click(narrow.tui, above(cell));
  const onCard = await narrow.tui.until((s) => cursorOn(s, 'ben'), 'the cursor on the message with the card, after a click one row above its fold row');
  assert.ok(onCard.includes('▸ 4 more lines · z to expand'), 'a click one row above the fold row does not open the card');
  await click(narrow.tui, cell);
  await narrow.tui.until((s) => s.includes('▾ z to collapse') && s.includes('line 7 of 7'), 'the card open after a click on its fold row, in the narrow pane');

  cell = await there('Install the kiosks ▸', { dx: 2 });
  await click(narrow.tui, above(cell));
  const onPlan = await narrow.tui.until((s) => cursorOn(s, 'cleo'), 'the cursor on the message with the plan, after a click one row above its header');
  assert.ok(onPlan.includes('Install the kiosks ▸'), 'a click one row above the plan\'s header does not open it');
  await click(narrow.tui, cell);
  await narrow.tui.until((s) => s.includes('Install the kiosks ▾') && s.includes('Mount the screens'), 'the plan open after a click on its header, in the narrow pane');

  cell = await there('[ Approve ]', { dx: 2 });
  await click(narrow.tui, above(cell));
  await narrow.tui.until((s) => cursorOn(s, 'ben'), 'the cursor on the message with the button, after a click one row above it');
  await click(narrow.tui, cell);
  await narrow.w.slack.until(() => narrow.w.slack.sent('blocks.actions').length, 'a blocks.actions after a click on the button, in the narrow pane');

  cell = await there('👀');
  await click(narrow.tui, above(cell));
  await narrow.tui.until((s) => cursorOn(s, 'cleo'), 'the cursor on the message with the reaction, after a click one row above its pill');
  await click(narrow.tui, cell);
  await narrow.w.slack.until(() => narrow.w.slack.sent('reactions.add').length, 'a reactions.add after a click on the reaction pill, in the narrow pane');
  await stays(() => narrow.w.slack.sent('reactions.add').length === 1 && narrow.w.slack.sent('reactions.remove').length === 0 && narrow.w.slack.sent('blocks.actions').length === 1, 'one reaction added and one press sent in the narrow pane: the clicks one row above the pill and the button did nothing', 400);
});

behavior('tui-reading/click-on-a-fold-row-folds', 'a click on a card\'s fold row or on any row of a plan\'s header makes that message the cursor\'s and opens or closes its cards and plans, as z does, and does not open the thread', async (t) => {
  const messages = [
    { from: 'cleo', text: 'A long card.', slack: { attachments: [card(7)] }, replies: [{ from: 'ben', text: 'A reply.' }] },
    { from: 'ben', text: 'the plan', slack: { blocks: [plan(`${LONG} Finally`)], attachments: [card(9)] }, replies: [{ from: 'cleo', text: 'Another reply.' }] },
    { from: 'cleo', text: 'The newest message.' },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 70, shows: 'The newest message.' });
  assert.ok(cursorOn(screen, 'cleo') && rowOf(channelPane(screen), 'The newest message.') > rowOf(channelPane(screen), 'Finally ▸'), 'the cursor starts on the newest message, under the two that fold');
  const now = async (what, at) => cellOf(await tui.screen(), what, at);

  // The card's fold row.
  await click(tui, await now('▸ 4 more lines · z to expand', { dx: 2 }));
  const opened = await tui.until((s) => s.includes('line 7 of 7') && s.includes('▾ z to collapse'), 'the card open after a click on its fold row');
  assert.match(rowWith(channelPane(opened), 'cleo  '), /cleo {2}\w{3} \w{3} \d+, /, 'the clicked message is the cursor\'s');
  assert.ok(!threadPane(opened), 'the click did not open the thread');
  assert.ok(opened.includes('▸ 6 more lines · z to expand') && opened.includes('Finally ▸'), 'the other message\'s card and plan stay folded');
  await click(tui, await now('▾ z to collapse', { dx: 2 }));
  await tui.until((s) => !s.includes('line 7 of 7') && s.includes('▸ 4 more lines · z to expand'), 'the card folded again after a click on its "▾ z to collapse" row');

  // A plan's header that wraps over two rows: its first row has no
  // chevron. The click opens the plan and the message's card together.
  await click(tui, await now('The delivery van', { dx: 4 }));
  const both = await tui.until((s) => s.includes('Finally ▾') && s.includes('Mount the screens') && s.includes('line 9 of 9'), 'the plan and the card of its message both open after a click on the first row of the plan\'s header');
  assert.ok(cursorOn(both, 'ben'), 'the clicked message is the cursor\'s');
  assert.ok(!threadPane(both), 'the click did not open the thread');
  await click(tui, await now('Finally ▾'));
  const shut = await tui.until((s) => s.includes('Finally ▸') && !s.includes('Mount the screens') && !s.includes('line 9 of 9'), 'the plan and the card both folded again after a click on the header\'s last row');
  assert.ok(!threadPane(shut), 'and no thread is open');
});

behavior('tui-reading/click-beside-the-message-box-does-nothing', 'a click, a middle click or the wheel in the margin beside the message box or its popup does nothing, and the same acts inside the box\'s cells work: a click or a middle click focuses the box, and the wheel moves the popup\'s mark', async (t) => {
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }, { from: 'cleo', text: 'Who is on site?' }];
  const { w, tui, screen } = await reading(t, { messages, cols: 200, rows: 40, config: CLICK_SELECTS, shows: 'Who is on site?' });
  await keepsDrafts(w);
  const pane = channelPane(screen);
  const left = bar(pane, 'Who is on site?');
  assert.ok(left >= 4 && bar(pane, 'Message #general') === left, `the pane is centred and its box with it, ${left} cells in`);
  const [boxColumn, boxRow] = cellOf(screen, 'Message #general');
  // Two cells of the box's row: one in the margin left of the box, two
  // cells inside the pane's border, and one in the box.
  const beside = [pane.left + 3, boxRow];
  const inside = [boxColumn + 2, boxRow];
  // The status bar names the mode: INSERT while a box has the keys.
  const writing = (s) => /^ *INSERT /m.test(s);
  const normal = (s) => /^ *NORMAL /m.test(s);

  // A click beside the box: the next key is still a reader's key.
  assert.ok(cursorOn(screen, 'cleo') && normal(screen), 'at first the cursor is on the newest message, and no box has the keys');
  await click(tui, beside);
  await tui.keys('k');
  const afterClick = await tui.until((s) => cursorOn(s, 'ben'), 'the cursor moved up by k after a click in the margin beside the box: the box did not take the key');
  assert.ok(afterClick.includes('Message #general') && normal(afterClick), 'a click in the margin beside the box does not focus it');
  // A middle click beside the box.
  await click(tui, beside, 1);
  await tui.keys('j');
  const afterMiddle = await tui.until((s) => cursorOn(s, 'cleo'), 'the cursor moved down by j after a middle click in the margin beside the box: the box did not take the key');
  assert.ok(afterMiddle.includes('Message #general') && normal(afterMiddle), 'a middle click in the margin beside the box does not focus it');
  // The same two inside the box's cells.
  // Waits on slk: a middle click in the box pastes nothing through the clipboard bridge (it reads the container's own clipboard, where Ctrl+V asks the bridge), so only the focus is held here.
  await click(tui, inside, 1);
  await tui.until(writing, 'the box focused after a middle click inside it');
  await tui.keys('Escape');
  await tui.until(normal, 'the box left again');
  await click(tui, inside);
  await tui.until(writing, 'the box focused after a click inside it');

  // The wheel beside the emoji popup, then over it: the popup's mark (▌)
  // moves one row down, for the notch over it.
  await tui.type(':smi');
  const popup = await tui.until((s) => /│▌ \S+ +:smile: /.test(s), 'the emoji popup, its mark on its first row, :smile:');
  const [popupColumn, popupRow] = cellOf(popup, ':smile:');
  await wheel(tui, [beside[0], popupRow]);
  await wheel(tui, [popupColumn, popupRow]);
  const moved = await tui.until((s) => !/│▌ \S+ +:smile: /.test(s), 'the popup\'s mark off its first row after a notch of the wheel over the popup');
  assert.match(moved, /│▌ \S+ +:smile_cat: /, 'the mark is on the popup\'s second row: the notch in the margin beside the popup did not move it');
});

behavior('tui-reading/copy-label-copies-its-block', 'a click on "copy" on a code block\'s top row puts that block\'s code on the clipboard, with no fence and no language tag, entities decoded, tabs kept and lines unbroken, and the status bar says how many characters', async (t) => {
  // 40 words are 199 characters: more than a row of the block holds.
  const line = Array.from({ length: 40 }, (_, i) => `w${String(i + 1).padStart(3, '0')}`).join(' ');
  const messages = [
    { from: 'ben', text: `Run this:\n\`\`\`\nif a &lt; b {\n\treturn 1\n}\n\`\`\`\nand then this:\n\`\`\`\n${line}\n\`\`\`` },
    { from: 'cleo', text: 'tagged', slack: { blocks: [richText({ type: 'rich_text_preformatted', language: 'go', elements: [text('fmt.Println("hi")')] })] } },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 120, rows: 50, config: CLICK_SELECTS, shows: 'fmt.Println' });
  const rows = screen.split('\n');
  // The three "copy" labels, top to bottom, each a cell inside its label.
  const labels = rows.map((r, i) => [r.search(/\bcopy\b/) + 1, i]).filter(([column]) => column > 0);
  assert.equal(labels.length, 3, 'each of the three blocks has its "copy" label');
  assert.ok(rows[labels[1][1] + 1].includes('w001') && rows[labels[1][1] + 2].includes(' w0') && / Go +copy/.test(rows[labels[2][1]]), 'the second block\'s long line is wrapped on screen, and the third is tagged Go');
  assert.equal(await copied(tui), '', 'nothing is on the clipboard before a click');

  const copies = async (label, code, what) => {
    await click(tui, label);
    await tui.until((s) => s.includes(`Copied ${code.length} chars`), `the status bar saying "Copied ${code.length} chars" after a click on ${what}`);
    await until(async () => (await copied(tui)) === code, `the code of ${what} on the clipboard`).catch(async (e) => { throw new Error(`${e.message}. The clipboard holds: ${JSON.stringify(await copied(tui))}`); });
  };
  await copies(labels[0], 'if a < b {\n\treturn 1\n}', 'the first block\'s "copy": no fence, the entity decoded and the tab kept');
  await copies(labels[1], line, 'the second block\'s "copy": its line unbroken');
  await copies(labels[2], 'fmt.Println("hi")', 'the third block\'s "copy": no language tag');

  // A click one row under a label is a click on the code's text.
  await click(tui, [labels[0][0], labels[0][1] + 1]);
  await tui.until((s) => cursorOn(s, 'ben'), 'the cursor on the first message, after a click one row under its "copy" label');
  await stays(async () => (await copied(tui)) === 'fmt.Println("hi")', 'the clipboard as the last "copy" left it, after a click one row under a label', 400);
});

behavior('tui-reading/drag-highlight-stays-in-the-column', 'a drag\'s highlight stops at the column\'s right edge, or at the end of a code row wider than the column, and what lands on the clipboard has none of the margin\'s cells and no trailing spaces', async (t) => {
  // 26 words are 129 cells: a code row wider than the text's 120.
  const code = Array.from({ length: 26 }, (_, i) => `w${String(i + 1).padStart(3, '0')}`).join(' ');
  const messages = [{ from: 'ben', text: `First row of Ben.\nSecond row of Ben.\n\`\`\`\n${code}\n\`\`\`\nLast row of Ben.` }, { from: 'cleo', text: 'The newest message.' }];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 30, config: CLICK_SELECTS, shows: 'The newest message.' });
  const pane = channelPane(screen);
  const left = bar(pane, 'First row of Ben.');
  assert.ok(left >= 4, `the pane is centred, its column ${left} cells in`);
  const from = cellOf(screen, 'First row', { dx: 6 });
  const to = [pane.right - 3, cellOf(screen, 'Last row of Ben.')[1]];
  await drag(tui, from, to);
  await tui.until((s) => /Copied \d+ chars/.test(s), 'the status bar saying how many characters the drag copied');

  // The highlight: the cells whose background is the one under the
  // drag's first cell. The column runs 130 cells from its bar.
  const rows = screen.split('\n');
  const lit = (await coloured(tui)).split('\n').map(cells);
  const highlight = lit[from[1]][from[0]].bg;
  const spans = lit.slice(from[1], to[1] + 1).map((row) => { const at = row.map((cell, i) => (cell.bg === highlight ? i : -1)).filter((i) => i >= 0); return [at[0], at.at(-1), at.length]; });
  const barAt = rows[from[1]].indexOf('▌');
  const edge = barAt + 129;
  const codeRow = rows.findIndex((r) => r.includes(code)) - from[1];
  const codeEnd = rows[from[1] + codeRow].indexOf(code) + code.length - 1;
  assert.ok(codeEnd > edge && codeEnd < pane.right - 3, `the code row ends past the column's right edge (cell ${edge}) and short of the pointer: at cell ${codeEnd}`);
  assert.ok(spans.every(([first, last, n]) => n === last - first + 1), 'the highlight is one run of cells on each row');
  assert.deepEqual(spans[0].slice(0, 2), [from[0], edge], 'on its first row the highlight runs from the cell the drag started on to the column\'s right edge');
  spans.slice(1).forEach(([first, last], i) => {
    assert.equal(first, barAt + 1, `row ${i + 2} of the drag is highlighted from the cell after the message's bar: no cell of the left margin is`);
    if (i + 1 !== codeRow && i + 2 !== codeRow) assert.equal(last, edge, `row ${i + 2} of the drag is highlighted up to the column's right edge (cell ${edge}) and no further, though the pointer went on into the margin`);
  });
  assert.equal(spans[codeRow][1], codeEnd, 'the code row wider than the column is highlighted up to its own end');

  // The clipboard: the rows under the drag as they are drawn, from the
  // cell after the bar, without the spaces at their ends.
  const drawn = rows.slice(from[1], to[1] + 1).map((r, i) => r.slice(i === 0 ? from[0] : barAt + 1, pane.right).trimEnd());
  const got = await until(async () => (await copied(tui)) || null, 'what the drag copied, on the clipboard');
  assert.deepEqual(got.split('\n'), drawn, 'the clipboard holds the text under the drag, with none of the margin\'s cells and no trailing spaces');
  assert.ok(got.split('\n').length === to[1] - from[1] + 1 && got.includes(`\n       ${code}\n`), 'the code row is copied whole');
});
