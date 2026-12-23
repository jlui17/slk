// Section 10 of the catalogue: named by the row, not about herdr.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, inFront } from './herdr.mjs';

// The keys that act on a selected message, its links, its search or its
// reply box.
const MESSAGE_KEYS = ['i', 'E', 'D', 'y', 'Y', 'C', 'c', 'v', 'o', 'O', 'M-o', 'd', 'U', 'r', 'R', 'L', 'z', '.', '/', 'n', 'N', 'C-x', 'I', 'b', 'F', 'K', 'x'];
// The keys a view gives a meaning of its own while its list has focus.
const VIEWS = { Threads: [], Drafts: ['i', 'd'], Activity: ['U', 'y', 'o', 'O', 'M-o'] };
// The sidebar's rows that carry a mark: the cursor's and the open one's.
const marked = (screen) => screen.split('\n').filter((l) => /^[┃│]\s*▌/.test(l)).map((l) => l.slice(0, 30).trim()).join(' | ');
const sidebarFocused = (screen) => screen.startsWith('┏');
const WRITES = ['chat.update', 'chat.delete', 'chat.postMessage', 'reactions.add', 'reactions.remove', 'conversations.mark', 'subscriptions.thread.mark'];

behavior('herdr/view-over-messages-swallows-message-keys', 'while the Threads, Drafts or Activity view covers the conversation, a key that acts on a selected message does nothing to the message still selected underneath, with focus on the view\'s list and on the sidebar alike, and Slack is sent nothing; / in the sidebar still filters the list', async (t) => {
  const w = await world(t);
  // Slack's list of followed threads, which the fake does not answer: none.
  await w.slack.answer('subscriptions.thread.getView', () => ({ ok: true, total_unread_replies: 0, new_threads_count: 0, threads: [], has_more: false, max_ts: '' }));
  const own = 'I will check the mounting kit tonight.';
  await w.workspace.post('general', { from: 'ana', text: own });
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => s.includes(own), 'the reader\'s own message, the newest, in #general');
  const asks = async () => {
    await tui.keys('D');
    await tui.until((s) => s.includes('Delete message?'), 'the question "Delete message?" for the selected message');
    await tui.keys('Escape');
    await tui.until((s) => !s.includes('Delete message?'), 'the question closed');
  };
  // With the conversation in front the keys act: D asks whether to delete the message.
  await asks();

  // To the sidebar. Its cursor is on a channel's row, below the views' rows:
  // up moves it until the row wanted carries the cursor's mark.
  await tui.keys('h');
  let screen = await tui.until(sidebarFocused, 'the sidebar focused');
  const upTo = async (row, what) => {
    for (let i = 0; i < 8 && !row.test(screen); i++) {
      const was = marked(screen);
      await tui.keys('k');
      screen = await tui.until((s) => marked(s) !== was, 'the sidebar\'s cursor moved up');
    }
    assert.match(screen, row, `the sidebar's cursor on ${what}`);
  };
  const written = () => w.slack.requests.filter((r) => WRITES.includes(r.method)).length;
  const writes = written();

  for (const [view, itsOwn] of Object.entries(VIEWS)) {
    await upTo(new RegExp(`▌. ${view}`), view);
    await tui.keys('Enter');
    // The view is in front, its list focused: the keys that act on a message, but for the view's own.
    const onList = await tui.until((s) => !sidebarFocused(s) && !s.includes(own), `the ${view} view over the conversation, its list focused`);
    await tui.keys(...MESSAGE_KEYS.filter((key) => !itsOwn.includes(key)));
    await stays(async () => (await tui.screen()) === onList, `the screen as it was after the message keys, the ${view} view's list focused`, 1000);

    // The same with the sidebar focused; / is the sidebar's own there.
    await tui.keys('h');
    const onSidebar = await tui.until(sidebarFocused, 'the sidebar focused');
    await tui.keys(...MESSAGE_KEYS.filter((key) => key !== '/'));
    await stays(async () => (await tui.screen()) === onSidebar, `the screen as it was after the message keys, the sidebar focused over the ${view} view`, 1000);
    screen = onSidebar;

    // / still filters the channel list; it leaves the cursor on the channel found.
    await tui.keys('/');
    await tui.type('lau');
    await tui.until((s) => /# launch/.test(s) && !/# general/.test(s), `the channel list filtered by / over the ${view} view: #launch alone`);
    await tui.keys('Escape');
    screen = await tui.until((s) => /# general/.test(s) && /▌\s*# launch/.test(s) && sidebarFocused(s), 'the filter closed, the list whole again, the cursor on #launch');
  }
  assert.equal(written(), writes, `Slack was sent nothing for the hidden message (${w.slack.requests.filter((r) => WRITES.includes(r.method)).map((r) => r.method).join(', ')})`);

  // Back in the conversation the same message is selected, and the key acts again.
  await upTo(/▌\s*# general/, '#general');
  await tui.keys('Enter');
  await tui.until((s) => inFront(s, 'general') && s.includes(own), '#general in front again');
  await asks();
});
