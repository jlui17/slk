import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { drafts, editor, messageBox, mode, of, statusBar, workspace } from './acts-terminal.mjs';

// The invisible character slk's edit box holds beside a style marker
// that touches a word, and the zero-width space a person may type.
const EDGE = '\ufeff';
const ZWSP = '\u200b';

// A message as the Slack app writes it: its rich text, and Slack's text
// beside it.
const section = (...elements) => ({ type: 'rich_text_section', elements });
const plain = (text) => ({ type: 'text', text });
const styled = (text, style) => ({ type: 'text', text, style: { [style]: true } });
const list = (indent, ...items) => ({ type: 'rich_text_list', style: 'bullet', indent, elements: items.map((item) => section(plain(item))) });
const rich = (text, ...elements) => ({ from: 'ana', text, slack: { blocks: [{ type: 'rich_text', block_id: 'b1', elements }] } });

// The reader's own messages, each with a style that starts and ends
// inside a word, oldest first.
const MIDWORD = [
  { style: 'code', marker: '`', parts: ['in', 'comp', 'lete'] },
  { style: 'strike', marker: '~', parts: ['dis', 'agree', 'able'] },
  { style: 'italic', marker: '_', parts: ['re', 'mark', 'able'] },
  { style: 'bold', marker: '*', parts: ['un', 'believ', 'able'] },
];
const typed = ({ marker, parts: [before, word, after] }) => `${before}${marker}${word}${marker}${after}`;
const midword = (m) => rich(typed(m), section(plain(m.parts[0]), styled(m.parts[1], m.style), plain(m.parts[2])));
const drafting = (...more) => ({ id: 'C0DRAFT', name: 'drafting', messages: [...MIDWORD.map(midword), ...more] });

// run is the styled runs of the first paragraph of the rich text a
// request carries: [text, its styles] each.
const run = (request) => JSON.parse(request.fields.blocks)[0].elements[0].elements.map((e) => [e.text, Object.keys(e.style || {}).filter((k) => e.style[k]).join('+')]);
const visible = (text) => text.replaceAll(EDGE, '');

// started is slk on #drafting, the cursor on its newest message, with
// Slack taking edits (the fake has no chat.update) and drafts.
async function started(t, { messages = [], withEditor = false } = {}) {
  const w = await world(t, { workspace: workspace(drafting(...messages)) });
  await w.slack.answer('chat.update', (fields) => ({ ok: true, channel: fields.channel, ts: fields.ts, text: fields.text }));
  await drafts(w);
  const program = withEditor ? await editor(w) : undefined;
  const tui = await w.terminal({ env: program ? { EDITOR: program.path } : {} });
  await tui.until((s) => statusBar(s).includes('● Connected') && /unbelievable/.test(s) && /ana {2}/.test(s), 'slk connected, showing #drafting with its author\'s name');
  const edits = () => of(w.slack.requests, 'chat.update');
  // editing opens the edit box on the message under the cursor and
  // answers its rows once they hold text.
  const editing = async (text) => messageBox(await tui.until((s) => mode(s) === 'INSERT' && visible(messageBox(s).join('\n')).includes(text), `the edit box holding "${text}"`));
  // saved presses Enter and answers the chat.update that follows.
  const saved = async () => {
    const before = edits().length;
    await tui.keys('Enter');
    return w.slack.until(() => edits()[before], 'the edit sent as chat.update');
  };
  return { w, tui, program, edits, editing, saved };
}

behavior('tui-reading/edit-keeps-a-mid-word-style', 'a message written in the Slack app with a style that starts and ends inside a word (bold, italic, strike or code), opened for edit with E and saved with another word changed or one added, goes back in chat.update with the same styled run: the markers are not sent back as text; Enter in the edit left as it opened sends no chat.update and closes it', async (t) => {
  const { tui, edits, editing, saved } = await started(t, { messages: [rich('It is un*believ*able', section(plain('It is un'), styled('believ', 'bold'), plain('able')))] });

  // Left as it opened: there is nothing to save.
  await tui.keys('E');
  await editing('It is un*believ*able');
  await tui.keys('Enter');
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after Enter in the edit left as it opened');
  assert.equal(edits().length, 0, 'the edit left as it opened sends no chat.update');

  // Another word changed.
  await tui.keys('E');
  await editing('It is un*believ*able');
  await tui.type(' today');
  await editing('It is un*believ*able today');
  assert.deepEqual(run(await saved()), [['It is un', ''], ['believ', 'bold'], ['able today', '']], 'the styled run is kept when another word changes');

  // A word added after it, each style.
  for (const m of [...MIDWORD].reverse()) {
    await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after the save');
    await tui.keys('k');
    await tui.keys('E');
    await editing(typed(m));
    await tui.type(' too');
    await editing(`${typed(m)} too`);
    const sent = await saved();
    assert.deepEqual(run(sent), [[m.parts[0], ''], [m.parts[1], m.style], [`${m.parts[2]} too`, '']], `the ${m.style} run inside the word goes back as it came`);
    assert.equal(sent.fields.text, `${typed(m)} too`, 'and Slack\'s text beside it is the box\'s own');
  }
});

behavior('tui-reading/invisible-edge-never-reaches-slack', 'the edit box holds an invisible U+FEFF beside each style marker that touches a word, and no request to Slack carries one: not the saved edit, not a draft synced while the edit is open, not a message typed with a byte-order mark in it; a zero-width space the user typed is sent as typed', async (t) => {
  const { w, tui, editing, saved } = await started(t);

  // Text left in the box, then the newest message opened for edit.
  await tui.keys('i');
  await tui.type('a note to self');
  await tui.until((s) => messageBox(s).join('\n').includes('a note to self'), 'the text left in the message box');
  await tui.keys('Escape');
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode');
  await tui.keys('E');
  const box = await editing('un*believ*able');
  assert.equal(box.join('\n'), `un${EDGE}*believ*${EDGE}able`, 'the edit box holds U+FEFF beside each marker that touches the word');
  const draft = await w.slack.until(() => of(w.slack.requests, 'drafts.create')[0], 'the text left in the box synced to Slack as a draft');
  assert.match(draft.fields.blocks, /a note to self/);
  await tui.type(' indeed');
  await editing('un*believ*able indeed');
  await saved();

  // A byte-order mark and a zero-width space typed into a new message.
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after the save');
  const before = of(w.slack.requests, 'chat.postMessage').length;
  await tui.keys('i');
  await tui.type(`${EDGE}pasted zero${ZWSP}width`);
  await tui.until((s) => messageBox(s).join('\n').includes(`zero${ZWSP}width`), 'the typed text in the message box');
  await tui.keys('Enter');
  const sent = await w.slack.until(() => of(w.slack.requests, 'chat.postMessage')[before], 'the typed message sent');
  assert.ok(sent.fields.text.includes(`zero${ZWSP}width`) && sent.fields.blocks.includes(`zero${ZWSP}width`), 'the zero-width space is sent as typed');

  assert.deepEqual(w.slack.requests.filter((r) => JSON.stringify(r.fields).includes(EDGE)).map((r) => r.method), [], 'no request to Slack carries U+FEFF');
});

behavior('tui-reading/edit-around-an-edge-sends-what-is-seen', 'in the edit box of a message with a mid-word style, deleting one marker of a pair sends the other as typed, typing between a marker and the word it styles keeps the style, and either way the message sent is the visible text with nothing invisible left in it', async (t) => {
  const { tui, editing, saved } = await started(t);
  const clean = (request) => assert.ok(!JSON.stringify(request.fields).includes(EDGE), 'nothing invisible is sent');

  // re_mark_able: X typed between the first marker and "mark".
  await tui.keys('k');
  await tui.keys('E');
  await editing('re_mark_able');
  for (let i = 0; i < 10; i++) await tui.keys('Left');
  await tui.type('X');
  await editing('re_Xmark_able');
  let sent = await saved();
  assert.deepEqual(run(sent), [['re', ''], ['Xmark', 'italic'], ['able', '']], 'the markers still pair: the style is kept, around what was typed');
  assert.equal(sent.fields.text, 're_Xmark_able', 'the text sent is the visible text');
  clean(sent);

  // dis~agree~able: the closing marker deleted.
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after the save');
  await tui.keys('k');
  await tui.keys('E');
  await editing('dis~agree~able');
  for (let i = 0; i < 5; i++) await tui.keys('Left');
  await tui.keys('BSpace');
  await editing('dis~agreeable');
  sent = await saved();
  assert.deepEqual(run(sent), [['dis~agreeable', '']], 'the marker left without its pair goes out as typed');
  assert.equal(sent.fields.text, 'dis~agreeable', 'the text sent is the visible text');
  clean(sent);
});

behavior('tui-reading/editor-round-trip-keeps-the-style', 'Ctrl+X in the edit box hands $EDITOR a file with no invisible character; handed back untouched, the mid-word style still survives the save of the edit with a word added, and where the editor changed the text beside a marker the markers go out as typed', async (t) => {
  const { tui, program, editing, saved } = await started(t, { withEditor: true });

  // Untouched in the editor.
  await tui.keys('E');
  await editing('un*believ*able');
  await tui.keys('C-x');
  const handed = await until(() => program.handed(0), 'the file handed to $EDITOR');
  assert.equal(handed, 'un*believ*able', 'the file the editor gets has no invisible character');
  const back = await tui.until((s) => mode(s) === 'INSERT' && messageBox(s).join('\n').includes('believ'), 'the edit box again, the editor gone');
  assert.equal(messageBox(back).join('\n'), `un${EDGE}*believ*${EDGE}able`, 'each invisible character is back where its two neighbours came back side by side');
  await tui.type(' still');
  await editing('un*believ*able still');
  assert.deepEqual(run(await saved()), [['un', ''], ['believ', 'bold'], ['able still', '']], 'the untouched mid-word style survives the save');

  // The editor changes the letter before the first marker.
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after the save');
  await tui.keys('k');
  await tui.keys('E');
  await editing('re_mark_able');
  await program.writes('rX_mark_able');
  await tui.keys('C-x');
  await editing('rX_mark_able');
  const sent = await saved();
  assert.deepEqual(run(sent), [['rX_mark_able', '']], 'the markers go out as typed where the text beside one changed');
  assert.ok(!JSON.stringify(sent.fields).includes(EDGE), 'and nothing invisible is sent');
});

behavior('tui-reading/invisible-edge-takes-no-cell', 'in the edit box of a two-line message with a mid-word style, the up arrow from the end of the second line puts the cursor on the first line at the column it would land on without the invisible characters', async (t) => {
  const { tui, editing } = await started(t, { messages: [rich('un*believ*able today\nplain second line', section(plain('un'), styled('believ', 'bold'), plain('able today\nplain second line')))] });
  await tui.keys('E');
  await editing('plain second line');
  // The second line is 17 cells long: the cursor goes up to cell 17 of
  // the first, between "to" and "day", whatever the first line holds
  // that the eye does not see.
  const seen = (row) => (row || '').replace(/[\u200b\u2060\u2063\ufeff]/g, '');
  await tui.keys('Up');
  await tui.type('X');
  const screen = await tui.until((s) => seen(messageBox(s)[0]) === 'un*believ*able toXday', 'the X typed after the up arrow, between "to" and "day": under the end of the second line');
  assert.equal(messageBox(screen)[0], `un${EDGE}*believ*${EDGE}able toXday`, 'the first line holds its two invisible characters');
});

behavior('tui-reading/send-returns-at-once-on-any-text', 'a message of many unclosed style markers ("~_*" sixteen times) is sent within seconds of Enter, and slk draws it and reads the next key', async (t) => {
  const { w, tui } = await started(t);
  const before = of(w.slack.requests, 'chat.postMessage').length;
  await tui.keys('i');
  await tui.type('~_*'.repeat(16));
  const pressed = Date.now();
  await tui.keys('Enter');
  await w.slack.until(() => of(w.slack.requests, 'chat.postMessage')[before], 'the message of unclosed markers sent');
  const took = Date.now() - pressed;
  assert.ok(took < 10_000, `the send takes seconds, not minutes: took ${took} ms`);
  // slk reads the next key.
  await tui.until((s) => mode(s) === 'NORMAL' && messageBox(s).join('').includes('Message #drafting'), 'the message box empty again after the send');
  await tui.keys('i');
  await tui.until((s) => mode(s) === 'INSERT', 'insert mode on the next key');
});

behavior.todo('tui-reading/fast-conversion-changes-no-message', 'the body Slack receives for any typed text is the body upstream\'s converter gives for the same text', 'needs upstream\'s converter beside the fork\'s: a run has one build of slk, and what upstream gives for a text is known only by running upstream');

behavior('tui-reading/sent-text-has-no-drawing-marks', 'the text slk sends beside its blocks for a message with a nested list or a style inside a word is plain mrkdwn: no zero-width space and none of the ◦ list heads slk draws, and the text after a list goes out on a line of its own', async (t) => {
  const { w, tui, editing, saved } = await started(t, { messages: [rich('Steps:\n• first\n    ◦ nested\n• second\nafter the list', section(plain('Steps:')), list(0, 'first'), list(1, 'nested'), list(0, 'second'), section(plain('after the list')))] });
  const drawn = await tui.screen();
  assert.match(drawn, /• first/, 'slk draws the list with its heads');
  assert.match(drawn, /◦ nested/, 'and the nested item with its own');

  await tui.keys('E');
  await editing('after the list');
  await tui.type(' too');
  await editing('after the list too');
  let sent = await saved();
  assert.equal(sent.fields.text, 'Steps:\n- first\n  - nested\n- second\nafter the list too', 'the list goes out with plain markers, the text after it on its own line');
  assert.doesNotMatch(sent.fields.text, /[◦▪•\u200b]/, 'no drawn list head and no zero-width space');

  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after the save');
  await tui.keys('k');
  await tui.keys('E');
  await editing('un*believ*able');
  await tui.type(' too');
  await editing('un*believ*able too');
  sent = await saved();
  assert.equal(sent.fields.text, 'un*believ*able too', 'a style inside a word goes out as its markers alone');

  // A new message, typed: code markers inside a word, a list with a
  // nested item, and a line after the list.
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode after the second save');
  const before = of(w.slack.requests, 'chat.postMessage').length;
  await tui.keys('i');
  for (const [i, line] of ['in`comp`lete steps:', '* first', '    * nested', '* second', 'after the typed list'].entries()) {
    if (i) await tui.keys('C-j');
    await tui.type(line);
  }
  await tui.until((s) => messageBox(s).join('\n').includes('after the typed list'), 'the typed message in the message box');
  await tui.keys('Enter');
  const posted = await w.slack.until(() => of(w.slack.requests, 'chat.postMessage')[before], 'the typed message sent as chat.postMessage');
  assert.equal(posted.fields.text, 'in`comp`lete steps:\n- first\n  - nested\n- second\nafter the typed list', 'the list of a new message goes out with plain markers, the text after it on its own line');
  assert.doesNotMatch(posted.fields.text, /[◦▪•\u200b]/, 'no drawn list head and no zero-width space in a new message');
});

behavior('tui-reading/editor-shows-the-message-as-text', 'Ctrl+X on a message in normal mode hands $EDITOR the message as mrkdwn text: "-" list markers, literal <, > and &, no zero-width space and no drawn list head', async (t) => {
  const { tui, program } = await started(t, {
    withEditor: true,
    messages: [rich('Steps:\n• first\n    ◦ nested\n• second\nafter the list &amp; a &lt;tag&gt;', section(plain('Steps:')), list(0, 'first'), list(1, 'nested'), list(0, 'second'), section(plain('after the list & a <tag>')))],
  });
  assert.match(await tui.screen(), /◦ nested/, 'slk draws the nested item with its head');

  await tui.keys('C-x');
  assert.equal(await until(() => program.handed(0), 'the file handed to $EDITOR'), 'Steps:\n- first\n  - nested\n- second\nafter the list & a <tag>', 'the list message as text');
  await tui.until((s) => mode(s) === 'NORMAL' && /◦ nested/.test(s), 'the conversation again, the editor gone');
  await tui.keys('k');
  await tui.keys('C-x');
  assert.equal(await until(() => program.handed(1), 'the second file handed to $EDITOR'), 'un*believ*able', 'a style inside a word, with no zero-width space');
});
