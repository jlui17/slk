import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { channelLink, cursorLink, dialog, highlighted, mode, of, opened, permalink, ready, statusBar, workspace } from './acts-terminal.mjs';

// A channel whose messages each hold one link of their own (m/…), so
// that o tells which one the cursor is on, with one thread in it.
const atrium = () => ({
  id: 'C0ATRIUM',
  name: 'atrium',
  messages: [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday, see <https://example.com/m/screens>.' },
    {
      from: 'cleo',
      text: 'Who is on site to sign for the delivery? <https://example.com/m/delivery>',
      replies: [
        { from: 'ben', text: 'I can be there from nine, <https://example.com/m/nine>.' },
        { from: 'ana', text: 'I will bring the mounting kit, <https://example.com/m/kit>.' },
      ],
    },
    { from: 'ben', text: 'The floor plan is at <https://example.com/m/plan>.' },
  ],
});
const launch = () => ({ id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] });

behavior('tui-reading/o-opens-the-messages-links', 'o on a message with no link says "No links in message", with one link opens it, and with more lists them under "Open link" where Enter opens the chosen one: in the browser, or in slk for a row with the [slk] badge', async (t) => {
  const w = await world(t, {
    workspace: workspace(
      {
        id: 'C0LINKS',
        name: 'links',
        messages: [
          { from: 'ben', text: 'No links here at all.' },
          { from: 'cleo', text: 'The spec is at <https://example.com/spec|the spec page>.', replies: [{ from: 'ben', text: 'Its appendix: <https://example.com/appendix>' }] },
          { from: 'cleo', text: 'Compare <https://example.com/alpha> with <https://example.org/beta|beta> and <https://kiosk-behavior.slack.com/archives/C0LAUNCH>' },
        ],
      },
      launch(),
    ),
  });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'Compare https://example.com/alpha');

  // Three links: a dialog lists them, and Enter opens the chosen one.
  await tui.keys('o');
  const listed = dialog(await tui.until((s) => dialog(s, 'Open link'), 'the dialog titled "Open link"'), 'Open link');
  const rows = listed.filter((row) => /https:/.test(row));
  assert.deepEqual(rows.map((row) => row.match(/https:\S+/)[0]), ['https://example.com/alpha', 'https://example.org/beta', 'https://kiosk-behavior.slack.com/archives/C0LAUNCH'], 'the message\'s three links, in its order');
  assert.deepEqual(rows.map((row) => /\[slk\]/.test(row)), [false, false, true], 'only the link to a conversation of this workspace wears [slk]');
  assert.equal((await browser.calls()).length, 0, 'nothing is opened while the dialog asks');
  await tui.keys('j');
  await tui.until((s) => /beta/.test(highlighted(dialog(s, 'Open link')) || ''), 'the highlight on the second row');
  await tui.keys('Enter');
  assert.equal(await opened(browser, 0), 'https://example.org/beta', 'Enter hands the browser the chosen link');
  await tui.until((s) => !dialog(s, 'Open link') && mode(s) === 'NORMAL', 'the dialog closed');

  // One link: it opens at once, with no dialog.
  await tui.keys('k');
  await tui.keys('o');
  assert.equal(await opened(browser, 1), 'https://example.com/spec', 'o hands the browser the message\'s one link');
  assert.equal(dialog(await tui.screen(), 'Open link'), undefined, 'no dialog for one link');

  // No link.
  await tui.keys('k');
  await tui.keys('o');
  await tui.until((s) => statusBar(s).includes('No links in message'), '"No links in message" in the status bar');

  // In the thread pane, o reads the selected reply.
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('Its appendix:'), 'the thread\'s pane, with its reply');
  await tui.keys('G');
  await tui.keys('o');
  assert.equal(await opened(browser, 2), 'https://example.com/appendix', 'o in the thread pane hands the browser the reply\'s link');
  assert.equal((await browser.calls()).length, 3, 'the browser was called three times in all');

  // The row with the [slk] badge, chosen in the dialog: slk opens the
  // conversation itself, and the browser is not called.
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed');
  await tui.keys('G');
  await tui.keys('o');
  await tui.until((s) => dialog(s, 'Open link'), 'the dialog titled "Open link" once more');
  await tui.keys('j');
  await tui.keys('j');
  await tui.until((s) => /C0LAUNCH\s+\[slk\]/.test(highlighted(dialog(s, 'Open link')) || ''), 'the highlight on the third row, which wears [slk]');
  await tui.keys('Enter');
  await tui.until((s) => !dialog(s, 'Open link') && s.includes('Launch checklist is ready for review.') && statusBar(s).includes('#launch'), '#launch open in slk from the row with the [slk] badge');
  await stays(async () => (await browser.calls()).length === 3, 'the browser, not called for the row slk opens itself', 1000);
});

behavior('tui-reading/link-to-a-conversation-opens-in-slk', 'a link to a conversation of this workspace opens that conversation in slk, and one under another workspace\'s subdomain goes to the browser', async (t) => {
  const w = await world(t, {
    workspace: workspace(
      {
        id: 'C0LINKS',
        name: 'links',
        messages: [
          { from: 'ben', text: 'Their channel: <https://other-team.slack.com/archives/C0LAUNCH>' },
          { from: 'cleo', text: 'The checklist lives in <https://kiosk-behavior.slack.com/archives/C0LAUNCH>' },
        ],
      },
      launch(),
    ),
  });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'The checklist lives in');

  await tui.keys('k');
  await tui.keys('o');
  assert.equal(await opened(browser, 0), 'https://other-team.slack.com/archives/C0LAUNCH', 'the other workspace\'s link goes to the browser');
  assert.match(await tui.screen(), /Their channel:/, 'and slk stays where it was');

  await tui.keys('j');
  await tui.keys('o');
  await tui.until((s) => s.includes('Launch checklist is ready for review.') && statusBar(s).includes('#launch'), '#launch open in slk, with its message');
  await stays(async () => (await browser.calls()).length === 1, 'the browser, called once and not for this workspace\'s link', 1000);
});

behavior('tui-reading/browser-failure-is-said', 'the command BROWSER names is called with the link; when it cannot be started the status bar says "Failed to open link", and when it starts and then fails slk says nothing', async (t) => {
  const w = await world(t, { workspace: workspace({ id: 'C0LINKS', name: 'links', messages: [{ from: 'ben', text: 'The spec is at <https://example.com/spec>.' }] }) });
  const browser = await w.recorder('browser');
  const working = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(working, 'The spec is at');
  await working.keys('o');
  assert.equal(await opened(browser, 0), 'https://example.com/spec', 'the command is called with the link');
  await stays(async () => !statusBar(await working.screen()).includes('Failed'), 'a status bar that says no failure', 1000);
  await working.stop();

  // A browser command that starts and ends with status 1: slk does not
  // wait for it.
  const failing = await w.terminal({ env: { BROWSER: '/bin/false' } });
  await ready(failing, 'The spec is at');
  await failing.keys('o');
  await stays(async () => !statusBar(await failing.screen()).includes('Failed'), 'a status bar that says no failure after a command that started and ended with status 1', 1500);
  await failing.stop();

  // A browser command that is not there.
  const broken = await w.terminal({ env: { BROWSER: `${w.paths.work}/bin/no-such-browser` } });
  await ready(broken, 'The spec is at');
  await broken.keys('o');
  await broken.until((s) => statusBar(s).includes('Failed to open link'), '"Failed to open link" in the status bar');
});

behavior('tui-reading/following-a-link-opens-the-thread', 'following a link to a reply opens its thread with the cursor on the reply, a link to a message with replies opens its thread with the cursor on the parent, and a link to a message with none selects it in the conversation', async (t) => {
  const w = await world(t, { workspace: workspace(atrium()) });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'The floor plan is at');
  const channel = w.workspace.channel('atrium');
  const [, parent, plain] = w.workspace.history('atrium');
  const reply = w.workspace.thread('atrium', parent.ts)[1];

  // cleo links to the three, newest last.
  await w.workspace.post('atrium', { from: 'cleo', text: `The reply: <${permalink(channel, reply)}>` });
  await w.workspace.post('atrium', { from: 'cleo', text: `The question: <${permalink(channel, parent)}>` });
  await w.workspace.post('atrium', { from: 'cleo', text: `The screens: <${permalink(channel, plain)}>` });
  await tui.until((s) => s.includes('The screens:'), 'the three linking messages');

  // A message with no replies: selected in the conversation, no thread.
  await tui.keys('G');
  await tui.keys('o');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/screens', 'the cursor is on the linked message');
  assert.doesNotMatch(await tui.screen(), /› Thread/, 'no thread opens for a message with no replies');

  // A message with replies: its thread, the cursor on the parent.
  await tui.keys('G');
  await tui.keys('k');
  await tui.keys('o');
  await tui.until((s) => s.includes('› Thread') && s.includes('I will bring the mounting kit'), 'the thread of the linked message');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/delivery', 'the cursor is on the thread\'s parent');

  // A reply: its thread, the cursor on that reply.
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed');
  await tui.keys('G');
  await tui.keys('k');
  await tui.keys('k');
  await tui.keys('o');
  await tui.until((s) => s.includes('› Thread') && s.includes('I will bring the mounting kit'), 'the thread of the linked reply');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/nine', 'the cursor is on the linked reply');
});

behavior('tui-reading/followed-link-lands-where-he-can-see-it', 'with a thread open, following a link to a message of the conversation\'s main flow closes the thread and puts the cursor on that message in the channel pane', async (t) => {
  const w = await world(t, { workspace: workspace(atrium()) });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'The floor plan is at');
  const channel = w.workspace.channel('atrium');
  const [, parent, plain] = w.workspace.history('atrium');

  // The thread is open with focus in it, and a reply there links to the
  // conversation's oldest message.
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('I will bring the mounting kit'), 'the thread\'s pane');
  await w.workspace.post('atrium', { from: 'cleo', text: `As said in <${permalink(channel, plain)}>`, thread: parent.ts });
  await tui.until((s) => s.includes('As said in'), 'the reply that links to the main flow');
  await tui.keys('G');

  await tui.keys('o');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed by the jump');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/screens', 'keys go to the channel pane, whose cursor is on the linked message');
});
