// The reader sets himself away or back to automatic, and Slack tells his
// own clients of it.
export default (w, f) => {
  w.emit({ type: 'manual_presence_change', presence: f.presence === 'away' ? 'away' : 'active' });
  return { ok: true };
};
