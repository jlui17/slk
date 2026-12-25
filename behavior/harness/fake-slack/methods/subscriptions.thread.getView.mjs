// The Threads view: every thread the reader follows (one he started or
// replied in), newest reply first, each read up to its newest reply, with
// that reply beside it.
export default (w) => {
  const threads = w.channels
    .flatMap((c) => c.messages.filter((m) => m.reply_count && (m.user === w.self || m.reply_users.includes(w.self))).map((root) => ({ c, root })))
    .sort((a, b) => (a.root.latest_reply < b.root.latest_reply ? 1 : -1));
  return {
    ok: true,
    total_unread_replies: 0,
    new_threads_count: 0,
    threads: threads.map(({ c, root }) => ({
      root_msg: { ...root, channel: c.id, subscribed: true, last_read: root.latest_reply },
      latest_replies: [c.messages.find((m) => m.ts === root.latest_reply)],
      unread_replies: [],
    })),
    has_more: false,
    max_ts: threads.at(-1)?.root.latest_reply || '',
    threads_state: { has_unreads: false, mention_count: 0, unread_count_by_channel: {} },
  };
};
