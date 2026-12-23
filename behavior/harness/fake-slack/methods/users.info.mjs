import { userJson } from '../shapes.mjs';

export default (w, f) => ({ ok: true, user: userJson(w, w.user(f.user)) });
