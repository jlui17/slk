// Search in the conversation (searchhere.js): `/` opens the search view
// in the conversation's scope, Tab and the scope's buttons switch it,
// Enter has slk search its cache, and the bar under the header follows
// slk's search, with n, N and Esc. Run on lib.mjs's stub and headless
// Chrome; every person and message is invented.
//
//   node tools/pagetest/searchhere.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const fold = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC').toLowerCase();

// The conversation's messages, newest first, as slk's cache holds them.
const msgs = [...fx('channel.html').matchAll(/<article class="msg[^"]*" id="c-([0-9.]+)".*?<div class="body">(.*?)<\/div>/g)]
  .map((m) => ({ ts: m[1], text: m[2].replace(/<[^>]+>/g, '') })).reverse();

// state.search is slk's search: { query, matches, idx }, or null.
const state = { outcomes: [], search: null, landing: 0, landed: '', place: 'T1 C1/', refuse: '' };
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>',
  thread: () => '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk.</p></div>',
  box: () => '<div data-thread=""></div>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  commands: () => '<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i></div>',
  'search-here': () => {
    const s = state.search;
    return s ? `<div data-place="${state.place}" data-query="${esc(s.query)}" data-terms="${esc(fold(s.query))}" data-index="${s.idx}" data-count="${s.matches.length}" data-ts="${s.matches[s.idx]}"></div>` : '';
  },
  landing: () => (state.landing ? `<div data-gen="${state.landing}" data-place="T1 C1/" data-ts="${state.landed}"></div>` : ''),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (state.refuse) {
      state.outcomes.push([b.id, 'refused', state.refuse]);
      return s.push('outcomes');
    }
    if (b.type === 'search-here') {
      const q = b.query.trim();
      const matches = q ? msgs.filter((m) => fold(m.text).includes(fold(q))).map((m) => m.ts) : [];
      state.search = matches.length ? { query: q, matches, idx: 0 } : null;
      if (state.search) {
        state.landing++;
        state.landed = matches[0];
      }
      state.outcomes.push([b.id, 'done']);
      return s.push('outcomes', 'search-here', 'landing');
    }
    if (b.type === 'search-step') {
      const sr = state.search;
      if (!sr || sr.query !== b.query || sr.idx !== b.from) {
        state.outcomes.push([b.id, 'refused', "slk's search moved on since the page showed it. Try again from where it is now."]);
        return s.push('outcomes');
      }
      sr.idx = (sr.idx + b.step + sr.matches.length) % sr.matches.length;
      state.landing++;
      state.landed = sr.matches[sr.idx];
      state.outcomes.push([b.id, 'done']);
      return s.push('outcomes', 'search-here', 'landing');
    }
    state.outcomes.push([b.id, 'done']);
    s.push('outcomes');
  },
});
const page = await browser({ width: 760, height: 900 });
const { js, shot, size } = page;
await page.open(s.url);
await sleep(600);

const posts = (type) => s.posts.filter((p) => p.type === type);
const last = (type) => posts(type).at(-1);
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const covered = () => js("!!document.querySelector('.search-in')?.isConnected && !!document.querySelector('.search-in').getClientRects().length");
const pressed = () => js("document.querySelector('.sh-scope [aria-pressed=true]')?.textContent || ''");
const bar = () => js("(() => { const b = document.querySelector('.sh-bar'); return b && b.getClientRects().length ? b.querySelector('.sh-q').textContent + ' ' + b.querySelector('.sh-at').textContent + ' ' + b.querySelector('.sh-note').textContent : ''; })()");
const sel = () => js("document.querySelector('#channel .msg.sel')?.id || ''");
const marked = () => js("CSS.highlights.get('slk-search-here') ? [...CSS.highlights.get('slk-search-here')].map((r) => r.toString()) : []");
const viewNote = () => js("document.querySelector('.search-note')?.textContent || ''");
await page.asReader("slk.focusColumn(document.getElementById('channel'))");

// ---------- scope ----------
await page.key('f', { ctrl: true });
check('Ctrl+F opens the search in all of Slack', await covered() && (await pressed()) === 'All of Slack', await pressed());
check('the scope names the conversation slk shows', (await js("document.querySelector('.sh-scope [data-scope=here]').textContent")) === '#kiosk-app');
await page.key('Tab');
check('Tab switches to this conversation', (await pressed()) === '#kiosk-app' && (await js('document.activeElement.placeholder')) === 'Search #kiosk-app', await pressed());
await page.key('Tab');
check('Tab switches back', (await pressed()) === 'All of Slack');
await page.click('.sh-scope [data-scope=here]');
check('a click on the scope switches it, and the field keeps the cursor', (await pressed()) === '#kiosk-app' && (await js("document.activeElement?.closest('.searchbar') !== null")));
await page.key('Escape');
check('Esc closes the view', !(await covered()));

// ---------- / and Enter ----------
// / has one meaning where the keyboard is, and the key line names it:
// search here in the conversation's column, the list's filter in the
// list (the thread's column, where it does nothing: frame.mjs).
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
await size(1440, 900);
const lines = {};
await page.asReader("slk.focusColumn(document.getElementById('channel'))");
lines.conversation = await hints();
await page.asReader("slk.list.enter()");
lines.list = await hints();
await page.asReader("slk.list.leave()");
const slashes = Object.fromEntries(Object.entries(lines).map(([k, l]) => [k, l.filter((h) => h.startsWith('/ '))]));
check('the key line names / for where the keyboard is: Search here in the conversation, Filter in the list', JSON.stringify(slashes) === JSON.stringify({ conversation: ['/ Search here'], list: ['/ Filter'] }), lines);
await size(760, 900);
await page.asReader("slk.focusColumn(document.getElementById('channel'))");
await page.key('/');
check('/ opens the search in this conversation', await covered() && (await pressed()) === '#kiosk-app', await pressed());
await shot('searchhere-view-760.png');
await page.type('THE');
await page.key('Enter');
check('Enter has slk search the conversation it shows', await until(() => posts('search-here').length === 1) && last('search-here').query === 'THE' && last('search-here').team === 'T1' && last('search-here').channel === 'C1' && last('search-here').thread === '', posts('search-here'));
check('Workspace search is not asked', s.gets?.search === undefined && !s.posts.some((p) => p.type === 'search'));
check('once slk found it, the view closes', await until(async () => !(await covered())));
check('the bar says the query and the match', await until(async () => (await bar()).startsWith('“THE” 1 of 4')), await bar());
check('the page selects the newest match', await until(async () => (await sel()) === `c-${state.search.matches[0]}`) && state.search.matches[0] === msgs[0].ts, await sel());
// While slk holds the search, the key line names n, N and Esc: they act.
const held = await hints();
check('while slk holds the search, the key line names n, N and Esc', held.includes('n Older') && held.includes('N Newer') && held.includes('Esc End search'), held);
const m = await marked();
check("the query's words are marked, case and all", m.length >= 4 && m.every((x) => fold(x) === 'the'), m);
await shot('searchhere-bar-760.png');

// ---------- n, N and the bar ----------
await page.key('n');
check('n asks for the next older match from the one shown', await until(() => posts('search-step').length === 1) && last('search-step').step === 1 && last('search-step').from === 0 && last('search-step').query === 'THE', posts('search-step'));
check('the bar and the selection follow', await until(async () => (await bar()).startsWith('“THE” 2 of 4') && (await sel()) === `c-${state.search.matches[1]}`), [await bar(), await sel()]);
await page.key('N', { shift: true });
await until(async () => (await bar()).startsWith('“THE” 1 of 4'));
await page.key('N', { shift: true });
check('N past the newest wraps, and says so', await until(async () => (await bar()) === '“THE” 4 of 4 Search wrapped'), await bar());
await page.click('.sh-btn[data-step="1"]');
check('the bar\'s ↓ steps to the older match', await until(async () => (await bar()).startsWith('“THE” 1 of 4')), await bar());

state.search.idx = 2; // slk's n moved on in the terminal, and the page has not heard yet
await page.key('n');
check('a step from a match slk left is refused, and says why in the bar', await until(async () => (await bar()).includes('moved on')), await bar());
s.push('search-here');
check('the bar shows where slk is', await until(async () => (await bar()).startsWith('“THE” 3 of 4')), await bar());
await page.endHold(); // slk refusing his step holds the keys until he goes on

// ---------- the thread column and the list ----------
const before = posts('search-step').length;
// h, his key to the list, with the cursor still on the search bar's
// button: the keyboard goes to the list and the cursor lets go of the
// button (page.js, letGoOutside), so it does not take his keys back.
await page.key('h');
await page.key('n');
// P1.5: in the t3 look's Slack view n in the list opens the picker (New
// thread); Esc there pins nothing and goes back.
if (await js("frameEl.dataset.view === 'pick'")) await page.key('Escape');
await page.asReader("(slk.list.leave(), slk.focusColumn(document.getElementById('channel')))");
check('n in the list does nothing', posts('search-step').length === before);

// ---------- Esc ends it ----------
await page.key('Escape');
check('Esc asks slk to end the search', await until(() => last('search-here').query === ''), last('search-here'));
check('the bar goes, and the marks', await until(async () => (await bar()) === '' && (await marked()).length === 0), [await bar(), await marked()]);

// ---------- no match, a refusal ----------
await page.key('/');
await page.type('zebra');
await page.key('Enter');
check('no match keeps the view open and says so', await until(async () => (await viewNote()) === 'No messages in #kiosk-app match “zebra”.') && await covered(), await viewNote());
state.refuse = 'slk has a prompt or picker open. Close it there first.';
await page.key('Enter');
check('a refusal says why in the view', await until(async () => (await viewNote()).includes('prompt or picker')) && await covered(), await viewNote());
state.refuse = '';
await page.endHold(); // slk refusing his search holds the keys until he goes on
await page.key('Escape');

// ---------- slk's own search, for another place ----------
state.search = { query: 'map', matches: [msgs[0].ts], idx: 0 };
state.place = 'T1 C9/';
s.push('search-here');
await sleep(200);
check("a search of another conversation's shows no bar", (await bar()) === '', await bar());
state.place = 'T1 C1/';
state.search = { query: 'Harbor Loop labels at small sizes, the long way round, and then some more words besides', matches: [msgs[0].ts], idx: 0 };
s.push('search-here');
check("slk's own search shows in the bar", await until(async () => (await bar()).startsWith('“Harbor')), await bar());

// ---------- All keys ----------
await page.key('?');
const all = await js("[...document.querySelectorAll('.allkeys section')].map((g) => g.querySelector('h3').textContent + ': ' + [...g.querySelectorAll('.row')].map((r) => r.textContent).join(' | '))");
check('All keys lists the search keys', all.some((g) => g.startsWith('Search in the conversation') && g.includes('/') && g.includes('Older match') && g.includes('Tab')), all);
check('All keys lists the pins keys', all.some((g) => g.startsWith('Pins and bookmarks') && g.includes('Pins of the conversation')), all);
await page.key('Escape');

// ---------- widths ----------
for (const w of [600, 1440]) {
  await size(w, 900);
  await sleep(150);
  const over = await js(`(() => {
    const b = document.querySelector('.sh-bar').getBoundingClientRect();
    return [...document.querySelectorAll('.sh-bar > *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > b.right + 1 || r.left < b.left - 1); }).map((el) => el.className);
  })()`);
  check(`a long query stays in the bar at ${w}px`, over.length === 0, over);
  await shot(`searchhere-bar-${w}.png`);
}
await page.key('/');
await shot('searchhere-view-1440.png');
await page.key('Escape');

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
