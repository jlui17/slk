import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { conversationPane, dialog, drafts, editor, focus, messageBox, mode, panes, ready, sidebarPane, threadPane, workspace } from './acts-terminal.mjs';

const header = (screen) => conversationPane(screen)?.rows[0] || '';

// #keys, oldest first: a message with a reply, and a card of 30 lines,
// which slk folds.
const keys = () => ({
  id: 'C0KEYS',
  name: 'keys',
  messages: [
    { from: 'ben', text: 'Who has the spare key?', replies: [{ from: 'cleo', text: 'I have it.' }] },
    { from: 'ben', text: 'A card:', slack: { attachments: [{ id: 1, color: '36a64f', fallback: 'card', title: 'Build log', text: Array.from({ length: 30 }, (_, i) => `log line ${i + 1}`).join('\n') }] } },
  ],
});
const pager = () => ({ id: 'C0PAGER', name: 'pager', messages: [{ from: 'cleo', text: 'The pager is quiet.' }] });

behavior('tui-reading/z-p-and-t-are-the-forks', 'in normal mode z unfolds and folds a long card and stays in the conversation while another one has a mention waiting, and Z goes to that one; p opens the pins and B the bookmarks, calling no browser; f fills the screen with the focused pane and t draws the thread without its conversation; a mark\'s jump and the \'\' back-jump work', async (t) => {
  const w = await world(t, { workspace: workspace(keys(), pager()) });
  await w.slack.answer('pins.list', () => ({ ok: true, items: [] }));
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'A card:');
  const normal = () => tui.until((s) => mode(s) === 'NORMAL', 'normal mode again');

  await tui.keys('m', 'a');
  await w.workspace.post('pager', { from: 'ben', text: `<@${w.workspace.self}> the pager went off` });
  await tui.until((s) => sidebarPane(s).rows.some((row) => /# pager\s+1$/.test(row.trimEnd())), '#pager with one mention waiting in the channel list');

  // z folds, and goes nowhere.
  await tui.until((s) => s.includes('z to expand'), 'the long card folded');
  await tui.keys('z');
  await tui.until((s) => s.includes('z to collapse') && / # keys/.test(header(s)), 'the long card unfolded by z, still in #keys');
  await tui.keys('z');
  await tui.until((s) => s.includes('z to expand') && / # keys/.test(header(s)), 'the long card folded again by z, still in #keys');

  // p and B.
  await tui.keys('p');
  await tui.until((s) => mode(s) === 'PINS', 'the pins dialog opened by p');
  await tui.keys('Escape');
  await normal();
  await tui.keys('B');
  await tui.until((s) => mode(s) === 'BOOKMARKS', 'the bookmarks dialog opened by B');
  await stays(async () => (await browser.calls()).length === 0, 'the browser not called by B', 1000);
  await tui.keys('Escape');
  await normal();

  // f and t.
  await tui.keys('f');
  await tui.until((s) => panes(s).length === 1 && / # keys/.test(header(s)), 'the conversation alone on the screen after f');
  await tui.keys('f');
  await tui.until((s) => sidebarPane(s) && conversationPane(s), 'the channel list beside the conversation again after f');
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => threadPane(s) && focus(s) === 'thread' && conversationPane(s), 'the thread beside its conversation');
  await tui.keys('t');
  await tui.until((s) => threadPane(s) && !conversationPane(s), 'the thread drawn without its conversation after t');
  await tui.keys('t');
  await tui.until((s) => threadPane(s) && conversationPane(s), 'the conversation back beside the thread after t');
  await tui.keys('Escape');
  await tui.until((s) => !threadPane(s), 'the thread closed');

  // Z, a mark's jump, and the back-jump.
  await tui.keys('Z');
  await tui.until((s) => / # pager/.test(header(s)), '#pager, the conversation with the mention, after Z');
  await tui.keys("'", 'a');
  await tui.until((s) => / # keys/.test(header(s)), '#keys after the jump to the mark set there');
  await tui.keys("'", "'");
  await tui.until((s) => / # pager/.test(header(s)), '#pager again after the back-jump');
});

behavior('tui-reading/editor-is-ctrl-x', 'in a message box in insert mode Ctrl+E puts the cursor at the end of its line and opens no editor, Ctrl+U deletes what is before the cursor on its line and leaves the other line whole, and Ctrl+X hands the draft to $EDITOR and takes back what it wrote; in normal mode Ctrl+E opens no editor', async (t) => {
  const w = await world(t, { workspace: workspace({ id: 'C0NOTICE', name: 'notice', messages: [{ from: 'ben', text: 'Write the notice here.' }] }) });
  await drafts(w);
  const program = await editor(w);
  const tui = await w.terminal({ env: { EDITOR: program.path } });
  await ready(tui, 'Write the notice here.');
  const box = (rows, what) => tui.until((s) => mode(s) === 'INSERT' && JSON.stringify(messageBox(s)) === JSON.stringify(rows), what);

  await tui.keys('C-e');
  await stays(async () => mode(await tui.screen()) === 'NORMAL' && (await program.handed(0)) === undefined, 'normal mode and no editor after Ctrl+E in normal mode', 1500);

  await tui.keys('i');
  await tui.until((s) => mode(s) === 'INSERT', 'insert mode');
  await tui.type('Doors open at nine');
  await tui.keys('C-j');
  await tui.type('Bring the old badge');
  await box(['Doors open at nine', 'Bring the old badge'], 'the box holding the two lines typed');

  // Ctrl+E from inside the second line.
  await tui.keys('Left', 'Left', 'Left', 'Left', 'Left', 'Left');
  await tui.keys('C-e');
  await tui.type('s!');
  await box(['Doors open at nine', 'Bring the old badges!'], 'what is typed after Ctrl+E at the end of the line');
  assert.equal(await program.handed(0), undefined, 'no editor called by Ctrl+E');

  // Ctrl+U with the cursor before "badges!".
  await tui.keys('Left', 'Left', 'Left', 'Left', 'Left', 'Left', 'Left');
  await tui.keys('C-u');
  await box(['Doors open at nine', 'badges!'], 'the second line cut to what follows the cursor, the first line whole');

  await program.writes('Doors open at ten');
  await tui.keys('C-x');
  assert.equal(await until(() => program.handed(0), 'the draft handed to $EDITOR by Ctrl+X'), 'Doors open at nine\nbadges!', 'the editor gets the draft as it stands');
  await box(['Doors open at ten'], 'the box holding what the editor wrote');
});

// The fork's keys, the words the help gives each, and one of those
// words to search the help by: its search takes no space.
const FORKS = [
  ['z', 'expand or collapse long cards and plans', 'collapse'],
  ['t', 'zoom thread', 'zoom'],
  ['c', 'copy code block or link in message', 'block'],
  ['p / :pins', "channel's pins", 'pins'],
  ['B / :bookmarks', "channel's bookmarks", 'bookmarks'],
  ['ctrl+x', 'edit or show message in $EDITOR', 'EDITOR'],
  ['O', 'open link in new herdr tab (inside herdr)', 'herdr'],
  ['alt+o', 'open link in herdr pane to the right (inside herdr)', 'herdr'],
];

behavior('tui-reading/help-names-the-forks-keys', 'the help opened with ? has a row for each of the fork\'s keys with the fork\'s words: z, t, c, "p / :pins", "B / :bookmarks", ctrl+x, and O and alt+o, both said to work inside herdr', async (t) => {
  const w = await world(t, { workspace: workspace(pager()) });
  const tui = await w.terminal();
  await ready(tui, 'The pager is quiet.');
  // A row of the help without the mark of the help's own cursor.
  const rows = (s) => (dialog(s, 'Keybindings') || []).map((row) => row.replace('▌', ' ').trim().replace(/\s+/g, ' '));
  const whole = (what) => tui.until((s) => mode(s) === 'HELP' && rows(s).includes('Press / to search'), what);
  await tui.keys('?');
  await whole('the help, titled "Keybindings"');
  for (const [key, words, search] of FORKS) {
    await tui.keys('/');
    await tui.type(search);
    await tui.until((s) => rows(s).includes(`${key} ${words}`), `the help row "${key}  ${words}"`);
    await tui.keys('Escape');
    await whole('the whole help again, the search cleared');
  }
});

const rooms = () => [{ id: 'C0LOBBY', name: 'lobby', messages: [{ from: 'cleo', text: 'The lobby is open.' }] }, ...Array.from({ length: 22 }, (_, i) => ({ id: `C0ROOM${String(i).padStart(2, '0')}`, name: `room-${String(i).padStart(2, '0')}`, messages: [{ from: 'cleo', text: `Room ${i} is quiet.` }] }))];

behavior('tui-reading/half-page-in-the-channel-list', 'with the focus on a channel list of 23 channels that fits the window, each Ctrl+D moves the cursor 6 rows down, and the 4 rows left when fewer are left; Ctrl+U moves it 6 rows up', async (t) => {
  const w = await world(t, { workspace: workspace(...rooms()) });
  const tui = await w.terminal();
  await ready(tui, 'The lobby is open.');
  // The open conversation's row keeps its mark; the cursor's row is the
  // other marked one once it has left it.
  const cursor = (s) => {
    const marked = sidebarPane(s).rows.filter((row) => row.trimStart().startsWith('▌')).map((row) => row.replace('▌', '').trim().split(/\s+/)[1]);
    return marked.find((name) => name !== 'lobby') || marked[0];
  };
  const on = (name, what) => tui.until((s) => cursor(s) === name, what);

  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'sidebar' && cursor(s) === 'lobby', 'the focus on the channel list, the cursor on #lobby');
  await tui.keys('C-d');
  await on('room-05', 'the cursor 6 rows down, on #room-05, after Ctrl+D');
  await tui.keys('C-d');
  await on('room-11', 'the cursor 6 rows further, on #room-11, after a second Ctrl+D');
  await tui.keys('C-d');
  await on('room-17', 'the cursor on #room-17 after a third Ctrl+D');
  await tui.keys('C-d');
  await on('room-21', 'the cursor on the last channel, 4 rows down, after a fourth Ctrl+D');
  await tui.keys('C-u');
  await on('room-15', 'the cursor 6 rows up, on #room-15, after Ctrl+U');
});
