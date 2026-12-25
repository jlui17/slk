import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { conversationPane, cursorLink, drafts, focus, mode, ready, sidebarPane, threadPane, workspace } from './acts-terminal.mjs';

// frame is the screen without its status bar: every row slk drew above it.
const frame = (screen) => {
  const lines = screen.split('\n').map((line) => line.trimEnd());
  return lines.slice(0, lines.findLastIndex((line) => line.trim()));
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// draws waits for the terminal to show the frame; when it never does,
// the two frames are compared row by row, so the failure shows the rows
// that differ.
async function draws(tui, expected, what) {
  try {
    await tui.until((s) => same(frame(s), expected), what);
  } catch {
    assert.deepEqual(frame(await tui.screen()), expected, what);
  }
}

// A test's terminal is slk in tmux, which tells slk nothing of its focus
// until the test does: a message that arrives in the conversation on
// screen is then seen by nobody, slk sends no read mark for it, and the
// channel list draws the conversation's unread dot at once. A freshly
// started slk opens the conversation itself, which reads it, so its list
// has no dot there: that one mark is all a running slk's frame may differ
// by. (A running slk whose terminal has the focus draws no dot either,
// but its mark goes out five seconds after the arrival, and then only the
// running slk still draws the "new" line the arrivals came under.)
const unread = (screen, name) => (sidebarPane(screen)?.rows || []).some((row) => row.includes(`# ${name} ●`));
// readInTheList is a frame in which name is unread in the list, with the
// dot taken off its row.
function readInTheList(rows, name) {
  assert.equal(rows.filter((row) => row.includes(`# ${name} ●`)).length, 1, `#${name} unread in the list, by the messages that came with nobody at the terminal`);
  return rows.map((row) => row.replace(`# ${name} ●`, `# ${name}  `));
}
// dotGoesAtTheFocus holds the rest of the rule on the fresh slk: read in
// the list by having opened the conversation, unread at once by a message
// nobody sees, and read again once the terminal says it has the focus, as
// one a reader comes back to does.
async function dotGoesAtTheFocus(w, tui, name) {
  assert.ok(!unread(await tui.screen(), name), `#${name}, which slk opened itself, is read in the list`);
  await w.workspace.post(name, { from: 'cleo', text: 'One more, with nobody at the terminal.' });
  await tui.until((s) => s.includes('One more, with nobody at the terminal.') && unread(s, name), `#${name} unread in the list at once, by a message that came while the terminal had not said it has the focus`);
  await tui.type('\x1b[I');
  await tui.until((s) => !unread(s, name), `#${name} read in the list once the terminal says it has the focus`);
}

// selected is the text of the message the cursor is on in the pane: the
// row under the one that carries the message's whole date.
const selected = (pane) => {
  const rows = pane?.rows || [];
  const at = rows.findIndex((row) => /\b[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M/.test(row));
  return at < 0 ? '' : rows.slice(at, at + 2).join(' ');
};

const floor = () => ({
  id: 'C0FLOOR',
  name: 'floor',
  messages: [
    { from: 'ben', text: 'The lift is out until noon.' },
    { from: 'cleo', text: 'Stairs are open on both sides.' },
    { from: 'ben', text: 'Deliveries go through the back door today.' },
    { from: 'cleo', text: 'The back door code is on the board.' },
    { from: 'ben', text: 'Lunch is at one.' },
  ],
});

behavior('tui-reading/channel-update-equals-a-fresh-draw', 'a conversation on screen that took a reaction, a first reply, a new message, a reaction on another message and another new message, the cursor then moved up two messages, is drawn row for row as a freshly started slk draws the same conversation with the cursor moved the same way; the one mark the two differ by is the unread dot the running slk\'s list shows at once for what arrived with nobody at its terminal (the terminal had not said it has the focus), where the fresh slk read the conversation by opening it; a message that then comes to the fresh slk shows the dot at once too, and the dot goes once the terminal says it has the focus', async (t) => {
  const w = await world(t, { workspace: workspace(floor()) });
  const tui = await w.terminal();
  await ready(tui, 'Lunch is at one.');
  const [lunch, , deliveries, , lift] = w.workspace.history('floor');

  await w.workspace.react('floor', lift.ts, { from: 'cleo', name: 'eyes' });
  await w.workspace.post('floor', { from: 'ben', text: 'The van is here.', thread: deliveries.ts });
  await w.workspace.post('floor', { from: 'cleo', text: 'The lift is back.' });
  await w.workspace.react('floor', lunch.ts, { from: 'ben', name: 'thumbsup' });
  await w.workspace.post('floor', { from: 'cleo', text: 'All clear for the afternoon.' });
  await tui.until((s) => s.includes('All clear for the afternoon.'), 'the last of the arrivals');
  await tui.keys('G');
  await tui.keys('k', 'k');
  const running = frame(await tui.until((s) => selected(conversationPane(s)).includes('Lunch is at one.'), 'the cursor on "Lunch is at one."'));
  await tui.stop();

  const fresh = await w.terminal();
  await ready(fresh, 'All clear for the afternoon.');
  await fresh.keys('G');
  await fresh.keys('k', 'k');
  await draws(fresh, readInTheList(running, 'floor'), 'the conversation after its updates, drawn as a freshly started slk draws it');
  await dotGoesAtTheFocus(w, fresh, 'floor');
});

const stock = () => ({
  id: 'C0STOCK',
  name: 'stock',
  messages: [{ from: 'ben', text: 'Who counts the stock this week?', replies: [{ from: 'cleo', text: 'I counted aisle one.' }, { from: 'ben', text: 'Aisle two is done.' }] }],
});

behavior('tui-reading/thread-update-equals-a-fresh-draw', 'a thread on screen that took a reaction on a reply, a new reply, a reaction on its parent and another new reply, the cursor then moved down two messages, is drawn row for row, parent included, as a freshly started slk draws the thread opened the same way', async (t) => {
  const w = await world(t, { workspace: workspace(stock()) });
  const open = async (tui) => {
    await ready(tui, 'Who counts the stock this week?');
    await tui.keys('Enter');
    // cleo writes only in the thread: her name is read from Slack once
    // the thread shows, and drawing it draws her rows again.
    await tui.until((s) => focus(s) === 'thread' && (threadPane(s)?.rows || []).some((row) => row.includes('Aisle two is done.')) && !/\bU0[A-Z]+\b/.test(s), 'the thread, with the focus and every author by name');
  };
  const tui = await w.terminal();
  await open(tui);
  const [parent] = w.workspace.history('stock').slice(-1);
  const [, first] = w.workspace.thread('stock', parent.ts);

  await w.workspace.react('stock', first.ts, { from: 'ben', name: 'eyes' });
  await w.workspace.post('stock', { from: 'cleo', text: 'Aisle three after lunch.', thread: parent.ts });
  await w.workspace.react('stock', parent.ts, { from: 'cleo', name: 'thumbsup' });
  await w.workspace.post('stock', { from: 'ben', text: 'All aisles counted.', thread: parent.ts });
  await tui.until((s) => (threadPane(s)?.rows || []).some((row) => row.includes('All aisles counted.')), 'the last of the replies');
  await tui.keys('j', 'j');
  const running = frame(await tui.until((s) => selected(threadPane(s)).includes('Aisle two is done.'), 'the cursor on "Aisle two is done."'));
  await tui.stop();

  const fresh = await w.terminal();
  await open(fresh);
  await fresh.until((s) => (threadPane(s)?.rows || []).some((row) => row.includes('All aisles counted.')), 'the whole thread in the fresh slk');
  await fresh.keys('j', 'j');
  await draws(fresh, running, 'the thread after its updates, drawn as a freshly started slk draws it');
});

// #yard: 20 notes, each with a link of its own, the 16th with two replies.
const note = (n) => `Yard note ${n}, <https://example.com/y/${n}>.`;
const yard = () => ({
  id: 'C0YARD',
  name: 'yard',
  messages: Array.from({ length: 20 }, (_, i) => ({ from: i % 2 ? 'cleo' : 'ben', text: note(i + 1), ...(i === 15 ? { replies: [{ from: 'ben', text: 'Seen.' }, { from: 'cleo', text: 'Done.' }] } : {}) })),
});

behavior('tui-reading/opening-a-thread-restores-the-conversation', 'a thread opened and closed beside a conversation leaves it drawn row for row as before, the cursor on the same message; a reaction that came while the thread was open shows when the conversation widens; after a message that came while it was open the cursor is drawn on that newest message, where an arrival puts it, and acts on it; at the end the conversation is drawn as a freshly started slk draws it; the one mark the two differ by is the unread dot the running slk\'s list shows at once for what arrived with nobody at its terminal (the terminal had not said it has the focus), where the fresh slk read the conversation by opening it; a message that then comes to the fresh slk shows the dot at once too, and the dot goes once the terminal says it has the focus', async (t) => {
  const w = await world(t, { workspace: workspace(yard()) });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'Yard note 20,');
  const onNote = (tui, n, what) => tui.until((s) => !threadPane(s) && selected(conversationPane(s)).includes(`Yard note ${n},`), what);
  const opened = () => tui.until((s) => focus(s) === 'thread' && (threadPane(s)?.rows || []).some((row) => row.includes('Done.')), 'the thread open beside the conversation, with the focus');

  await tui.keys('k', 'k', 'k', 'k');
  const before = frame(await onNote(tui, 16, 'the cursor on note 16'));

  // Opened and closed, nothing else.
  await tui.keys('Enter');
  await opened();
  await tui.keys('Escape');
  await draws(tui, before, 'the conversation after a thread opened and closed beside it, drawn as before');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/y/16', 'the cursor on the same message after the thread closed');

  // A reaction while the conversation is narrow.
  await tui.keys('Enter');
  await opened();
  const eighteenth = w.workspace.history('yard').find((m) => m.text.startsWith('Yard note 18,'));
  await w.workspace.react('yard', eighteenth.ts, { from: 'ben', name: 'eyes' });
  await tui.until((s) => s.includes('👀'), 'the reaction, drawn beside the open thread');
  await tui.keys('Escape');
  await tui.until((s) => !threadPane(s) && s.includes('👀'), 'the reaction that came while the thread was open, shown when the conversation widens');

  // A new message while the conversation is narrow.
  await tui.keys('Enter');
  await opened();
  await w.workspace.post('yard', { from: 'cleo', text: note(21) });
  await tui.until((s) => s.includes('Yard note 21,'), 'the new message, drawn beside the open thread');
  await tui.keys('Escape');
  await onNote(tui, 21, 'the cursor drawn on the message that came while the thread was open');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/y/21', 'the cursor acting on the message it is drawn on, after a message came while the thread was open');

  await tui.keys('G');
  await tui.keys('k', 'k', 'k', 'k', 'k');
  const after = frame(await onNote(tui, 16, 'the cursor on note 16, five up from the newest'));
  await tui.stop();

  const fresh = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(fresh, 'Yard note 21,');
  await fresh.keys('G');
  await fresh.keys('k', 'k', 'k', 'k', 'k');
  await draws(fresh, readInTheList(after, 'yard'), 'the conversation after the threads beside it, drawn as a freshly started slk draws it');
  await dotGoesAtTheFocus(w, fresh, 'yard');
});

const wing = () => ['lobby', 'room-10', 'room-11', 'room-12', 'yard'].map((name) => ({ id: `C0${name.replace('-', '').toUpperCase()}`, name, messages: [{ from: 'cleo', text: `Nothing new in ${name}.` }] }));

behavior('tui-reading/sidebar-update-equals-a-fresh-draw', 'the channel list shows a mention that arrives in another conversation on that conversation\'s row; its filter line shows each character typed while the same channels stay listed; with :compact on every row of the frame is as wide as the terminal, and with it off again the frame is as it was', async (t) => {
  const w = await world(t, { workspace: workspace(...wing()) });
  const tui = await w.terminal();
  await ready(tui, 'Nothing new in lobby.');
  const listed = (s) => sidebarPane(s).rows.map((row) => row.match(/# (\S+)/)?.[1]).filter(Boolean);
  const filterLine = (s) => sidebarPane(s).rows.map((row) => row.trim()).find((row) => row.endsWith('█')) || '';

  await w.workspace.post('room-11', { from: 'ben', text: `<@${w.workspace.self}> room 11 is free` });
  await tui.until((s) => sidebarPane(s).rows.some((row) => /# room-11\s+1$/.test(row.trimEnd())), '#room-11 with one mention waiting in the channel list');

  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the channel list');
  await tui.keys('/');
  await tui.type('ro');
  await tui.until((s) => filterLine(s) === '▌ ro█' && same(listed(s), ['room-10', 'room-11', 'room-12']), 'the filter line reading "ro" over the three rooms');
  await tui.type('o');
  await tui.until((s) => filterLine(s) === '▌ roo█' && same(listed(s), ['room-10', 'room-11', 'room-12']), 'the filter line reading "roo" over the same three rooms');
  await tui.keys('Escape');
  const before = frame(await tui.until((s) => mode(s) === 'NORMAL' && listed(s).length === 5, 'the whole channel list again'));

  const wide = (s) => frame(s).filter((row) => /^[│┃╭╰┏┗┌└├┣]/.test(row));
  const compact = async () => {
    await tui.keys(':');
    await tui.type('compact');
    await tui.keys('Enter');
  };
  await compact();
  const on = await tui.until((s) => mode(s) === 'NORMAL' && !same(frame(s), before), 'the frame changed by :compact');
  assert.deepEqual([...new Set(wide(on).map((row) => [...row].length))], [160], 'every row of the frame 160 cells wide with :compact on');
  await compact();
  await draws(tui, before, 'the frame as it was before :compact, with :compact off again');
});

behavior.todo('tui-reading/whole-frame-goldens', 'the base screen, insert mode with text in the box, the command line, the help and the screen with the channel list hidden each equal their recorded frame', 'needs slk\'s clock pinned: a whole frame holds each message\'s time and day, the recorded frames were drawn with the clock pinned, and slk\'s clock cannot be moved here');

// What the reader types, a line at a time, and the rows a message of
// those lines is drawn as: the code and bold markers gone, the markers
// inside a word kept as text, the list numbered and bulleted, the quote
// behind its bar.
const TYPED = ['in`comp`lete and *bold* and un*believ*able', '1. one', '2. two', '* star', '> quoted'];
const DRAWN = ['incomplete and bold and un*believ*able', '1. one', '2. two', '• star', '┃ quoted'];

behavior('tui-reading/own-message-draws-like-a-fresh-load', 'a message sent with code, bold, markers inside a word, a numbered list, a bullet and a quote is drawn the same, under his name, while Slack has not answered and once it has, also in a conversation with no earlier message of his, and the conversation is then drawn row for row as a freshly started slk draws it', async (t) => {
  // No earlier message of his in the conversation: Slack's answer at the
  // start names only the authors of the messages it opens with.
  const w = await world(t, { workspace: workspace({ id: 'C0DRAFT', name: 'drafting', messages: [{ from: 'ben', text: 'Write it here.' }] }) });
  await drafts(w);
  // Slack keeps the rich text it is sent, as real Slack does (the fake
  // keeps the text alone), and answers when the test lets it.
  let release;
  let asked = false;
  const held = new Promise((resolve) => { release = resolve; });
  await w.slack.answer('chat.postMessage', async (fields) => {
    asked = true;
    await held;
    const message = await w.workspace.post('drafting', { from: w.workspace.self, text: fields.text, clientMsgId: fields.client_msg_id, slack: { blocks: JSON.parse(fields.blocks) } });
    return { ok: true, channel: fields.channel, ts: message.ts, message };
  });
  const tui = await w.terminal();
  await ready(tui, 'Write it here.');
  // The rows of the newest message, without the cursor's bar and the
  // author's picture beside the first of them: header is the last row
  // that carries a time, with the author's name before it, and own the
  // rows under it, down to the message box.
  const newest = (s) => {
    const rows = (conversationPane(s)?.rows || []).map((row) => row.replace(/▌▀*/, ' ').trim()).filter(Boolean);
    return rows.slice(rows.findLastIndex((row) => /\d{1,2}:\d\d [AP]M$/.test(row)), -1);
  };
  const own = (s) => newest(s).slice(1);
  const his = (s) => /^ana\s/.test(newest(s)[0] || '');

  await tui.keys('i');
  for (const [i, line] of TYPED.entries()) {
    if (i) await tui.keys('C-j');
    await tui.type(line);
  }
  await tui.keys('Enter');
  await tui.until((s) => asked && same(own(s), DRAWN), 'the sent message drawn as a message of its lines while Slack has not answered');
  await tui.until(his, 'the sent message headed by his name while Slack has not answered');
  assert.equal(w.workspace.history('drafting').length, 1, 'Slack has not kept the message yet');
  release();
  await w.slack.until(() => w.workspace.history('drafting').length === 2, 'the message kept by Slack');
  const sent = frame(await tui.until((s) => mode(s) === 'NORMAL' && same(own(s), DRAWN) && his(s) && /[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, /.test(s), 'the sent message drawn the same once Slack has answered, under his name and Slack\'s time'));
  await tui.stop();

  const fresh = await w.terminal();
  await ready(fresh, 'Write it here.');
  await draws(fresh, sent, 'the conversation with the sent message, drawn as a freshly started slk draws it');
});
