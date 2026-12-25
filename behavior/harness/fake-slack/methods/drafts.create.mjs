// The reader's draft for one conversation or thread, made as its box is
// typed in. The model keeps no drafts (drafts.list answers none): the
// answer is the draft as it was sent, under an id made from where it
// goes, since Slack keeps one such draft a destination.
import { fail } from '../shapes.mjs';

export default (w, f) => {
  const destinations = JSON.parse(f.destinations || '[]');
  if (destinations.length !== 1) throw fail('invalid_arguments');
  const [{ channel_id: channel, thread_ts: thread = '' }] = destinations;
  w.channel(channel);
  const now = Date.now();
  return {
    ok: true,
    draft: {
      id: `Dr${channel}${thread.replace('.', '')}`,
      client_msg_id: f.client_msg_id,
      date_created: Math.floor(now / 1000),
      last_updated_ts: `${Math.floor(now / 1000)}.${String(now % 1000).padStart(3, '0')}000`,
      blocks: JSON.parse(f.blocks || '[]'),
      file_ids: [],
      is_from_composer: false,
      is_deleted: false,
      is_sent: false,
      date_scheduled: 0,
      destinations,
    },
  };
};
