// The page's requests, made by hand: what a page of slk reads and sends,
// with no browser. A reader holds the event stream open, as an open page
// does (slk keeps its parts only for a page that listens), reads the
// parts slk shows, and posts actions.
import { until } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';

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
// reader: { w, app, r, general, launch, extra }. before(w) runs before slk
// starts, and extra is what it answered.
export async function served(t, options, before) {
  const w = await world(t, options);
  const extra = before ? await before(w) : undefined;
  const app = await w.gui();
  const r = await reader(w, app);
  const general = w.workspace.channel('general');
  await until(async () => (await shows(r)) === general.id, 'slk showing #general');
  await started(w);
  return { w, app, r, general, launch: w.workspace.channel('launch'), extra };
}

// readerOfTerminal opens the page of a terminal's slk (w.terminal({ page:
// true })) with its w key and answers a reader of it: the page is served
// in its token form, at localhost.
export async function readerOfTerminal(w, tui) {
  const opened = await tui.openPage();
  const token = new URL(opened.wayIn).pathname.split('/')[1];
  return reader(w, { http: w.page.http, stream: w.page.stream }, { headers: { Origin: `http://localhost:${w.page.port}` }, token });
}

// inTerminal is a world whose slk runs in a terminal, shows #general and
// serves its page, opened with the w key and read by one reader:
// { w, tui, r, general, launch }. before(w) runs before slk starts.
export async function inTerminal(t, options, before) {
  const w = await world(t, options);
  const extra = before ? await before(w) : undefined;
  const tui = await w.terminal({ page: true });
  await tui.until((s) => s.includes('● Connected'), '"Connected" in the terminal\'s status bar');
  const r = await readerOfTerminal(w, tui);
  const general = w.workspace.channel('general');
  await until(async () => (await shows(r)) === general.id, 'slk showing #general');
  await started(w);
  return { w, tui, r, general, launch: w.workspace.channel('launch'), extra };
}

// The status bar is the terminal's last line; its first word is the mode.
export const mode = (screen) => (screen.split('\n').filter((line) => line.trim()).at(-1) || '').trim().split(/\s+/)[0];
// Esc, and the mode it leads to: slk takes a lone Esc a moment after the
// key, so the next key waits for it.
export async function esc(tui) {
  await tui.keys('Escape');
  await tui.until((s) => mode(s) === 'NORMAL', 'the terminal in NORMAL mode');
}

// The kiosk's thread: cleo's question in #general and its two replies.
export const threadParent = (w) => w.workspace.history('general').find((m) => m.text === 'Who is on site to sign for the delivery?');

// threadShown says whether the page's thread part shows the thread of
// parent in channel.
export const threadShown = async (r, channel, parent) => (await r.part('thread')).includes(`data-thread="${channel.id}/${parent.ts}"`);

// openThread opens a thread from the page, the kiosk's unless parent
// names another, and answers its parent once slk shows it with its
// newest reply.
export async function openThread(s, parent = threadParent(s.w)) {
  const { w, r, general } = s;
  const newest = w.workspace.thread(general.id, parent.ts).at(-1);
  const id = await r.act({ type: 'open-thread', channel: general.id, message: parent.ts });
  await until(async () => (await threadShown(r, general, parent)) && text(await r.part('thread')).includes(newest.text), 'the thread open in slk, with its newest reply');
  await r.settled(id, 'the open-thread settled');
  return parent;
}

// held is an answer Slack keeps back: `await it.back` in an answer waits
// until the test calls it.letGo(). A test lets each one go before it
// ends, also when it fails.
export function held(t) {
  let letGo;
  const back = new Promise((resolve) => (letGo = resolve));
  t.after(() => letGo());
  return { back, letGo };
}

// heldOpen has Slack keep back its answer to conversations.open until
// the test calls letGo(); asked() is how many times slk has asked so far,
// answered or not.
export async function heldOpen(t, w) {
  const answer = held(t);
  let asked = 0;
  await w.slack.adjust('conversations.open', async (standard) => {
    asked++;
    await answer.back;
    return standard;
  });
  return { letGo: answer.letGo, asked: () => asked };
}

// upload puts a file into slk's message box for box ({ channel, thread }),
// as a page's box does, and answers once the box holds it.
let uploads = 0;
export async function upload(r, box, name, bytes) {
  const { w, app, base, prefix, headers } = r;
  // The counter's fields go in the address, each as place.<field>.
  const place = Object.fromEntries(Object.entries(await r.place()).map(([field, value]) => [`place.${field}`, value]));
  const q = new URLSearchParams({ id: `file-${++uploads}`, team: w.workspace.team.id, channel: box.channel, thread: box.thread || '', name, ...place });
  const taken = await app.http({ ...base, method: 'POST', path: `${prefix}/upload?${q}`, headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: bytes });
  if (taken.status !== 202) throw new Error(`slk did not take the file ${name}: ${taken.status} ${taken.body}`);
  await until(async () => (await r.part(box.thread ? 'box' : 'channel-box')).includes(`data-name="${name}"`), `${name} in slk's message box`);
}

// elements reads a part's HTML as a browser does, strictly: every tag is
// well formed (a name, attributes with quoted values), and outside tags
// no < or > stands as itself. It answers the tags: { name, attributes,
// html }. HTML that does not read so fails, saying where. The one comment
// slk writes itself, where a message's text ends, is no text.
export function elements(html, part) {
  html = html.replaceAll('<!--text-end-->', '');
  const tags = [];
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*(?:="[^"]*")?)*)\s*\/?>/g;
  const stray = (between) => {
    if (/[<>]/.test(between)) throw new Error(`the ${part} part: text outside its tags holds a < or > that stands as itself: ${between.slice(0, 200)}`);
  };
  let at = 0;
  for (const m of html.matchAll(tag)) {
    stray(html.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) continue;
    const attributes = Object.fromEntries([...m[3].matchAll(/\s+([^\s=]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name.toLowerCase(), plain(value || '')]));
    tags.push({ name: m[2].toLowerCase(), attributes, html: m[0] });
  }
  stray(html.slice(at));
  return tags;
}

// noElementOf fails when a part's HTML holds an element or an attribute
// that a string Slack sent would have made, had it been read as HTML:
// the test's strings use only the elements named here, and event
// handlers.
export function noElementOf(html, part, made = ['b', 'i', 'u', 's', 'script', 'img', 'em']) {
  for (const el of elements(html, part)) {
    if (made.includes(el.name)) throw new Error(`the ${part} part made an element of a string Slack sent: ${el.html}`);
    for (const name of Object.keys(el.attributes)) if (/^on/.test(name)) throw new Error(`the ${part} part made an event handler of a string Slack sent: ${el.html}`);
  }
}

// What slk says when the terminal is busy, by what it is busy with.
export const BUSY = {
  writing: 'slk is writing a message in the terminal. Send it or press Esc there first.',
  editing: 'slk is editing a message. Finish or cancel the edit there first.',
  picker: 'slk has a prompt or picker open. Close it there first.',
  uploading: 'slk is uploading a file. Try again when it finishes.',
};

// busyInTurn makes the terminal busy in each of its four ways in turn,
// in #general, whose newest message is the reader's own, and calls
// during(state) in each. After each it holds the terminal to what it
// was, to the character, and slk to #general.
export async function busyInTurn(t, s, during) {
  const { w, tui, r, general } = s;
  const check = async (state) => {
    const screen = await tui.screen();
    await during(state);
    if ((await shows(r)) !== general.id) throw new Error(`${state}: slk no longer shows #general`);
    const now = await tui.screen();
    if (now !== screen) throw new Error(`${state}: the terminal is not as it was:\n${now}\nbefore:\n${screen}`);
  };

  // Writing a message in the conversation's box.
  await tui.keys('i');
  await tui.type('half a thought');
  // slk keeps the half message as a draft a moment after it is typed, and
  // counts it in its list: the terminal is still once it has.
  await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes('half a thought') && /Drafts 1/.test(screen), 'half a message in the terminal\'s box, counted among the drafts');
  await check('writing');
  await esc(tui);

  // Editing a message: E on the reader's own newest message.
  await tui.keys('E');
  await tui.until((screen) => mode(screen) !== 'NORMAL' && screen.split('My own newest message.').length > 2, 'the message open for edit in the terminal\'s box');
  await check('editing');
  await esc(tui);

  // A picker open: the finder.
  await tui.keys('C-t');
  await tui.until((screen) => screen.includes('Switch Channel'), 'the finder');
  await check('picker');
  await esc(tui);
  await tui.until((screen) => !screen.includes('Switch Channel'), 'the finder closed');

  // Uploading a file: a message with a file whose bytes Slack is slow to take.
  const bytes = held(t);
  await w.slack.answer('files.getUploadURLExternal', () => ({ ok: true, file_id: 'F0FILE1', upload_url: 'https://files.slack.com/upload/v1/F0FILE1' }));
  await w.slack.answer('files.slack.com', async () => {
    await bytes.back;
    return w.slack.http(200, { 'Content-Type': 'text/plain' }, 'OK');
  });
  await w.slack.answer('files.completeUploadExternal', (f) => ({ ok: true, files: JSON.parse(f.files) }));
  await upload(r, { channel: general.id }, 'floor-plan.txt', 'Stage left, bar right.');
  // The page sends what slk's box holds: the half message left there.
  const send = await r.act({ type: 'send', channel: general.id, text: 'half a thought', files: [{ name: 'floor-plan.txt', size: 22 }] });
  await r.pending(send, 'the send waiting on its upload');
  await check('uploading');
  bytes.letGo();
  const sent = await r.settled(send);
  if (sent.state !== 'done') throw new Error(`the send and its file did not go out once Slack took the bytes: ${sent.state} ${sent.reason}`);
}

// The kiosk with the reader's own message as #general's newest.
export const ownNewest = (k) => {
  k.channels[0].messages.push({ from: 'ana', text: 'My own newest message.' });
  return k;
};

// The kiosk with two more channels, #loading-dock and #roof-deck, each
// with a message.
export const withDock = (k = kiosk()) => {
  k.channels.push({ id: 'C0DOCK', name: 'loading-dock', messages: [{ from: 'ben', text: 'Pallets wait at bay two.' }] });
  k.channels.push({ id: 'C0ROOF', name: 'roof-deck', messages: [{ from: 'cleo', text: 'The roof deck opens in May.' }] });
  return k;
};

// notInDock has Slack leave #loading-dock and #roof-deck out of what the
// reader is in, each until slk joins it: run it before slk starts. It
// answers the joins' state: asked lists the channels slk asked to join,
// answered or not, and a test that sets held (held(t)) has Slack keep
// its answers to a join back.
export async function notInDock(w) {
  const dock = { id: 'C0DOCK', roof: 'C0ROOF', joined: [], asked: [], held: null };
  const out = (list) => list.filter((c) => ![dock.id, dock.roof].includes(c.id || c) || dock.joined.includes(c.id || c));
  await w.slack.adjust('users.conversations', (s) => ({ ...s, channels: out(s.channels) }));
  await w.slack.adjust('client.userBoot', (s) => ({ ...s, channels: out(s.channels), is_open: out(s.is_open) }));
  await w.slack.adjust('client.counts', (s) => ({ ...s, channels: out(s.channels) }));
  await w.slack.adjust('users.channelSections.list', (s) => ({ ...s, channel_sections: s.channel_sections.map((sec) => ({ ...sec, channel_ids_page: { channel_ids: out(sec.channel_ids_page.channel_ids), count: out(sec.channel_ids_page.channel_ids).length } })) }));
  await w.slack.adjust('edge:channels/search', (s) => ({ ...s, member_channels: out(s.member_channels) }));
  await w.slack.adjust('conversations.info', (s) => (!s.channel || out([s.channel.id]).length ? s : { ...s, channel: { ...s.channel, is_member: false } }));
  await w.slack.adjust('conversations.join', async (standard, fields) => {
    dock.asked.push(fields.channel);
    if (dock.held) await dock.held.back;
    dock.joined.push(fields.channel);
    return standard;
  });
  return dock;
}

// jumpFed has slk feed Jump's list, as the page does each time its Jump
// opens.
export async function jumpFed(r) {
  await r.settled(await r.act({ type: 'jump-list' }));
  await until(async () => (await r.part('jump')) !== '', 'Jump\'s list fed');
}

// asks posts to one of slk's doors that answer the page itself (/jump,
// /search): { status, body } with the body trimmed. more lays headers
// over the page's own (a header set to undefined is left out), host
// sends another Host.
export async function asks(r, path, body, { more = {}, host, method = 'POST' } = {}) {
  const headers = Object.fromEntries(Object.entries({ ...r.headers, ...JSON_TYPE, ...more }).filter(([, value]) => value !== undefined));
  const got = await r.app.http({ ...r.base, ...(host ? { host } : {}), method, path: `${r.prefix}${path}`, headers, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
  return { status: got.status, body: got.body.trim() };
}

// The guarded-post cases a door of the page's must refuse: [what, the
// options for asks, the status].
export const NOT_THE_PAGE = [
  ['from another origin', { more: { Origin: 'http://elsewhere.example' } }, 403],
  ['from another origin on the same port', { more: { Origin: 'http://elsewhere.example:7740' } }, 403],
  ['with no Origin and Sec-Fetch-Site: cross-site', { more: { Origin: undefined, 'Sec-Fetch-Site': 'cross-site' } }, 403],
  ['with no Origin and no Sec-Fetch-Site', { more: { Origin: undefined, 'Sec-Fetch-Site': undefined } }, 403],
  ['under another Host', { host: 'elsewhere.example' }, 403],
  ['with a text/plain body', { more: { 'Content-Type': 'text/plain' } }, 415],
  ['with a form body', { more: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 415],
  ['with no body type', { more: { 'Content-Type': undefined } }, 415],
];
