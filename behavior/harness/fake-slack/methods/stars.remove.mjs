// The reader takes his star from a conversation of the workspace. The model keeps no
// stars: Slack's answer is all a client gets from the call.
export default (w, f) => {
  w.channel(f.channel);
  return { ok: true };
};
