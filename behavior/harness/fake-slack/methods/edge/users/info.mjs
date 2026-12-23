import { userJson } from '../../../shapes.mjs';

export default (w, f) => {
  const ids = f.ids || Object.keys(f.updated_ids || {});
  const found = w.users.filter((u) => ids.includes(u.id));
  return { ok: true, results: found.map((u) => userJson(w, u)), failed_ids: ids.filter((id) => !found.some((u) => u.id === id)) };
};
