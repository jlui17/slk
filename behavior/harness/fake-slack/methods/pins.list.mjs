// The workspace holds no pins: a test that needs some answers itself.
export default (w, f) => {
  w.channel(f.channel);
  return { ok: true, items: [] };
};
