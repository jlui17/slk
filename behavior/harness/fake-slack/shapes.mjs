// Slack's JSON for the things the fake's model holds (workspace.mjs), for
// the method files under methods/ to answer with. The shapes follow
// internal/slack/testdata/phase2-api-contracts.json, the answers
// internal/slacktest gives, and what slk's parsers read.

// Every person has a picture, as on Slack; slk fetches it from this host.
export const AVATAR_HOST = 'avatars.slack-edge.com';
const avatar = (u) => `https://${AVATAR_HOST}/behavior/${u.id}.png`;

// userJson is one person. What a test's data adds under a person's `slack`
// is laid over it (is_bot, deleted, a profile field).
export const userJson = (w, u) => {
  const { profile, ...over } = u.slack || {};
  return {
    id: u.id, name: u.name, team_id: w.team.id, real_name: u.real_name, deleted: false, is_bot: false, updated: 1700000000,
    profile: {
      real_name: u.real_name, display_name: u.name, real_name_normalized: u.real_name, display_name_normalized: u.name,
      image_original: avatar(u), image_72: avatar(u), status_text: '', status_emoji: '', ...profile,
    },
    ...over,
  };
};

// channelJson is one channel. What a test's data adds under a channel's
// `slack` is laid over it (is_private, a topic).
export const channelJson = (w, c) => ({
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
  ...c.slack,
});

export const hasUnreads = (c) => (c.messages.at(-1)?.ts || '0') > c.lastRead;

// fail is how a method says Slack's error: { ok: false, error: code }.
export const fail = (code) => Object.assign(new Error(code), { code });
