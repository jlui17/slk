import { channelJson } from '../../../shapes.mjs';

// The workspace's channels whose name holds the query, the ones the
// reader is in and the ones he is not alike, as Slack's quick switcher
// finds them.
export default (w, f) => {
  const query = String(f.query || '').toLowerCase();
  const found = w.channels.filter((c) => !c.slack?.is_im && !c.slack?.is_mpim && c.name.toLowerCase().includes(query)).slice(0, Number(f.count) || 30);
  return { ok: true, results: found.map((c) => channelJson(w, c)), member_channels: found.map((c) => c.id) };
};
