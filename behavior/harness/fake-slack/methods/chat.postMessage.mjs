import { fail } from '../shapes.mjs';

export default (w, f) => {
  const c = w.channel(f.channel);
  if (!f.text && !f.blocks) throw fail('no_text');
  const m = w.post(c.id, { from: w.self, text: f.text || '', thread: f.thread_ts || undefined, clientMsgId: f.client_msg_id });
  return { ok: true, channel: c.id, ts: m.ts, message: m };
};
