// Mark unread: U on the selected message, or its hint in the key line,
// marks the conversation or the thread unread from that message on, as U
// does in slk. It has no button on the message's bar: it is a row of the
// message's More menu (more.js). slk does it by
// its own path; the channel list's dot and the "New" line follow when
// Slack takes it. A thread's first message has none in the thread, as in
// slk, where it cannot be selected.
slk.action({
  name: 'mark-unread',
  label: 'Mark unread',
  key: 'U',
  order: 70,
  group: 'On the selected message',
  applies: (msg) => !!msg && !msg.pending && slk.target(msg).thread !== msg.ts,
  run: (msg) => slk.act({ name: 'mark-unread', label: 'Mark' }, msg),
});
