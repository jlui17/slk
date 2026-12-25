// The page's requests, made by hand: what a page of slk reads and sends,
// with no browser. A reader holds the event stream open, as an open page
// does (slk keeps its parts only for a page that listens), reads the
// parts slk shows, and posts actions.
import { until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';

export const JSON_TYPE = { 'Content-Type': 'application/json' };

// plain is an attribute's or a text's HTML as the characters it stands
// for, every space kept.
export const plain = (html = '') =>
  html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#34;|&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');

// text is a part's HTML as its words: tags out, entities read, spaces
// folded.
export const text = (html = '') => plain(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// outcomesOf reads the outcomes part: [{ id, state, reason }], oldest
// first.
export function outcomesOf(html = '') {
  return [...html.matchAll(/<i data-id="([^"]*)" data-state="([^"]*)"[^>]*>([^<]*)<\/i>/g)].map(([, id, state, reason]) => ({ id: text(id), state, reason: text(reason) }));
}

// reader makes a page's reader of app, a served slk (w.gui()'s answer, or
// a terminal's page: readerOfTerminal). It answers once slk has filled
// the page.
//   headers             what the page's own requests carry
//   stream              the event stream it holds open
//   get(path, headers)  one GET as the page: { status, headers, body }
//   snapshot()          the page as it is now: one commit with every part
//   place()             slk's place counter now
//   part(name)          one part's HTML now, '' for none
//   post(body)          one POST /action with body as it is
//   act(fields)         posts one action from where slk is now and
//                       answers its id; fails when slk's door does not
//                       take it
//   outcome(id)         { state, reason } of an action, undefined for none
//   settled(id, what)   waits until the outcome is no longer pending
//   pending(id, what)   waits until slk holds the outcome, and fails
//                       unless it is pending
//   refused(fields, what)   posts one action and answers the reason slk
//                       refused it with; fails when slk did anything else
export async function reader(w, app, { headers, token } = {}) {
  headers ||= await app.pageHeaders();
  const prefix = token ? `/${token}` : '';
  const base = token ? { host: 'localhost' } : {};
  const r = { w, app, headers, prefix, base };
  r.get = (path, more = {}) => app.http({ ...base, path: `${prefix}${path}`, headers: { ...headers, ...more } });
  r.stream = await app.stream({ ...base, path: `${prefix}/events`, headers });
  await r.stream.until((lines) => lines.includes('event: commit'), 'the page\'s first commit named on the event stream');
  r.snapshot = async () => JSON.parse((await r.get('/commits')).body).commits[0];
  r.place = async () => (await r.snapshot()).place;
  r.part = async (name) => (await r.snapshot()).parts[name] || '';
  await until(async () => (await r.snapshot()).parts.outcomes, 'the page\'s parts, fed once a reader holds the event stream');
  r.post = (body, more = {}) => app.http({ ...base, method: 'POST', path: `${prefix}/action`, headers: { ...headers, ...JSON_TYPE, ...more }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  let acts = 0;
  r.act = async (fields) => {
    const id = fields.id || `${fields.type}-${++acts}`;
    const body = { id, place: await r.place(), team: w.workspace.team.id, channel: '', thread: '', message: '', ...fields };
    const taken = await r.post(body);
    if (taken.status !== 202) throw new Error(`slk's door did not take the page's ${fields.type}: ${taken.status} ${taken.body}`);
    return id;
  };
  r.outcomes = async () => outcomesOf(await r.part('outcomes'));
  r.outcome = async (id) => (await r.outcomes()).find((o) => o.id === id);
  r.settled = (id, what = `the outcome of ${id}`) =>
    until(async () => {
      const o = await r.outcome(id);
      return o && o.state !== 'pending' && o;
    }, what);
  r.pending = async (id, what = `the outcome of ${id}`) => {
    const o = await until(() => r.outcome(id), what);
    if (o.state !== 'pending') throw new Error(`${what} is not pending: it is ${o.state} "${o.reason}"`);
  };
  r.refused = async (fields, what) => {
    const o = await r.settled(await r.act(fields), `the outcome of ${what}`);
    if (o.state !== 'refused') throw new Error(`${what} was not refused: its outcome is ${o.state} "${o.reason}"`);
    return o.reason;
  };
  return r;
}

// shows answers the id of the conversation slk shows, as the page's
// message box names it; '' for none.
export const shows = async (r) => (await r.part('channel-box')).match(/data-thread="([^"/]*)\//)?.[1] || '';

// started waits until slk has asked Slack the last thing it asks of its
// own accord as it starts (the bookmarks of the conversation it shows),
// so that what a test then counts is what the test caused.
export async function started(w) {
  await w.slack.until(() => w.slack.requests.some((q) => q.method === 'bookmarks.list'), 'slk\'s last request of its start, bookmarks.list');
  await w.slack.sync();
}

// served is a world whose slk gui serves and shows #general, read by one
// reader: { w, app, r, general, launch }. before(w) runs before slk starts.
export async function served(t, options, before) {
  const w = await world(t, options);
  if (before) await before(w);
  const app = await w.gui();
  const r = await reader(w, app);
  const general = w.workspace.channel('general');
  await until(async () => (await shows(r)) === general.id, 'slk showing #general');
  await started(w);
  return { w, app, r, general, launch: w.workspace.channel('launch') };
}

// themesDir is the folder slk reads theme files from: page-themes in its
// config folder.
export const themesDir = (w) => `${w.paths.config}/page-themes`;

// themesOf asks GET /themes as the page does: { names, themes, skipped }.
export async function themesOf(r) {
  const got = await r.get('/themes');
  if (got.status !== 200) throw new Error(`GET /themes answered ${got.status}: ${got.body.slice(0, 200)}`);
  return JSON.parse(got.body);
}

// skippedHere is a file of the theme folder as GET /themes names one it
// does not offer: its name, why, and where it is (slk's own folder).
export const skippedHere = (w, file, why) => ({ file, why, origin: 'slk', path: `${themesDir(w)}/${file}` });

// A theme file's text in the short form: a name, a look and two colours,
// with more's fields over them (undefined takes a field out).
export const theme = (more = {}) => JSON.stringify({ version: 1, name: 'Harbor Night', appearance: 'dark', canvas: '#0b1622', accent: '#4fb3d9', ...more });

// folderHolds empties the theme folder and writes files into it: { name:
// text }.
export async function folderHolds(w, files) {
  await w.exec(['sh', '-c', 'rm -rf "$1" && mkdir -p "$1"', 'sh', themesDir(w)]);
  for (const [name, body] of Object.entries(files)) await w.write(`${themesDir(w)}/${name}`, body);
}
