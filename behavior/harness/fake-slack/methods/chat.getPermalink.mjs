import { fail } from '../shapes.mjs';

// Slack's link to a message; a reply's names its thread.
export default (w, f) => {
  const channel = w.channel(f.channel);
  const message = channel.messages.find((m) => m.ts === f.message_ts);
  if (!message) throw fail('message_not_found');
  const thread = message.thread_ts && message.thread_ts !== message.ts ? `?thread_ts=${message.thread_ts}&cid=${channel.id}` : '';
  return { ok: true, channel: channel.id, permalink: `https://${w.team.domain}.slack.com/archives/${channel.id}/p${message.ts.replace('.', '')}${thread}` };
};
