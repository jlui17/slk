import { hasUnreads } from '../shapes.mjs';

export default (w) => ({
  ok: true,
  channels: w.channels.map((c) => ({ id: c.id, has_unreads: hasUnreads(c), mention_count: 0, last_read: c.lastRead, latest: c.messages.at(-1)?.ts || '' })),
  mpims: [],
  ims: [],
  threads: { has_unreads: false, unread_count: 0, mention_count: 0 },
});
