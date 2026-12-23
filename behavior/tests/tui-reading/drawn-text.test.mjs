// Group B of tui-reading: how a message's text is drawn: code, quotes,
// lists, styles, typed characters, tables, the body drawn once, blocks
// slk cannot draw, date tokens, links to Slack messages and buttons.
// The screen is read as text, so a style shows here only by its markers
// being gone; its colour and weight are not looked at.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { LONG, above, bodies, body, channelPane, col, list, reading, richText, rowOf, rowWith, section, settled, text, threadPane, times, under } from './drawn-screen.mjs';

// Slack's shapes for what its editor sends.
const pre = (language, code) => ({ type: 'rich_text_preformatted', ...(language ? { language } : {}), elements: [text(code)] });
const quote = (...elements) => ({ type: 'rich_text_quote', elements });
const rich = (...elements) => ({ blocks: [richText(...elements)] });
const mention = (id, style) => ({ type: 'user', user_id: id, ...(style ? { style } : {}) });
const BOLD = { bold: true };
const button = (label, more) => ({ type: 'button', text: { type: 'plain_text', text: label }, ...more });
const task = (id, title, status) => ({ type: 'task_card', task_id: id, title, status });

// Slack's preview of a message of #launch, as it attaches one under a
// message that links to it.
const LINK = 'https://kiosk-behavior.slack.com/archives/C0LAUNCH/p1700000000000100';
const preview = (more = {}) => ({ id: 1, is_msg_unfurl: true, channel_id: 'C0LAUNCH', channel_name: 'launch', author_id: 'U0CLEO', author_name: 'Cleo Marsh', author_subname: 'cleo', text: 'Launch checklist is ready for review.', ts: '1700000000.000100', from_url: LINK, original_url: LINK, footer: 'Posted in #launch', fallback: 'Launch checklist is ready for review.', mrkdwn_in: ['text'], ...more });
const LAUNCH = [{ id: 'C0LAUNCH', name: 'launch', messages: [] }];

behavior('tui-reading/code-block-is-a-filled-box', 'a code block is drawn with no border and no line numbers: a top row with the language on the left, only when slk knows it, and "copy" on the right, then the code, then a padding row, and one blank row apart from what is above and below whatever spacing the author left; an untagged block and a tag slk does not know have no language, and an empty tagged block keeps its label', async (t) => {
  const messages = [
    { from: 'ben', text: 'tagged', slack: rich(section(text('Before the block.\n\n\n')), pre('go', 'func main() {\n\tfmt.Println("hi")\n}'), section(text('\n\nAfter the block.'))) },
    { from: 'cleo', text: 'unknown tag', slack: rich(pre('nosuchlang', 'x = 1')) },
    { from: 'ben', text: 'empty', slack: rich(pre('python', ''), section(text('After the empty block.'))) },
    { from: 'cleo', text: 'untagged', slack: rich(pre(null, 'plain = 2')) },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, shows: 'plain = 2' });
  const pane = channelPane(screen);
  const rows = bodies(pane, 'Before the block.', 'After the block.');
  assert.equal(rows[1], '', 'one blank row is above the block, though the author left three');
  assert.match(rows[2], /^ Go +copy$/, 'the top row has the language slk knows on the left and "copy" on the right');
  assert.equal(rows[2].length, 119, 'the top row is as wide as the text: "copy" ends a cell short of the 120');
  assert.deepEqual(rows.slice(3, 6), [' func main() {', '     fmt.Println("hi")', ' }'], 'the code follows, a cell in, with no line numbers');
  assert.deepEqual(rows.slice(6), ['', '', 'After the block.'], 'then a padding row and one blank row, though the author left two');
  assert.ok(!/[│┃╭╮╰╯┌┐└┘─━]/.test(rows.join('')), 'the block has no border');

  assert.match(above(pane, 'x = 1'), /^ +copy$/, 'a tag slk does not know draws as untagged: the top row holds only "copy"');
  assert.ok(!screen.includes('nosuchlang'), 'and the unknown tag is not drawn');
  assert.match(above(pane, 'plain = 2'), /^ +copy$/, 'an untagged block has no language');
  const python = rowOf(pane, 'Python');
  assert.match(body(pane.rows[python]), /^ Python +copy$/, 'an empty tagged block keeps its label');
  assert.deepEqual(pane.rows.slice(python + 1, rowOf(pane, 'After the empty block.')).map(body), ['', '', ''], 'and its rows: an empty code row, the padding row and the blank row');
});

behavior('tui-reading/code-is-literal', 'code shows what the author typed, in a code block and in inline code: "&lt;" shows as "<", a tab takes four cells, *, _, ~, list markers and a typed <tag> stay characters, and a first line such as "main.go" is code, not a language', async (t) => {
  const messages = [
    { from: 'ben', text: '```\nif a &lt; b {\n\treturn *p* _q_ ~r~\n}\n- not a list\n1. nor this\n&lt;tag&gt;\n```' },
    { from: 'cleo', text: '```main.go\nline two```' },
    { from: 'ben', text: 'Run `a*b*c &lt; d_e_f ~g~ &lt;tag&gt;` now' },
    { from: 'cleo', text: 'from the editor', slack: rich(pre(null, 'x < y\n\ttabbed *z* _w_'), section(text('Then '), text('in*li_ne ~it~', { code: true }), text(' inline.'))) },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, shows: 'inline.' });
  const pane = channelPane(screen);
  assert.ok(rowOf(pane, 'if a < b {') >= 0, '"&lt;" in a code block shows as "<"');
  assert.equal(col(pane, 'return') - col(pane, 'if a < b {'), 4, 'a tab takes four cells');
  assert.deepEqual(bodies(pane, 'return', '<tag>'), ['     return *p* _q_ ~r~', ' }', ' - not a list', ' 1. nor this', ' <tag>'], '*, _, ~, list markers and a typed <tag> stay characters in a code block');
  assert.match(above(pane, 'main.go'), /^ +copy$/, 'a first line such as "main.go" is not a language: the top row holds only "copy"');
  assert.deepEqual(bodies(pane, 'main.go', 'line two'), [' main.go', ' line two'], 'it is the code\'s first row');
  assert.equal(body(rowWith(pane, 'Run ')), 'Run a*b*c < d_e_f ~g~ <tag> now', 'inline code shows its entities as characters and its markers as typed');
  assert.deepEqual(bodies(pane, 'x < y', 'tabbed'), [' x < y', '     tabbed *z* _w_'], 'a code block written in Slack\'s editor is as literal');
  assert.equal(body(rowWith(pane, 'Then ')), 'Then in*li_ne ~it~ inline.', 'and so is its inline code');
});

behavior('tui-reading/quote-has-a-bar', 'a bar (┃) runs down every row of a quote, wrapped rows included; consecutive quoted lines share one bar; a nested quote draws a bar per level; a list Slack sends as part of a quote wears the bar and the plain text after it does not; in a quote a mention draws by name and what was typed like one stays as typed', async (t) => {
  const messages = [
    { from: 'ben', text: '&gt; quoted line one\n&gt; quoted line two\nplain after' },
    { from: 'cleo', text: '&gt; outer\n&gt; &gt; nested inner' },
    { from: 'ben', text: 'from the editor', slack: rich(quote(text(`${LONG} Ask `), mention('U0CLEO'), text(' or <@U0BEN> & co.')), { ...list('bullet', 0, ['in the quote one', 'in the quote two']), border: 1 }, section(text('Plain after the quoted list.'))) },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, shows: 'Plain after the quoted list.' });
  const pane = channelPane(screen);
  assert.deepEqual(bodies(pane, 'quoted line one', 'plain after'), ['┃ quoted line one', '┃ quoted line two', 'plain after'], 'consecutive quoted lines share one bar, and the line after the quote has none');
  assert.deepEqual(bodies(pane, 'outer', 'nested inner'), ['┃ outer', '┃ ┃ nested inner'], 'a nested quote draws a bar per level');
  const wrapped = bodies(pane, 'The delivery van', '& co.');
  assert.ok(wrapped.length >= 3 && wrapped.every((r) => r.startsWith('┃ ') && r.length <= 120), `a bar runs down every row of the quote, wrapped rows included. The rows: ${JSON.stringify(wrapped)}`);
  const quoted = wrapped.map((r) => r.slice(2)).join(' ');
  assert.ok(quoted.endsWith('Ask @cleo or <@U0BEN> & co.'), `in a quote a mention draws by name and what was typed like one stays as typed. The quote reads: "${quoted}"`);
  assert.deepEqual(bodies(pane, 'in the quote one', 'Plain after the quoted list.'), ['┃ • in the quote one', '┃ • in the quote two', 'Plain after the quoted list.'], 'a list sent as part of the quote wears the bar, and the plain text after it does not');
});

behavior('tui-reading/lists-draw-as-slack-draws-them', 'bullets cycle by depth through •, ◦ and ▪ and ordered lists through 1., a. and i.; a nested list starts where its parent item\'s text starts; an ordered list numbers on across the deeper lists between its items, restarts when anything else comes between, and starts at another number when Slack says so; a wrapped item hangs under its text; a plain "etc. " at the left edge is not a list', async (t) => {
  const messages = [
    { from: 'ben', text: 'etc. and so on' },
    { from: 'cleo', text: 'lists', slack: rich(
      list('bullet', 0, ['one', 'two']), list('bullet', 1, ['two a']), list('bullet', 2, ['two a i']), list('bullet', 3, ['two a i x']),
      list('ordered', 0, ['first', 'second']), list('ordered', 1, ['second a', 'second b']), list('ordered', 2, ['second a i']), list('ordered', 0, ['third']),
      section(text('A line between.')), list('ordered', 0, ['first again']),
      list('bullet', 0, ['a bullet between']), list('ordered', 0, ['seventh', LONG], { offset: 6 }),
      section(text('etc. is not a list')),
    ) },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, shows: 'etc. is not a list' });
  const pane = channelPane(screen);
  assert.deepEqual(bodies(pane, '• one', 'two a i x'), ['• one', '• two', '  ◦ two a', '    ▪ two a i', '      • two a i x'], 'bullets cycle by depth through •, ◦ and ▪, each nested list starting where its parent item\'s text starts');
  assert.deepEqual(bodies(pane, '1. first', '3. third'), ['1. first', '2. second', '   a. second a', '   b. second b', '      i. second a i', '3. third'], 'ordered lists cycle through 1., a. and i., and the outer list numbers on across the deeper lists between its items');
  assert.equal(under(pane, 'A line between.'), '1. first again', 'an ordered list restarts when anything else comes between');
  const seventh = bodies(pane, 'seventh', 'before the lobby opens.');
  assert.equal(seventh[0], '7. seventh', 'a list that Slack starts at another number starts there');
  assert.ok(seventh[1].startsWith('8. The delivery van') && seventh.length === 3 && /^ {3}\S/.test(seventh[2]), `a wrapped item hangs under its text, not under its marker. The rows: ${JSON.stringify(seventh)}`);
  assert.equal(body(rowWith(pane, 'etc. is not')), 'etc. is not a list', 'a plain "etc. " at the left edge is not read as a list');
  assert.equal(body(rowWith(pane, 'etc. and so')), 'etc. and so on', 'nor in a message that is plain text');
});

behavior('tui-reading/bold-and-strike-pair-as-slack-pairs-them', '*, _ and ~ open a style only at the start of the text or after a non-word character with text right after, and close one only with text right before and a non-word character or the end after: "37 10 * * *", "2 * 3 * 4", "a*b*c", "half*way* there", "*half*way", "~gone~r", "~45%" and "~10 to ~20" draw their characters, "*bold*", "~gone~" and a nested "*~x~*" draw without their markers, and a typed "*5 * 3 = 15*" stays literal', async (t) => {
  const messages = [
    { from: 'ben', text: 'cron 37 10 * * * and 2 * 3 * 4 and a*b*c and ~45% and ~10 to ~20 and snake_case_name and half*way* there' },
    { from: 'cleo', text: 'no closer in *half*way there or in ~gone~r here' },
    { from: 'cleo', text: 'this is *bold* and ~gone~ and *~x~* and _slanted_ done' },
    { from: 'ben', text: 'from the editor', slack: rich(section(text('*5 * 3 = 15* as typed'))) },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 40, shows: 'as typed' });
  const pane = channelPane(screen);
  assert.equal(body(rowWith(pane, 'cron')), 'cron 37 10 * * * and 2 * 3 * 4 and a*b*c and ~45% and ~10 to ~20 and snake_case_name and half*way* there', 'markers that do not pair draw as characters');
  assert.equal(body(rowWith(pane, 'no closer')), 'no closer in *half*way there or in ~gone~r here', 'a marker with a word character right after it closes nothing: "*half*way" and "~gone~r" draw as typed');
  assert.equal(body(rowWith(pane, 'this is')), 'this is bold and gone and x and slanted done', '"*bold*", "~gone~", a nested "*~x~*" and "_slanted_" draw styled, without their markers');
  assert.equal(body(rowWith(pane, 'as typed')), '*5 * 3 = 15* as typed', 'a typed "*5 * 3 = 15*" stays literal');
});

behavior('tui-reading/part-of-a-word-can-be-styled', 'a message written in Slack\'s editor with part of a word styled reads the word whole, with no stray marker and no gap, and a styled run whose own text holds its marker (a bold "5 * 3 = 15", an italic "snake_case") draws whole', async (t) => {
  const messages = [{ from: 'cleo', text: '*un*believable and *5 * 3 = 15* and _snake_case_ and ~st~ruck', slack: rich(section(text('un', BOLD), text('believable and '), text('5 * 3 = 15', BOLD), text(' and '), text('snake_case', { italic: true }), text(' and '), text('st', { strike: true }), text('ruck at the end'))) }];
  const { screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'at the end' });
  assert.equal(body(rowWith(channelPane(screen), 'at the end')), 'unbelievable and 5 * 3 = 15 and snake_case and struck at the end', 'the words read whole, with no stray marker and no gap, and the runs that hold their own marker draw whole');
});

behavior('tui-reading/a-style-survives-what-is-inside-it', 'inside a bold phrase a mention draws by name, an emoji as its glyph, a channel by its name, a link by its label and inline code as its text, with no marker left around any of them, on the row the phrase starts on and on a row it wraps onto', async (t) => {
  const messages = [{ from: 'ben', text: 'a bold phrase', slack: rich(section(
    text('before ', BOLD), mention('U0CLEO', BOLD), text(' then ', BOLD), { type: 'emoji', name: 'tada', unicode: '1f389', style: BOLD }, text(' then ', BOLD), { type: 'channel', channel_id: 'C0GENERAL', style: BOLD },
    text(' then ', BOLD), { type: 'link', url: 'https://example.test/plan', text: 'the plan', style: BOLD }, text(' then ', BOLD), text('code', { bold: true, code: true }), text(` end. ${LONG} Ask `, BOLD), mention('U0BEN', BOLD), text(' last.', BOLD),
  )) }];
  const { screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'last.' });
  const rows = bodies(channelPane(screen), 'before', 'last.');
  assert.ok(rows.length >= 2, 'the phrase wraps over several rows');
  assert.ok(rows[0].startsWith('before @cleo then 🎉 then #general then the plan then code end. The delivery van'), `on its first row each inner thing is drawn as itself and the phrase goes on after it. The row: "${rows[0]}"`);
  assert.ok(rows.at(-1).endsWith('Ask @ben last.'), `and on a row it wrapped onto. The row: "${rows.at(-1)}"`);
  assert.ok(!/[*_~`<>]/.test(rows.join('')), 'no marker is left around any of them');
});

behavior('tui-reading/typed-angle-brackets-draw-as-typed', 'in a message written in Slack\'s editor, <, > and & and text typed like a mention, a tag or a link show as typed, in plain text, in styled text, in code and in a quote, and never become a mention, a link or a tag; neighbouring sections draw on rows of their own', async (t) => {
  const messages = [{ from: 'ben', text: 'typed', slack: rich(
    section(text('a < b > c & d and <@U0BEN> and <tag> and <https://example.test|label> and &lt;')),
    section(text('styled x < y <@U0CLEO> <b>', BOLD)),
    pre(null, '<tag> & <@U0BEN> &amp;'),
    quote(text('q < r <@U0BEN> <i>')),
  ) }];
  const { screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'q < r' });
  const pane = channelPane(screen);
  assert.equal(body(rowWith(pane, 'a < b')), 'a < b > c & d and <@U0BEN> and <tag> and <https://example.test|label> and &lt;', 'in plain text the characters show as typed, and what looks like a mention, a tag, a link or an entity stays text');
  assert.equal(under(pane, 'a < b'), 'styled x < y <@U0CLEO> <b>', 'the next section is on the next row, and styled text shows them as typed too');
  assert.equal(body(rowWith(pane, '<tag> &')), ' <tag> & <@U0BEN> &amp;', 'code shows them as typed');
  assert.equal(body(rowWith(pane, 'q < r')), '┃ q < r <@U0BEN> <i>', 'a quote shows them as typed');
});

behavior('tui-reading/table-draws-as-a-grid', 'a table block is a boxed grid with a rule between every row, each cell\'s text drawn as message text is (an emoji, a mention, a link\'s label) and wrapped inside its column, never wider than the text; raw-text and empty cells draw too; it appears once, between the paragraphs it sits between; a table the pane cannot give 6 cells a column draws "[table: N columns, too wide for this pane]"', async (t) => {
  const cell = (...elements) => richText(section(...elements));
  const raw = (s) => ({ type: 'raw_text', text: s });
  const columns = (n, letter) => Array.from({ length: n }, (_, i) => raw(`${letter}${i + 1}`));
  const dozen = (letter) => columns(12, letter);
  const messages = [
    { from: 'ben', text: 'fallback table text', slack: { blocks: [
      richText(section(text('Above the table.'))),
      { type: 'table', block_id: 'steps', rows: [
        [cell(text('Step')), cell(text('Who')), raw('Notes')],
        [cell(text('Unpack the crates '), { type: 'emoji', name: 'tada', unicode: '1f389' }), cell(mention('U0CLEO')), raw(LONG)],
        [raw(''), cell({ type: 'link', url: 'https://example.test/kit', text: 'the kit' }), raw('42')],
      ] },
      richText(section(text('Below the table.'))),
    ] } },
    { from: 'cleo', text: 'twelve columns', slack: { blocks: [{ type: 'table', block_id: 'wide', rows: [dozen('c'), dozen('v')] }] } },
    { from: 'ben', text: 'six columns', slack: { blocks: [{ type: 'table', block_id: 'six', rows: [columns(6, 's'), columns(6, 't')] }] } },
    { from: 'cleo', text: 'five columns', slack: { blocks: [{ type: 'table', block_id: 'five', rows: [columns(5, 'f'), columns(5, 'g')] }] } },
  ];
  const { w, screen } = await reading(t, { messages, cols: 200, rows: 70, shows: 'Below the table.' });
  const pane = channelPane(screen);
  const grid = bodies(pane, 'Above the table.', 'Below the table.').slice(1, -1);
  assert.ok(grid[0].startsWith('┌') && grid[0].endsWith('┐') && grid.at(-1).startsWith('└') && grid.at(-1).endsWith('┘'), `the table is a boxed grid right between the paragraphs it sits between. The rows: ${JSON.stringify(grid.map((r) => r.slice(0, 40)))}`);
  assert.equal(grid.filter((r) => r.startsWith('├')).length, 2, 'a rule lies between every two of its three rows');
  assert.ok(grid.every((r) => /^[┌│├└].*[┐│┤┘]$/.test(r)) && grid[0].length <= 120, 'every row is closed by the grid\'s sides, and the grid is no wider than the text');
  assert.match(grid[1], /^│ Step +│ Who +│ Notes +│$/, 'the first row holds the headings');
  assert.match(grid[3], /^│ Unpack the crates 🎉 +│ @cleo +│ The delivery van /, 'a cell\'s text is drawn as message text is: the emoji as its glyph, the mention by name');
  assert.match(grid[4], /^│ +│ +│ \S.* +│$/, 'a long cell wraps inside its column');
  assert.match(grid.at(-2), /^│ +│ the kit +│ 42 +│$/, 'an empty cell, a link\'s label and a raw-text cell draw');
  assert.equal(times(screen, '│ Step'), 1, 'the table appears once');
  assert.ok(!screen.includes('fallback table text'), 'and Slack\'s fallback text is not drawn beside it');
  // 12 columns in 120 cells of text: 37 cells of rules and padding
  // leave 83, which is 6 cells a column and not 7.
  assert.match(body(rowWith(pane, '│ c1 ')), /^│ c1 │ c2 │.*│ c12 │$/, 'twelve columns draw as a grid where the pane can give each 6 cells');

  // The same conversation in a terminal 100 cells wide: 54 cells of text.
  // There 6 columns leave 35 cells, one short of 6 a column, and 5
  // columns leave 38 for their 30.
  const narrow = channelPane(await settled(await w.terminal({ cols: 100, rows: 70 }), 'Below the table.'));
  const small = bodies(narrow, 'Above the table.', 'Below the table.').slice(1, -1);
  assert.ok(small[0].startsWith('┌') && small[0].length <= 54 && small.some((r) => r.includes('lobby opens.')), `in a narrow pane the grid shrinks to the text's width and keeps every cell's text. Its top: "${small[0]}"`);
  assert.equal(body(rowWith(narrow, '[table: 12') ?? ''), '[table: 12 columns, too wide for this pane]', 'a table the pane cannot give 6 cells a column draws one line');
  assert.equal(body(rowWith(narrow, '[table: 6 ') ?? ''), '[table: 6 columns, too wide for this pane]', 'a table of 6 columns in a pane one cell short of 6 cells a column draws that line too');
  assert.match(body(rowWith(narrow, '│ f1 ')), /^│ f1 +│ f2 +│ f3 +│ f4 +│ f5 +│$/, 'and a table of 5 columns, which the same pane can give 6 cells each, draws as a grid');
});

behavior('tui-reading/message-body-appears-once', 'a message whose blocks carry its body beside Slack\'s plain fallback text draws the body exactly once: the fallback is not drawn beside rich text, a plan or a task; a card whose blocks repeat its flat text, and a linked message\'s card, draw that text once; rich text nested in a card is drawn', async (t) => {
  const messages = [
    { from: 'ben', text: 'Fallback that differs.', slack: rich(section(text('The body from the blocks.'))) },
    { from: 'cleo', text: 'Plan fallback text.', slack: { blocks: [{ type: 'plan', block_id: 'p', title: 'Install the kiosks', tasks: [task('t1', 'Unpack the crates', 'complete')] }] } },
    { from: 'ben', text: 'Task fallback text.', slack: { blocks: [task('t9', 'A task on its own', 'complete')] } },
    { from: 'cleo', text: 'A card that repeats itself.', slack: { attachments: [{ id: 1, color: '36a64f', text: 'Card text once.', fallback: 'Card fallback.', blocks: [richText(section(text('Card text once.')))] }] } },
    { from: 'ben', text: 'A card of blocks.', slack: { attachments: [{ id: 1, color: '36a64f', blocks: [richText(section(text('Only in the card blocks.')))] }] } },
    { from: 'cleo', text: `See <${LINK}>`, slack: { attachments: [preview({ message_blocks: [{ team: 'T0KIOSK', channel: 'C0LAUNCH', ts: '1700000000.000100', message: { blocks: [richText(section(text('Launch checklist is ready for review.')))] } }] })] } },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 70, channels: LAUNCH, shows: 'See ' });
  assert.equal(times(screen, 'The body from the blocks.'), 1, 'the body of rich text is drawn once');
  assert.ok(!screen.includes('Fallback that differs.'), 'the fallback text is not drawn beside rich text');
  assert.ok(times(screen, 'Install the kiosks') === 1 && !screen.includes('Plan fallback text.'), 'nor beside a plan');
  assert.ok(times(screen, 'A task on its own') === 1 && !screen.includes('Task fallback text.'), 'nor beside a task');
  assert.equal(times(screen, 'Card text once.'), 1, 'a card whose blocks repeat its flat text draws it once');
  assert.ok(!screen.includes('Card fallback.'), 'and not its fallback');
  assert.equal(times(screen, 'Only in the card blocks.'), 1, 'rich text nested in a card is drawn');
  assert.equal(times(screen, 'Launch checklist is ready for review.'), 1, 'a linked message\'s text is not drawn twice in its card');
});

behavior('tui-reading/unsupported-block-says-so', 'a block slk cannot draw is named by a badge, "[unsupported block: …]", where the block stands, so the reader knows the message is incomplete', async (t) => {
  const messages = [{ from: 'ben', text: 'a widget', slack: { blocks: [richText(section(text('Above the widget.'))), { type: 'kiosk_widget', block_id: 'w1' }, richText(section(text('Below the widget.')))] } }];
  const { screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'Below the widget.' });
  assert.deepEqual(bodies(channelPane(screen), 'Above the widget.', 'Below the widget.'), ['Above the widget.', '[unsupported block: kiosk_widget]', 'Below the widget.'], 'the badge names the block, between the blocks around it');
});

behavior('tui-reading/date-token-ago', '{ago} in a Slack date token reads as the time between then and now in its largest whole unit: "3 minutes ago", "4 hours ago", "2 days ago", "in 3 minutes" for the future, "just now" under a minute; a format with a token slk does not know draws the token\'s fallback text, never raw braces', async (t) => {
  // Each time is at least 55 seconds inside its unit, so the reading
  // holds for as long as slk takes to start and draw.
  const now = Math.floor(Date.now() / 1000);
  const ago = (seconds) => `<!date^${now - seconds}^{ago}|fallback>`;
  const messages = [{ from: 'ben', text: `Due ${ago(185)} / ${ago(4 * 3600 + 600)} / ${ago(2 * 86400 + 3600)} / ${ago(-235)} / ${ago(5)} / <!date^${now - 185}^{nope} {ago}|the fallback text>` }];
  const { screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'Due ' });
  const row = body(rowWith(channelPane(screen), 'Due '));
  assert.equal(row, 'Due 3 minutes ago / 4 hours ago / 2 days ago / in 3 minutes / just now / the fallback text', '{ago} reads in its largest whole unit, and a format with an unknown token draws the fallback text');
  assert.ok(!/[{}]/.test(row), 'no raw brace is drawn');
});

behavior('tui-reading/permalink-draws-as-a-chip', 'the bare link of a Slack message, with Slack\'s preview of it under the message, reads "↳ <author> in #channel" in place of the long URL, "↳ <author>" for a channel slk cannot name, in the channel pane, as a thread\'s parent and as a reply; a link the author gave a label of their own keeps it', async (t) => {
  const ELSEWHERE = 'https://kiosk-behavior.slack.com/archives/C0NOWHERE/p1700000000000200';
  const messages = [
    { from: 'ben', text: `See <${LINK}> for the list.`, slack: { attachments: [preview()] } },
    { from: 'cleo', text: `Read <${LINK}|the launch note> too.`, slack: { attachments: [preview()] } },
    { from: 'ben', text: `Also <${ELSEWHERE}>`, slack: { attachments: [preview({ channel_id: 'C0NOWHERE', channel_name: undefined, ts: '1700000000.000200', from_url: ELSEWHERE, original_url: ELSEWHERE })] } },
    { from: 'cleo', text: `Parent <${LINK}>`, slack: { attachments: [preview()] }, replies: [{ from: 'ben', text: `Reply <${LINK}>`, slack: { attachments: [preview()] } }] },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 70, channels: LAUNCH, shows: 'Parent ' });
  const pane = channelPane(screen);
  assert.equal(body(rowWith(pane, 'See ')), 'See ↳ Cleo Marsh in #launch for the list.', 'the bare link reads "↳ <author> in #channel"');
  assert.equal(body(rowWith(pane, 'Read ')), 'Read the launch note too.', 'a link the author gave a label of their own keeps it');
  assert.equal(body(rowWith(pane, 'Also ')), 'Also ↳ Cleo Marsh', 'a link into a channel slk cannot name reads "↳ <author>"');
  assert.ok(!screen.includes('/archives/'), 'the long URL is not drawn');

  await tui.keys('Enter');
  const thread = threadPane(await settled(tui, 'Reply '));
  assert.equal(body(rowWith(thread, 'Parent ')), 'Parent ↳ Cleo Marsh in #launch', 'the thread\'s parent draws the link the same way');
  assert.equal(body(rowWith(thread, 'Reply ')), 'Reply ↳ Cleo Marsh in #launch', 'and so does a reply');
});

behavior('tui-reading/link-button-says-o-to-open', 'the line under a message whose only controls are buttons that open a link reads "o to open", in the channel pane, as a reply and on an ephemeral message; a message with a button that is not a link keeps "↗ open in Slack to interact", and an ephemeral with buttons to press "b to respond"; an ephemeral message wears "Only visible to you" and no other message does', async (t) => {
  const question = (q) => ({ type: 'section', text: { type: 'mrkdwn', text: q } });
  const messages = [
    { from: 'cleo', text: 'links', slack: { blocks: [question('Open the floor plan?'), { type: 'actions', elements: [button('Floor plan', { url: 'https://example.test/floor', action_id: 'a1' }), button('Lobby map', { url: 'https://example.test/lobby', action_id: 'a2' })] }] } },
    { from: 'ben', text: 'mixed', slack: { blocks: [question('Approve the order?'), { type: 'actions', elements: [button('See order', { url: 'https://example.test/order', action_id: 'a3' }), button('Approve', { action_id: 'a4', value: 'yes' })] }] } },
    { from: 'cleo', text: 'Where is the reply?', replies: [{ from: 'ben', text: 'reply', slack: { blocks: [question('Here, with a link.'), { type: 'actions', elements: [button('Reply plan', { url: 'https://example.test/reply', action_id: 'a5' })] }] } }] },
  ];
  const { w, tui, screen } = await reading(t, { messages, cols: 200, rows: 70, shows: 'Where is the reply?' });
  const pane = channelPane(screen);
  assert.equal(under(pane, '[ Floor plan ]  [ Lobby map ]'), 'o to open', 'under buttons that all open a link the line reads "o to open"');
  assert.equal(under(pane, '[ See order ]  [ Approve ]'), '↗ open in Slack to interact', 'a message with a button that is not a link keeps the line it had');
  assert.ok(!screen.includes('Only visible to you'), 'a message Slack showed to everyone does not wear "Only visible to you"');

  await tui.keys('Enter');
  const thread = threadPane(await settled(tui, '[ Reply plan ]'));
  assert.equal(under(thread, '[ Reply plan ]'), 'o to open', 'a reply\'s link button reads "o to open" too');
  await tui.keys('Escape');
  await tui.until((x) => !threadPane(x), 'the thread closed after Escape');

  // Two ephemeral messages, as Slack sends them over the socket: one
  // with a link button, one with buttons to press (a legacy
  // attachment's actions), which slk asks about at once.
  const now = Math.floor(Date.now() / 1000);
  const ephemeral = (n, more) => w.slack.send({ type: 'message', channel: 'C0GENERAL', user: 'U0BEN', ts: `${now}.00090${n}`, event_ts: `${now}.00090${n}`, is_ephemeral: true, ...more });
  await ephemeral(1, { text: 'ephemeral link', blocks: [question('Only you see this link.'), { type: 'actions', elements: [button('Private plan', { url: 'https://example.test/private', action_id: 'a6' })] }] });
  const withLink = channelPane(await tui.until((s) => s.includes('[ Private plan ]'), 'the ephemeral message with a link button'));
  assert.equal(under(withLink, '[ Private plan ]'), 'o to open', 'an ephemeral message\'s link button reads "o to open"');
  assert.equal(body(withLink.rows[rowOf(withLink, 'Only you see this link.') - 2]), 'Only visible to you', 'and the ephemeral message wears "Only visible to you" above its name');

  await ephemeral(2, { text: 'Only you can answer this.', attachments: [{ id: 1, callback_id: 'answer', text: 'Pick one', actions: [{ id: '1', name: 'yes', text: 'Yes', type: 'button', value: 'y' }, { id: '2', name: 'no', text: 'No', type: 'button', value: 'n' }] }] });
  await tui.until((s) => s.includes('[1] Yes'), 'slk asking for the answer to the ephemeral message');
  await tui.keys('Escape');
  const toPress = channelPane(await tui.until((s) => s.includes('[ Yes ]  [ No ]') && !s.includes('[1] Yes'), 'the ephemeral message with its buttons, the question closed'));
  assert.equal(body(toPress.rows[rowOf(toPress, '[ Yes ]  [ No ]') + 2]), 'b to respond', 'an ephemeral with buttons to press reads "b to respond"');
});
