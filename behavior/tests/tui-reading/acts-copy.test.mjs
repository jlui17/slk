import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { dialog, focus, messageBox, mode, ready, statusBar, threadPane, workspace } from './acts-terminal.mjs';

const ZWSP = '\u200b';
const section = (...elements) => ({ type: 'rich_text_section', elements });
const plain = (text) => ({ type: 'text', text });
const styled = (text, style) => ({ type: 'text', text, style: { [style]: true } });
const rich = (...elements) => ({ blocks: [{ type: 'rich_text', block_id: 'b1', elements }] });

// #copying, oldest first: a message with nothing to copy, one with one
// link, one with one code block, one with two code blocks and a link,
// and the reader's own, a word of it bold in part, with two replies.
const copying = () => ({
  id: 'C0COPY',
  name: 'copying',
  messages: [
    { from: 'ben', text: 'Nothing to take from this one.' },
    { from: 'ben', text: 'One link only: <https://example.com/one?x=1&amp;y=2|the one>' },
    { from: 'ben', text: 'Run this:\n```\nmake build\n\tmake &lt;all&gt;\n```' },
    { from: 'ben', text: 'Run:\n```\nmake lint\nmake build\n```\nthen\n```\nmake test https://example.com/inside\n```\nand see <https://example.com/ci>' },
    {
      from: 'ana',
      text: 'un*believ*able thread',
      slack: rich(section(plain('un'), styled('believ', 'bold'), plain('able thread'))),
      replies: [
        { from: 'ben', text: 're_mark_able reply', slack: rich(section(plain('re'), styled('mark', 'italic'), plain('able reply'))) },
        { from: 'ben', text: 'See <https://example.com/reply>' },
      ],
    },
  ],
});

async function started(t) {
  const w = await world(t, { workspace: workspace(copying()) });
  const tui = await w.terminal();
  await ready(tui, 'unbelievable thread');
  const said = (text) => tui.until((s) => statusBar(s).includes(text), `"${text}" in the status bar`);
  // quiet waits until the status bar's last notice of a copy is gone.
  const quiet = () => tui.until((s) => !/Copied|Nothing to copy|Saved/.test(statusBar(s)), 'the status bar without a notice', 15_000);
  return { w, tui, said, quiet };
}

behavior('tui-reading/c-copies-a-block-or-a-link', 'c on a message with nothing to copy says "Nothing to copy in message"; with one code block it copies it at once and counts its characters as drawn (no fence, entities decoded, the tab kept), with one link it says "Copied link"; with more, a dialog titled "Copy from message" lists them in the message\'s order, a code row by its first line and line count and a link inside a code block as no row of its own, where Enter copies the chosen one and Esc copies nothing; c works in the thread pane too', async (t) => {
  const { tui, said, quiet } = await started(t);

  // Two code blocks and a link.
  await tui.keys('k');
  await tui.keys('c');
  const rows = dialog(await tui.until((s) => dialog(s, 'Copy from message'), 'the dialog titled "Copy from message"'), 'Copy from message');
  assert.deepEqual(
    rows.slice(2, -2).filter((row) => row.trim()).map((row) => row.replace('▌', ' ').trim().replace(/\s{2,}/g, ' | ')),
    ['code | make lint | 2 lines', 'code | make test https://example.com/inside | 1 line', 'https://example.com/ci'],
    'the two code blocks and the link, in the message\'s order; the link inside the second block is no row',
  );
  await tui.keys('Escape');
  await tui.until((s) => !dialog(s, 'Copy from message') && mode(s) === 'NORMAL', 'the dialog closed by Esc');
  await stays(async () => !/Copied/.test(statusBar(await tui.screen())), 'no copy said after Esc', 1000);
  await tui.keys('c');
  await tui.until((s) => dialog(s, 'Copy from message'), 'the dialog again');
  await tui.keys('j');
  await tui.keys('Enter');
  await said('Copied 36 chars');
  await quiet();

  // One code block: "make build", a line break, a tab and "make <all>".
  await tui.keys('k');
  await tui.keys('c');
  await said('Copied 22 chars');
  await quiet();

  // One link.
  await tui.keys('k');
  await tui.keys('c');
  await said('Copied link');
  await quiet();

  // Nothing.
  await tui.keys('k');
  await tui.keys('c');
  await said('Nothing to copy in message');
  await quiet();

  // In the thread pane: the last reply holds one link.
  await tui.keys('G');
  await tui.keys('Enter');
  await tui.until((s) => /See https:\/\/example\.com\/reply/.test((threadPane(s)?.rows || []).join('\n')) && focus(s) === 'thread', 'the thread, with the focus');
  await tui.keys('G');
  await tui.keys('c');
  await said('Copied link');
});

behavior('tui-reading/copied-text-has-no-zero-width-space', 'a message with a word styled in part copies with y as its own characters and no zero-width space, its thread exports with none, and its text opened for edit has none', async (t) => {
  const { w, tui, said, quiet } = await started(t);

  // "un*believ*able thread" is 21 characters.
  await tui.keys('y');
  await said('Copied 21 chars');
  await quiet();

  await tui.keys('E');
  const box = messageBox(await tui.until((s) => mode(s) === 'INSERT' && /believ/.test(messageBox(s).join('\n')), 'the edit box, holding the message'));
  assert.ok(!box.join('\n').includes(ZWSP), 'the text opened for edit holds no zero-width space');
  await tui.keys('Escape');
  await tui.until((s) => mode(s) === 'NORMAL', 'normal mode, the edit dropped');

  await tui.keys('Enter');
  await tui.until((s) => /remarkable reply/.test((threadPane(s)?.rows || []).join('\n')) && focus(s) === 'thread', 'the thread, with the focus');
  await tui.keys('S');
  const file = statusBar(await said('Saved slk-thread-copying-')).match(/Saved (slk-thread-copying-\S+\.md)/)[1];
  const exported = await until(() => w.read(`${w.paths.data}/exports/${file}`), 'the exported file');
  assert.match(exported, /un\*\*believ\*\*able thread/, 'the export holds the partly bold word');
  assert.match(exported, /re_mark_able reply/, 'and the partly italic one');
  assert.ok(!exported.includes(ZWSP), 'the export holds no zero-width space');
});

behavior.todo('tui-reading/click-on-a-link-opens-it-on-release', 'a click on a link in a message opens it when the button is released', 'needs a mouse: the terminal takes keys and typed text, and has no click');
