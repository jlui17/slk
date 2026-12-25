// A snooze of num_minutes from now, which Slack tells the reader's
// clients of.
export default (w, f) => {
  const seconds = Number(f.num_minutes) * 60;
  const now = Math.floor(Date.now() / 1000);
  const snooze = { snooze_enabled: true, snooze_endtime: now + seconds, snooze_remaining: seconds, snooze_is_indefinite: false };
  w.emit({ type: 'dnd_updated', user: w.self, dnd_status: { dnd_enabled: true, next_dnd_start_ts: now, next_dnd_end_ts: now + seconds, ...snooze } });
  return { ok: true, ...snooze };
};
