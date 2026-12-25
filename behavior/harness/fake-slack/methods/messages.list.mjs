// The messages asked for by channel and time (message_ids, JSON:
// [{ channel, timestamps }]), as Slack's Activity view reads the ones
// its feed names.
export default (w, f) => {
  const data = {};
  for (const { channel, timestamps } of JSON.parse(f.message_ids || '[]')) {
    const held = w.channels.find((c) => c.id === channel);
    data[channel] = { messages: (held ? held.messages : []).filter((m) => timestamps.includes(m.ts)) };
  }
  return { ok: true, messages_data: data };
};
