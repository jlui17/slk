import { fail } from '../shapes.mjs';

export default (w, f) => {
  const messages = w.thread(w.channel(f.channel).id, f.ts);
  if (!messages.length) throw fail('thread_not_found');
  return { ok: true, messages, has_more: false, response_metadata: { next_cursor: '' } };
};
