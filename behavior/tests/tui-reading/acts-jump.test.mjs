import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { conversationPane, cursorLink, focus, messageAt, of, permalink, ready, statusBar, workspace } from './acts-terminal.mjs';

// Each message holds one link of its own, so o says where the cursor is.
const atrium = () => ({ id: 'C0ATRIUM', name: 'atrium', messages: [{ from: 'ben', text: 'The floor plan is at <https://example.com/a/plan>.' }] });
const launch = () => ({
  id: 'C0LAUNCH',
  name: 'launch',
  messages: [
    { from: 'cleo', text: 'Old launch note, <https://example.com/l/old>.' },
    { from: 'cleo', text: 'Middle launch note, <https://example.com/l/middle>.' },
    { from: 'cleo', text: 'Newest launch note, <https://example.com/l/newest>.' },
  ],
});

behavior('tui-reading/abandoned-jump-never-replays', 'a jump to a linked message whose read fails is said and dropped: when the conversation is read again after a reconnect, and when it is visited again later, slk does not ask for the linked message again and the cursor stays on the newest message; a jump still loading when the focus moves to another window is dropped the same way', async (t) => {
  const w = await world(t, { workspace: workspace(atrium(), launch()) });
  const browser = await w.recorder('browser');
  // Slack gives #launch's newest two messages to a plain read, so the
  // old one is reached only by a read around it; that read fails at
  // first, and is answered as real Slack does afterwards.
  let failing = true;
  let held;
  let asked = 0;
  const around = (fields) => fields.channel === 'C0LAUNCH' && fields.inclusive === '1' && fields.latest;
  await w.slack.answer('conversations.history', async (fields) => {
    if (around(fields)) return failing ? { ok: false, error: 'internal_error' } : (asked++, await held, messageAt(w)(fields));
    if (fields.channel === 'C0LAUNCH') return { ok: true, messages: w.workspace.history('launch').slice(0, 2), has_more: true, pin_count: 0, response_metadata: { next_cursor: '' } };
    return undefined;
  });
  const reads = () => of(w.slack.requests, 'conversations.history').filter((r) => r.fields.channel === 'C0LAUNCH');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'The floor plan is at');
  const inLaunch = (s) => / # launch/.test(conversationPane(s)?.rows[0] || '') && s.includes('Newest launch note');

  const old = w.workspace.history('launch').at(-1);
  await w.workspace.post('atrium', { from: 'cleo', text: `The old note is <${permalink(w.workspace.channel('launch'), old)}>` });
  await tui.until((s) => s.includes('The old note is'), 'the message that links to the old note');
  await tui.keys('G');
  await tui.keys('o');
  await tui.until((s) => inLaunch(s) && statusBar(s).includes('Failed to load history around message'), '#launch, saying the read around the linked message failed');
  assert.equal(reads().filter((r) => around(r.fields)).length, 1, 'one read around the linked message');
  failing = false;

  // The conversation is read again after a reconnect.
  const plain = () => reads().filter((r) => !around(r.fields)).length;
  const before = plain();
  await w.slack.dropSockets();
  await w.slack.until(() => plain() > before, '#launch read again after the reconnect');
  await stays(() => reads().filter((r) => around(r.fields)).length === 1, 'no second read around the linked message after the reconnect', 2500);
  assert.equal(await cursorLink(tui, browser), 'https://example.com/l/newest', 'the cursor still on the newest message after the reconnect');

  // A later visit. The channel list's cursor is still on #atrium, where
  // the link was followed from.
  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the channel list');
  await tui.keys('Enter');
  await tui.until((s) => / # atrium/.test(conversationPane(s)?.rows[0] || '') && focus(s) === 'conversation', '#atrium open');
  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the channel list again');
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => inLaunch(s) && focus(s) === 'conversation', '#launch open again');
  await stays(() => reads().filter((r) => around(r.fields)).length === 1, 'no second read around the linked message on a later visit', 2500);
  assert.equal(await cursorLink(tui, browser), 'https://example.com/l/newest', 'the cursor on the newest message on a later visit');

  // The focus moves to another window while a jump loads. #atrium is
  // split in two windows, the link is followed in the second, and Slack
  // holds back the read around the old note.
  let letGo;
  held = new Promise((resolve) => (letGo = resolve));
  const arounds = () => reads().filter((r) => around(r.fields)).length;
  const windows = (s) => s.split('\n').filter((row) => /[╭┏]/.test(row[conversationPane(s)?.from])).length;
  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the channel list once more');
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => / # atrium/.test(conversationPane(s)?.rows[0] || '') && focus(s) === 'conversation', '#atrium open again');
  await tui.keys('C-w', 's');
  await tui.until((s) => windows(s) === 2, '#atrium split into two windows');
  await tui.keys('G');
  await tui.keys('o');
  await w.slack.until(() => asked === 1, 'a read around the linked message asked of Slack for the jump from the second window, and held back');
  await tui.until((s) => statusBar(s).includes('#launch'), 'the second window on #launch, its jump still loading');
  await tui.keys('C-w', 'w');
  await tui.until((s) => statusBar(s).includes('#atrium'), 'the focus on the first window, which shows #atrium');
  letGo();
  // A message posted after the read was let go is waited for, so that
  // slk has had the read's answer by then.
  await w.workspace.post('atrium', { from: 'ben', text: 'Back in the atrium.' });
  await tui.until((s) => s.includes('Back in the atrium.'), 'a message that arrived after the read around the linked message was let go');

  // A later visit to #launch, in the window that has the focus.
  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the channel list, from the first window');
  await tui.keys('G');
  await tui.keys('Enter');
  await tui.until((s) => inLaunch(s) && focus(s) === 'conversation', '#launch open in the first window');
  await stays(() => arounds() === 2, 'no further read around the linked message on a visit after the focus moved away from its jump', 1500);
  assert.equal(await cursorLink(tui, browser), 'https://example.com/l/newest', 'the cursor on the newest message on a visit after the focus moved away from the jump');
});
