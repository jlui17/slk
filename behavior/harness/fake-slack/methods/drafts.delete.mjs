// The reader's draft, deleted once its box is empty. The model keeps no
// drafts.
import { fail } from '../shapes.mjs';

export default (w, f) => {
  if (!f.draft_id) throw fail('draft_not_found');
  return { ok: true };
};
