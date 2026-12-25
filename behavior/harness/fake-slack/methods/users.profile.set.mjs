import { userJson } from '../shapes.mjs';

// The reader's profile with what was set laid over it, which the
// workspace holds from then on and Slack tells every client of.
export default (w, f) => {
  const self = w.user(w.self);
  const set = f.profile ? JSON.parse(f.profile) : { [f.name]: f.value };
  self.slack = { ...self.slack, profile: { status_expiration: 0, ...self.slack?.profile, ...set } };
  const user = userJson(w, self);
  w.emit({ type: 'user_change', user, cache_ts: Math.floor(Date.now() / 1000), event_ts: '1700000000.000100' });
  return { ok: true, username: self.name, profile: user.profile };
};
