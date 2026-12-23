import { channelJson, userJson } from '../shapes.mjs';

export default (w, f) => {
  const c = w.channel(f.channel);
  const messages = w.history(c.id);
  const people = [...new Set(messages.map((m) => m.user))].map((id) => userJson(w, w.user(id)));
  return { ok: true, channel: channelJson(w, c), history: { messages, has_more: false }, users: people, emojis: {} };
};
