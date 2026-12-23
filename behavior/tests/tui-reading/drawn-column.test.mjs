// Group A of tui-reading, the reading layout: how wide text and code
// are, and where the column of messages sits in its pane.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { LONG, bar, channelPane, col, keepsDrafts, openChannel, panes, proseRows, reading, rowOf, rowWith, settled, threadPane } from './drawn-screen.mjs';

// The column of messages when message_width is at its default of 120:
// the cap plus 10 cells (the entry column-centred-in-a-wide-pane).
const COLUMN = 130;
const CAP_OFF = { 'config.toml': '[appearance]\nmessage_width = 0\n' };

// words(n) is n numbered words, "w001 w002 …": each is told from the
// others, so a row of them says which words it holds.
const words = (n, from = 1) => Array.from({ length: n }, (_, i) => `w${String(from + i).padStart(3, '0')}`).join(' ');
const widest = (rows) => Math.max(...rows.map((r) => r.length));

behavior('tui-reading/text-wraps-at-the-cap', 'text longer than its row wraps at 120 cells in a pane wider than 130 and not at the pane\'s edge, at what the pane leaves in a pane too narrow for the cap, with message_width = 0 at what the pane leaves right of the gutter, and never narrower than 20 cells, however narrow the pane', async (t) => {
  const messages = [{ from: 'ben', text: `${LONG} ${LONG} Signed, Ben.` }, { from: 'cleo', text: `${words(12)} Fin.` }];
  const prose = (screen) => proseRows(channelPane(screen), 'The delivery van', 'Signed, Ben.');

  const { w, screen } = await reading(t, { messages, cols: 200, shows: 'Signed, Ben.' });
  const wide = channelPane(screen);
  assert.ok(wide.width > COLUMN, `the pane is wider than the column, ${wide.width} cells`);
  assert.ok(widest(prose(screen)) <= 120 && widest(prose(screen)) > 109, `in a pane ${wide.width} cells wide the text wraps at 120 cells: its longest row is ${widest(prose(screen))} cells`);

  // A pane too narrow for the cap: the text has the pane less 10 cells.
  const narrowScreen = await settled(await w.terminal({ cols: 100, rows: 50 }), 'Signed, Ben.');
  const narrow = channelPane(narrowScreen);
  assert.ok(narrow.width < 120, `the second pane is too narrow for the cap, ${narrow.width} cells`);
  assert.ok(widest(prose(narrowScreen)) <= narrow.width - 10 && widest(prose(narrowScreen)) > narrow.width - 21, `in a pane ${narrow.width} cells wide the text wraps at what the pane leaves, ${narrow.width - 10} cells: its longest row is ${widest(prose(narrowScreen))} cells`);

  // A pane that leaves less than 20 cells: the text keeps 20, which is
  // four of the five-cell words a row where 18 cells hold three.
  const tinyScreen = await settled(await w.terminal({ cols: 64, rows: 80 }), 'Fin.');
  const tiny = channelPane(tinyScreen);
  assert.ok(tiny.width - 10 < 20, `the third pane leaves less than 20 cells of text: it is ${tiny.width} cells wide`);
  assert.deepEqual(proseRows(tiny, 'w001', 'Fin.'), ['w001 w002 w003 w004', 'w005 w006 w007 w008', 'w009 w010 w011 w012', 'Fin.'], `in a pane ${tiny.width} cells wide the text still wraps at 20 cells, not at the ${tiny.width - 10} the pane leaves`);

  // The cap off: what the pane leaves, in a pane the cap would bite in.
  const off = await reading(t, { messages, cols: 200, config: CAP_OFF, shows: 'Signed, Ben.' });
  const uncapped = channelPane(off.screen);
  assert.ok(widest(prose(off.screen)) > 120 && widest(prose(off.screen)) <= uncapped.width - 10, `with message_width = 0 the text wraps at what the pane leaves, ${uncapped.width - 10} cells: its longest row is ${widest(prose(off.screen))} cells`);
});

behavior('tui-reading/code-block-grows-past-the-cap', 'a code block whose longest line is longer than the text width is as wide as that line needs and the line is not wrapped, the prose beside it still wraps at the text width, a block of short lines stays the text width, and "copy" sits at each block\'s right end', async (t) => {
  // 26 words are 129 cells: longer than the text at the cap, shorter
  // than what a pane 164 cells wide leaves.
  const line = words(26);
  const messages = [
    { from: 'ben', text: `${LONG}\n\`\`\`\n${line}\n\`\`\`` },
    { from: 'cleo', text: '```\nshort line\n```' },
  ];
  const { screen } = await reading(t, { messages, cols: 200, shows: 'short line' });
  const pane = channelPane(screen);
  const textCol = col(pane, 'The delivery van');

  const row = rowWith(pane, 'w001');
  assert.ok(row?.includes(line), `the code line of ${line.length} cells is drawn whole on one row, not wrapped. Its row: ${row?.trim()}`);
  assert.ok(widest(proseRows(pane, 'The delivery van', 'lobby opens.')) <= 120, 'the prose beside the block still wraps at the text width');

  // "copy" ends where the block ends: one cell past the long line for
  // the grown block, at the text width for the block of short lines.
  const labels = pane.rows.filter((r) => /\bcopy\b/.test(r)).map((r) => r.indexOf('copy') + 4);
  assert.equal(labels.length, 2, 'each block has its "copy" label');
  const lineEnd = row.indexOf(line) + line.length;
  assert.ok(Math.abs(labels[0] - lineEnd) <= 1, `the grown block's "copy" ends at the block's right end, where its longest line ends (cell ${lineEnd}): it ends at cell ${labels[0]}`);
  assert.ok(Math.abs(labels[1] - (textCol + 120)) <= 1, `the short block stays the text width: its "copy" ends at cell ${labels[1]}, the text width ends at ${textCol + 120}`);
});

behavior('tui-reading/code-wraps-at-spaces', 'a code line wider than the pane leaves breaks at the last space that fits and the next row starts at the next word, never with that space; a run with no space breaks at the block\'s edge; the line\'s own indentation stays on its first row', async (t) => {
  const indented = `    ${words(60)}`;
  const run = 'x'.repeat(200);
  const messages = [{ from: 'ben', text: `\`\`\`\n${indented}\n${run}\n\`\`\`` }];
  const { screen } = await reading(t, { messages, cols: 200, shows: 'xxxx' });
  const pane = channelPane(screen);

  // The run with no space: its rows start where the code starts and
  // end at the block's edge.
  const codeCol = rowWith(pane, 'xxxx').indexOf('x');
  const code = pane.rows.slice(rowOf(pane, 'w001')).map((r) => r.slice(codeCol).trimEnd());
  const runRows = code.filter((r) => /^x+$/.test(r));
  const edge = runRows[0].length;
  assert.equal(runRows.join(''), run, 'the run with no space is drawn whole');
  assert.ok(runRows.length > 1 && runRows.slice(0, -1).every((r) => r.length === edge), `a run with no space breaks at the block's edge, every row but its last ${edge} cells`);

  const rows = code.slice(0, code.findIndex((r) => /^x+$/.test(r)));
  assert.ok(rows.length > 1, 'the line of words takes more than one row');
  assert.ok(rows[0].startsWith('    w001 '), `the line's own indentation stays on its first row: "${rows[0].slice(0, 12)}"`);
  rows.slice(1).forEach((r, i) => assert.match(r, /^w\d{3}/, `the next row starts at the next word, never with the space the break took: row ${i + 2} starts "${r.slice(0, 6)}"`));
  rows.slice(0, -1).forEach((r, i) => {
    const next = rows[i + 1].split(' ')[0];
    assert.ok(r.length <= edge && r.length + 1 + next.length > edge, `a row breaks at the last space that fits in ${edge} cells: row ${i + 1} is ${r.length} cells and the next word is ${next.length}`);
  });
  assert.equal(rows.join(' '), indented, 'the rows, joined with the spaces the breaks took, give back the line');
});

behavior('tui-reading/column-centred-in-a-wide-pane', 'in a pane at least 8 cells wider than the column the messages sit in a column centred in the pane, the same cells of pane on each side give or take the odd one, and the message box moves with them; a pane whose margin would be under 4 cells does not centre; with the cap off no pane centres', async (t) => {
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
  const margins = (screen) => {
    const pane = channelPane(screen);
    const left = bar(pane, 'The kiosk screens');
    return { pane, left, right: pane.width - left - COLUMN, box: bar(pane, 'Message #general') };
  };

  const { w, screen } = await reading(t, { messages, cols: 200, shows: 'arrive on Thursday.' });
  const wide = margins(screen);
  assert.ok(wide.left >= 4 && (wide.right === wide.left || wide.right === wide.left + 1), `in a pane ${wide.pane.width} cells wide the column of ${COLUMN} cells is centred: ${wide.left} cells of pane left of it and ${wide.right} right of it`);
  assert.equal(wide.box, wide.left, 'the message box\'s bar sits under the messages\' bar');

  // 138 cells is the narrowest pane that centres (a margin of 4); at
  // 136 the margin would be 3.
  const least = margins(await settled(await w.terminal({ cols: 174, rows: 50 }), 'arrive on Thursday.'));
  assert.equal(least.pane.width, 138, 'the second pane is 138 cells wide');
  assert.deepEqual([least.left, least.right], [4, 4], 'a pane 8 cells wider than the column centres it, 4 cells on each side');
  const tight = margins(await settled(await w.terminal({ cols: 172, rows: 50 }), 'arrive on Thursday.'));
  assert.equal(tight.pane.width, 136, 'the third pane is 136 cells wide');
  assert.equal(tight.left, 0, 'a pane whose margin would be 3 cells does not centre: its messages start at the pane\'s edge');

  const off = await reading(t, { messages, cols: 200, config: CAP_OFF, shows: 'arrive on Thursday.' });
  assert.equal(margins(off.screen).left, 0, 'with message_width = 0 a wide pane does not centre');
});

behavior('tui-reading/every-pane-centres-on-its-own', 'each pane\'s margin comes from that pane\'s own width: with a thread beside its channel the wide channel pane centres and the narrow thread pane does not, a zoomed thread centres in the pane it takes, and in compact mode the joined name and text start on the text column', async (t) => {
  const messages = [{ from: 'cleo', text: 'Who is on site to sign for the delivery?', replies: [{ from: 'ben', text: 'I can be there from nine.' }] }];
  const { tui } = await reading(t, { messages, cols: 330, rows: 30, shows: 'sign for the delivery?' });
  await tui.keys('Enter');
  const beside = await settled(tui, 'I can be there from nine.');
  const channel = channelPane(beside);
  const thread = threadPane(beside);
  const centred = (pane) => Math.floor((pane.width - COLUMN) / 2);
  assert.ok(channel.width >= COLUMN + 8 && thread.width < COLUMN, `the channel pane is wide (${channel.width} cells) and the thread pane beside it narrow (${thread.width})`);
  assert.equal(bar(channel, 'sign for the delivery?'), centred(channel), `the wide channel pane centres its column, ${centred(channel)} cells in`);
  assert.equal(bar(thread, 'I can be there from nine.'), 0, 'the narrow thread pane beside it does not centre');

  await tui.keys('t');
  const zoomed = threadPane(await tui.until((s) => !channelPane(s), 'the thread zoomed over its channel'));
  assert.equal(bar(zoomed, 'I can be there from nine.'), centred(zoomed), `the zoomed thread centres in the ${zoomed.width} cells it takes, ${centred(zoomed)} cells in`);
  await tui.keys('t');
  await tui.until((s) => channelPane(s), 'the channel pane back beside the thread');

  await tui.keys(':');
  await tui.type('compact');
  await tui.keys('Enter');
  const compact = channelPane(await tui.until((s) => /cleo: Who is on site/.test(s), 'the name joined to its text, in compact mode'));
  const joined = rowWith(compact, 'cleo: Who is on site');
  assert.equal(joined.search(/\S/), bar(compact, 'cleo: Who is on site'), 'the row starts with the message\'s bar');
  assert.equal(joined.slice(joined.indexOf('▌') + 1).search(/\S/), 6, 'in compact mode the joined name and text start on the text column, 7 cells right of the bar');
  assert.equal(bar(compact, 'cleo: Who is on site'), centred(compact), 'and the compact pane centres on its own width too');
});

behavior('tui-reading/pane-header-and-scrollbar-stay-at-the-edges', 'in a centred pane the header row and the scrollbar stay at the pane\'s edges, and the day divider\'s label sits over the middle of the column', async (t) => {
  // More messages than the pane holds, so that it has a scrollbar.
  const messages = Array.from({ length: 14 }, (_, i) => ({ from: i % 2 ? 'ben' : 'cleo', text: `Message number ${i + 1}.` }));
  const { w, screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'Message number 14.' });
  const pane = channelPane(screen);
  const left = bar(pane, 'Message number 14.');
  assert.ok(left >= 4, `the pane is centred, its column ${left} cells in`);

  assert.equal(pane.rows[0].indexOf('# general'), 1, 'the header row stays at the pane\'s left edge, whatever the column\'s margin');
  assert.equal(pane.rows[0].indexOf('☆'), pane.width - 2, 'and its star at the pane\'s right edge');
  // Above the box's placeholder: the box's own top row, a spacer and the
  // typing line's row. The messages are the rows above those.
  const messageRows = pane.rows.slice(1, rowOf(pane, 'Message #general') - 3);
  assert.ok(messageRows.every((r) => '│█'.includes(r.at(-1))) && messageRows.some((r) => r.at(-1) === '█'), `the scrollbar is in the pane's last cell on every row of the messages. The rows end: ${messageRows.map((r) => r.at(-1)).join('')}`);
  // The day divider stands above the first message: a taller terminal
  // of the same width shows it.
  const tall = channelPane(await settled(await w.terminal({ cols: 200, rows: 80 }), '── Today ──'));
  const label = '── Today ──';
  const middle = rowWith(tall, label).indexOf(label) + label.length / 2;
  assert.equal(bar(tall, 'Message number 1.'), left, 'the taller pane is centred as the first is');
  assert.ok(Math.abs(middle - (left + COLUMN / 2)) <= 1, `the day divider's label sits over the middle of the column (cell ${left + COLUMN / 2}): its middle is at cell ${middle}`);
});

behavior('tui-reading/system-notice-centred-in-the-column', 'a system notice (someone joined) is centred in the column, as a day divider is, and stays inside it when it wraps', async (t) => {
  const joined = '<@U0CLEO> has joined the channel';
  const messages = [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday.' },
    { from: 'cleo', text: joined, slack: { subtype: 'channel_join' } },
    { from: 'cleo', text: `${joined} from the lobby team of the northern region, `.repeat(4) + 'at last', slack: { subtype: 'channel_join' } },
    { from: 'ben', text: 'Welcome, Cleo.' },
  ];
  const { screen } = await reading(t, { messages, cols: 200, shows: 'Welcome, Cleo.' });
  const pane = channelPane(screen);
  const left = bar(pane, 'arrive on Thursday.');
  assert.ok(left >= 4, `the pane is centred, its column ${left} cells in`);

  const short = pane.rows.find((r) => /M {2}@cleo has joined the channel *$/.test(r));
  assert.ok(short, 'the notice that someone joined is drawn, with its time');
  const from = short.search(/\d/);
  const middle = (from + short.trimEnd().length) / 2;
  assert.ok(Math.abs(middle - (left + COLUMN / 2)) <= 1.5, `the notice is centred in the column, whose middle is cell ${left + COLUMN / 2}: its middle is at cell ${middle}`);

  const wrapped = pane.rows.slice(rowOf(pane, 'from the lobby team'), rowOf(pane, 'at last') + 1);
  assert.ok(wrapped.length > 1, 'the long notice wraps');
  for (const r of wrapped) {
    const text = r.replace('▌', ' ');
    assert.ok(text.search(/\S/) > left && text.trimEnd().length <= left + COLUMN, `a wrapped notice stays inside the column (cells ${left} to ${left + COLUMN}): a row of it runs from cell ${text.search(/\S/)} to ${text.trimEnd().length}`);
  }
});

behavior('tui-reading/unfocused-window-box-does-not-move', 'the message box of an unfocused window of a split, with its draft, is in the same cells when that window takes focus, in windows wide enough for a margin', async (t) => {
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
  const { w, tui } = await reading(t, { messages, cols: 340, rows: 30, shows: 'arrive on Thursday.', channels: [{ id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] }] });
  await keepsDrafts(w);
  // Ctrl+W v splits the window in two side by side; the focused one
  // goes to #launch and gets a draft.
  const launch = (s) => panes(s).find((p) => p.rows[0].includes('# launch'));
  await tui.keys('C-w');
  await tui.keys('v');
  await tui.until((s) => panes(s).filter((p) => p.rows[0].includes('# general')).length === 2, 'two windows side by side after Ctrl+W v');
  await openChannel(w, tui, 'launch');
  await tui.until((s) => launch(s) && launch(s).thick && s.includes('Launch checklist is ready for review.'), '#launch in the focused window, #general in the other');
  await tui.keys('i');
  await tui.type('A draft to keep.');
  await tui.keys('Escape');
  await tui.until((s) => s.includes('NORMAL') && s.includes('A draft to keep.'), 'the draft in the box of #launch');
  // box is where a window's box is: the cell of its bar and of its
  // text, and the box's three rows.
  const box = (s) => {
    const p = launch(s);
    const r = rowOf(p, 'A draft to keep.');
    return { bar: [p.left + 1 + p.rows[r].indexOf('▌'), r], text: [p.left + 1 + p.rows[r].indexOf('A draft to keep.'), r], rows: p.rows.slice(r - 1, r + 2).map((row) => row.trimEnd()) };
  };

  // Ctrl+W w moves the focus to the other window and back.
  await tui.keys('C-w');
  await tui.keys('w');
  const unfocused = await tui.until((s) => launch(s) && !launch(s).thick && launch(s).rows.some((r) => r.includes('A draft to keep.')), 'the window of #launch without the focus, its draft drawn in its box');
  await tui.keys('C-w');
  await tui.keys('w');
  const focused = await tui.until((s) => launch(s) && launch(s).thick && launch(s).rows.some((r) => r.includes('A draft to keep.')), 'the window of #launch with the focus again');
  assert.deepEqual(box(unfocused), box(focused), 'the box of the window with the draft is in the same cells unfocused as focused');
  assert.ok(box(focused).bar[0] > launch(focused).left + 1, `and the window has a margin: its box starts ${box(focused).bar[0] - launch(focused).left - 1} cells in`);
});
