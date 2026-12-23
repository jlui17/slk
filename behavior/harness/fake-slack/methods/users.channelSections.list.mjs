// The sidebar's sections, as the reader arranged them on Slack: every
// channel under Channels. slk lists no channel without them.
export default (w) => ({
  ok: true,
  channel_sections: [
    { channel_section_id: 'L0CHANNELS', name: 'Channels', type: 'channels', emoji: '', next_channel_section_id: 'L0DMS', last_updated: 1700000000, is_redacted: false, channel_ids_page: { channel_ids: w.channels.map((c) => c.id), count: w.channels.length } },
    { channel_section_id: 'L0DMS', name: 'Direct Messages', type: 'direct_messages', emoji: '', next_channel_section_id: null, last_updated: 1700000000, is_redacted: false, channel_ids_page: { channel_ids: [], count: 0 } },
  ],
  cursor: '',
  count: 2,
});
