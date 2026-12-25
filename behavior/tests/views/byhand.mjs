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
// html }. HTML that does not read so fails, saying where.
export function elements(html, part) {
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

// The kiosk with the reader's own message as #general's newest.
export const ownNewest = (k) => {
  k.channels[0].messages.push({ from: 'ana', text: 'My own newest message.' });
  return k;
};

// A draft as Slack's drafts.list holds it: words for one conversation, or
// for a thread of it.
export const draft = (id, channel, words, { thread, updated = '1700000100.000000' } = {}) => ({
  id, date_created: 1700000000, last_updated_ts: updated, last_updated_client: 'Slack',
  blocks: [{ type: 'rich_text', block_id: `b${id}`, elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: words }] }] }],
  file_ids: [], is_from_composer: false, is_deleted: false, is_sent: false, client_msg_id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`, date_scheduled: 0,
  destinations: [{ channel_id: channel, ...(thread ? { thread_ts: thread } : {}) }],
});

// slackHoldsDrafts has Slack hold drafts written on another device: what
// drafts.list answers, for a test to change (held.drafts), and what
// drafts.delete was asked, answered or not (held.deletes: each its
// fields). held.answer, when set, answers a delete in Slack's place.
export async function slackHoldsDrafts(w, drafts) {
  const held = { drafts, deletes: [], answer: null };
  await w.slack.answer('drafts.list', () => ({ ok: true, drafts: held.drafts, has_more: false }));
  await w.slack.adjust('drafts.delete', async (standard, fields) => {
    held.deletes.push(fields);
    return held.answer ? held.answer(standard, fields) : standard;
  });
  return held;
}

// draftRows reads the page's Drafts view: its rows in order, each { id,
// shown, when, words }; when is its age as drawn. undefined when slk shows no Drafts view.
export async function draftRows(r) {
  const html = await r.part('view-drafts');
  if (!html.includes('data-view="drafts"')) return undefined;
  return html.split('<article class="vrow drow"').slice(1).map((row) => {
    const at = (name) => plain(row.match(new RegExp(` data-${name}="([^"]*)"`))?.[1] || '');
    return { id: at('key'), shown: at('shown'), when: text(row.match(/<span class="when">([^<]*)</)?.[1] || ''), words: text(`<article${row.split('</article>')[0]}`) };
  });
}

// openView opens one of slk's views from the page and waits until its
// part shows it.
export async function openView(r, view) {
  const id = await r.act({ type: 'open-view', view });
  const o = await r.settled(id, `the open-view of ${view} settled`);
  if (o.state !== 'done') throw new Error(`slk did not open its ${view} view: ${o.state} "${o.reason}"`);
  await until(async () => (await r.part(`view-${view}`)).includes(`data-view="${view}"`), `the page's ${view} view`);
}

// An invented app, Relay, installed in the kiosk workspace, and what
// Slack answers and sends for it. The fake Slack has no method for an
// app's Home, so each is answered here, in the shapes Slack's web client
// gets.
export const RELAY = { name: 'Relay', user: 'U0RELAY', dm: 'D0RELAY', app: 'A0RELAY', bot: 'B0RELAY', home: 'V0RELAYHOME' };

// withRelay is a workspace's data with Relay in it: a bot user whose
// handle is handle, and the direct message between Relay and the reader
// with what was said there: a text is Relay's, { from, text } someone
// else's (the reader is ana).
export function withRelay(data, { handle = 'relay', said = ['Relay is set up for this workspace.'] } = {}) {
  data.users.push({ id: RELAY.user, name: handle, real_name: RELAY.name, slack: { is_bot: true, is_app_user: true, profile: { bot_id: RELAY.bot, api_app_id: RELAY.app } } });
  data.channels.push({
    id: RELAY.dm,
    name: handle,
    slack: { is_channel: false, is_im: true, is_open: true, user: RELAY.user, name: undefined, name_normalized: undefined },
    messages: said.map((m) => (typeof m === 'string' ? { from: handle, text: m } : m)),
  });
  return data;
}

// What an app publishes: blocks, by their short forms.
export const words = (t) => ({ type: 'plain_text', text: t, emoji: true });
export const header = (t, id) => ({ type: 'header', block_id: id || `h-${t}`, text: words(t) });
export const section = (t, id, accessory) => ({ type: 'section', block_id: id || `s-${t}`, text: { type: 'mrkdwn', text: t, verbatim: false }, ...(accessory ? { accessory } : {}) });
export const button = (label, action, more = {}) => ({ type: 'button', action_id: action, text: words(label), ...more });
export const actions = (id, ...elements) => ({ type: 'actions', block_id: id, elements });
export const option = (label, value) => ({ text: words(label), value });
export const select = (action, options, initial) => ({ type: 'static_select', action_id: action, options, ...(initial ? { initial_option: initial } : {}) });
export const confirm = (title, body, yes, no) => ({ ...(title ? { title: words(title) } : {}), ...(body ? { text: words(body) } : {}), ...(yes ? { confirm: words(yes) } : {}), ...(no ? { deny: words(no) } : {}) });

// homeView is Relay's Home as Slack holds it: the view object of
// conversations.info's home_view and of a view_updated event.
export function homeView(w, blocks, { id = RELAY.home, state = {} } = {}) {
  const team = w.workspace.team.id;
  return {
    id, team_id: team, type: 'home', blocks, private_metadata: '', callback_id: '', state: { values: state }, hash: '1.relay',
    title: words(RELAY.name), clear_on_close: false, notify_on_close: false, close: null, submit: null, previous_view_id: null,
    root_view_id: id, app_id: RELAY.app, external_id: '', app_installed_team_id: team, bot_id: RELAY.bot,
  };
}

// slackHoldsRelay makes the fake answer for Relay as Slack does: the
// direct message is one of the reader's open ones, its conversations.info
// with return_app_home carries the app's tabs and its Home (blocks), and
// Slack takes the open event and a press. It answers what Slack holds,
// for a test to change: { view, messagesTab, presses }; presses is every
// blocks.actions Slack was asked, answered or not (each its fields), and
// press, when set, answers one in Slack's place.
export async function slackHoldsRelay(w, blocks, { messagesTab = true } = {}) {
  const held = { view: homeView(w, blocks), messagesTab, presses: [], press: null };
  const team = w.workspace.team.id;
  const ims = w.workspace.channels.filter((c) => c.slack?.is_im).map((c) => c.id);
  await w.slack.adjust('client.userBoot', (std) => ({
    ...std,
    channels: std.channels.filter((c) => !c.is_im),
    ims: std.channels.filter((c) => c.is_im).map((c) => ({ id: c.id, user: c.user, is_im: true, is_open: true, is_archived: false, is_org_shared: false, created: c.created, updated: c.updated, context_team_id: team })),
  }));
  await w.slack.adjust('client.counts', (std) => ({
    ...std,
    channels: std.channels.filter((c) => !ims.includes(c.id)),
    ims: std.channels.filter((c) => ims.includes(c.id)).map((c) => ({ ...c, dm_count: c.has_unreads ? 1 : 0 })),
  }));
  await w.slack.adjust('users.channelSections.list', (std) => ({
    ...std,
    channel_sections: std.channel_sections.map((s) => (s.type !== 'channels' ? s : { ...s, channel_ids_page: { channel_ids: s.channel_ids_page.channel_ids.filter((id) => !ims.includes(id)), count: s.channel_ids_page.channel_ids.filter((id) => !ims.includes(id)).length } })),
  }));
  await w.slack.adjust('conversations.info', (std, fields) => {
    if (fields.channel !== RELAY.dm || fields.return_app_home !== 'true') return std;
    return {
      ...std,
      app_home: { app_id: RELAY.app, app_installed_team_id: team, conversation_id: RELAY.dm, home_tab_enabled: true, messages_tab_enabled: held.messagesTab, home_view_id: held.view.id },
      home_view: held.view,
    };
  });
  await w.slack.answer('apps.home.dispatchOpenEvent', () => ({ ok: true }));
  await w.slack.answer('blocks.actions', async (fields) => {
    held.presses.push(fields);
    return held.press ? held.press(fields) : { ok: true };
  });
  return held;
}

// publish is the app drawing its Home again: Slack holds the new view and
// tells the reader's clients on the socket.
export async function publish(w, held, blocks) {
  const view = homeView(w, blocks);
  held.view = view;
  await w.slack.send({
    type: 'view_updated', view_id: view.id, root_view_id: view.root_view_id, previous_view_id: null, view_type: view.type, app_id: view.app_id, app_installed_team_id: view.app_installed_team_id,
    view, event_ts: '1700000000.000300',
  });
}

// A request's own fields, without what Slack's client adds to every one.
export const own = (fields) => Object.fromEntries(Object.entries(fields).filter(([k]) => !/^(token|fp|slack_route|_x_.*)$/.test(k)));

// homeOf reads the page's Home: { view, rows, html }; view is its view
// id, rows its controls in order, each { block, action, kind, drawn, ask };
// ask is the question a button asks first, { title, text, yes }, or
// undefined. undefined when slk shows no Home.
export async function homeOf(r) {
  const html = await r.part('view-apphome');
  if (!html.includes('data-view="apphome"')) return undefined;
  const rows = html.split('<div class="vrow hrow"').slice(1).map((row) => {
    const head = row.slice(0, row.indexOf('>'));
    const at = (name) => plain(head.match(new RegExp(` data-${name}="([^"]*)"`))?.[1] || '');
    return { block: at('block'), action: at('action'), kind: at('kind'), drawn: at('drawn'), ask: / data-ask-title=/.test(head) ? { title: at('ask-title'), text: at('ask-text'), yes: at('ask-yes') } : undefined };
  });
  return { view: plain(html.match(/ data-home-view="([^"]*)"/)?.[1] || ''), rows, html };
}

// homeShown opens Relay's direct message from the page and its Home tab,
// and answers the Home once the page shows every control Slack holds.
export async function homeShown(r, count) {
  const opened = await r.settled(await r.act({ type: 'open-conversation', channel: RELAY.dm }), 'the open of Relay\'s direct message settled');
  if (opened.state !== 'done') throw new Error(`slk did not open Relay's direct message: ${opened.state} "${opened.reason}"`);
  const lands = await until(async () => ((await homeOf(r)) ? 'home' : (await r.part('apptabs')).includes('data-tab="home"') && 'messages'), 'Relay\'s direct message on the page, on its Home or with its tabs');
  if (lands === 'messages') {
    const tab = await r.settled(await r.act({ type: 'apphome-tab', channel: RELAY.dm, tab: 'home' }), 'the apphome-tab settled');
    if (tab.state !== 'done') throw new Error(`slk did not show Relay's Home: ${tab.state} "${tab.reason}"`);
  }
  return until(async () => {
    const home = await homeOf(r);
    return home && home.rows.length === count && home;
  }, `Relay's Home on the page with its ${count} controls`);
}

// press is the fields of an apphome-press of one control of the Home as
// the page drew it (a row of homeOf).
export const press = (home, row, more = {}) => ({ type: 'apphome-press', channel: RELAY.dm, view: home.view, block: row.block, action: row.action, drawn: row.drawn, ...more });

// herdrFor starts the world's herdr with slk's pane in it, before slk
// starts, its tab on screen.
export async function herdrFor(w, { pane = 'p_1', tab = 't_1', workspace = 'w_1' } = {}) {
  const herdr = await w.herdr({ pane, tab, workspace });
  const own = { pane_id: pane, tab_id: tab, workspace_id: workspace, terminal_id: 'term_1', tokens: {} };
  const ws = { workspace_id: workspace, focused: true, active_tab_id: tab };
  herdr.answer('pane.get', () => ({ pane: own }));
  herdr.answer('pane.list', () => ({ panes: [own] }));
  herdr.answer('workspace.get', () => ({ workspace: ws }));
  herdr.answer('tab.get', () => ({ tab: { tab_id: tab, workspace_id: workspace, label: '1' } }));
  herdr.answer('events.subscribe', () => ({ type: 'subscription_started' }));
  return herdr;
}

// uploadsHeld has Slack take a file's bytes only when the test lets them
// go: hold() keeps back the bytes of the uploads that follow, until
// letGo().
export async function uploadsHeld(t, w) {
  let files = 0;
  let bytes = { back: Promise.resolve() };
  await w.slack.answer('files.getUploadURLExternal', () => ({ ok: true, file_id: `F0FILE${++files}`, upload_url: `https://files.slack.com/upload/v1/F0FILE${files}` }));
  await w.slack.answer('files.slack.com', async () => {
    await bytes.back;
    return w.slack.http(200, { 'Content-Type': 'text/plain' }, 'OK');
  });
  await w.slack.answer('files.completeUploadExternal', (f) => ({ ok: true, files: JSON.parse(f.files) }));
  return { hold: () => (bytes = held(t)), letGo: () => bytes.letGo?.() };
}

// focusThread puts the terminal's keys in the thread panel open beside
// what slk shows: the focused panel is the one drawn with the heavy
// border.
export async function focusThread(tui) {
  const focused = (screen) => /┃# general › Thread/.test(screen);
  if (!focused(await tui.screen())) await tui.keys('Tab');
  await tui.until(focused, 'the terminal\'s keys in the thread panel');
}

// busyIn makes the terminal busy in each of its four ways in turn, in the
// box of where: { channel, thread, mine, typed, uploads }. thread is the
// thread open and focused in the terminal, none for the conversation slk
// shows; mine is the text of the reader's own newest message there, which
// the edit opens; typed is the half message written; uploads is the
// world's uploadsHeld. In each state it calls during(state), and holds
// that the terminal is then as it was, to the character, that slk shows
// the conversation it showed, and that Slack was asked nothing but what
// the terminal's own typing and upload ask. The half message goes out
// with the upload, which leaves the box empty.
export async function busyIn(t, s, where, during) {
  const { w, tui, r } = s;
  const { channel, thread = '', mine, typed, uploads } = where;
  const own = /^(drafts\.|files\.)/;
  const check = async (state) => {
    await w.slack.sync();
    const from = w.slack.requests.length;
    const [screen, shown] = [await tui.screen(), await shows(r)];
    await during(state);
    await w.slack.sync();
    const asked = w.slack.requests.slice(from).map((q) => q.method).filter((m) => !own.test(m));
    if (asked.length) throw new Error(`${state}: Slack was asked ${asked.join(', ')}`);
    if ((await shows(r)) !== shown) throw new Error(`${state}: slk no longer shows the conversation it showed`);
    const now = await tui.screen();
    if (now !== screen) throw new Error(`${state}: the terminal is not as it was:\n${now}\nbefore:\n${screen}`);
  };
  const drafts = (screen) => Number(screen.match(/Drafts (\d+)/)?.[1] || 0);
  const base = drafts(await tui.screen());
  const times = (screen, words) => screen.split(words).length - 1;

  // Writing a message in the box. slk keeps the half message as a draft a
  // moment after it is typed, and counts it in its list: the terminal is
  // still once it has.
  await tui.keys('i');
  await tui.type(typed);
  await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes(typed) && drafts(screen) === base + 1, 'half a message in the terminal\'s box, counted among the drafts');
  await check('writing');
  await esc(tui);

  // Editing a message: E on the reader's own newest message.
  const shownTimes = times(await tui.screen(), mine);
  await tui.keys('G');
  await tui.keys('E');
  await tui.until((screen) => mode(screen) !== 'NORMAL' && times(screen, mine) === shownTimes + 1, 'the reader\'s own message open for edit in the terminal\'s box');
  await check('editing');
  await esc(tui);

  // A picker open: the finder.
  await tui.keys('C-t');
  await tui.until((screen) => screen.includes('Switch Channel'), 'the finder');
  await check('picker');
  await esc(tui);
  await tui.until((screen) => !screen.includes('Switch Channel'), 'the finder closed');

  // Uploading a file: a message with a file whose bytes Slack is slow to
  // take. The page sends what slk's box holds: the half message left there.
  uploads.hold();
  await upload(r, { channel, thread }, 'floor-plan.txt', 'Stage left, bar right.');
  const send = await r.act({ type: thread ? 'reply' : 'send', channel, thread, text: typed, files: [{ name: 'floor-plan.txt', size: 22 }] });
  await r.pending(send, 'the message waiting on its upload');
  await check('uploading');
  uploads.letGo();
  const sent = await r.settled(send);
  if (sent.state !== 'done') throw new Error(`the message and its file did not go out once Slack took the bytes: ${sent.state} ${sent.reason}`);
  await tui.until((screen) => drafts(screen) === base, 'the half message sent, and its draft gone from the terminal\'s count');
}
