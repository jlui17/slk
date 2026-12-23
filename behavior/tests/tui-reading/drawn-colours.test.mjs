// What a reader sees only as colour: which cells of a pane carry the
// selection tint, a mention's highlight or a search's, the two colours
// of an author name with a bracketed suffix, the blue and the yellow of
// the status words, and the cells of a mention that are a terminal
// hyperlink. The colours are the ones the harness's terminal keeps for
// each cell (256 of them), so a test here says which cells share a
// colour, or that a colour is a blue or a yellow, never which colour of
// a theme it is.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { LONG, channelPane, kioskWith, lit, openChannel, reading, richText, section, settled, text } from './drawn-screen.mjs';

// The column: its bar, six cells of gutter, 120 of text and three more.
const COLUMN = 130;
const words = (n) => Array.from({ length: n }, (_, i) => `w${String(i + 1).padStart(3, '0')}`).join(' ');

// read is a terminal's screen read once, as text and as cells: lines[r]
// is row r's text and cells[r][c] the cell under its character c.
async function read(tui) {
  const cells = await lit(tui);
  const lines = cells.map((row) => row.map((c) => c.ch).join(''));
  return { cells, lines, screen: lines.join('\n') };
}
const rowOf = (seen, what) => seen.lines.findIndex((l) => l.includes(what));
// spans is the backgrounds of a row's cells from one column to another,
// as runs: [[background, cells], ...].
function spans(row, from, to) {
  const out = [];
  for (const c of row.slice(from, to + 1)) {
    if (out.length && out.at(-1)[0] === c.bg) out.at(-1)[1]++;
    else out.push([c.bg, 1]);
  }
  return out;
}
// The cells of a row from one column to another that do not have the
// background `plain`: [first, last], or [] for none.
function coloured(row, from, to, plain) {
  const at = [];
  for (let c = from; c <= to; c++) if (row[c].bg !== plain) at.push(c);
  return at.length ? [at[0], at.at(-1)] : [];
}
const onCursor = (name) => new RegExp(`${name} {2}\\w{3} \\w{3} \\d+, `);

behavior('tui-reading/selected-tint-covers-the-column', 'the selection tint covers the column from its left edge to its right edge on every row of the cursor\'s message and no cell of the margins, the highlight of a message that mentions the reader the same cells, and in a pane with no margin the tint spans the pane', async (t) => {
  const messages = [
    { from: 'cleo', text: 'Above the others.' },
    { from: 'ben', text: `Can <@U0ANA> sign for it? ${LONG} Thanks.` },
    { from: 'cleo', text: `${LONG} The last.` },
  ];
  // People's pictures are off: a picture's cells have the picture's
  // colours, whatever tint is under them.
  const { w, tui } = await reading(t, { messages, cols: 200, rows: 40, config: { 'config.toml': '[appearance]\nshow_avatars = false\n' }, shows: 'The last.' });
  const wide = await read(tui);
  const pane = channelPane(wide.screen);
  const left = wide.lines[rowOf(wide, 'Above the others.')].indexOf('▌');
  const right = left + COLUMN - 1;
  assert.ok(left > pane.left + 1 && right < pane.right - 1, `the pane has a margin on both sides of the column: the pane is cells ${pane.left + 1} to ${pane.right - 1}, the column ${left} to ${right}`);
  // The pane's own background: a cell of text of a message that is
  // neither the cursor's nor a mention.
  const plain = wide.cells[rowOf(wide, 'Above the others.')][left + 7].bg;

  // The cursor's message: its name row and its rows of text.
  const selected = [rowOf(wide, 'The last.') - 2, rowOf(wide, 'The last.') - 1, rowOf(wide, 'The last.')];
  assert.match(wide.lines[selected[0]], onCursor('cleo'), 'the cursor is on the newest message, which takes a name row and two rows of text');
  const tint = wide.cells[selected[0]][left].bg;
  assert.notEqual(tint, plain, 'the cursor\'s message has another background than a message the cursor is not on');
  for (const r of selected) {
    assert.deepEqual(spans(wide.cells[r], pane.left + 1, pane.right - 1), [[plain, left - pane.left - 1], [tint, COLUMN], [plain, pane.right - 1 - right]], `the selection tint covers the column and no cell of the margins, on row ${r - selected[0] + 1} of the cursor's message: "${wide.lines[r].trim().slice(0, 40)}"`);
  }

  // The message that mentions the reader: its name row carries the
  // highlight alone, its text rows also the mention's own colours.
  const mention = [rowOf(wide, 'sign for it?') - 1, rowOf(wide, 'sign for it?'), rowOf(wide, 'Thanks.')];
  const highlight = wide.cells[mention[0]][left].bg;
  assert.ok(highlight !== plain && highlight !== tint, `a message that mentions the reader has a background of its own: ${JSON.stringify({ plain, tint, highlight })}`);
  assert.deepEqual(spans(wide.cells[mention[0]], pane.left + 1, pane.right - 1), [[plain, left - pane.left - 1], [highlight, COLUMN], [plain, pane.right - 1 - right]], 'a mention\'s highlight covers the column and no cell of the margins on the name row');
  for (const r of mention) {
    assert.deepEqual(coloured(wide.cells[r], pane.left + 1, pane.right - 1, plain), [left, right], `a mention's highlight runs from the column's left edge to its right edge on the row "${wide.lines[r].trim().slice(0, 40)}"`);
    assert.ok(wide.cells[r].slice(left, right + 1).every((c) => c.bg !== plain), 'and leaves no cell of the column plain');
  }

  // A pane with no margin: the tint spans it.
  const term = await w.terminal({ cols: 120, rows: 40 });
  await settled(term, 'The last.');
  const narrow = await read(term);
  const np = channelPane(narrow.screen);
  assert.ok(np.width < COLUMN, `the second pane is narrower than the column, ${np.width} cells`);
  const top = narrow.lines.findIndex((l) => onCursor('cleo').test(l));
  const bottom = rowOf(narrow, 'The last.');
  assert.ok(top > 0 && bottom > top + 1, 'the cursor\'s message is on screen there, over several rows');
  const ntint = narrow.cells[top][np.left + 1].bg;
  assert.notEqual(ntint, narrow.cells[rowOf(narrow, 'Above the others.')][np.left + 8].bg, 'there too the cursor\'s message has a background of its own');
  for (let r = top; r <= bottom; r++) {
    assert.deepEqual(spans(narrow.cells[r], np.left + 1, np.right - 1), [[ntint, np.width]], `in a pane with no margin the tint spans the pane, on the row "${narrow.lines[r].trim().slice(0, 40)}"`);
  }
});

behavior('tui-reading/selected-wide-code-is-one-rectangle', 'every row of a selected message with a code block wider than the column is tinted from the column\'s left edge to three cells past the block\'s right edge, and never the pane\'s last cell', async (t) => {
  // 26 words are 129 cells, longer than the text at the cap; 40 are
  // 199, longer than the pane.
  const messages = [
    { from: 'cleo', text: `Too wide for the pane:\n\`\`\`\n${words(40)}\n\`\`\`\nSee above.` },
    { from: 'ben', text: `Run this:\n\`\`\`\n${words(26)}\nshort line\n\`\`\`\nAnd tell me.` },
    { from: 'cleo', text: 'The newest message.' },
  ];
  const { tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'The newest message.' });
  const before = await read(tui);
  const pane = channelPane(before.screen);
  const left = before.lines[rowOf(before, 'Run this:')].indexOf('▌');
  const plain = before.cells[rowOf(before, 'Run this:')][left + 7].bg;
  // A block is filled: on a row of code its cells are the ones that are
  // not plain, while the cursor is elsewhere.
  const blockEnd = (what) => coloured(before.cells[rowOf(before, what)], left + 1, pane.right - 1, plain)[1];
  const block = blockEnd('short line');
  assert.ok(block + 3 > left + COLUMN - 1, `the block is wider than the column leaves room for: it ends at cell ${block}, the column at ${left + COLUMN - 1}`);

  // rectangle is the tinted cells of each row of a message, from its
  // name row to its last row of text.
  const rectangle = (seen, first, last) => {
    const out = [];
    for (let r = rowOf(seen, first) - 1; r <= rowOf(seen, last); r++) out.push(coloured(seen.cells[r], pane.left + 1, pane.right - 1, plain).join('-'));
    return out;
  };
  await tui.keys('k');
  await tui.until((s) => onCursor('ben').test(s), 'the cursor on the message with the block');
  const on = await read(tui);
  const rows = rectangle(on, 'Run this:', 'And tell me.');
  assert.deepEqual(rows, rows.map(() => `${left}-${block + 3}`), `every row of the selected message is tinted from the column's left edge (${left}) to three cells past the block's right edge (${block} + 3): one rectangle`);

  // A block the pane cuts: the tint stops short of the pane's last cell.
  const cut = blockEnd('w001 w002 w003 w004 w005 w006 w007 w008 w009 w010 w011 w012 w013 w014 w015 w016 w017 w018 w019 w020 w021 w022 w023 w024 w025 w026 w027');
  await tui.keys('k');
  await tui.until((s) => onCursor('cleo').test(s) && !onCursor('ben').test(s), 'the cursor on the message with the block the pane cuts');
  const onCut = await read(tui);
  const cutRows = rectangle(onCut, 'Too wide for the pane:', 'See above.');
  assert.deepEqual(cutRows, cutRows.map(() => `${left}-${cut + 3}`), `a selected message whose block the pane cuts is tinted to three cells past the block's right edge (${cut} + 3) on every row`);
  assert.ok(cut + 3 < pane.right - 1, `which is short of the pane's last cell (${pane.right - 1})`);
});

behavior('tui-reading/selected-message-has-no-bare-cells', 'every cell of the column on the rows of a selected message with a table, a row of buttons and a card carries a colour of the selection: none shows the terminal\'s own background or the pane\'s', async (t) => {
  const raw = (s) => ({ type: 'raw_text', text: s });
  const button = (id, label) => ({ type: 'button', action_id: id, text: { type: 'plain_text', text: label } });
  const messages = [
    { from: 'cleo', text: 'table and buttons', slack: {
      blocks: [
        { type: 'table', block_id: 'tb', rows: [[raw('Gap today'), raw('Change')], [raw('Capture never'), raw('`dump.sh` records')]] },
        { type: 'actions', block_id: 'ac', elements: [button('ok', 'Approve'), button('no', 'Decline')] },
      ],
      attachments: [{ id: 1, color: '36a64f', title: 'Delivery note', text: 'line one\nline two', fallback: 'Delivery note' }],
    } },
    { from: 'ben', text: 'The newest message.' },
  ];
  const { tui } = await reading(t, { messages, cols: 200, rows: 50, shows: 'The newest message.' });
  const before = await read(tui);
  const left = before.lines[rowOf(before, 'The newest message.')].indexOf('▌');
  await tui.keys('k');
  await tui.until((s) => onCursor('cleo').test(s), 'the cursor on the message with the table, the buttons and the card');
  const on = await read(tui);
  const plain = on.cells[rowOf(on, 'The newest message.')][left + 7].bg;
  const first = on.lines.findIndex((l) => onCursor('cleo').test(l));
  const last = rowOf(on, 'open in Slack to interact');
  assert.ok(last > first, 'the message ends in its "open in Slack to interact" row');
  const shown = on.lines.slice(first, last + 1).join('\n');
  for (const what of ['│ Gap today ', 'dump.sh records', '[ Approve ]  [ Decline ]', 'Delivery note', 'line two']) assert.ok(shown.includes(what), `the selected message draws "${what}"`);
  const bare = [];
  for (let r = first; r <= last; r++) {
    const at = [];
    for (let c = left; c < left + COLUMN; c++) if (on.cells[r][c].bg === '' || on.cells[r][c].bg === plain) at.push(c - left);
    if (at.length) bare.push(`"${on.lines[r].slice(left, left + 40).trimEnd()}" at cells ${at[0]} to ${at.at(-1)} of the column`);
  }
  assert.deepEqual(bare, [], 'no cell of the column on a row of the selected message shows the terminal\'s own background or the pane\'s');
});

behavior('tui-reading/bot-task-name-is-muted', 'an author name that ends in a bracketed suffix draws the name in the colour of an author\'s name and the bracketed part in the colour the time beside it has, with its text kept', async (t) => {
  const kiosk = kioskWith([
    { from: 'ben', text: 'The kiosk screens arrive on Thursday.' },
  ]);
  const w = await world(t, { workspace: { ...kiosk, users: [...kiosk.users, { id: 'U0CLAUDE', name: 'Claude [review queue colours]', real_name: 'Claude [review queue colours]' }] } });
  await w.workspace.post('general', { from: 'Claude [review queue colours]', text: 'Review started.' });
  const tui = await w.terminal({ cols: 200, rows: 40 });
  await tui.until((s) => s.includes('● Connected') && s.includes('Review started.') && s.includes('Claude [review queue colours]'), 'the message of the author with a bracketed suffix, under its name');
  const seen = await read(tui);
  const r = rowOf(seen, 'Claude [review queue colours]');
  const at = seen.lines[r].indexOf('Claude [review queue colours]');
  const fg = (row, from, n) => [...new Set(seen.cells[row].slice(from, from + n).filter((c) => c.ch !== ' ').map((c) => c.fg))].join(' and ');
  const ben = rowOf(seen, 'ben  ');
  const name = fg(ben, seen.lines[ben].indexOf('ben  '), 3);
  const time = fg(ben, seen.lines[ben].indexOf('ben  ') + 5, 4);
  assert.notEqual(name, time, 'an author\'s name and the time beside it have two colours');
  assert.equal(fg(r, at, 6), name, 'the name before the bracket is in the colour of an author\'s name');
  assert.equal(fg(r, at + 7, '[review queue colours]'.length), time, 'the bracketed part is in the muted colour, the one the time beside it has');
});

behavior('tui-reading/mention-is-a-link-to-the-profile', 'a mention of a user is a terminal hyperlink to that user\'s profile in the workspace, the text around it is not, and "@here" is never a link', async (t) => {
  const messages = [{ from: 'cleo', text: 'Hello <@U0BEN> and <!here> and the rest.' }];
  const { tui } = await reading(t, { messages, cols: 200, rows: 40, shows: 'and the rest.' });
  const seen = await read(tui);
  const r = rowOf(seen, 'Hello @ben and @here and the rest.');
  assert.ok(r > 0, 'the mentions draw as "@ben" and "@here"');
  const links = (what) => { const at = seen.lines[r].indexOf(what); return [...new Set(seen.cells[r].slice(at, at + what.length).map((c) => c.link))]; };
  assert.deepEqual(links('@ben'), ['https://kiosk-behavior.slack.com/team/U0BEN'], 'every cell of "@ben" is a hyperlink to Ben\'s profile in the workspace');
  assert.deepEqual(links('@here'), [''], '"@here" is not a link');
  assert.deepEqual(links('Hello '), [''], 'the text before the mention is not a link');
  assert.deepEqual(links(' and the rest.'), [''], 'nor the text after it');
});

// rgb is a cell's foreground as red, green and blue: the terminal keeps
// one of 256 colours for a cell, 216 of them a cube of six levels a
// part and 24 greys.
function rgb(fg) {
  const p = fg.split(';').map(Number);
  const level = (n) => (n ? 55 + 40 * n : 0);
  if (p[0] === 38 && p[1] === 2) return p.slice(2, 5);
  if (p[0] === 38 && p[1] === 5 && p[2] >= 232) return [0, 0, 0].map(() => 8 + 10 * (p[2] - 232));
  if (p[0] === 38 && p[1] === 5 && p[2] >= 16) return [level(Math.floor((p[2] - 16) / 36)), level(Math.floor(((p[2] - 16) % 36) / 6)), level((p[2] - 16) % 6)];
  return [0, 0, 0];
}
const blue = ([r, g, b]) => b > r && b >= g;
const yellowOrOrange = ([r, g, b]) => r > b && g > b && r >= g;

behavior('tui-reading/meaning-is-blue-against-yellow', 'in the stock theme the status bar\'s "● Active" and "● Connected" are blue and the new-messages line is yellow or orange, each a shape beside a word', async (t) => {
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
  const { w, tui } = await reading(t, { messages, cols: 200, rows: 40, shows: 'arrive on Thursday.', channels: [{ id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] }] });
  // The reader has seen #launch, and is elsewhere when Cleo posts.
  await openChannel(w, tui, 'launch');
  await tui.until((s) => s.includes('Launch checklist is ready for review.'), '#launch, with its one message');
  await openChannel(w, tui, 'general');
  await tui.until((s) => s.includes('arrive on Thursday.'), '#general again');
  await w.workspace.post('launch', { from: 'cleo', text: 'The banner is printed.' });
  await openChannel(w, tui, 'launch');
  await tui.until((s) => s.includes('The banner is printed.') && /─ new/.test(s) && s.includes('● Active ● Connected'), '#launch with the new-messages line, the status bar saying "● Active ● Connected"');
  const seen = await read(tui);
  // The one colour of the cells of some text on a row, as red, green
  // and blue.
  const colour = (row, what) => {
    const at = seen.lines[row].indexOf(what);
    const fgs = [...new Set(seen.cells[row].slice(at, at + what.length).filter((c) => c.ch !== ' ').map((c) => c.fg))];
    assert.equal(fgs.length, 1, `"${what}" is drawn in one colour: ${fgs.join(' and ')}`);
    return rgb(fgs[0]);
  };
  const status = rowOf(seen, '● Active ● Connected');
  const line = seen.lines.findIndex((l) => /─ new/.test(l));
  const connected = colour(status, '● Connected');
  const active = colour(status, '● Active');
  const rule = colour(line, `${'─'.repeat(20)} new`);
  assert.ok(blue(connected), `the status bar's "● Connected" is blue: red, green, blue ${connected}`);
  assert.ok(blue(active), `the status bar's "● Active" is blue: red, green, blue ${active}`);
  assert.ok(yellowOrOrange(rule), `the new-messages line is yellow or orange: red, green, blue ${rule}`);
});

behavior('tui-reading/search-terms-highlight-in-the-text', 'after a search in the conversation every occurrence of the term is highlighted, in a plain line, a styled word, a word that crosses a styled boundary, a quote, a list item and a code block, and no other cell is', async (t) => {
  const messages = [
    { from: 'ben', text: 'The kiosk screens arrive, and the *kiosk* stands too.' },
    { from: 'ben', text: 'split kiosk here', slack: { blocks: [richText(section(text('split ki'), text('os', { bold: true }), text('k here')))] } },
    { from: 'cleo', text: '> a quoted kiosk\n• a kiosk in a list\n```\nmount kiosk --all\n```' },
  ];
  const WHERE = ['in a plain line', 'in a bold word', 'across a styled boundary', 'in a quote', 'in a list item', 'in a code block'];
  const { tui } = await reading(t, { messages, cols: 200, rows: 40, shows: 'mount kiosk' });
  // found is every "kiosk" in the conversation's pane, top to bottom:
  // its five cells and the cell left of it.
  const found = (seen) => {
    const pane = channelPane(seen.screen);
    const out = [];
    seen.lines.forEach((l, r) => {
      if (r === 0 || !'┃│'.includes(l[pane.left]) || !'┃│'.includes(l[pane.right])) return;
      for (let c = l.indexOf('kiosk', pane.left); c > 0 && c < pane.right; c = l.indexOf('kiosk', c + 1)) out.push({ before: seen.cells[r][c - 1].bg, bgs: [...new Set(seen.cells[r].slice(c, c + 5).map((x) => x.bg))] });
    });
    return out;
  };
  // paneCells is every cell of the pane, and how many have a background.
  const count = (seen, bg) => {
    const pane = channelPane(seen.screen);
    return seen.cells.slice(1, 1 + pane.rows.length).reduce((n, row) => n + row.slice(pane.left + 1, pane.right).filter((c) => c.bg === bg).length, 0);
  };
  const before = await read(tui);
  assert.equal(found(before).length, WHERE.length, 'the conversation shows "kiosk" six times');
  for (const [i, k] of found(before).entries()) assert.deepEqual(k.bgs, [k.before], `before the search "kiosk" ${WHERE[i]} has the background of the cell beside it`);

  await tui.keys('/');
  await tui.type('kiosk');
  await tui.keys('Enter');
  await tui.until((s) => /\/kiosk {2}\d+\/\d+/.test(s) && s.includes('NORMAL'), 'the status bar counting the matches of "/kiosk"');
  const after = await read(tui);
  const hits = found(after);
  assert.equal(hits.length, WHERE.length, 'the conversation still shows "kiosk" six times');
  const highlight = hits[0].bgs[0];
  for (const [i, k] of hits.entries()) {
    assert.deepEqual(k.bgs, [highlight], `every cell of "kiosk" ${WHERE[i]} is highlighted, in the one highlight colour`);
    assert.notEqual(k.before, highlight, `the cell before "kiosk" ${WHERE[i]} is not highlighted`);
  }
  assert.equal(count(before, highlight), 0, 'before the search no cell of the pane has the highlight colour');
  assert.equal(count(after, highlight), 5 * WHERE.length, 'the highlight is on the cells of the six words and on no other cell of the pane');
});
