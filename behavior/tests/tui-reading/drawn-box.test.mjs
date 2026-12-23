// Group A of tui-reading, the reading layout: the message box and the
// rows around it.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { LONG, bar, channelPane, col, keepsDrafts, openChannel, proseRows, reading, rowOf, rowWith, settled, threadPane } from './drawn-screen.mjs';

const COLUMN = 130;
const widest = (rows) => Math.max(...rows.map((r) => r.length));

behavior('tui-reading/message-box-covers-the-column', 'a pane\'s message box covers the column: its bar under the messages\' bar and its text on their text column, wrapping at their text width, in the channel pane and in the thread pane; in a pane with no margin it spans the pane', async (t) => {
  const messages = [{ from: 'cleo', text: 'Who is on site to sign for the delivery?', replies: [{ from: 'ben', text: 'I can be there from nine.' }] }];
  const { w, tui, screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'sign for the delivery?' });
  await keepsDrafts(w);
  const pane = channelPane(screen);
  const left = bar(pane, 'sign for the delivery?');
  const textCol = col(pane, 'Who is on site');
  assert.ok(left >= 4, `the channel pane is centred, its column ${left} cells in`);
  assert.equal(bar(pane, 'Message #general'), left, 'the message box\'s bar sits under the messages\' bar');
  assert.equal(col(pane, 'Message #general'), textCol, 'the empty box\'s placeholder starts on the messages\' text column');

  // Typed text: on the text column, wrapping at the text width.
  await tui.keys('i');
  await tui.type(LONG);
  const typed = channelPane(await tui.until((s) => s.includes('The delivery van') && s.includes('lobby opens.'), 'the typed text in the box'));
  assert.equal(col(typed, 'The delivery van'), textCol, 'typed text starts on the cell a message\'s text starts on');
  const rows = proseRows(typed, 'The delivery van', 'lobby opens.');
  assert.ok(rows.length > 1 && widest(rows) <= 120 && widest(rows) > 109, `typed text wraps at the messages' text width of 120 cells: its longest row is ${widest(rows)} cells`);
  assert.equal(bar(typed, 'The delivery van'), left, 'and the box\'s bar stays under the messages\' bar while it holds text');
  await tui.keys('Escape');
  // The next key waits for the box to be left: a key sent right after
  // Escape can reach slk in the same read, as one key held with Alt.
  await tui.until((s) => s.includes('NORMAL'), 'the box left, the status bar saying NORMAL');

  // The thread pane beside it is too narrow for a margin: its box
  // spans the pane, with the text on the replies' text column.
  await tui.keys('Enter');
  const beside = threadPane(await settled(tui, 'I can be there from nine.'));
  assert.equal(bar(beside, 'I can be there from nine.'), 0, 'the thread pane has no margin');
  await tui.keys('i');
  await tui.type('On my way to the dock.');
  const reply = threadPane(await tui.until((s) => s.includes('On my way to the dock.'), 'the typed reply in the thread\'s box'));
  assert.equal(bar(reply, 'On my way to the dock.'), 0, 'in a pane with no margin the box starts at the pane\'s edge');
  assert.equal(col(reply, 'On my way to the dock.'), col(reply, 'I can be there from nine.'), 'and the thread box\'s text starts on the replies\' text column');
});

behavior('tui-reading/message-box-placeholder-is-one-row', 'a placeholder longer than the empty message box is cut with "…" to one row and never wraps to a second', async (t) => {
  const name = 'launch-of-the-kiosk-programme-for-every-lobby-of-the-northern-region-and-the-southern-one';
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
  const { w, tui, screen } = await reading(t, { messages, cols: 100, rows: 30, shows: 'arrive on Thursday.', channels: [{ id: 'C0LAUNCH', name, messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] }] });
  // The box of #general, whose placeholder fits: three rows.
  const box = (pane) => {
    const rows = [];
    for (let i = pane.rows.length - 1; i >= 0 && pane.rows[i].trimStart().startsWith('▌'); i--) rows.unshift(pane.rows[i].replace('▌', '').trim());
    return rows;
  };
  assert.deepEqual(box(channelPane(screen)), ['', 'Message #general... (i to insert)', ''], 'a placeholder that fits is drawn whole, in a box of three rows');

  await openChannel(w, tui, 'launch');
  const pane = channelPane(await tui.until((s) => s.includes('Launch checklist is ready for review.') && s.includes('Message #launch'), 'the long-named channel, with its empty message box'));
  const rows = box(pane);
  assert.ok(`Message #${name}`.length > pane.width, `the placeholder of #${name} is longer than the pane's ${pane.width} cells`);
  assert.ok(rows.length === 3 && rows[0] === '' && rows[2] === '' && /^Message #launch-of-the-kiosk\S*…$/.test(rows[1]), `the long placeholder is cut with "…" to one row, in a box as tall as any empty box. The box's rows: ${JSON.stringify(rows)}`);
});

behavior('tui-reading/rows-around-the-message-box-sit-in-the-column', 'in a centred pane the typing line and a completion popup sit in the column, not at the pane\'s edge, and the draft preview\'s title rule spans the column while its body wraps where the sent message will', async (t) => {
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
  const { w, tui, screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'arrive on Thursday.' });
  await keepsDrafts(w);
  const left = bar(channelPane(screen), 'arrive on Thursday.');
  assert.ok(left >= 4, `the pane is centred, its column ${left} cells in`);

  await w.slack.send({ type: 'user_typing', channel: 'C0GENERAL', user: 'U0BEN' });
  const typing = channelPane(await tui.until((s) => s.includes('ben is typing'), 'the line "ben is typing"'));
  const at = col(typing, 'ben is typing');
  assert.ok(at >= left && at <= left + 7, `the typing line sits in the column, between its left edge (cell ${left}) and the text column: it starts at cell ${at}`);

  // A completion popup: the emoji names, above the box.
  await tui.keys('i');
  await tui.type('Thanks :smi');
  const popup = channelPane(await tui.until((s) => s.includes(':smile:'), 'the emoji completion popup'));
  const top = popup.rows[rowOf(popup, ':smile:') - 1];
  assert.ok(top.indexOf('╭') === left && top.indexOf('╮') < left + COLUMN && top.indexOf('╮') > left + 100, `the completion popup spans the column (cells ${left} to ${left + COLUMN}), not the pane: its border runs from cell ${top.indexOf('╭')} to ${top.indexOf('╮')}`);
  await tui.keys('Escape');
  // The next key waits for the popup to close: a key sent right after
  // Escape can reach slk in the same read, as one key held with Alt.
  await tui.until((s) => !s.includes(':smile:'), 'the completion popup closed after Escape');

  // The draft preview: a title rule across the column, and the draft
  // as it will be drawn once sent.
  await tui.keys('i');
  await tui.keys('C-u');
  await tui.type(`*Heads up* ${LONG} Signed, Ana.`);
  await tui.keys('C-r');
  const preview = channelPane(await tui.until((s) => s.includes('draft preview'), 'the draft preview above the box'));
  const rule = rowWith(preview, 'draft preview');
  assert.deepEqual([rule.search(/\S/), rule.trimEnd().length], [left, left + COLUMN], 'the draft preview\'s title rule spans the column, from its left edge to its right');
  const body = preview.rows.slice(rowOf(preview, 'draft preview') + 1, rowOf(preview, '*Heads up*')).filter((r) => r.trim()).map((r) => r.trim());
  assert.ok(body[0].startsWith('Heads up The delivery van') && widest(body) <= 120 && widest(body) > 109, `the preview's body wraps where the sent message will, at 120 cells: its longest row is ${widest(body)} cells. Its rows: ${JSON.stringify(body)}`);
});
