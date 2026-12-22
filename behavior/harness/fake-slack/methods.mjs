// What the fake Slack answers, method by method. Each takes the
// workspace and the request's fields and returns the JSON body. The
// shapes follow internal/slack/testdata/phase2-api-contracts.json, the
// answers internal/slacktest gives, and what slk's parsers read; a method
// that is not here is unknown, and a test that meets one fails.
//
// The methods here are the ones a boot, a send and a reaction ask for,
// found by running slk against the fake. Add one when a test meets it.

// Every person has a picture, as on Slack; slk fetches it from this host.
export const AVATAR_HOST = 'avatars.slack-edge.com';
const avatar = (u) => `https://${AVATAR_HOST}/behavior/${u.id}.png`;
const profile = (u) => ({
  real_name: u.real_name,
  display_name: u.name,
  real_name_normalized: u.real_name,
  display_name_normalized: u.name,
  image_original: avatar(u),
  image_72: avatar(u),
  status_text: '',
  status_emoji: '',
});
const userJson = (w, u) => ({ id: u.id, name: u.name, team_id: w.team.id, real_name: u.real_name, deleted: false, is_bot: false, updated: 1700000000, profile: profile(u) });
const channelJson = (w, c) => ({
  id: c.id,
  name: c.name,
  name_normalized: c.name,
  is_channel: true,
  is_member: true,
  is_general: c.name === 'general',
  is_private: false,
  is_im: false,
  is_mpim: false,
  is_archived: false,
  created: c.created,
  updated: c.created * 1000,
  creator: w.self,
  context_team_id: w.team.id,
  topic: { value: '' },
  purpose: { value: '' },
  last_read: c.lastRead,
});
const hasUnreads = (c) => (c.messages.at(-1)?.ts || '0') > c.lastRead;
const fail = (code) => Object.assign(new Error(code), { code });

export const methods = {
  'auth.test': (w) => ({ ok: true, url: `https://${w.team.domain}.slack.com/`, team: w.team.name, user: w.user(w.self).name, team_id: w.team.id, user_id: w.self }),

  'client.userBoot': (w) => ({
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
  }),

  'client.counts': (w) => ({
    ok: true,
    channels: w.channels.map((c) => ({ id: c.id, has_unreads: hasUnreads(c), mention_count: 0, last_read: c.lastRead, latest: c.messages.at(-1)?.ts || '' })),
    mpims: [],
    ims: [],
    threads: { has_unreads: false, unread_count: 0, mention_count: 0 },
  }),

  'users.conversations': (w) => ({ ok: true, channels: w.channels.map((c) => channelJson(w, c)), response_metadata: { next_cursor: '' } }),

  'conversations.view': (w, f) => {
    const c = w.channel(f.channel);
    const messages = w.history(c.id);
    const people = [...new Set(messages.map((m) => m.user))].map((id) => userJson(w, w.user(id)));
    return { ok: true, channel: channelJson(w, c), history: { messages, has_more: false }, users: people, emojis: {} };
  },

  'conversations.history': (w, f) => {
    const c = w.channel(f.channel);
    let messages = w.history(c.id);
    if (f.oldest) messages = messages.filter((m) => m.ts > f.oldest || (f.inclusive === 'true' && m.ts === f.oldest));
    if (f.latest) messages = messages.filter((m) => m.ts < f.latest || (f.inclusive === 'true' && m.ts === f.latest));
    return { ok: true, messages: messages.slice(0, Number(f.limit) || 100), has_more: false, pin_count: 0, response_metadata: { next_cursor: '' } };
  },

  'conversations.replies': (w, f) => {
    const messages = w.thread(w.channel(f.channel).id, f.ts);
    if (!messages.length) throw fail('thread_not_found');
    return { ok: true, messages, has_more: false, response_metadata: { next_cursor: '' } };
  },

  'conversations.info': (w, f) => ({ ok: true, channel: channelJson(w, w.channel(f.channel)) }),

  'conversations.mark': (w, f) => {
    w.channel(f.channel).lastRead = f.ts;
    return { ok: true };
  },

  'chat.postMessage': (w, f) => {
    const c = w.channel(f.channel);
    if (!f.text && !f.blocks) throw fail('no_text');
    const m = w.post(c.id, { from: w.self, text: f.text || '', thread: f.thread_ts || undefined, clientMsgId: f.client_msg_id });
    return { ok: true, channel: c.id, ts: m.ts, message: m };
  },

  'reactions.add': (w, f) => {
    w.react(w.channel(f.channel).id, f.timestamp, { from: w.self, name: f.name });
    return { ok: true };
  },

  'users.info': (w, f) => ({ ok: true, user: userJson(w, w.user(f.user)) }),

  // The sidebar's sections, as the reader arranged them on Slack: every
  // channel under Channels. slk lists no channel without them.
  'users.channelSections.list': (w) => ({
    ok: true,
    channel_sections: [
      { channel_section_id: 'L0CHANNELS', name: 'Channels', type: 'channels', emoji: '', next_channel_section_id: 'L0DMS', last_updated: 1700000000, is_redacted: false, channel_ids_page: { channel_ids: w.channels.map((c) => c.id), count: w.channels.length } },
      { channel_section_id: 'L0DMS', name: 'Direct Messages', type: 'direct_messages', emoji: '', next_channel_section_id: null, last_updated: 1700000000, is_redacted: false, channel_ids_page: { channel_ids: [], count: 0 } },
    ],
    cursor: '',
    count: 2,
  }),

  // The build slk says it is, is the one Slack recommends: nothing to reload.
  'client.shouldReload': (w, f) => ({ ok: true, recommended_build_version: Number(f.build_version_ts) }),

  'conversations.members': (w) => ({ ok: true, members: w.users.map((u) => u.id), response_metadata: { next_cursor: '' } }),
  'users.getPresence': () => ({ ok: true, presence: 'active' }),
  'dnd.info': () => ({ ok: true, dnd_enabled: false, next_dnd_start_ts: 0, next_dnd_end_ts: 0, snooze_enabled: false }),

  // What this workspace has none of.
  'usergroups.list': () => ({ ok: true, usergroups: [] }),
  'drafts.list': () => ({ ok: true, drafts: [], has_more: false }),
  'activity.feed': () => ({ ok: true, items: [], response_metadata: { next_cursor: '' } }),
  'emoji.list': () => ({ ok: true, emoji: {} }),
  'client.appCommands': () => ({ ok: true, commands: [] }),
  'bookmarks.list': () => ({ ok: true, bookmarks: [] }),
};

// The edge API: JSON bodies to /cache/<team>/<group>/<call>.
export const edgeCalls = {
  'users/info': (w, f) => {
    const ids = f.ids || Object.keys(f.updated_ids || {});
    const found = w.users.filter((u) => ids.includes(u.id));
    return { ok: true, results: found.map((u) => userJson(w, u)), failed_ids: ids.filter((id) => !found.some((u) => u.id === id)) };
  },
  'channels/info': (w, f) => {
    const ids = f.ids || Object.keys(f.updated_ids || {});
    const found = w.channels.filter((c) => ids.includes(c.id));
    return { ok: true, results: found.map((c) => channelJson(w, c)), member_channels: found.map((c) => c.id) };
  },
};
