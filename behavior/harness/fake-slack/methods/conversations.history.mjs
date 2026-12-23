export default (w, f) => {
  const c = w.channel(f.channel);
  let messages = w.history(c.id);
  if (f.oldest) messages = messages.filter((m) => m.ts > f.oldest || (f.inclusive === 'true' && m.ts === f.oldest));
  if (f.latest) messages = messages.filter((m) => m.ts < f.latest || (f.inclusive === 'true' && m.ts === f.latest));
  return { ok: true, messages: messages.slice(0, Number(f.limit) || 100), has_more: false, pin_count: 0, response_metadata: { next_cursor: '' } };
};
