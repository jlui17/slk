export default (w, f) => {
  w.channel(f.channel).lastRead = f.ts;
  return { ok: true };
};
