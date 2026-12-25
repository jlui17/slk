import { fail } from '../shapes.mjs';

// The direct message with one person, or the group message with several
// (users, comma separated, the reader not among them): the one there is,
// or a new one, which the workspace holds from then on.
export default (w, f) => {
  const ids = String(f.users || '').split(',').filter(Boolean);
  if (!ids.length) throw fail('users_list_not_supplied');
  const people = ids.map((id) => w.user(id));
  const one = people.length === 1;
  const id = one ? `D0${people[0].id.slice(2)}` : `G0${people.map((u) => u.id.slice(2)).sort().join('')}`;
  let channel = w.channels.find((c) => c.id === id);
  const created = !channel;
  if (created) {
    const slack = one ? { is_im: true, is_channel: false, user: people[0].id } : { is_mpim: true, is_group: true, is_channel: false, is_private: true, members: [w.self, ...people.map((u) => u.id)] };
    const name = one ? people[0].name : `mpdm-${[w.user(w.self), ...people].map((u) => u.name).sort().join('--')}-1`;
    channel = { id, name, created: Math.floor(Date.now() / 1000), messages: [], lastRead: '0000000000.000000', slack };
    w.channels.push(channel);
  }
  const json = { id, name: channel.name, created: channel.created, is_open: true, last_read: channel.lastRead, latest: null, unread_count: 0, unread_count_display: 0, priority: 0, ...channel.slack };
  // Slack tells the reader's clients of a conversation it made.
  if (created) w.emit({ type: one ? 'im_created' : 'group_joined', user: one ? people[0].id : w.self, channel: json });
  return { ok: true, no_op: !created, already_open: !created, channel: json };
};
