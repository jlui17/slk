// The reader's draft, written again as its box changes. The model keeps
// no drafts: the answer is the draft as it was sent, under the id it was
// sent for.
import { fail } from '../shapes.mjs';

export default (w, f) => {
  if (!f.draft_id) throw fail('draft_not_found');
  const destinations = JSON.parse(f.destinations || '[]');
  const now = Date.now();
  return {
    ok: true,
    draft: {
      id: f.draft_id,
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
