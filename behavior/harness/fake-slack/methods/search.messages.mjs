// The workspace's messages that hold every word of the query, the newest
// first, as Slack's search answers them.
export default (w, f) => {
  const words = String(f.query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const count = Number(f.count) || 20;
  const all = w.channels
    .flatMap((c) => c.messages.map((m) => ({ c, m })))
    .filter(({ m }) => words.every((word) => (m.text || '').toLowerCase().includes(word)))
    .sort((a, b) => (a.m.ts < b.m.ts ? 1 : -1));
  const matches = all.slice(0, count).map(({ c, m }) => ({
    type: 'message',
    channel: { id: c.id, name: c.name, is_channel: !c.slack?.is_im && !c.slack?.is_mpim, is_im: !!c.slack?.is_im, is_mpim: !!c.slack?.is_mpim, is_private: !!c.slack?.is_private },
    user: m.user,
    username: w.user(m.user).name,
    ts: m.ts,
    text: m.text,
    team: w.team.id,
    permalink: `https://${w.team.domain}.slack.com/archives/${c.id}/p${m.ts.replace('.', '')}${m.thread_ts && m.thread_ts !== m.ts ? `?thread_ts=${m.thread_ts}&cid=${c.id}` : ''}`,
  }));
  const pages = Math.max(1, Math.ceil(all.length / count));
  return {
    ok: true,
    query: f.query || '',
    messages: { total: all.length, pagination: { total_count: all.length, page: 1, per_page: count, page_count: pages, first: 1, last: matches.length }, paging: { count, total: all.length, page: 1, pages }, matches },
  };
};
