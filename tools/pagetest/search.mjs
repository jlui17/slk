// Search: the page's own view of slk's message search, its keys and
// clicks, what it asks slk for and what it sends. slk's query handling
// and its path to a result are held to the terminal's by the Go tests;
// here the stub answers with results drawn as internal/gui draws them.
// Run on lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/search.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'kiosk-app', self: 'U2', open: true,
  none: false, // slk shows no conversation in the channel's column
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The new kiosk screens are in the review file. <strong>Can someone check the copy</strong> before Friday?</p>'],
    ['2.0', 'U3', 'Owen Pike', '9:58', 'AM', '<p>I can take the header copy.</p>'],
  ],
  outcomes: [], // [id, state, reason]
};
// hits: [channel, name, isDM, who, ts, thread, day, time, ampm, runs]; a
// run in [] is marked, as slk's search marks the words it found.
const hits = [
  ['C1', 'kiosk-app', false, 'Ines Okafor', '10.0', '', 'Thursday, December 3rd', '9:41', 'AM', ['Kiosks at Dockside lose queued ', ['rentals'], ' when they are offline for more than ten minutes.']],
  ['C2', 'launch-checklist', false, 'Rowan Ashby', '11.5', '11.0', 'Thursday, December 3rd', '10:06', 'AM', ['Card ', ['rentals'], ' and pass scans both pass on rc1.']],
  ['D1', 'Mei-Lin Castell', true, 'Mei-Lin Castell', '12.0', '', 'Yesterday', '4:12', 'PM', ['Can you send me the weekend ', ['rentals'], ' numbers?']],
];
const where = ([, name, dm, , , thread, day]) => `<div class="where" role="button"><b>${esc(dm ? 'Direct message with ' + name : '# ' + name)}</b> · ${esc(day)}${thread ? ' · in a thread' : ''}</div>`;
const hitHTML = (h, i) => {
  const [ch, name, , who, ts, thread, , t, ap, runs] = h;
  const body = runs.map((r) => (Array.isArray(r) ? `<mark>${esc(r[0])}</mark>` : esc(r))).join('');
  return `<div class="hit" id="s-${i}" data-channel="${esc(ch)}" data-ts="${esc(ts)}" data-thread="${esc(thread)}" data-name="${esc(name)}">${where(h)}<article class="msg"><time class="time">${t}<span class="ampm">${ap}</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body"><p>${body}</p></div></div></article></div>`;
};
const searches = []; // { query, team, origin, type }, each once the stub answers it
const asked = []; // each query as its request reaches the stub, answered yet or not
let searchAnswer = null; // { status, body } to answer once, else the hits
// answerGate, while set, keeps the answer of every search that reaches
// the stub until the check lets it go. A row about a search that still
// runs keeps its answer back: a delay there raced the machine's speed.
let answerGate = null;
// keepAnswers starts keeping them back. go answers the searches kept;
// pass keeps those and lets the stub answer the ones after them at once.
function keepAnswers() {
  let open;
  const gate = new Promise((r) => (open = r));
  answerGate = gate;
  const pass = () => { if (answerGate === gate) answerGate = null; };
  return { pass, go: () => (pass(), open()) };
}

function msgHTML([ts, uid, who, t, ap, body]) {
  return `<article class="msg${uid === state.self ? ' own' : ''}" id="m-${esc(ts)}"><time class="time" title="Today at ${t} ${ap}">${t}<span class="ampm">${ap}</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
}
const chanMsg = ([ts, , who, t, ap, body]) => `<article class="msg" id="c-${esc(ts)}"><time class="time">${t}<span class="ampm">${ap}</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
const parts = {
  'channel-head': () => (state.none ? '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>' : `<div class="head-in" data-title="#${esc(state.chan)}"><span class="chan"><span class="hash">#</span>${esc(state.chan)}</span></div>`),
  channel: () => (state.none ? '<div class="msgs" data-team="" data-thread=""><p class="empty">slk shows no conversation.</p></div>' : `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel)}/"><div class="day" id="cd-1.0">Today</div>${chanMsg(state.msgs[0])}</div>`),
  'channel-box': () => (state.none ? '<div data-thread=""></div>' : `<div data-team="${state.team}" data-thread="${esc(state.channel)}/" data-draft="" data-blocked="" data-placeholder="Message #${esc(state.chan)}"></div>`),
  head: () => `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0][2])}</span><span class="count">1 reply</span></div>`,
  thread: () => (!state.open ? '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk.</p></div>' : `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map(msgHTML).join('') + '</div>'),
  box: () => `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`,
  list: () => fs.readFileSync(path.join(fixture('list'), 'list-c1.html'), 'utf8'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};

const posts = [];
let answer = { status: 202, body: '' };
const slk = await stub({
  part: (n) => parts[n]?.(),
  action: (body, res, req) => {
    posts.push({ origin: req.headers.origin, type: req.headers['content-type'], body });
    res.statusCode = answer.status;
    res.end(answer.body);
  },
  other: (name, req, res) => {
    if (name !== 'search') return false;
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.end();
      return true;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      const b = JSON.parse(body);
      asked.push(b.query);
      await answerGate;
      searches.push({ ...b, origin: req.headers.origin, type: req.headers['content-type'] });
      const a = searchAnswer;
      searchAnswer = null;
      if (a) {
        res.statusCode = a.status;
        res.setHeader('Content-Type', a.status === 200 ? 'application/json' : 'text/plain');
        return res.end(a.body);
      }
      const found = b.query.includes('nothing') ? [] : hits;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ team: state.team, total: found.length ? 27 : 0, count: found.length, html: `<div class="hits">${found.map(hitHTML).join('')}</div>` }));
    });
    return true;
  },
  parts: ['head', 'thread', 'box', 'channel-head', 'channel', 'channel-box', 'list', 'outcomes'],
  answersMovers: true, // each open-search-result is answered by the check, in its outcomes
});

// ---------- headless Chrome ----------
const tab = await browser({ width: 760, height: 900 });
const { js, type, mouse, shot, size } = tab;
const key = tab.key;
const settle = () => sleep(250);
// until waits for what the check goes on from, as long as it takes up to
// ms: a row then judges the state, never how soon it came.
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await fn()) return true;
  return false;
};
// A slowed machine: SEARCH_SLOW_MS waits that long at each step of the
// rows about a search that still runs, where the check goes on or reads
// the page while slk's answer is out. No row depends on it: the stub
// keeps that answer (keepAnswers) until the check has read what it came for.
const slow = () => sleep(+process.env.SEARCH_SLOW_MS || 0);
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
// The view is the page's own, in the conversation column (views.js):
// its header and body are in the document only while it shows.
const S = () => js(`(() => {
  const h = document.querySelector('#col-chan .vhead .search-head');
  const v = document.querySelector('#col-chan .vin .search-in');
  const col = document.getElementById('col-chan');
  const r = col.getBoundingClientRect();
  const seen = (el) => !!el && el.getClientRects().length > 0;
  return {
    open: document.getElementById('frame').classList.contains('covered') && seen(h) && seen(v),
    focused: !!h && document.activeElement === h.querySelector('input'),
    value: h?.querySelector('input').value ?? '',
    count: h?.querySelector('.count').textContent ?? '',
    note: v?.querySelector('.search-note').textContent ?? '',
    hits: [...(v?.querySelectorAll('.hit') || [])].map((x) => x.dataset.channel + '/' + x.dataset.ts),
    at: v?.querySelector('.hit.at')?.id || '',
    where: [...(v?.querySelectorAll('.hit .where') || [])].map((w) => w.textContent),
    marks: [...(v?.querySelectorAll('.hit mark') || [])].map((m) => m.textContent),
    hitNotes: [...(v?.querySelectorAll('.hit .note') || [])].map((n) => n.textContent),
    hint: v?.querySelector('.search-hint').textContent ?? '',
    left: Math.round(r.left), width: Math.round(r.width),
    thread: seen(document.getElementById('col-main')),
    current: (() => { const c = document.querySelector('#list .lrow[aria-current]'); return c ? getComputedStyle(c).backgroundColor : 'none'; })(),
  };
})()`);
const sent = (type) => posts.filter((p) => p.body.type === type);

await tab.open(slk.url);

// ---------- Ctrl+F opens it ----------
await tab.click('#m-1\\.0 .body p');
await key('f', { ctrl: true });
await settle();
let s = await S();
check('Ctrl+F opens search with the cursor in an empty field', s.open && s.focused && s.value === '' && s.hits.length === 0, s);
// P1.5: under 900 px the t3 look's Slack view shows the 200 px sidebar
// and the keyboard's column alone (spec 8): the list goes with the thread.
const narrowSlack = await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'");
const listShown = await js("document.getElementById('list').getClientRects().length > 0");
check(`it shows in the conversation column, which takes the open thread's place under 1280px, and the list ${narrowSlack ? 'goes' : 'stays'}`, s.left === 200 && s.width === 560 && !s.thread && listShown !== narrowSlack, { ...s, listShown });
check('while it shows, the list marks no row current: the column shows none of them', s.current === 'rgba(0, 0, 0, 0)', s);
check('the key line names Search, Tab by the other scope\'s button, and Back', JSON.stringify(await keyline()) === JSON.stringify(['↵ Search', 'Tab #kiosk-app', 'Esc Back']), await keyline());
check('one grey line names the words that narrow a search', s.hint.startsWith('Narrow a search with from:@name, in:#channel'), s);
check('opening sent slk nothing', posts.length === 0 && searches.length === 0, { posts, searches });

// ---------- typing, then Enter ----------
await type('rentals in:#kiosk-app');
await settle();
check('typing searches nothing', searches.length === 0, searches);
let na = asked.length;
let kept = keepAnswers();
await key('Enter');
await until(() => asked.length === na + 1); // the stub has the search, and keeps its answer
await slow();
check('Enter says it is searching', (await S()).count === 'Searching…', await S());
await key('Enter');
await settle(); // a second search, were one sent, has reached the stub
kept.go();
await until(async () => searches.length > 0 && (await S()).count !== 'Searching…');
check('Enter searches once, with the query as typed, filters and all, for the workspace, as JSON from the page; a second Enter while it runs does not search again', searches.length === 1 && searches[0].query === 'rentals in:#kiosk-app' && searches[0].team === 'T1' && searches[0].type === 'application/json' && searches[0].origin === new URL(slk.url).origin, searches);
s = await S();
check('the results show as messages under where and when each was, with the matched words marked', JSON.stringify(s.hits) === JSON.stringify(['C1/10.0', 'C2/11.5', 'D1/12.0']) && JSON.stringify(s.where) === JSON.stringify(['# kiosk-app · Thursday, December 3rd', '# launch-checklist · Thursday, December 3rd · in a thread', 'Direct message with Mei-Lin Castell · Yesterday']) && s.marks.length === 3, s);
check('the count says how many of how many', s.count === '3 of 27 results', s);
check('the first result is the keyboard\'s', s.at === 's-0', s);
check('the key line names Move, Open the message, Tab by the other scope\'s button, and Back', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Open the message', 'Tab #kiosk-app', 'Esc Back']), await keyline());
check('searching sent slk no action', posts.length === 0, posts);
await shot('760-search.png');

// ---------- moving ----------
await key('ArrowDown');
await key('n', { ctrl: true });
check('↓ and Ctrl+N move down, and stop at the last', (await S()).at === 's-2', await S());
await key('k', { ctrl: true });
await key('p', { ctrl: true });
check('Ctrl+K and Ctrl+P move up', (await S()).at === 's-0', await S());
await key('j', { ctrl: true });
check('Ctrl+J moves down', (await S()).at === 's-1', await S());

// ---------- Enter on a result ----------
await key('Enter');
await settle();
let p = sent('open-search-result').at(-1);
check('Enter on a result posts open-search-result naming the workspace, the conversation, the message and its thread', p?.body.team === 'T1' && p.body.channel === 'C2' && p.body.message === '11.5' && p.body.thread === '11.0' && p.body.name === 'launch-checklist' && p.type === 'application/json', p);
check('... and the view stays until slk answers', (await S()).open, await S());
const busy = 'slk is editing a message. Finish or cancel the edit there first.';
state.outcomes.push([p.body.id, 'refused', busy]);
slk.push('outcomes');
await settle();
s = await S();
check('a refusal says why under that result, and the view stays', s.open && JSON.stringify(s.hitNotes) === JSON.stringify([busy]), s);
await shot('760-search-refused.png');
// Opening a result moves the keys, but slk refused it in its own commit
// with its place as it was: the keys stay in the view (page.js, settles).
check('... and, slk\'s place as it was, holds nothing', !(await tab.js('slk.holding()')), await keyline());
answer = { status: 503, body: 'slk is busy. Try again in a moment.' };
await key('Enter');
await settle();
check('a refused POST says why, in place of the last note', JSON.stringify((await S()).hitNotes) === JSON.stringify(['slk is busy. Try again in a moment.']), await S());
await tab.endHold();
answer = { status: 202, body: '' };
await key('Enter');
await settle();
p = sent('open-search-result').at(-1);
state.outcomes.push([p.body.id, 'done', '']);
slk.push('outcomes');
await settle();
s = await S();
check('slk went to it: the view closes and the keys come back', !s.open && !s.focused, s);

// ---------- a click on a result ----------
await key('f', { ctrl: true });
await type('rentals');
await key('Enter');
await settle();
await tab.click('#s-2 .body p');
await settle();
p = sent('open-search-result').at(-1);
check('a click on a result posts it, and the cursor stays in the field', p?.body.channel === 'D1' && p.body.message === '12.0' && p.body.thread === '' && (await S()).focused && (await S()).at === 's-2', { p, s: await S() });
state.outcomes.push([p.body.id, 'failed', 'You are not in #launch-retro, so slk cannot open this message. Join it from Jump first.']);
slk.push('outcomes');
await settle();
check('a failure says why under it', (await S()).hitNotes[0]?.startsWith('You are not in #launch-retro'), await S());
await tab.endHold();

// ---------- typing again, failures, no results ----------
await type(' weekend');
await settle();
s = await S();
check('typing after results drops the keyboard\'s result: Enter will search again', s.at === '' && JSON.stringify(await keyline()) === JSON.stringify(['↵ Search', 'Tab #kiosk-app', 'Esc Back']), { s, k: await keyline() });
searchAnswer = { status: 200, body: JSON.stringify({ team: 'T1', total: 0, count: 0, html: '', error: 'Search failed: ratelimited' }) };
await key('Enter');
await settle();
s = await S();
check('a failed search says why and shows no results', s.note === 'Search failed: ratelimited' && s.hits.length === 0 && s.count === '', s);
searchAnswer = { status: 409, body: 'slk has switched to another workspace, so nothing was searched.' };
await key('Enter');
await settle();
check('a refused search says why', (await S()).note === 'slk has switched to another workspace, so nothing was searched.', await S());
await js(`(() => { const i = document.querySelector('#col-chan .search-head input'); i.value = 'nothing here'; i.dispatchEvent(new Event('input')); })()`);
await key('Enter');
await settle();
s = await S();
check('no results says so, naming the query', s.note === 'No messages match “nothing here”.' && s.count === '0 results', s);
check('every Enter that searched made one search, and only those', searches.length === 5, searches.map((x) => x.query));
// With no results there is nothing to move to or open: the key line
// offers Search and Back, as before the search, and Enter searches again.
check('with no results the key line offers Search and Back, not Move and Open the message', !(await keyline()).some((h) => /Move|Open the message/.test(h)) && (await keyline()).includes('↵ Search') && (await keyline()).at(-1) === 'Esc Back', await keyline());
await shot('760-search-none.png');
await key('Enter');
await settle();
check('... and Enter searches again', searches.length === 6 && searches.at(-1).query === 'nothing here' && (await S()).count === '0 results', searches.map((x) => x.query));
// A search is a place by its scope and the query it searched, and the
// banner names it by both (page.js, partsNow and namesOf).
{
  const field = (v) => js(`(() => { const i = document.querySelector('#col-chan .search-head input'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); })()`);
  const cover = async () => JSON.parse(await js('slk.keyboardAt()'))[0].cover || '';
  const a = await cover();
  await field('rentals');
  await key('Enter');
  await settle();
  const b = await cover();
  const named = await js('[slk.overColumn(), slk.coverQuery()]');
  check('a search is keyed by its scope and the query it searched, and named by both: "nothing here" and "rentals" are two places', a === 'cover search all "nothing here"' && b === 'cover search all "rentals"' && named[0] === 'Search all of Slack' && named[1] === 'rentals', { a, b, named });
  await field('nothing here');
  await key('Enter');
  await settle();
}

// ---------- another query sent while a search runs ----------
const setField = (v) => js(`(() => { const i = document.querySelector('#col-chan .search-head input'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); })()`);
const queries = () => searches.map((x) => x.query);
let ns = searches.length;
na = asked.length;
kept = keepAnswers();
await setField('rentals first');
await key('Enter');
await until(() => asked.length === na + 1);
await slow();
await setField('rentals second');
await key('Enter');
await until(async () => (await S()).note.includes('is next'));
await slow();
s = await S();
check('an Enter on another query while a search runs says the search runs and the query is next', s.count === 'Searching…' && s.note === 'Searching “rentals first”. “rentals second” is next.' && searches.length === ns, { s, q: queries().slice(ns) });
kept.go();
await until(async () => searches.length === ns + 2 && (await S()).count === '3 of 27 results');
s = await S();
check('... and once the first is answered, the next runs, and only its results show', JSON.stringify(queries().slice(ns)) === JSON.stringify(['rentals first', 'rentals second']) && s.count === '3 of 27 results' && s.at === 's-0' && s.note === '', { s, q: queries().slice(ns) });
await setField('rentals third');
s = await S();
check('typing after results names the query the results are for', s.count === '3 of 27 results for “rentals second”' && s.at === '', s);
ns = searches.length;
na = asked.length;
kept = keepAnswers();
await setField('rentals fourth');
await key('Enter');
await until(() => asked.length === na + 1);
await slow();
await setField('rentals fifth');
kept.go();
await until(async () => searches.length === ns + 1 && (await S()).count.includes('results'));
s = await S();
check('results that arrive under a field typed since, without Enter, name their query and are not the keyboard\'s', s.count === '3 of 27 results for “rentals fourth”' && s.at === '' && searches.length === ns + 1, { s, q: queries().slice(ns) });
// A query sent next, then typed on without Enter: the field no longer
// holds it, so it never runs, and the note naming it as next goes.
ns = searches.length;
na = asked.length;
kept = keepAnswers();
await setField('rentals sixth');
await key('Enter');
await until(() => asked.length === na + 1);
await slow();
await setField('rentals seventh');
await key('Enter');
await until(async () => (await S()).note.includes('is next'));
await slow();
await setField('rentals seventh and more');
kept.go();
await until(async () => searches.length === ns + 1 && (await S()).count.includes('results'));
await settle(); // a next search, were one sent, has reached the stub and been answered
s = await S();
check('a next query typed on since, without Enter, does not run, and no note still names it as next', s.note === '' && s.count === '3 of 27 results for “rentals sixth”' && JSON.stringify(queries().slice(ns)) === JSON.stringify(['rentals sixth']), { s, q: queries().slice(ns) });
// A late answer for a search left with Esc never lands in the next one:
// the stub keeps it until the next search's results show.
ns = searches.length;
na = asked.length;
kept = keepAnswers();
await setField('nothing slow');
await key('Enter');
await until(() => asked.length === na + 1);
await slow();
kept.pass();
await key('Escape');
await key('f', { ctrl: true });
await type('rentals');
await key('Enter');
await until(async () => (await S()).count === '3 of 27 results');
kept.go();
await until(() => queries().slice(ns).includes('nothing slow'));
await settle(); // the late answer has reached the page
s = await S();
check('an answer for a search left with Esc does not replace the next search\'s results', s.hits.length === 3 && s.note === '' && s.count === '3 of 27 results', s);
await setField('nothing here');
await key('Enter');
await settle();

// ---------- the keys under it, Esc, the list ----------
const selected = () => js(`[...document.querySelectorAll('.msg.sel')].map((e) => e.id).join()`);
const selBefore = await selected();
await tab.asReader(`document.activeElement.blur()`); // the reader's own click out of the field
await key('j');
await settle();
s = await S();
check('a column key with the cursor out of the field does nothing under the view and puts the cursor back', s.open && s.focused && s.value === 'nothing here' && (await selected()) === selBefore && selBefore === 'm-1.0', { s, selBefore, after: await selected() });
await setField('rentals');
const lineFocused = await keyline();
await tab.asReader(`document.activeElement.blur()`);
await settle();
check('with the cursor out of the field the key line is still search\'s', JSON.stringify(await keyline()) === JSON.stringify(lineFocused) && !(await S()).focused, { now: await keyline(), lineFocused });
ns = searches.length;
await key('Enter');
await settle();
check('... and its Enter searches', searches.length === ns + 1 && (await S()).focused && (await S()).hits.length === 3, { s: await S(), q: queries().slice(ns) });
await tab.asReader(`document.activeElement.blur()`);
await key('?');
await settle();
check('? opens All keys over search with the cursor out of the field', await js(`!document.querySelector('.allkeys').hidden`));
await key('Escape');
await tab.asReader(`document.activeElement.blur()`);
await key('p', { ctrl: true });
await settle();
check('... and Ctrl+P opens Jump', await js(`!document.querySelector('.jump-shade').hidden`));
await key('Escape');
await settle();
// The key line's "Ctrl+K Actions" is offered there, and the key does it
// (in the field Ctrl+K moves up, and the line does not offer it).
await tab.asReader(`document.activeElement.blur()`);
const offer = await js(`[...document.querySelectorAll('#keyline-right > button')].filter((b) => b.getClientRects().length).map((b) => b.textContent.replace(/\\s+/g, ' ').trim())`);
await key('k', { ctrl: true });
await settle();
const actions = { offer, top: await js(`slk.top()?.name || ''`), focused: (await S()).focused };
check('... and Ctrl+K, which the key line offers there ("Ctrl+K Actions"), opens the list of actions', offer.includes('Ctrl+K Actions') && actions.top === 'palette' && !actions.focused, actions);
if (actions.top) await key('Escape');
await tab.asReader(`document.activeElement.blur()`);
await settle();
check('... and both leave search open', (await S()).open, await S());
await key('Escape');
await settle();
s = await S();
check('Esc goes back to what slk shows: the open thread, and the list marks its conversation again', !s.open && s.thread && s.current !== 'rgba(0, 0, 0, 0)', s);
await key('f', { ctrl: true });
await settle();
check('Ctrl+F opens a new search, empty', (await S()).open && (await S()).value === '' && (await S()).hits.length === 0, await S());
// P1.5: there the column's "‹ Slack" button brings the list in.
if (narrowSlack) await tab.click('#col-chan .sl-back');
await tab.click('#list .lrow[data-id="C2"]');
await settle();
// P1.5: there the search stays in its column, which the list has taken.
const stays = narrowSlack ? await js("frameEl.classList.contains('covered') && !!document.querySelector('#col-chan .vhead .search-head')") : (await S()).open;
check('opening a conversation from the list sends it, and the search stays until slk moves', sent('open-conversation').length === 1 && stays, { s: await S(), n: sent('open-conversation').length });
// slk opens it as from its sidebar: the thread closes.
Object.assign(state, { channel: 'C2', chan: 'launch-checklist', open: false });
slk.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box');
await settle();
check('slk showing another conversation ends the search, as the page follows slk', !(await S()).open && (await js(`document.querySelector('#chan-head .chan')?.textContent`)) === '#launch-checklist', await S());
// It came after slk had answered the click (done), so it is slk's own
// move: the keys hold until he goes on.
await tab.endHold();
await key('Escape');
// Back to the thread in #kiosk-app for the rest.
Object.assign(state, { channel: 'C1', chan: 'kiosk-app', open: true });
slk.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box');
await settle();
await tab.endHold();

// ---------- All keys ----------
await tab.click('#m-1\\.0 .body p');
// slk closed the thread and opened it again without him: his click
// arrives in a part he has not approved since, and the keys hold.
await settle();
await tab.endHold();
await key('?');
await settle();
const all = await js(`[...document.querySelectorAll('.allkeys section')].find((s) => s.querySelector('h3').textContent === 'Move')?.textContent || ''`);
check('All keys lists Ctrl+F for search under Move', all.includes('Ctrl+F Search messages'), all);
await key('?');

// ---------- 1440 ----------
await size(1440, 900);
await key('f', { ctrl: true });
await type('rentals');
await key('Enter');
await settle();
s = await S();
// Beside the pinned sidebar (the t3 look, lib.mjs's stub serving a day
// of pinned threads) the column starts after it and the list, which is
// 13rem there (P1.5, picker.css).
const pinnedW = await js("document.getElementById('pinned').offsetWidth");
const listW = { slk: 232, t3: pinnedW ? 208 : 256 }[(await lookOf(tab)).look];
check('1440: the view takes the conversation column and the thread stays beside it', s.open && s.left === listW + pinnedW && s.width < 1440 - 232 - pinnedW && s.thread, { ...s, pinnedW });
await shot('1440-search.png');
await key('Escape');

// ---------- Shift+Tab in the field ----------
// At 1440 the control before the field is the pinned sidebar's, outside
// every column (the list's rows are no Tab stops).
// Shift+Tab switches the scope, as Tab does: the cursor stays in the
// field, and his own key never reads as slk moving.
const scope = () => js(`document.querySelector('#col-chan .sh-scope [aria-pressed="true"]')?.textContent || ''`);
const held = () => js(`(() => { const el = document.getElementById('held'); return slk.holding() ? el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 60) : ''; })()`);
await key('f', { ctrl: true });
await type('rentals');
await key('Enter');
await settle();
await key('Tab', { shift: true });
await settle();
s = await S();
check('Shift+Tab in the field switches the scope, as Tab does: the cursor stays in the field and nothing holds', s.open && s.focused && (await scope()) === '#kiosk-app' && !(await held()), { focused: s.focused, scope: await scope(), held: await held() });
await shot('1440-search-shift-tab.png');
await tab.endHold();
// The key line names Tab by the scope it goes to, and a click on the
// hint is the key.
check('in the conversation\'s scope the key line names Tab for all of Slack', JSON.stringify(await keyline()) === JSON.stringify(['↵ Search', 'Tab All of Slack', 'Esc Back']), await keyline());
await size(760, 600);
await shot('760x600-search-scope-here.png');
await size(1440, 900);
if ((await keyline()).includes('Tab All of Slack')) await tab.click('#hints > :nth-child(2)');
await settle();
check('... and a click on that hint switches the scope, the cursor still in the field', (await scope()) === 'All of Slack' && (await S()).focused && (await keyline()).some((h) => h.startsWith('Tab ')), { scope: await scope(), focused: (await S()).focused, keys: await keyline() });
// Searching all of Slack, the hint wears the label of the button it
// goes to, the conversation's name as the scope control shows it.
const hereLabel = await js(`document.querySelector('#col-chan .sh-scope [data-scope="here"]').textContent`);
check('searching all of Slack, Tab\'s hint reads as the scope button it goes to: Tab #kiosk-app', hereLabel === '#kiosk-app' && (await keyline()).includes(`Tab ${hereLabel}`) && !(await keyline()).includes('Tab This conversation'), { hereLabel, keys: await keyline() });
if ((await scope()) === 'All of Slack') await key('Tab', { shift: true });
if (!(await S()).focused) await tab.click('#col-chan .search-head input');
await key('Tab', { shift: true });
check('... and again switches it back', (await S()).focused && (await scope()) === 'All of Slack', { focused: (await S()).focused, scope: await scope() });
await tab.endHold();
await key('Escape');
await settle();
// With no conversation to search there is no scope to switch, and Tab
// and Shift+Tab are the browser's: his Shift+Tab takes the cursor out of
// the field to the control before it, the sidebar's where the list is
// hidden, outside every column. That is his own move, and holds nothing.
state.none = true;
slk.push('channel-head', 'channel', 'channel-box');
await settle();
await tab.endHold(); // slk left the conversation on its own
await key('f', { ctrl: true });
await type('rentals');
await key('Enter');
await settle();
const noScope = await keyline();
await shot('1440-search-no-conversation.png');
await key('Tab', { shift: true });
await settle();
s = await S();
const cursorAt = await js(`(() => { const a = document.activeElement; return a.closest('#held') ? 'banner' : a.closest('#list, #col-chan, #col-main') ? 'a column' : a === document.body ? 'body' : 'outside the columns'; })()`);
check('with no conversation to search, his Shift+Tab takes the cursor out of the field and holds nothing', s.open && !s.focused && !(await held()) && cursorAt !== 'banner', { focused: s.focused, cursorAt, held: await held() });
check('... and there the key line names no Tab: there is no other scope', JSON.stringify(noScope) === JSON.stringify(['↑↓ Move', '↵ Open the message', 'Esc Back']), noScope);
await tab.endHold();
if (cursorAt === 'outside the columns') {
  await key('ArrowDown');
  s = await S();
  check("... and his next key is the search view's: the cursor is back in the field, and ↓ moved to the next result", s.focused && s.at === 's-1' && !(await held()), { focused: s.focused, at: s.at, held: await held() });
  await tab.endHold();
}
// After a real move the same: slk closes the thread on its own under the
// same search, and the same Shift+Tab takes the cursor out of the field,
// the page saying nothing.
if (!(await S()).focused) await tab.click('#col-chan .search-head input');
state.open = false;
slk.push('head', 'thread', 'box');
await settle();
await key('Tab', { shift: true });
await settle();
s = await S();
check('after slk moved on its own the same Shift+Tab takes the cursor out of the field, and the page says nothing of slk moving', s.open && !s.focused && !(await held()) && !(await js("/Keys held|on its own/.test(document.body.innerText)")), { focused: s.focused, held: await held() });
await tab.endHold();
await key('Escape');
Object.assign(state, { none: false, open: true });
slk.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box');
await settle();
await tab.endHold();
await tab.click('#m-1\\.0 .body p');
await settle();
await tab.endHold();

const errs = tab.scriptErrors();
check('the page threw nothing', errs.length === 0, errs);
done();
