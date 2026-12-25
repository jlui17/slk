// Do not disturb is turned off, which Slack tells the reader's clients
// of.
export default (w) => {
  const off = { dnd_enabled: false, next_dnd_start_ts: 0, next_dnd_end_ts: 0, snooze_enabled: false };
  w.emit({ type: 'dnd_updated', user: w.self, dnd_status: off });
  return { ok: true, ...off };
};
