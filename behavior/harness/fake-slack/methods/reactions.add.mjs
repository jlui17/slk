export default (w, f) => {
  w.react(w.channel(f.channel).id, f.timestamp, { from: w.self, name: f.name });
  return { ok: true };
};
