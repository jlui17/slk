// What the t3slack tests share: the command as a shell beside slk gui
// runs it, links to the kiosk's messages, the pinned threads' rows, and
// the page's requests made by hand.
import assert from 'node:assert/strict';
import { until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';

// t3slack runs `slk gui t3slack <args>` in slk's container, beside the
// app, and answers its exit code and what it printed.
export const t3slack = (w, ...args) => w.slk(['gui', 't3slack', ...args]);

// workspace is the kiosk with a second thread, in #launch, which slk
// does not open as it starts.
export function workspace() {
  const ws = kiosk();
  ws.channels[1].messages[0].replies = [{ from: 'ben', text: 'I will read it tonight.' }];
  return ws;
}

// threads are the two threads of that workspace: #general's, which slk
// shows as it starts, and #launch's, which it has never shown. Each has
// its channel, its root's ts, the root's words and its link, as "Copy
// link" gives it.
export function threads(w) {
  const of = (name) => {
    const channel = w.workspace.channel(name).id;
    const root = w.workspace.history(name).find((m) => m.reply_count);
    return { channel, thread: root.ts, text: root.text, link: linkTo(w, channel, root.ts) };
  };
  return { site: of('general'), checklist: of('launch') };
}

export const linkTo = (w, channel, ts) => `https://${w.workspace.team.domain}.slack.com/archives/${channel}/p${ts.replace('.', '')}`;

// line is one line of the command's output: its fields with tabs between.
export const line = (...fields) => `${fields.join('\t')}\n`;

// ready waits until slk gui can pin: it listens, it is connected, and
// the pinned threads are read, so a dry run of the links exits 0.
export async function ready(w, ...links) {
  await until(async () => (await t3slack(w, 'pin', '--dry-run', ...links)).code === 0, 'slk gui ready for a pin from a shell: a dry run of the links exits 0');
}

// pins is the pinned threads' rows, each with its group's name, oldest
// thread first.
export const pins = (w) => w.cache(`select m.*, coalesce(g.name, '') as group_name
  from agent_thread_marks m left join pinned_thread_groups g on g.id = m.thread_group
  order by m.thread_ts`);

// byHand answers act(type, fields): one action as the page sends it,
// naming the place slk is at.
export async function byHand(w, app) {
  const headers = await app.pageHeaders();
  const place = async () => JSON.parse((await app.http({ path: '/commits', headers })).body).commits.at(-1).place;
  let sent = 0;
  return async (type, fields) => {
    const body = JSON.stringify({ type, id: `by-hand-${++sent}`, place: await place(), team: w.workspace.team.id, ...fields });
    const res = await app.http({ method: 'POST', path: '/action', headers: { ...headers, 'Content-Type': 'application/json' }, body });
    assert.equal(res.status, 202, `slk takes the page's ${type}: ${res.body}`);
  };
}

// asPage holds the page's event stream open from slk's own container, as
// an open page does (slk feeds the page's parts only then), and answers
// part(name): the text of a part, with no browser.
export async function asPage(w, app) {
  const headers = await app.pageHeaders();
  const own = [`Host: ${new URL(headers.Origin).host}`, `Cookie: ${headers.Cookie}`, 'Sec-Fetch-Site: same-origin', `Origin: ${headers.Origin}`];
  await w.exec(['curl', '-sN', ...own.flatMap((h) => ['-H', h]), '-o', '/dev/null', `http://127.0.0.1:${app.port}/events`], { detach: true });
  return async (name) => (await app.http({ path: `/part/${name}`, headers })).body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

// A request that changes something at Slack, by its method's name. A
// method that marks is one whose last word begins so (conversations.mark):
// bookmarks.list, which slk asks as it starts, reads.
const WRITES = /post|update|delete|\.add|remove|\.mark|join|leave|\.set|\.open|\.close|invite|kick|archive|rename|upload|schedule|create/i;

// written is the methods slk asked Slack for since the request numbered
// since that change something there.
export const written = (w, since) => w.slack.requests.slice(since).map((r) => r.method).filter((m) => WRITES.test(m));
