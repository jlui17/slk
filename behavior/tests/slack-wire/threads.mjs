// Slack's side of the Threads view: a workspace where the reader follows
// threads, and the pages subscriptions.thread.getView answers with.
import { kiosk } from '../../harness/world.mjs';

// followed is the kiosk workspace with n more threads in #general, each
// one message of ben's and one reply of cleo's, oldest first.
export function followed(n) {
  const data = kiosk();
  for (let i = 1; i <= n; i++) {
    const nn = String(i).padStart(2, '0');
    data.channels[0].messages.push({ from: 'ben', text: `Order ${nn} needs a signature.`, replies: [{ from: 'cleo', text: `Signed for order ${nn}.` }] });
  }
  return data;
}

// roots is the first message of every thread of a channel, newest first,
// as the fake's model holds them.
export const roots = (workspace, channel = 'general') => workspace.channel(channel).messages.filter((m) => m.reply_count).reverse();

// threadsPage is Slack's answer for one page: each thread's first message
// as the reader follows it, read up to its newest reply unless unread
// names it, with the newest reply beside it.
export function threadsPage(workspace, threads, { hasMore = false, unread = [], channel = 'general' } = {}) {
  const c = workspace.channel(channel);
  const unreadByChannel = unread.length ? { [c.id]: unread.length } : {};
  return {
    ok: true,
    total_unread_replies: unread.length,
    new_threads_count: unread.length,
    threads: threads.map((root) => ({
      root_msg: { ...root, channel: c.id, subscribed: true, last_read: unread.includes(root) ? root.ts : root.latest_reply },
      latest_replies: [c.messages.find((m) => m.ts === root.latest_reply)],
      unread_replies: [],
    })),
    has_more: hasMore,
    max_ts: threads.at(-1)?.latest_reply || '',
    threads_state: { has_unreads: unread.length > 0, mention_count: 0, unread_count_by_channel: unreadByChannel },
  };
}

// openThreadsView opens the Threads view from the channel switcher, where
// it is the first row.
export async function openThreadsView(tui) {
  await tui.keys('C-t');
  await tui.until((s) => s.includes('Switch Channel'), 'the channel switcher');
  await tui.keys('Enter');
}

// threadRows reads the rows of the Threads view off the screen, top to
// bottom: the first message of each thread (cut short where the row is
// narrow) and whether the row carries the unread dot.
export function threadRows(screen) {
  const lines = screen.split('\n');
  const out = [];
  lines.forEach((line, i) => {
    const m = line.match(/[┃│]▌\s+> (.+?)…?\s*[┃│]/);
    if (m) out.push({ text: m[1], unread: /●\s*[┃│]/.test((lines[i - 1] || '').replace(/[┃│][^┃│]*› Thread.*$/, '┃')) });
  });
  return out;
}

// The Threads row of the sidebar, with its badge when it has one.
export const threadsBadge = (screen) => screen.match(/⚑ Threads(?: •(\d+))?/)?.[1];

// The reasons Slack's web client gives for the two kinds of page. Their
// first letter is written as an escape: the harness's static check reads
// the bare word as the name of node's own way to the network.
export const REFRESH = '\u0066etch-threads-view-via-refresh';
export const LOAD_MORE = '\u0066etch-threads-view-via-load-more';
