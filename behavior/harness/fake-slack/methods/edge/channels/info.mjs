import { channelJson } from '../../../shapes.mjs';

export default (w, f) => {
  const ids = f.ids || Object.keys(f.updated_ids || {});
  const found = w.channels.filter((c) => ids.includes(c.id));
  return { ok: true, results: found.map((c) => channelJson(w, c)), member_channels: found.map((c) => c.id) };
};
