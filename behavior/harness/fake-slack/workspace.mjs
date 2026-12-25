// The fake Slack's model of one workspace: its team, people, channels and
// messages. The fake holds it (Workspace) and every change sends the event
// real Slack would send on the socket. A test holds a copy to read
// (WorkspaceReader) and scripts Slack through the fake (remote.mjs).
//
// Message times count up a minute apart, so "newest" is what was posted
// last: from an hour before the run, so that nothing is dated in the
// future, or from the data's firstMessageAt, for a test that reads days
// and times and must read the same ones on every run.

// WorkspaceReader is the model as both sides read it: { team, self, users,
// channels: [{ id, name, created, lastRead, messages }] }, messages as
// Slack's JSON.
//
// The model is small on purpose. What Slack's JSON holds for a person, a
// channel or a message beyond it, a test's data gives as is, under
// `slack` (a message's blocks or files, a channel's topic, a person's
// is_bot), and it is laid over the JSON the fake answers with. What the
// model does not hold at all (pins, bookmarks, drafts, an app's commands)
// a test answers itself (remote.mjs, answer and adjust).
export class WorkspaceReader {
  constructor(model) {
    Object.assign(this, model);
  }

  channel(id) {
    const c = this.channels.find((c) => c.id === id || c.name === id);
    if (!c) throw Object.assign(new Error(`no channel ${id} in the fake workspace`), { code: 'channel_not_found' });
    return c;
  }

  user(id) {
    const u = this.users.find((u) => u.id === id || u.name === id);
    if (!u) throw Object.assign(new Error(`no user ${id} in the fake workspace`), { code: 'user_not_found' });
    return u;
  }

  // history is a channel's messages outside threads, newest first, as
  // conversations.history gives them.
  history(channelId) {
    return this.channel(channelId).messages.filter((m) => !m.thread_ts || m.thread_ts === m.ts).reverse();
  }

  // thread is a parent and its replies, oldest first.
  thread(channelId, ts) {
    return this.channel(channelId).messages.filter((m) => m.ts === ts || m.thread_ts === ts);
  }
}

export class Workspace extends WorkspaceReader {
  // data is { team: { id, name, domain }, self, users: [{ id, name,
  // real_name, slack }], channels: [{ id, name, slack, messages: [{ from,
  // text, slack, reactions: [{ name, from: [user] }], replies: [{ from,
  // text, slack }] }] }], firstMessageAt }. firstMessageAt is when the
  // first message was posted, as Date.parse reads it.
  constructor(data) {
    super({ team: data.team, self: data.self, users: data.users, channels: [] });
    this.listeners = [];
    // The clock is the time of the last message; the next is a minute on.
    this.clock = Math.floor(Date.now() / 1000) - 3600;
    if (data.firstMessageAt !== undefined) {
      const first = Date.parse(data.firstMessageAt);
      if (Number.isNaN(first)) throw new Error(`firstMessageAt is the time of the workspace's first message as Date.parse reads it ('2019-03-04T12:00:00Z'), not ${JSON.stringify(data.firstMessageAt)}`);
      this.clock = Math.floor(first / 1000) - 60;
    }
    this.channels = data.channels.map((c) => ({ id: c.id, name: c.name, created: this.clock - 86400, messages: [], lastRead: '0000000000.000000', slack: c.slack }));
    for (const c of data.channels) {
      for (const m of c.messages || []) {
        const parent = this.add(c.id, { from: m.from, text: m.text, slack: m.slack });
        if (m.reactions) parent.reactions = m.reactions.map((r) => ({ name: r.name, users: r.from.map((u) => this.user(u).id), count: r.from.length }));
        for (const r of m.replies || []) this.add(c.id, { from: r.from, text: r.text, slack: r.slack, thread: parent.ts });
      }
      // What is there at the start has been read.
      const channel = this.channel(c.id);
      channel.lastRead = channel.messages.at(-1)?.ts || channel.lastRead;
    }
  }

  // model is what a WorkspaceReader is made from.
  model() {
    return { team: this.team, self: this.self, users: this.users, channels: this.channels };
  }

  onEvent(fn) {
    this.listeners.push(fn);
  }

  emit(event) {
    for (const fn of this.listeners) fn(event);
  }

  nextTs() {
    this.clock += 60;
    return `${this.clock}.000100`;
  }

  // add stores a message (a reply when thread names its parent's ts) and
  // answers it as Slack's JSON. It sends no event.
  add(channelId, { from, text, thread, clientMsgId, slack }) {
    const channel = this.channel(channelId);
    const m = { type: 'message', user: this.user(from).id, text, ts: this.nextTs(), team: this.team.id, ...slack };
    if (clientMsgId) m.client_msg_id = clientMsgId;
    if (thread) {
      const parent = channel.messages.find((p) => p.ts === thread);
      if (!parent) throw Object.assign(new Error(`no message ${thread} in ${channel.name}`), { code: 'thread_not_found' });
      m.thread_ts = parent.ts;
      parent.thread_ts = parent.ts;
      parent.reply_count = (parent.reply_count || 0) + 1;
      parent.reply_users = [...new Set([...(parent.reply_users || []), m.user])];
      parent.reply_users_count = parent.reply_users.length;
      parent.latest_reply = m.ts;
    }
    channel.messages.push(m);
    return m;
  }

  // post is someone posting in a channel: the message is stored and every
  // connected client hears of it.
  post(channelId, { from, text, thread, clientMsgId, slack }) {
    const channel = this.channel(channelId);
    const m = this.add(channelId, { from, text, thread, clientMsgId, slack });
    this.emit({ ...m, channel: channel.id, event_ts: m.ts, channel_type: 'channel', suppress_notification: false });
    return m;
  }

  // react is someone adding a reaction to a message.
  react(channelId, ts, { from, name }) {
    const channel = this.channel(channelId);
    const m = channel.messages.find((m) => m.ts === ts);
    if (!m) throw Object.assign(new Error(`no message ${ts} in ${channel.name}`), { code: 'message_not_found' });
    const user = this.user(from).id;
    m.reactions ||= [];
    let r = m.reactions.find((r) => r.name === name);
    if (!r) m.reactions.push((r = { name, users: [], count: 0 }));
    if (r.users.includes(user)) throw Object.assign(new Error('already reacted'), { code: 'already_reacted' });
    r.users.push(user);
    r.count = r.users.length;
    this.emit({ type: 'reaction_added', user, reaction: name, item: { type: 'message', channel: channel.id, ts }, item_user: m.user, event_ts: this.nextTs(), ts: m.ts });
    return r;
  }
}
