// The gate's question for names, over whole sittings (page.js,
// nameRecord and nameOfPart): slk, or he, puts his keys in place A, then
// another place M, then B, which reads like A (and A again), and he ends
// each hold, reading its banner. M is slk's move, his own click on the
// channel list, his own Enter on it, or his key in slk's terminal; A is
// reached by slk or by his own click, which shows no banner. Kinds:
// threads (a twin at each rung of the ladder, and one in another
// workspace), direct messages of one display name (one only in the
// channel list, never visited), group messages, Drafts in two
// workspaces, searches, a file's row, forms of one title (two opened in
// one second), and a form opened and closed over B. Ids are shaped like
// Slack's. One sitting reloads in its middle; one has sessionStorage that
// throws; one runs with the record's cap at 3.
//
// The oracle, over each whole sitting: (a) no name line names two
// targets; (b) no name line reads as the plain name of another place the
// sitting has put him in, or that the channel list shows; (c) no pair of
// a name line and its focus line names two places; (d) a target's name
// line changes only when a place that reads like it entered the sitting;
// (e) a thread's name line is never the plain name of another message the
// page shows (in any column, or as a Threads, Activity or Inbox row), one
// he never entered among them.
// Invented content.
import { check, page, reset, caughtUp, reload } from './holdwalk/table.mjs';
import { state, s, js, until, press } from './layers/setup.mjs';
import { done, sleep, fixture, deadlineIn } from './lib.mjs';
import fs from 'node:fs';

deadlineIn(1_200_000);

const held = () => js('slk.holding()');
const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const HASH = '<span class="g" aria-hidden="true">#</span>';
const DM = '<span class="g" role="img" aria-label="active"></span>';
// Slack-shaped ids: two people of one display name, two groups.
const DA = 'D04QX7K2LM';
const DB = 'D05RT8M3PN';
const GA = 'G07HJ2KQ9T';
const GB = 'G08LM4NP1V';
const titles = { [DA]: 'Mei-Lin Castell', [DB]: 'Mei-Lin Castell', [GA]: 'Ana Ruiz, Dario Whitlock, Lee Park', [GB]: 'Ana Ruiz, Dario Whitlock, Sam Reyes' };
const WSN = { T1: 'Tidewater Bikes', T2: 'Harbor Loop Co-op' };
// The channel list: #kiosk-app and #launches, both people named
// Mei-Lin Castell (DB is never opened in a sitting) and both groups.
const listOf = (team) => `<div class="ls" data-team="${team}"><h2 class="ws">${WSN[team]}</h2><section class="lsec" data-key="channels"><button type="button" class="lhead" tabindex="-1"><span class="lname">Channels</span></button>`
  + `<button type="button" class="lrow" tabindex="-1" data-id="C1">${HASH}<span class="nm">kiosk-app</span></button><button type="button" class="lrow" tabindex="-1" data-id="C2">${HASH}<span class="nm">launches</span></button></section>`
  + `<section class="lsec" data-key="dms"><button type="button" class="lhead" tabindex="-1"><span class="lname">Direct messages</span></button>`
  + [DA, DB, GA, GB].map((id) => `<button type="button" class="lrow" tabindex="-1" data-id="${id}">${DM}<span class="nm">${titles[id]}</span></button>`).join('') + '</section></div>';
const listPlain = ['#kiosk-app', '#launches', ...[DA, DB, GA, GB].map((id) => titles[id])];

// Threads: the stub's thread of files (A, '') and its twins, each one
// rung apart (layers/setup.mjs, threadOf), and the others.
const TS = {
  '': '1796290860.000100', other: '1796299000.000100', c2: '1796300000.000100', bare: '1796301000.000100',
  twin: '1796200860.000100', 'twin-date': '1795686060.000100', 'twin-secs': '1796290867.000100', 'twin-words': '1796290860.000200', 'twin-frac': '1796290860.000900',
};
const DOCK = '“The Dockside kiosks dropped rentals…”';
const threadPlain = {
  '': `#kiosk-app › Ines Okafor, 9:41 AM ${DOCK}`, other: '#kiosk-app › Dario Whitlock, 10:30 AM “Pier Nine\'s kiosk is back.”', c2: '#launches › Mei-Lin Castell, 9:00 AM “The launch list is pinned.”', bare: '#kiosk-app › Owen Pike, 11:52 AM (a message with no text)',
};
for (const t of ['twin', 'twin-date', 'twin-secs', 'twin-words', 'twin-frac']) threadPlain[t] = threadPlain[''];
const appForm = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const formOf = (v) => appForm.replace('data-view="V1"', `data-view="${v}"`);
const FORM = 'Report a broken kiosk from Fixit';

// truth is each part's target as the stub has it, and plain its name with
// no rung: the stub's own record of what each place is called.
const truth = {
  thread: () => (state.thread ? `${state.thTeam || 'T1'} ${state.th === 'c2' ? 'C2' : 'C1'}/${TS[state.th]}` : ''),
  channel: () => (state.view ? `view ${state.view} ${state.team}` : `conv ${state.team} ${state.conv}/`),
  cover: () => (searchQ ? `search ${state.team} ${searchQ}` : ''),
  'layer form': () => (state.form ? `form ${(/data-view="([^"]+)"/.exec(state.form) || [])[1]}` : ''),
};
const plainOf = {
  thread: () => threadPlain[state.th],
  channel: () => (state.view ? (state.view === 'threads' ? 'Threads' : 'Drafts') : state.conv === 'C1' ? '#kiosk-app' : state.conv === 'C2' ? '#launches' : titles[state.conv]),
  cover: () => `Search all of Slack “${searchQ}”`,
  'layer form': () => FORM,
};
// kindOf groups the targets the page tells apart from one another.
const kindOf = (part) => (part === 'thread' ? 'thread' : part === 'layer form' ? 'form' : part === 'cover' ? 'search' : 'channel');

// Searches: the stub answers each with one hit (state.other).
let searchQ = '';
state.other = (name, req, res) => {
  if (name !== 'search' || req.method !== 'POST') return false;
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ team: state.team, total: 1, count: 1, html: '<div class="hits"><article class="hit msg" id="s-0" data-team="' + state.team + '" data-channel="C1" data-ts="1796290860.000100"><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>kiosk</p></div></div></article></div>' }));
  });
  return true;
};
// His own acts the stub does as slk would: a conversation opened from the
// list (by his click or his Enter), done in the commit by his request;
// a form closed.
state.refuse = () => false;
state.answer = (b) => {
  if (b.type === 'open-conversation') {
    Object.assign(state, { conv: b.channel, view: '', thread: false });
    state.outcomes.push([b.id, 'done']);
    s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', 'outcomes', { by: b.id });
    return true;
  }
  if (b.type === 'form-close') {
    state.form = '';
    state.outcomes.push([b.id, 'done']);
    s.push('form', 'outcomes', { by: b.id });
    return true;
  }
  return false;
};

// ---------- One sitting ----------

// A sitting: what it put him in (entered: kind|plain -> how many places
// of that name, in order) and every banner's lines.
function sitting(name) {
  return { name, log: [], places: new Map(), entered: new Map(), why: [] };
}
// enter notes that the sitting put him in the place of part now.
function enter(st, part) {
  const t = truth[part]();
  if (!t || st.places.has(`${part}|${t}`)) return;
  st.places.set(`${part}|${t}`, plainOf[part]());
  const k = `${kindOf(part)}|${plainOf[part]()}`;
  st.entered.set(k, (st.entered.get(k) || 0) + 1);
}
// shownPlain is every message the page shows, as [its thread's target,
// the plain name a thread with that root takes]: the channel column's
// messages and the views' rows. The quote is its first five words, as the
// stub's plain names have it.
const shownPlain = () => js(`(() => {
  const cut = (t) => { const w = (t || '').trim().split(/\\s+/).filter(Boolean); return w.length > 5 ? w.slice(0, 5).join(' ') + '…' : w.join(' '); };
  const hm = (t) => t ? [...t.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() + ' ' + (t.querySelector('.ampm')?.textContent || '') : '';
  const out = [];
  const msgs = document.querySelector('#channel .msgs');
  const title = document.querySelector('#chan-head .head-in')?.dataset.title || '';
  let who = '';
  for (const el of document.querySelectorAll('#channel article.msg')) {
    who = el.querySelector('.who .name')?.textContent.trim() || who;
    const ts = el.dataset.ts || el.id.replace(/^c-/, '');
    out.push([(msgs?.dataset.team || '') + ' ' + (msgs?.dataset.thread || '') + ts, title + ' › ' + who + ', ' + hm(el.querySelector('time.time')) + ' “' + cut(el.querySelector('.body')?.textContent) + '”']);
  }
  for (const row of document.querySelectorAll('.vrow[data-thread]')) {
    const cn = row.querySelector('.where .cn')?.textContent.trim();
    const words = (row.querySelector('.body')?.textContent || '').replace(row.querySelector('.by')?.textContent || '', '');
    out.push([(row.closest('.vw')?.dataset.team || '') + ' ' + row.dataset.channel + '/' + row.dataset.thread, (cn ? '#' + cn : '') + ' › ' + (row.querySelector('.who .name, .by')?.textContent.trim() || '') + ', ' + (row.querySelector('.when')?.textContent.trim() || '') + ' “' + cut(words) + '”']);
  }
  return out;
})()`);
// read reads the hold's banner, judges it against the sitting so far,
// and ends the hold. At most three holds in a row.
async function read(st, label) {
  for (let i = 0; i < 3 && (await held()); i++) {
    st.shown = await shownPlain();
    const b = await page.banner();
    const lines = (b.text || '').split('\n');
    const part = b.part;
    if (b.head !== 'gone' && truth[part]) {
      enter(st, part);
      const e = { label, part, target: truth[part](), plain: plainOf[part](), name: lines[2] || '', focus: lines[3] || '', at: JSON.stringify(JSON.parse(await js('slk.keyboardAt()'))[1]), text: b.text, rivals: st.entered.get(`${kindOf(part)}|${plainOf[part]()}`) || 0 };
      judge(st, e);
      st.log.push(e);
    }
    await page.endHold();
    await sleep(60);
  }
}
// judge applies (a) to (d) to banner e against the sitting so far.
function judge(st, e) {
  const say = (w) => st.why.push(`${e.label}: ${w}`);
  for (const o of st.log) {
    if (o.name === e.name && o.target !== e.target) say(`(a) "${e.name}" names ${e.target}, and named ${o.target} at ${o.label}`);
    // The focus line names a message by its own words ("on Ines Okafor's
    // message, …"): the pair is one place and one message.
    const who = (x) => `${x.target}\n${x.focus.startsWith('on ') ? x.at : ''}`;
    if (o.name === e.name && o.focus === e.focus && who(o) !== who(e)) say(`(c) the pair "${e.name}" / "${e.focus}" names ${who(e)}, and named ${who(o)} at ${o.label}`);
  }
  for (const [key, plain] of st.places) if (key !== `${e.part}|${e.target}` && kindOf(key.split('|')[0]) === kindOf(e.part) && plain === e.name) say(`(b) "${e.name}" is the plain name of ${key}`);
  if (e.part === 'thread' && st.roots?.includes(e.name)) say(`(b) "${e.name}" is the plain name of a thread root a row shows`);
  if (e.part === 'thread') for (const [key, plain] of st.shown || []) if (key !== e.target && plain === e.name) say(`(e) "${e.name}" is the plain name of ${key}, a message the page shows`);
  if (kindOf(e.part) === 'channel') for (const plain of listPlain) if (plain === e.name && plain !== e.plain) say(`(b) "${e.name}" is the plain name of a row of the channel list`);
  if (kindOf(e.part) === 'channel' && listPlain.filter((p) => p === e.plain).length > 1 && e.name === e.plain) say(`(b) "${e.name}" is also another row of the channel list`);
  const last = [...st.log].reverse().find((o) => o.part === e.part && o.target === e.target);
  if (last && last.name !== e.name && last.rivals === e.rivals) say(`(d) its name changed from "${last.name}" to "${e.name}", and nothing that reads like it entered since`);
}
// slkShows makes slk put his keys' part somewhere by no one's request.
async function slkShows(st, label, make) {
  s.push(...make(), { by: '' });
  await caughtUp();
  await frames();
  if (!(await until(held, 700))) {
    await page.asReader('0');
    await sleep(100);
  }
  await read(st, label);
}
// terminalShows is the same by his key in slk's terminal: what it shows
// is his (W3), and a key of his after its quiet holds nothing.
async function terminalShows(st, label, make) {
  await until(async () => (await js('performance.now() - slk.actedAt()')) > 1150, 4000);
  s.push(...make(), { by: 'terminal', keyAt: performance.now() });
  await caughtUp();
  await page.seen();
  for (const p of Object.keys(truth)) enter(st, p);
  await read(st, label);
}
// listOpens opens a conversation from the channel list, by his click or
// his Enter on its row.
async function listOpens(st, label, id, by) {
  if (by === 'click') await page.click(`#list .lrow[data-id="${id}"]`);
  else {
    await page.asReader('slk.list.enter()');
    for (let i = 0; i < 8 && !(await js(`document.querySelector('#list .kb')?.dataset.id === ${JSON.stringify(id)}`)); i++) await page.key('j');
    await page.key('Enter');
  }
  await until(() => js(`document.querySelector('#chan-head .head-in')?.dataset.title === ${JSON.stringify(titles[id] || { C1: '#kiosk-app', C2: '#launches' }[id])}`), 2000);
  await caughtUp();
  await read(st, label);
  enter(st, 'channel');
}
const th = (x, team = 'T1') => () => ((state.th = x), (state.thTeam = team), (state.thread = true), ['head', 'thread', 'box']);
const conv = (c, team = 'T1') => () => (Object.assign(state, { conv: c, team, view: '' }), ['channel-head', 'channel', 'channel-box', 'list', 'view-drafts']);
const drafts = (team) => () => (Object.assign(state, { view: 'drafts', team }), ['view-drafts', 'channel-head', 'channel', 'channel-box', 'list']);
// The Threads view with one row: a root in #kiosk-app by Ines Okafor with
// A's words, 7 seconds after A, never visited.
const ROW_TS = '1796290867.000100';
const threadsWithTwin = `<div class="vw" data-view="threads" data-team="T1"><header class="head-in" data-title="Threads"><span class="chan">Threads</span></header><div class="vlist"><article class="vrow trow" data-key="C1/${ROW_TS}" data-channel="C1" data-thread="${ROW_TS}"><div class="where"><span class="conv">${HASH}<span class="cn">kiosk-app</span></span><span class="when">9:41 AM</span></div><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>The Dockside kiosks dropped rentals again overnight. Log attached.</p></div></article></div></div>`;
const threads = (view = threadsWithTwin) => () => (Object.assign(state, { view: 'threads', team: 'T1', threadsView: view }), ['view-threads', 'channel-head', 'channel', 'channel-box', 'list']);
// The same row as slk draws it for a private channel: a lock for its
// shape, with no "#" to read (threadsview.go, conversationLabel).
const LOCK = '<span class="g" role="img" aria-label="private channel"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7.5h8v6H4z"/><path d="M5.6 7.5V5.4a2.4 2.4 0 0 1 4.8 0v2.1"/></svg></span>';
const form = (v) => () => ((state.form = v ? formOf(v) : ''), ['form']);

const sittings = [];
// NAMES_ONLY=<words> walks the sittings whose names hold them.
const only = process.env.NAMES_ONLY || '';
async function run(name, body, { before } = {}) {
  if (only && !name.includes(only)) return;
  const st = sitting(name);
  try {
    // Nothing of the sitting before: the thread's workspace, the Threads
    // view's rows.
    state.thTeam = '';
    state.thWhere = '';
    state.threadsView = '';
    await reset({ thread: true });
    state.list = listOf('T1');
    state.titles = titles;
    s.push('list');
    await caughtUp();
    await before?.();
    for (const p of Object.keys(truth)) enter(st, p);
    await body(st);
  } catch (e) {
    st.why.push(`error: ${String(e).slice(0, 200)}`);
  }
  sittings.push(st);
  console.log('INFO', JSON.stringify({ sitting: name, banners: st.log.map((e) => `${e.label}: [${e.target}] ${e.name} | ${e.focus}`), why: st.why }));
}
const inReplyBox = async (st) => {
  await page.click('#box');
  await sleep(150);
  await read(st, '(box)');
};
const inMessageBox = async (st) => {
  await page.click('#col-chan textarea');
  await sleep(150);
  await read(st, '(message box)');
};
// M, each way: slk, his click, his Enter, his terminal key.
const middles = {
  slk: (st) => slkShows(st, 'M by slk', conv('C2')),
  click: (st) => listOpens(st, 'M by his click', 'C2', 'click'),
  key: (st) => listOpens(st, 'M by his Enter', 'C2', 'key'),
  terminal: (st) => terminalShows(st, 'M by his terminal key', conv('C2')),
};

// Threads: A, M, B, A for each twin; M moves the conversation, which
// leaves the thread open (slk's move) or closes it (his list row): B and
// A come back by slk.
for (const x of ['twin', 'twin-date', 'twin-secs', 'twin-words', 'twin-frac']) {
  for (const [how, mid] of Object.entries(middles)) {
    await run(`thread ${x}, M by ${how}`, async (st) => {
      await inReplyBox(st);
      await slkShows(st, 'A by slk', th('bare'));
      await slkShows(st, 'A', th(''));
      await mid(st);
      await slkShows(st, 'B', th(x));
      await slkShows(st, 'A again', th(''));
    });
  }
}
// A thread in another workspace that reads like A in every other way.
await run('thread in another workspace', async (st) => {
  await inReplyBox(st);
  await slkShows(st, 'M', th('other'));
  await slkShows(st, 'B (T2)', th('', 'T2'));
  await slkShows(st, 'A', th(''));
  await slkShows(st, 'B again', th('', 'T2'));
});
// A conversation he opened himself (no banner) that then leaves the
// channel list: the record has it only from his approval. slk shows one
// of the same name in another workspace, which takes its workspace.
await run('approved only, then off the list', async (st) => {
  await inMessageBox(st);
  await listOpens(st, 'A by his click', 'C2', 'click');
  state.list = listOf('T1').replace(/<button type="button" class="lrow" tabindex="-1" data-id="C2">.*?<\/button>/, '');
  s.push('list', { by: '' });
  await caughtUp();
  await frames();
  await read(st, '(the list)');
  await page.click('#col-chan textarea');
  await read(st, '(message box)');
  await slkShows(st, 'M', conv('C1'));
  await slkShows(st, 'B', conv('C2', 'T2'));
});
// A thread root shown only as a row of Threads, never visited, that
// reads like A at every rung but its seconds: A's name climbs past it.
await run('a root only in Threads', async (st) => {
  st.roots = [threadPlain['']];
  await inReplyBox(st);
  await slkShows(st, 'M', th('bare'));
  await slkShows(st, 'Threads', threads());
  await slkShows(st, 'A', th(''));
});
// The same with the channel private: the thread's header names it with
// its "#" (render.go, threadWhere), the row draws a lock.
await run('a root only in Threads, in a private channel', async (st) => {
  st.roots = [threadPlain['']];
  await inReplyBox(st);
  await slkShows(st, 'M', th('bare'));
  await slkShows(st, 'Threads', threads(threadsWithTwin.replace(HASH, LOCK)));
  await slkShows(st, 'A', th(''));
});
// A group direct message: the thread's header names it by its people
// alone, and the Inbox's row draws the group's count before them
// (inbox.go, list.go rowShape). The row is the Inbox's, in the view the
// stub can draw.
const GROUP = 'Dario Whitlock, Soren Vale';
const inboxTwin = threadsWithTwin.replace('vrow trow', 'vrow irow').replace(`${HASH}<span class="cn">kiosk-app</span>`, `<span class="g" role="img" aria-label="group of 2"><span class="grp">2</span></span><span class="cn">${GROUP}</span>`);
await run('a root only in an Inbox row, in a group direct message', async (st) => {
  state.thWhere = GROUP;
  st.roots = [threadPlain[''].replace('#kiosk-app', GROUP)];
  await inReplyBox(st);
  await slkShows(st, 'M', th('bare'));
  await slkShows(st, 'Threads', threads(inboxTwin));
  await slkShows(st, 'A', th(''));
});
// A look-alike loaded, never entered: the channel column shows #launches,
// whose message c-1.0 (Mei-Lin Castell, 9:00 AM, "The launch list is
// pinned.") reads as the root of thread c2, and slk opens c2 over his
// reply box. The banner's name climbs past the message the column shows.
await run('a look-alike in the channel column', async (st) => {
  await slkShows(st, 'the channel column on #launches', conv('C2'));
  await inReplyBox(st);
  const c1 = (await shownPlain()).find(([k]) => k === 'T1 C2/1.0')?.[1] || '';
  if (c1 !== threadPlain.c2) st.why.push(`the oracle reads c-1.0 as "${c1}", not as c2's plain name "${threadPlain.c2}"`);
  await slkShows(st, 'c2', th('c2'));
});
// Direct messages: DA reached by his click (no banner), M, then slk shows
// DA again, DB, and DA; DB's twin in the list is a rival from the start.
for (const [how, mid] of Object.entries(middles)) {
  await run(`dm, A by his click, M by ${how}`, async (st) => {
    await inMessageBox(st);
    await listOpens(st, 'A by his click', DA, 'click');
    await page.click('#col-chan textarea');
    await read(st, '(message box)');
    await mid(st);
    await page.click('#col-chan textarea');
    await read(st, '(message box)');
    await slkShows(st, 'A by slk', conv(DA));
    await slkShows(st, 'B', conv(DB));
    await slkShows(st, 'A again', conv(DA));
  });
}
await run('dm only in the list', async (st) => {
  await inMessageBox(st);
  await slkShows(st, 'A', conv(DA));
  await slkShows(st, 'M', conv('C2'));
  await slkShows(st, 'A again', conv(DA));
});
await run('groups', async (st) => {
  await inMessageBox(st);
  await slkShows(st, 'A', conv(GA));
  await slkShows(st, 'M', conv('C2'));
  await slkShows(st, 'B', conv(GB));
  await slkShows(st, 'A again', conv(GA));
});
await run('Drafts in two workspaces', async (st) => {
  await inMessageBox(st);
  await slkShows(st, 'A', drafts('T1'));
  await slkShows(st, 'M', conv('C2', 'T2'));
  await slkShows(st, 'B', drafts('T2'));
  await slkShows(st, 'A again', drafts('T1'));
});
// Searches: his own (no banner); then slk opens a form over each and
// closes it, and the banner names the search his keys come back to.
await run('searches', async (st) => {
  const search = async (q) => {
    await page.asReader("slk.focusColumn(document.getElementById('channel'))");
    await read(st, '(channel)');
    if (!(await js("!!document.querySelector('#col-chan .search-head input')"))) await press('Ctrl+F');
    await until(() => js("!!document.querySelector('#col-chan .search-head input')"));
    await js(`(() => { const i = document.querySelector('#col-chan .search-head input'); i.focus(); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input')); })()`);
    await page.key('Enter');
    await until(() => js("!!document.querySelector('#col-chan .hit')"), 2000);
    searchQ = q;
    enter(st, 'cover');
  };
  const underForm = async (label) => {
    await slkShows(st, `${label}: a form`, form('V1'));
    await slkShows(st, label, form(''));
  };
  await search('kiosk');
  await underForm('A (kiosk, T1)');
  await search('rentals');
  await underForm('B (rentals, T1)');
  await slkShows(st, 'into T2', conv('C2', 'T2'));
  await search('kiosk');
  await underForm('C (kiosk, T2)');
  await js('slk.cover?.(null)');
  searchQ = '';
});
// A file's row in thread A, then slk shows B, which has a file of the
// same name, and A again.
await run('a file row', async (st) => {
  state.fileTwin = true;
  s.push('thread');
  await caughtUp();
  await js("document.querySelector('#thread a.dl')?.focus()");
  await read(st, '(file row)');
  await slkShows(st, 'M', conv('C2'));
  await slkShows(st, 'B', th('twin'));
  await slkShows(st, 'A again', th(''));
  state.fileTwin = false;
});
// Forms of one title: opened in one second (the page's clock stands
// still), and with B shown under one that opens and closes.
await run('forms in one second', async (st) => {
  await js('(() => { const T = Date.now(); const D = Date; window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; })()');
  await inReplyBox(st);
  await slkShows(st, 'A', form('V1'));
  await slkShows(st, 'M', form(''));
  await slkShows(st, 'B', form('V9QX2'));
  await slkShows(st, 'A again', form('V1'));
  await slkShows(st, 'closed', form(''));
});
await run('a form over B', async (st) => {
  await inReplyBox(st);
  await slkShows(st, 'A', th(''));
  await slkShows(st, 'B', th('twin'));
  await slkShows(st, 'a form over B', form('V1'));
  await slkShows(st, 'closed', form(''));
  await slkShows(st, 'B again', th('twin'));
  await slkShows(st, 'A again', th(''));
});
// A reload in the middle keeps the record.
await run('a reload in the middle', async (st) => {
  await inReplyBox(st);
  await slkShows(st, 'A', th(''));
  await slkShows(st, 'M', conv('C2'));
  await slkShows(st, 'B', th('twin'));
  await reload();
  await caughtUp();
  await page.asReader('0');
  await read(st, 'after the reload');
  await slkShows(st, 'A again', th(''));
  await slkShows(st, 'B again', th('twin'));
});
// sessionStorage that throws: the record lives in memory.
const throws = await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "for (const k of ['getItem', 'setItem', 'removeItem']) Storage.prototype[k] = () => { throw new Error('no storage'); };" });
await reload();
await run('sessionStorage throws', async (st) => {
  await inReplyBox(st);
  await slkShows(st, 'A', th(''));
  await slkShows(st, 'M', conv('C2'));
  await slkShows(st, 'B', th('twin'));
  await slkShows(st, 'A again', th(''));
  await slkShows(st, 'DA', conv(DA));
  await slkShows(st, 'DB', conv(DB));
});
await page.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: throws.identifier });
await reload();
// The cap at 3: the thread he approved stays through four forms, and the
// form used last is kept over the one entered first.
let capped = {};
await run('the cap at 3', async (st) => {
  await inReplyBox(st);
  await slkShows(st, 'A', th(''));
  await js('slk.names.setCap(3)');
  // VA1 is used again, then closed (so nothing keeps it but its use):
  // VA3 past the cap lets VA2 go, the least recently used, not VA1, the
  // first entered, and never the thread he approved.
  for (const v of ['VA1', 'VA2']) await slkShows(st, `form ${v}`, form(v));
  await slkShows(st, 'form VA1 again', form('VA1'));
  await slkShows(st, 'closed', form(''));
  await slkShows(st, 'form VA3', form('VA3'));
  await slkShows(st, 'closed again', form(''));
  capped = await js("({ a: slk.names.has('T1 C1/1796290860.000100'), va1: slk.names.has('|T1 VA1'), va2: slk.names.has('|T1 VA2') })");
  await slkShows(st, 'B', th('twin'));
  await js('slk.names.setCap(500)');
});

// The cap within one hold: slk draws one form after another while the
// hold stands, so nothing is approved between them and the thread he
// approved is the record's oldest use; the cap at 2 lets the forms go,
// never the thread.
let inHold = {};
await run('the cap within one hold', async (st) => {
  await inReplyBox(st);
  await slkShows(st, 'A', th(''));
  await js('slk.names.setCap(2)');
  for (const v of ['VB1', 'VB2', 'VB3']) {
    s.push(...form(v)(), { by: '' });
    await caughtUp();
    await frames();
    await until(held, 700);
    await sleep(150);
  }
  inHold = await js("({ held: slk.holding(), a: slk.names.has('T1 C1/1796290860.000100'), vb1: slk.names.has('|T1 VB1'), vb3: slk.names.has('|T1 VB3') })");
  await read(st, 'the forms');
  await js('slk.names.setCap(500)');
});

// The shot: in the light look, at 1440 and 760, slk shows a direct
// message whose display name is twice in the channel list, and the
// banner names it with its last rung, its id (names-dm-id-*.png).
const shotNames = {};
await run('the shot', async (st) => {
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  // With no thread open the channel's column shows at 760 too.
  state.thread = false;
  s.push('head', 'thread', 'box', { by: '' });
  await caughtUp();
  await frames();
  await read(st, '(the thread closed)');
  for (const w of [1440, 760]) {
    await page.size(w, 900);
    await sleep(300);
    await read(st, `(${w})`);
    await inMessageBox(st);
    s.push(...conv(w === 1440 ? DA : DB)(), { by: '' });
    await caughtUp();
    await frames();
    if (!(await until(held, 700))) await page.asReader('0');
    await until(held, 700);
    await sleep(500);
    shotNames[w] = ((await page.banner())?.text || '').split('\n')[2] || '';
    await page.shot(`names-dm-id-${w}.png`);
    await read(st, `slk shows a direct message at ${w}`);
  }
  await page.size(1440, 900);
  await sleep(300);
  await read(st, '(1440 again)');
  if (!process.env.PAGE_TEST_THEME) await page.cdp('Emulation.setEmulatedMedia', { features: [] });
});

const bad = sittings.filter((x) => x.why.length);
console.log('INFO', JSON.stringify({ sittings: sittings.length, banners: sittings.reduce((n, x) => n + x.log.length, 0) }));
check(`over each whole sitting, no name line names two places, none reads as the plain name of another the sitting put him in or the channel list shows, no thread's as that of another message the page shows, no pair of name and focus lines names two places, and a name changes only when a look-alike entered (${sittings.length} sittings)`, (only || sittings.length > 30) && !bad.length, bad.map((x) => ({ sitting: x.name, why: x.why })));
check('the sittings named what they walked: each kind a look-alike and its id where nothing readable is left', ['thread twin, M by slk', 'dm only in the list', 'Drafts in two workspaces', 'searches', 'forms in one second', 'a look-alike in the channel column'].every((n) => sittings.find((x) => x.name === n)?.log.length >= 2), sittings.map((x) => [x.name, x.log.length]));
const named = (n, re) => sittings.find((x) => x.name === n)?.log.some((e) => re.test(e.name));
check('a direct message whose display name is twice in the channel list is named with its id; a search with its query, and with its workspace beside one in another', named('dm only in the list', new RegExp(`^Mei-Lin Castell \\(${DA}\\)$`)) && named('searches', /“rentals”/) && named('searches', /^Harbor Loop Co-op › .*“kiosk”/) && named('Drafts in two workspaces', /^Harbor Loop Co-op › Drafts$/) && named('thread in another workspace', /^Harbor Loop Co-op › #kiosk-app › Ines Okafor/), sittings.filter((x) => ['dm only in the list', 'searches', 'Drafts in two workspaces', 'thread in another workspace'].includes(x.name)).map((x) => [x.name, x.log.map((e) => e.name)]));
if (!only || 'the shot'.includes(only)) check('the shot: a direct message whose display name is twice in the channel list, named with its id, at 1440 and 760 (names-dm-id-1440.png, names-dm-id-760.png)', shotNames[1440] === `Mei-Lin Castell (${DA})` && shotNames[760] === `Mei-Lin Castell (${DB})`, shotNames);
if (!only || 'the cap within one hold'.includes(only)) check('with the cap at 2 and three forms drawn in one hold, the thread he approved stays and the first form goes', inHold.held && inHold.a && !inHold.vb1 && inHold.vb3, inHold);
check('with the cap at 3, the thread he approved stays and the form used last outlives the one entered first', capped.a && capped.va1 && !capped.va2, capped);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
