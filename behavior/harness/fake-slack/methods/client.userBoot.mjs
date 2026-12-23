import { channelJson, userJson } from '../shapes.mjs';

export default (w) => ({
  ok: true,
  self: userJson(w, w.user(w.self)),
  team: { id: w.team.id, name: w.team.name, domain: w.team.domain, url: `https://${w.team.domain}.slack.com/` },
  channels: w.channels.map((c) => channelJson(w, c)),
  ims: [],
  is_open: w.channels.map((c) => c.id),
  starred: [],
  subteams: { self: [] },
  dnd: { dnd_enabled: false, next_dnd_start_ts: 0, next_dnd_end_ts: 0, snooze_enabled: false },
  prefs: { all_notifications_prefs: JSON.stringify({ channels: {} }) },
  channels_priority: {},
  emoji_cache_ts: '0',
});
