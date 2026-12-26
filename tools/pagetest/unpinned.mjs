// Threads the sidebar lists without a pin, in the t3 look (docs/fork.md,
// "Open threads show in the sidebar"): t in the Slack view shows the
// open thread in the thread view and its row is in the sidebar at once,
// under "Not pinned", before slk answers; t again goes back to the Slack
// view and the row stays. f pins it where it is and unpins it back; q
// closes it and its row leaves at once, with a notice whose Undo brings
// it back. The row has Pin and Close thread, and takes Enter, f and q,
// not e, w, T or s. A Claude Code session needs a pin: a start on a
// listed thread (his first message, or the follow) and his message to
// its stopped session pin it, and the notice says so with Undo; the unpin
// that lists a thread again stops its session, so a row under "Not
// pinned" never says a session's word.
//
// What he opens from the thread view lands where he sees it: a Slack
// link's thread fills the view with its row at once ("Opening…"), the
// linked message selected, so i writes; a linked message with no thread,
// and a conversation from Jump, show in the Slack view. A link pasted
// with the cursor in no field opens Jump holding it.
//
// The parts are slk's own (fixture/unpinned, written by internal/ui's
// TestUnpinnedFixtures, fixture/threadstate for the thread before it is
// listed and the day's pinned threads, and fixture/session for the
// Claude Code panel of the same thread). The stand-in answers each
// request after state.wait ms, so a row says what the page drew before
// slk's answer. Every name is invented.
//
//   tools/page-test.sh --lanes 1 unpinned
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const fx = (dir, st, n) => fs.readFileSync(fixture(dir, st, `${n}.html`), 'utf8');
const OPEN = fx('threadstate', 'not-pinned', 'thread-state').match(/data-thread="([^"]*)"/)[1];
const [CH, TS] = OPEN.split('/');
const TITLE = 'Kiosk receipt layout';
if (fx('unpinned', 'listed', 'thread-state').match(/data-thread="([^"]*)"/)[1] !== OPEN) throw new Error('fixture/unpinned: listed is not the thread of fixture/threadstate/not-pinned');
const FERRY = fx('unpinned', 'five', 'pinned').match(/data-unpinned data-key="(C10\/[^"]*)"/)[1];

// ---------- this check's channel ----------

// The conversation the thread is in: its root among other messages, so
// the Slack view has the thread at the right of something.
const BEFORE = '1796831000.000100';
const AFTER = '1796839900.000100';
const rootOf = (html) => html.match(/<article class="msg" id="m-[\d.]+"[^>]*>[\s\S]*?<\/article>/)[0];
const openRoot = rootOf(fx('threadstate', 'not-pinned', 'thread')).replace(`id="m-${TS}"`, `id="c-${TS}"`).replace('</div></div></article>', '<button type="button" class="replies"><span>5 replies</span></button></div></div></article>');
const msg = (t, who, text, replies) => `<article class="msg" id="c-${t}"><time class="time" title="Today">${t === BEFORE ? '8:10' : '9:58'}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body"><p>${text}</p>${replies ? `<button type="button" class="replies"><span>${replies}</span></button>` : ''}</div></div></article>`;
const DOCKS = ['Harbor Loop', 'Dockside', 'Lighthouse Point', 'the ferry stop', 'the market'];
const older = Array.from({ length: 24 }, (_, i) => {
  const t = `${1796820000 + i * 300}.000100`;
  return `<article class="msg" id="c-${t}"><time class="time" title="Today">7:${String(10 + i).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Kiosk ${i + 1} at ${DOCKS[i % DOCKS.length]} is checked and charging.</p></div></div></article>`;
}).join('');
const channelHTML = `<div class="msgs" data-team="T1" data-thread="${CH}/"><div class="day" id="cd-${BEFORE}">Today</div>${older}${msg(BEFORE, 'Owen Pike', 'The rental kiosk shows yesterday\'s prices.', '2 replies')}${openRoot}${msg(AFTER, 'Rowan Ashby', 'Who has the spare kiosk keys this week?', '')}</div>`;

// ---------- the stand-in ----------

// slk's state is one fixture folder (state.fx): the sidebar and the open
// thread's parts. plan says, for a request's type, what slk shows after
// it (a folder), or the words it refuses with; a type with no plan is
// done and changes nothing. Each answer comes state.wait ms after the
// request, in one commit by it, as slk settles a request in the commit
// of the update that handled it. first says what slk shows as it takes
// a request it answers later, state.firstWait ms after the request: a
// start pins the thread at once and is answered when the session
// started.
// A plan that is a function sets what slk shows itself: the conversation
// (state.channel) and the message the page is to select (state.landing,
// { place, ts }, as slk's landing part names it).
const state = { fx: ['threadstate', 'not-pinned'], plan: {}, first: {}, firstWait: 0, wait: 0, outcomes: [], run: 0, read: false, channel: 'kiosk-app', landing: null, landed: 0 };
const slkParts = ['head', 'thread', 'box', 'thread-state', 'pinned', 'session'];
// The Claude Code panel slk draws for the open thread in a folder's
// state (fixture/session, the same thread): before a first session it
// reads the thread's options when he shows it (read-session-options),
// then draws them under the box. A session an unpin stopped is one slk
// can continue (ended).
const panels = { listed: 'reading', 'session-pinned': 'following', 'session-pin-undone': 'stopped', 'pinned-with-session': 'working', 'unpinned-in-place-session': 'ended' };
const panel = () => {
  const name = state.fx[0] === 'unpinned' ? panels[state.fx[1]] : '';
  return name ? fx('session', name === 'reading' && state.read ? 'prestart' : name, 'session') : '';
};
// A second conversation, which Jump opens, and Jump's one row for it.
const RENTALS = '1796830000.000100';
const rentalsHTML = `<div class="msgs" data-team="T1" data-thread="C10/"><div class="day" id="cd-${RENTALS}">Today</div>${msg(RENTALS, 'Priya Raman', 'Two loaner bikes came back without lights.', '')}</div>`;
// Its head, box and channel list, as slk draws them for it: the parts
// slk pushes together are one conversation's.
const only = (html, old, to) => {
  if (html.split(old).length !== 2) throw new Error(`fixture/merged/thread: ${old} is not there once`);
  return html.replace(old, to);
};
const rentalsParts = {
  'channel-head': base('channel-head').replaceAll('kiosk-app', 'rentals').replace(/<span class="topic"[\s\S]*?<\/span>/, ''),
  'channel-box': only(only(base('channel-box'), 'data-thread="C1/"', 'data-thread="C10/"'), 'Message #kiosk-app', 'Message #rentals'),
  list: only(base('list'), '<button type="button" class="lrow" tabindex="-1" data-id="C1" aria-current="page"><span class="g" aria-hidden="true">#</span><span class="nm">kiosk-app</span></button>',
    '<button type="button" class="lrow" tabindex="-1" data-id="C1"><span class="g" aria-hidden="true">#</span><span class="nm">kiosk-app</span></button><button type="button" class="lrow" tabindex="-1" data-id="C10" aria-current="page"><span class="g" aria-hidden="true">#</span><span class="nm">rentals</span></button>'),
};
const jumpRows = [{ id: 'C10', group: 'rest', unread: false, html: '<span class="g" aria-hidden="true"><svg class="i" viewBox="0 0 16 16"><path d="M6.2 2.5 4.8 13.5M11.2 2.5 9.8 13.5M2.8 6h10.9M2.3 10h10.9"/></svg></span><span class="nm">rentals</span>' }];
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => (state.channel === 'rentals' ? rentalsParts[n] : base(n))])),
  channel: () => (state.channel === 'rentals' ? rentalsHTML : channelHTML),
  landing: () => (state.landing ? `<div data-gen="${state.landed}" data-place="T1 ${state.landing.place}" data-ts="${state.landing.ts}"></div>` : ''),
  jump: () => '<i data-team="T1" data-gen="1" data-wait="300"></i>',
  ...Object.fromEntries(slkParts.map((n) => [n, () => (n === 'session' ? panel() : fx(...state.fx, n))])),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why)}</i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  answersMovers: true,
  // A first message that starts a session, and a message to one, are
  // answered here too, when this stand-in says (state.wait): slk answers
  // a start once the host did, after its pin shows.
  answersSends: true,
  other(name, req, res) {
    if (!name.startsWith('jump?')) return false;
    const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').toLowerCase();
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ team: 'T1', rows: jumpRows.filter((r) => r.html.includes(q)) }));
    return true;
  },
  action(b, res) {
    res.statusCode = 202;
    res.end();
    const to = state.plan[b.type];
    const run = state.run;
    const first = state.first[b.type];
    const showFirst = () => {
      if (run !== state.run) return;
      state.fx = first;
      s.push(...slkParts, { by: '' });
    };
    if (first && state.firstWait) setTimeout(showFirst, state.firstWait);
    else if (first) showFirst();
    setTimeout(() => {
      if (run !== state.run) return; // an answer to a page that is gone
      if (typeof to === 'string') {
        state.outcomes.push([b.id, 'refused', to]);
        s.push('outcomes', { by: b.id });
        return;
      }
      const read = b.type === 'read-session-options';
      if (read) state.read = true;
      const own = typeof to === 'function';
      if (own) to();
      else if (to) state.fx = to;
      state.outcomes.push([b.id, 'done', '']);
      s.push(...(to ? slkParts : read ? ['session'] : []), ...(own ? ['channel', 'landing', 'list', 'channel-head', 'channel-box'] : []), 'outcomes', { by: b.id });
    }, state.wait);
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
if ((await lookOf(page)).look !== 't3') {
  await page.key('e', { ctrl: true });
  for (const end = Date.now() + 3000; Date.now() < end && (await lookOf(page)).look !== 't3'; await sleep(40));
}
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const posts = (from, ...types) => s.posts.slice(from).filter((p) => types.includes(p.type));
const typesOf = (from) => s.posts.slice(from).map((p) => p.type).filter((t) => /thread|session/.test(t));

// at is what the page shows of the sidebar's "Not pinned" part, the view
// and the keyboard. A row is named by its key, with * when it is marked
// as the open thread's and ~ when the page drew it before slk listed it.
const at = () => js(`(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0;
  const rows = [...document.querySelectorAll('#pinned .pn-unpinned .pn-row')].filter(vis);
  const lab = document.querySelector('#pinned .pn-unlab');
  const sen = document.querySelector('.ts-row .ts-sentence');
  const toast = document.getElementById('pn-toast');
  return {
    view: frameEl.dataset.view,
    kb: slk.pinnedList.active() ? 'sidebar' : slk.list.active() ? 'list' : slk.col.id,
    kbRow: slk.pinnedList.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : '',
    label: vis(lab) ? lab.textContent : '',
    rows: rows.map((r) => r.dataset.key + (r.getAttribute('aria-current') === 'true' ? '*' : '') + ('early' in r.dataset ? '~' : '')),
    titles: rows.map((r) => r.querySelector('.ttl').textContent),
    words: rows.map((r) => r.querySelector('.st')?.textContent || '').join(''),
    ring: [...document.querySelectorAll('#pinned .pn-ring')].filter(vis).map((r) => r.dataset.key || r.className),
    headKeys: [...document.querySelectorAll('#head .ts-controls kbd, .ts-row kbd')].filter((k) => vis(k) && getComputedStyle(k).visibility !== 'hidden').map((k) => k.textContent),
    chanHead: document.getElementById('chan-head').innerText.replace(/\\s+/g, ' ').trim(),
    chanBox: document.querySelector('#col-chan textarea')?.getAttribute('aria-label') || '',
    listAt: [...document.querySelectorAll('#list .lrow[aria-current="page"] .nm')].map((n) => n.textContent).join(),
    waiting: [...document.querySelectorAll('#pinned .pn-row[data-waiting]')].filter(vis).map((r) => (r.closest('.pn-unpinned') ? 'unpinned:' : 'pinned:') + r.dataset.key),
    inPinned: [...document.querySelectorAll('#pinned .pn-list .pn-row')].filter(vis).filter((r) => r.dataset.key === ${JSON.stringify(OPEN)}).map((r) => r.getAttribute('aria-current') === 'true' ? 'marked' : 'there')[0] || '',
    current: [...document.querySelectorAll('#pinned [aria-current="true"]')].filter(vis).map((r) => r.dataset.key || 'nav:' + r.dataset.nav),
    thread: document.querySelector('#thread > .msgs')?.dataset.thread ?? '',
    threadShown: vis(thread.closest('.col')), channelShown: vis(channel.closest('.col')),
    sentence: vis(sen) ? sen.innerText.replace(/\\s+/g, ' ').trim() : '',
    sel: slk.selected()?.id || '',
    cursor: (() => { const f = document.activeElement; if (!f?.matches('input, textarea, [contenteditable]')) return ''; return f.closest('.jump-panel') ? 'jump' : f.closest('.col') === thread.closest('.col') ? 'thread box' : f.closest('.col') === channel.closest('.col') ? 'conversation box' : 'other'; })(),
    jump: (() => { const j = document.querySelector('.jump-shade'); return j.hidden ? '' : { field: j.querySelector('input').value, link: vis(j.querySelector('.jump-link .jump-open')), note: j.querySelector('.jump-note').textContent, signed: [...j.querySelectorAll('[aria-busy="true"].taken')].filter(vis).map((r) => r.querySelector('.nm').textContent), dim: [...j.querySelectorAll('.jump-row, .jump-open')].filter(vis).filter((r) => getComputedStyle(r).opacity !== '1').map((r) => r.querySelector('.nm').textContent) }; })(),
    conversation: document.querySelector('#channel > .msgs')?.dataset.thread ?? '',
    toast: vis(toast) ? toast.textContent.replace(/\\s+/g, ' ').trim() : '',
    undo: vis(toast?.querySelector('.pn-undo')),
    said: [...document.querySelectorAll('#keyline-right .toast, #toasts .toast')].filter(vis).map((t) => t.textContent.replace(/\\s+/g, ' ').trim()),
    zoom: document.querySelector('#head .zoom')?.getAttribute('aria-label') || '',
    zoomed: frameEl.classList.contains('thread-zoom'),
    hints: [...document.querySelectorAll('#hints > *')].filter(vis).map((h) => h.textContent.replace(/\\s+/g, ' ').trim()),
  };
})()`);

// start loads the page with slk in the state of a fixture folder, in the
// Slack view, with the plan of what slk shows after each request.
const start = async (fxOf, plan = {}, wait = 0) => {
  Object.assign(state, { fx: fxOf, plan, first: {}, firstWait: 0, wait, run: state.run + 1, read: false, channel: 'kiosk-app', landing: null });
  s.push(...slkParts, { by: '' }); // slk is in that state before the page loads: its place has moved by then
  await page.open(s.url);
  await until(() => js(`!!document.querySelector('#pinned .pn') && (document.querySelector('#thread > .msgs')?.dataset.thread ?? null) !== null`));
  await sleep(150);
  // His keys go into the thread and back, so he has seen both columns
  // of this load.
  for (const col of ['thread', 'channel']) await page.asReader(`(${col === 'thread' ? "!thread.firstElementChild?.dataset.thread || " : ''}slk.focusColumn(${col}), slk.keyline(), true)`);
};
// full is t from the Slack view, on a thread slk lists or has pinned
// already: the thread view. For a listed thread the page tells slk he
// opened it (show-thread-full), and full waits until slk took that, so
// what a row counts as sent after it is its own.
const full = async () => {
  const tells = await js(`(() => { const t = slk.threadState.thread(); return !!t && !t.pinned; })()`);
  const n = s.posts.length;
  await page.key('t');
  await until(async () => (await at()).view === 'thread');
  if (tells) await until(() => posts(n, 'show-thread-full').length === 1 && state.outcomes.some(([id]) => id === posts(n, 'show-thread-full')[0].id));
};
// answered waits until no row is drawn as waiting: slk's own rows stand.
const answered = () => until(async () => (await at()).waiting.length === 0);
// A picture is of the page at rest: a notice that is fading in has come.
const shot = async (name) => {
  await until(() => js(`(() => { const t = document.getElementById('pn-toast'); return !t?.getClientRects().length || getComputedStyle(t).opacity === '1'; })()`), 1000);
  return page.shot(`unpinned-${name}.png`);
};

// stillAt waits until a press on each of sels would act by the still
// rule, as a reader who looks at a control before he presses its key.
const stillAt = async (...sels) => {
  const points = await page.js(`${JSON.stringify(sels)}.map((sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length)).filter(Boolean).map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })`);
  if (points.length) await page.untilClickActs(...points);
};

// ---------- the part, as slk draws it ----------

await start(['unpinned', 'five']);
const geo = await js(`(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right) }; };
  const un = [...document.querySelectorAll('#pinned .pn-unpinned .pn-row')];
  const side = document.getElementById('pinned').getBoundingClientRect();
  return {
    labels: [...document.querySelectorAll('#pinned .pn-lab')].filter((l) => l.getClientRects().length).map((l) => ({ text: l.textContent, ...box(l) })),
    navBottom: Math.max(...[...document.querySelectorAll('#pinned .pn-nav')].map((n) => n.getBoundingClientRect().bottom)),
    rows: un.map(box), pinnedRow: box(document.querySelector('#pinned .pn-list .pn-row')), nav: box(document.querySelector('#pinned .pn-nav')),
    cut: un.filter((r) => r.getBoundingClientRect().right > side.right + 0.5 || r.querySelector('.ttl').getBoundingClientRect().right > r.getBoundingClientRect().right).length,
    long: (() => { const t = un[1].querySelector('.ttl'); return { cut: t.scrollWidth > t.clientWidth, shows: getComputedStyle(t).textOverflow, tip: un[1].title }; })(),
    wide: document.getElementById('pinned').scrollWidth - document.getElementById('pinned').clientWidth,
  };
})()`);
check('the sidebar lists the threads he opened and did not pin under the label "Not pinned", between the nav rows and "Pinned"',
  geo.labels.length === 2 && geo.labels[0].text === 'Not pinned' && geo.labels[1].text === 'Pinned' && geo.labels[0].top >= geo.navBottom
    && geo.rows.length === 5 && geo.rows[0].top >= geo.labels[0].bottom && geo.rows.at(-1).bottom <= geo.labels[1].top, geo);
check('a row listed without a pin is one line, the height of a nav row, where a pinned row has two lines or more: the two parts differ by shape, not by a colour',
  geo.rows.every((r) => r.h === geo.nav.h) && geo.pinnedRow.h >= geo.rows[0].h + 18, { rows: geo.rows.map((r) => r.h), nav: geo.nav.h, pinned: geo.pinnedRow.h });
check('a long title ends in an ellipsis inside its row, the row\'s tooltip has it whole, and nothing in the sidebar scrolls sideways',
  geo.cut === 0 && geo.long.cut && geo.long.shows === 'ellipsis' && geo.long.tip.startsWith('Ferry pass refunds for the cancelled Sunday sailing') && geo.wide === 0, geo.long);
let a = await at();
check('the row of the thread slk shows is marked as a pinned row is, and no other', a.rows.length === 5 && a.rows[0] === `${OPEN}*` && a.current.filter((k) => !k.startsWith('nav:')).join() === OPEN, a);
check('no row under "Not pinned" says a Claude Code session\'s word: a session needs a pin', a.words === '', a.words);
await shot('five');

// The row's two buttons, under the pointer.
await page.mouse(...(await js(`(() => { const r = document.querySelector('#pinned .pn-unpinned .pn-row:nth-child(3)').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; })()`)));
await sleep(200);
const acts = await js(`(() => {
  const row = document.querySelector('#pinned .pn-unpinned .pn-row:nth-child(3)');
  const r = row.getBoundingClientRect();
  return [...row.querySelectorAll('.pn-act')].map((b) => { const c = b.getBoundingClientRect(); return { act: b.dataset.act, title: b.title, shows: getComputedStyle(b).opacity === '1', inside: c.left >= r.left && c.right <= r.right && c.top >= r.top && c.bottom <= r.bottom, overTitle: row.querySelector('.ttl').getBoundingClientRect().right > c.left }; });
})()`);
check('under the pointer a row shows Pin and Close thread, named with their keys, inside the row and clear of its title',
  acts.length === 2 && acts[0].act === 'pin-thread-in-place' && acts[0].title === 'Pin (f)' && acts[1].act === 'close-unpinned-thread' && acts[1].title === 'Close thread (q)' && acts.every((b) => b.shows && b.inside && !b.overTitle), acts);
await shot('five-hover');

await start(['threadstate', 'not-pinned']);
a = await at();
check('with no thread listed the part is not there: no label, no row', a.label === '' && a.rows.length === 0, a);

// ---------- t: the thread view, and the row at once ----------

// slk answers 700 ms after each request: what shows before that is the
// page's own.
await start(['threadstate', 'not-pinned'], { 'show-thread-full': ['unpinned', 'listed'] }, 700);
let from = s.posts.length;
const t0 = Date.now();
await page.key('t');
a = await at();
const took = Date.now() - t0;
check(`t in the Slack view, on a thread that is not pinned, shows it in the thread view with its row in the sidebar at once, marked, before slk answers (seen ${took} ms after the key; slk answers at 700)`,
  took < 600 && a.view === 'thread' && a.label === 'Not pinned' && a.rows.join() === `${OPEN}*~` && a.titles.join() === TITLE && a.current.join() === OPEN && a.kb === 'thread' && a.threadShown && !a.channelShown && !a.zoomed, { took, ...a });
check('until slk lists it the thread\'s sentence says "Not pinned." and no more: its row is in the sidebar already', a.sentence === 'Not pinned.', a.sentence);
check('the row t draws is drawn as waiting until slk has listed the thread: the one sign of a row slk has not answered for', a.waiting.join() === `unpinned:${OPEN}`, a.waiting);
check('the page asks slk once to list the thread it shows in full', posts(from, 'show-thread-full').length === 1 && posts(from, 'show-thread-full')[0].channel === CH && posts(from, 'show-thread-full')[0].thread === TS, typesOf(from));
await shot('t-early');
await until(async () => (await at()).rows.join() === `${OPEN}*`);
a = await at();
check('slk\'s answer leaves one row for it, slk\'s own, still marked, and the thread\'s sentence says where it is',
  a.rows.join() === `${OPEN}*` && a.waiting.length === 0 && a.sentence === 'Not pinned. It stays in your sidebar until you close it q.' && a.view === 'thread' && a.kb === 'thread', a);
check('the sentence names the key that closes the thread as a key cap, and with the keyboard in the thread the head\'s buttons name theirs (s, f)',
  ['s', 'f', 'q'].every((k) => a.headKeys.includes(k)) && a.headKeys.length === 3, a.headKeys);
check('in the thread view the header\'s button and the key line say t goes back', a.zoom === 'Back to the columns' && a.hints.some((h) => h.includes('Leave full screen')), { zoom: a.zoom, hints: a.hints });
await shot('t-listed');

state.wait = 0;
from = s.posts.length;
await page.key('t');
a = await at();
check('t in the thread view goes back to the Slack view: the conversation with the thread at its right, the row still listed and marked, nothing sent',
  a.view === 'slack' && a.threadShown && a.channelShown && a.thread === OPEN && a.rows.join() === `${OPEN}*` && typesOf(from).length === 0 && a.zoom === 'Full screen' && !a.zoomed, { ...a, sent: typesOf(from) });
await shot('t-back');
await page.key('t');
a = await at();
await until(() => typesOf(from).length > 0, 1000);
check('t again shows the thread view on its row, which stays where it is, and tells slk he opened the thread again: that counts for which one a sixth pushes out',
  a.view === 'thread' && a.rows.join() === `${OPEN}*` && a.waiting.length === 0 && typesOf(from).join() === 'show-thread-full' && posts(from, 'show-thread-full')[0].thread === TS, { ...a, sent: typesOf(from) });

// slk refuses to list it.
await start(['threadstate', 'not-pinned'], { 'show-thread-full': 'slk has not read your pinned threads yet. Try again in a moment.' }, 300);
await page.key('t');
a = await at();
const early = a.rows.join();
await until(async () => (await at()).rows.length === 0);
a = await at();
check('when slk refuses to list the thread, the row the page drew goes and slk\'s words show', early === `${OPEN}*~` && a.rows.length === 0 && a.label === '' && a.said.some((t) => t.includes('slk has not read your pinned threads yet')), { early, ...a });

// A pinned thread has its row already.
await start(['unpinned', 'pinned']);
from = s.posts.length;
await page.key('t');
a = await at();
check('t on a pinned thread shows the thread view on its pinned row, and lists nothing', a.view === 'thread' && a.inPinned === 'marked' && a.rows.length === 0 && a.label === '' && typesOf(from).length === 0, { ...a, sent: typesOf(from) });

// ---------- f: pin in place, and unpin back ----------

await start(['unpinned', 'listed'], { 'pin-thread-in-place': ['unpinned', 'pinned'], 'unpin-thread': ['unpinned', 'unpinned-in-place'] });
await full();
from = s.posts.length;
state.wait = 700;
const f0 = Date.now();
await page.key('f');
a = await at();
const fTook = Date.now() - f0;
check(`f on a thread listed without a pin moves its row under "Pinned" at once, marked and drawn as waiting, before slk answers: the "Not pinned" part is gone and the head says "Not pinned." alone (seen ${fTook} ms after the key; slk answers at 700)`,
  fTook < 600 && a.waiting.join() === `pinned:${OPEN}` && a.inPinned === 'marked' && a.rows.length === 0 && a.label === '' && a.sentence === 'Not pinned.' && a.toast === '' && a.kb === 'thread', { fTook, ...a });
check('while the pin waits the key line names no f and the head\'s Pin shows no key cap: that key is the row\'s, and the row is on its way',
  a.hints.length > 0 && !a.hints.some((h) => /(^| )(Unpin|Pin)$/.test(h)) && !a.headKeys.includes('f'), { hints: a.hints, headKeys: a.headKeys });
await until(async () => (await at()).toast !== '');
state.wait = 0;
a = await at();
let sent = posts(from, 'pin-thread-in-place');
check('f on a thread listed without a pin pins it where it is: its row is under "Pinned", marked, the "Not pinned" part is gone, the thread stays open and the keyboard in it',
  sent.length === 1 && sent[0].thread === TS && a.inPinned === 'marked' && a.waiting.length === 0 && a.rows.length === 0 && a.label === '' && a.view === 'thread' && a.thread === OPEN && a.kb === 'thread', { sent, ...a });
check('the pin\'s notice offers Undo', a.undo && a.toast.includes('Pinned'), a.toast);
check('the row slk moved under "Pinned" has no ring: he is in the thread, its row is marked as the open thread\'s, and a ring is the keyboard\'s alone', a.ring.length === 0 && a.inPinned === 'marked' && a.kb === 'thread', a.ring);
await shot('pinned');
await stillAt('#head .ts-ctl[data-key="pin"]', '.pn-undo'); // he looks, then presses f
from = s.posts.length;
state.wait = 700;
const pinSaid = (await at()).toast;
const u0 = Date.now();
await page.key('f');
a = await at();
const uTook = Date.now() - u0;
check('the pin\'s notice goes as he unpins: "Pinned" is no longer so', pinSaid.includes('Pinned') && a.toast === '', { pinSaid, toast: a.toast });
check(`f again moves the row back under "Not pinned" at once, marked and drawn as waiting, and its row under "Pinned" is gone, before slk answers (seen ${uTook} ms after the key; slk answers at 700)`,
  uTook < 600 && a.waiting.join() === `unpinned:${OPEN}` && a.rows.join() === `${OPEN}*~` && a.label === 'Not pinned' && a.inPinned === '' && a.kb === 'thread', { uTook, ...a });
check('while the unpin waits the key line names no f, and the head\'s Unpin shows no key cap: that key is the row\'s, and the row is on its way',
  a.hints.length > 0 && !a.hints.some((h) => /(^| )(Unpin|Pin)$/.test(h)) && !a.headKeys.includes('f'), { hints: a.hints, headKeys: a.headKeys });
await until(async () => (await at()).toast.startsWith('Unpinned'));
state.wait = 0;
a = await at();
sent = posts(from, 'unpin-thread');
check('f again, in the thread view, unpins it and its row goes back under "Not pinned", still marked: the page says he is in it (stay)',
  sent.length === 1 && sent[0].stay === true && a.rows.join() === `${OPEN}*` && a.waiting.length === 0 && a.inPinned === '' && a.view === 'thread' && a.thread === OPEN && a.kb === 'thread', { sent, ...a });
check('the unpin\'s notice says what an unpin\'s says, with Undo, and rings no row', a.undo && a.toast.startsWith('Unpinned') && a.toast.includes(TITLE) && !a.toast.includes('session') && a.ring.length === 0, { toast: a.toast, ring: a.ring });
await shot('unpinned-in-place');

// slk refuses the pin: the row goes back where it was.
await start(['unpinned', 'listed'], { 'pin-thread-in-place': 'slk could not store the pin. Try again in a moment.' }, 300);
state.wait = 0;
await full();
state.wait = 300;
await page.key('f');
const refusedPin = (await at()).waiting.join();
await until(async () => (await at()).said.length > 0);
a = await at();
check('when slk refuses the pin the row is back under "Not pinned", marked, nothing is under "Pinned" for it, and slk\'s words show where a refused pin\'s do',
  refusedPin === `pinned:${OPEN}` && a.waiting.length === 0 && a.rows.join() === `${OPEN}*` && a.inPinned === '' && a.said.some((t) => t.includes('slk could not store the pin')) && a.sentence === 'Not pinned. It stays in your sidebar until you close it q.', { refusedPin, ...a });

// His first pin: with nothing pinned yet the pinned list says so, and
// those words go as the row the page draws shows there.
await start(['unpinned', 'listed-first'], { 'pin-thread-in-place': ['unpinned', 'pinned-first'] }, 700);
await full();
const nothingYet = () => js(`[...document.querySelectorAll('#pinned .pn-list .pn-first')].some((el) => el.getClientRects().length > 0)`);
const yetBefore = await nothingYet();
await stillAt('#head .ts-ctl[data-key="pin"]'); // he looks, then presses f
await page.key('f');
a = await at();
const yetPressed = await nothingYet();
await until(async () => (await at()).toast !== '');
check('with nothing pinned yet, f on a listed thread shows its row under "Pinned" in the press\'s own frame, and "Nothing pinned yet" goes with it',
  yetBefore && !yetPressed && a.waiting.join() === `pinned:${OPEN}` && a.inPinned === 'marked', { yetBefore, yetPressed, waiting: a.waiting, inPinned: a.inPinned });

// Only the row's own keys wait for slk: a pin in place moves nothing of
// slk's, so no other key waits for its answer.
await start(['unpinned', 'listed'], { 'pin-thread-in-place': ['unpinned', 'pinned'] });
await full();
await stillAt('#head .ts-ctl[data-key="pin"]'); // he looks, then presses f
from = s.posts.length;
state.wait = 4000;
await page.key('f');
await page.key('f');
await page.key('i');
a = await at();
check('while the pin waits for slk a second f sends nothing more, and i puts the cursor in the thread\'s box at once: only the row\'s own keys wait',
  a.waiting.join() === `pinned:${OPEN}` && posts(from, 'pin-thread-in-place').length === 1 && a.cursor === 'thread box', { sent: typesOf(from), ...a });
// The same for an unpin.
await start(['unpinned', 'pinned'], { 'unpin-thread': ['unpinned', 'unpinned-in-place'] });
await full();
await stillAt('#head .ts-ctl[data-key="pin"]'); // he looks, then presses f
from = s.posts.length;
state.wait = 4000;
await page.key('f');
await page.key('f');
await page.key('i');
a = await at();
check('while the row waits for slk a second f sends nothing more, and i puts the cursor in the thread\'s box at once: only the row\'s own keys wait',
  a.waiting.join() === `unpinned:${OPEN}` && posts(from, 'unpin-thread').length === 1 && a.cursor === 'thread box', { sent: typesOf(from), ...a });

// The keyboard on the waiting row.
await start(['unpinned', 'pinned'], { 'unpin-thread': ['unpinned', 'unpinned-in-place'] });
await full();
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(OPEN)}), slk.keyline(), true)`);
from = s.posts.length;
state.wait = 4000;
await page.key('f');
a = await at();
check('f on the row of the pinned thread he is in moves it under "Not pinned" at once, drawn as waiting, the keyboard with it, and the key line names no key of a row',
  a.waiting.join() === `unpinned:${OPEN}` && a.rows.join() === `${OPEN}*~` && a.inPinned === '' && a.kb === 'sidebar' && a.kbRow === OPEN && a.hints.some((h) => h.endsWith('Move')) && !a.hints.some((h) => /Open|Pin|Settle|Snooze|Close thread|Group/.test(h)), a);
for (const k of ['f', 'Enter', 'q']) await page.key(k);
await page.key('k');
const up = (await at()).kbRow;
await page.key('j');
a = await at();
check('a row drawn as waiting takes no key of a row (f, Enter and q on it send nothing more), and the keys that move the keyboard do not wait: k leaves it and j comes back',
  typesOf(from).join() === 'unpin-thread' && up !== '' && up !== OPEN && a.kbRow === OPEN && a.waiting.join() === `unpinned:${OPEN}`, { sent: typesOf(from), up, kbRow: a.kbRow, waiting: a.waiting });
await until(async () => (await at()).waiting.length === 0, 6000);
a = await at();
check('once slk answered, the keyboard is on slk\'s own row for the thread', a.kb === 'sidebar' && a.kbRow === OPEN && a.rows.join() === `${OPEN}*`, a);

// slk gives no answer: the wait has an end.
await start(['unpinned', 'pinned'], { 'unpin-thread': ['unpinned', 'unpinned-in-place'] });
await full();
await stillAt('#head .ts-ctl[data-key="pin"]'); // he looks, then presses f
from = s.posts.length;
state.wait = 14000;
const n0 = Date.now();
await page.key('f');
const unpinWaits = (await at()).waiting.join();
const gaveUp = await until(async () => (await at()).waiting.length === 0, 12500);
const nTook = Date.now() - n0;
a = await at();
await shot('no-answer');
await page.key('f');
await until(() => posts(from, 'unpin-thread').length === 2, 1500);
check(`when slk gives no answer the wait ends after ten seconds (${nTook} ms here): the row is back under "Pinned", marked, the key line says slk did not answer, and f is taken again`,
  unpinWaits === `unpinned:${OPEN}` && gaveUp && nTook > 9000 && a.inPinned === 'marked' && a.rows.length === 0 && a.said.some((t) => t.includes('slk did not answer')) && posts(from, 'unpin-thread').length === 2, { unpinWaits, gaveUp, nTook, sent: typesOf(from), ...a });

// q while the unpin waits: the close is the thread's, whichever part its
// row is drawn in.
await start(['unpinned', 'pinned'], { 'unpin-thread': ['unpinned', 'unpinned-in-place'], 'close-unpinned-thread': ['unpinned', 'unlisted'], 'close-thread': ['unpinned', 'closed'] });
await full();
await stillAt('#head .ts-ctl[data-key="pin"]'); // he looks, then presses f
from = s.posts.length;
state.wait = 700;
await page.key('f');
const unpinEarly = (await at()).rows.join();
await page.key('q');
a = await at();
check('q while the unpin of the thread he is in waits takes its row out at once: no row is left under "Not pinned" or under "Pinned"',
  unpinEarly === `${OPEN}*~` && a.rows.length === 0 && a.label === '' && a.inPinned === '', { unpinEarly, ...a });
await until(async () => (await at()).thread === '', 4000);
await until(async () => (await at()).toast !== '', 1500);
state.wait = 0;
a = await at();
check('slk is asked to unpin it, to take it out of the sidebar, then to close it, and once it answered the thread is closed, no row is left and the notice says Closed, with Undo',
  typesOf(from).join() === 'unpin-thread,close-unpinned-thread,close-thread' && a.thread === '' && a.rows.length === 0 && a.label === '' && a.inPinned === '' && a.toast.includes('Closed') && a.undo, { sent: typesOf(from), ...a });

// With a Claude Code session: the unpin stops it, as an unpin does.
await start(['unpinned', 'pinned-with-session'], { 'unpin-thread': ['unpinned', 'unpinned-in-place-session'] });
await full();
await stillAt('#head .ts-ctl[data-key="pin"]'); // he looks, then presses f
from = s.posts.length;
await page.key('f');
await until(async () => (await at()).toast.startsWith('Unpinned'));
a = await at();
sent = posts(from, 'unpin-thread');
check('f in the thread view on a pinned thread whose Claude Code session works unpins it, its row goes under "Not pinned" with no session word, and the notice says the session stopped, with Undo',
  sent.length === 1 && sent[0].stay === true && a.rows.join() === `${OPEN}*` && a.words === '' && a.inPinned === '' && a.undo && a.toast.includes('Unpinned. Its Claude Code session stopped.'), { sent, ...a });
await shot('unpinned-in-place-session');

// In the Slack view the unpin is today's: the thread leaves the sidebar.
await start(['unpinned', 'pinned'], { 'unpin-thread': ['threadstate', 'not-pinned'] });
await page.asReader('(slk.list.leave(), slk.focusColumn(thread), slk.keyline(), true)');
from = s.posts.length;
await page.key('f');
await until(() => posts(from, 'unpin-thread').length === 1);
sent = posts(from, 'unpin-thread');
check('f on a pinned thread in the Slack view unpins it as before: the page does not ask for its row to stay', sent.length === 1 && !('stay' in sent[0]), sent);

// f on a thread with no row in the sidebar (the Slack view, the thread
// open at the right, neither pinned nor listed): no row moves, so the
// header's Pin carries the page's sign, and f again sends nothing more.
await start(['threadstate', 'not-pinned'], { 'pin-thread-in-place': ['unpinned', 'pinned'] });
await page.asReader('(slk.list.leave(), slk.focusColumn(thread), slk.keyline(), true)');
await stillAt('#head .ts-ctl[data-key="pin"]');
const pinSigned = () => js(`[...document.querySelectorAll('#head .ts-ctl[data-key="pin"]')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('aria-busy') === 'true' && e.classList.contains('taken'))`);
from = s.posts.length;
state.wait = 1500;
const noRow = { before: await pinSigned() };
await page.key('f');
noRow.pressed = await pinSigned();
await sleep(300);
noRow.at300 = await pinSigned();
await page.key('f');
await sleep(200);
noRow.sent = typesOf(from);
await until(async () => (await at()).inPinned !== '');
await sleep(200);
state.wait = 0;
a = await at();
noRow.answered = await pinSigned();
check('f on a thread open in the Slack view that has no row in the sidebar, while slk is slow: the header\'s Pin carries the page\'s sign from the press, a second f sends nothing more, and when slk answers the sign is gone and the thread\'s row is under "Pinned"',
  noRow.before.join() === 'false' && noRow.pressed.join() === 'true' && noRow.at300.join() === 'true' && noRow.sent.join() === 'pin-thread-in-place' && noRow.answered.every((x) => !x) && a.inPinned !== '', { ...noRow, inPinned: a.inPinned, view: a.view });

// ---------- the row's keys and buttons ----------

// Another thread is open (a pinned one); the listed thread's row is not marked.
await start(['unpinned', 'listed-away'], { 'pin-thread-in-place': ['unpinned', 'pinned'] });
from = s.posts.length;
await page.click(`#pinned .pn-unpinned .pn-row[data-key="${OPEN}"] .ttl`);
await until(() => posts(from, 'open-pinned-thread').length === 1);
sent = posts(from, 'open-pinned-thread');
check('a click on a row listed without a pin asks slk to open its thread, as a pinned row\'s does', sent.length === 1 && sent[0].channel === CH && sent[0].thread === TS, typesOf(from));
await start(['unpinned', 'listed-away'], { 'pin-thread-in-place': ['unpinned', 'pinned'] });
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(OPEN)}), slk.keyline(), true)`);
a = await at();
check('with the keyboard on the row the key line names Open, Pin and Close thread, and no key of a pinned row',
  a.kb === 'sidebar' && a.kbRow === OPEN && ['Open', 'Pin', 'Close thread'].every((w) => a.hints.some((h) => h.endsWith(w))) && !a.hints.some((h) => /Settle|Snooze|Group|Unpin/.test(h)), a.hints);
check('with the keyboard on a sidebar row the head\'s buttons and the sentence show no key cap: f and q are the row\'s there, and a key the screen names twice with two effects reads as one',
  a.headKeys.length === 0 && a.hints.some((h) => h.endsWith('Pin')), { headKeys: a.headKeys, hints: a.hints });
await shot('row-keys');
from = s.posts.length;
for (const k of ['e', 'w', 'T', 's']) await page.key(k);
await sleep(150);
const menus = await js(`[...document.querySelectorAll('.pn-menu')].filter((m) => !m.hidden && m.getClientRects().length).length`);
a = await at();
check('e, w, T and s on the row do nothing: they are a pinned row\'s', typesOf(from).length === 0 && menus === 0 && a.kb === 'sidebar' && a.kbRow === OPEN && a.thread !== OPEN, { sent: typesOf(from), menus, ...a });
state.wait = 2000;
await page.key('f');
a = await at();
check('f on the row moves it under "Pinned" at once, drawn as waiting and not marked (another thread is open), and the keyboard goes with it',
  a.waiting.join() === `pinned:${OPEN}` && a.inPinned === 'there' && a.rows.length === 0 && a.kb === 'sidebar' && a.kbRow === OPEN && a.hints.some((h) => h.endsWith('Move')) && !a.hints.some((h) => /Open|Pin|Settle|Snooze|Close thread|Group/.test(h)), a);
await until(async () => { const x = await at(); return x.waiting.length === 0 && x.inPinned !== ''; });
state.wait = 0;
a = await at();
sent = posts(from, 'pin-thread-in-place');
check('f on the row pins its thread and opens nothing: the row is under "Pinned" and the keyboard is still on it',
  sent.length === 1 && sent[0].channel === CH && sent[0].thread === TS && typesOf(from).join() === 'pin-thread-in-place' && a.inPinned !== '' && a.rows.length === 0 && a.kb === 'sidebar' && a.kbRow === OPEN, { sent: typesOf(from), ...a });

await start(['unpinned', 'listed-away'], { 'pin-thread-in-place': ['unpinned', 'pinned'] });
from = s.posts.length;
await page.mouse(...(await js(`(() => { const r = document.querySelector('#pinned .pn-unpinned .pn-row').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; })()`)));
await sleep(350);
state.wait = 600;
await page.click('#pinned .pn-unpinned .pn-row .pn-act[data-act="pin-thread-in-place"]');
a = await at();
check('a click on the row\'s Pin moves the row under "Pinned" at once, drawn as waiting, as the key does', a.waiting.join() === `pinned:${OPEN}` && a.rows.length === 0, a);
await until(() => posts(from, 'pin-thread-in-place').length === 1);
await answered();
state.wait = 0;
check('a click on the row\'s Pin pins its thread and opens nothing', typesOf(from).join() === 'pin-thread-in-place' && posts(from, 'pin-thread-in-place')[0].thread === TS, typesOf(from));

// A press that comes twice. The page draws the row's move before slk
// answers, so the second press meets another screen than the first.
// twice is a double click on sel: its second press goes out at its
// moment, whatever lies under it by then (a press a check sends waits
// for the still time otherwise, lib.mjs, and would be a click of its
// own).
const twice = async (sel) => {
  const [x, y] = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  const m = (type, n) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: n });
  await m('mousePressed', 1);
  await m('mouseReleased', 1);
  await sleep(60);
  page.refusedPress('the second press of a double click comes at its moment');
  await m('mousePressed', 2);
  await m('mouseReleased', 2);
};
const underPointer = async () => {
  await page.mouse(...(await js(`(() => { const r = document.querySelector('#pinned .pn-unpinned .pn-row').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; })()`)));
  await stillAt('#pinned .pn-unpinned .pn-row .pn-act[data-act="pin-thread-in-place"]', '#pinned .pn-unpinned .pn-row .pn-act[data-act="close-unpinned-thread"]');
};
await start(['unpinned', 'listed-away'], { 'pin-thread-in-place': ['unpinned', 'pinned'] }, 600);
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(OPEN)}), slk.keyline(), true)`);
from = s.posts.length;
await page.key('f');
await page.key('f');
await answered();
await sleep(200);
a = await at();
check('f pressed twice on a row pins its thread once and does nothing else: the row it moved takes no f while it waits',
  typesOf(from).join() === 'pin-thread-in-place' && a.inPinned !== '' && a.rows.length === 0, { sent: typesOf(from), ...a });

await start(['unpinned', 'listed-away'], { 'pin-thread-in-place': ['unpinned', 'pinned'] }, 600);
await underPointer();
from = s.posts.length;
await twice('#pinned .pn-unpinned .pn-row .pn-act[data-act="pin-thread-in-place"]');
await until(() => posts(from, 'pin-thread-in-place').length === 1, 1500);
await answered();
await sleep(200);
a = await at();
check('a double click on a row\'s Pin pins its thread once: the second press, on what came under the pointer, is refused ("The page moved. Click again.") and opens no row',
  typesOf(from).join() === 'pin-thread-in-place' && a.rows.length === 0 && a.said.some((t) => t.includes('Click again')), { sent: typesOf(from), ...a });

await start(['unpinned', 'five'], { 'close-unpinned-thread': ['unpinned', 'five'] }, 600);
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(FERRY)}), slk.keyline(), true)`);
from = s.posts.length;
await page.key('q');
await page.key('q');
await sleep(200);
a = await at();
check('q pressed twice on a row closes that row alone: the second q, which came as the keyboard went to the row after it, closes nothing, and the key line says to look and press again',
  typesOf(from).join() === 'close-unpinned-thread' && posts(from, 'close-unpinned-thread')[0].channel === FERRY.split('/')[0] && a.rows.length === 4 && a.said.some((t) => t.includes('press again')), { sent: typesOf(from), rows: a.rows, said: a.said });

await start(['unpinned', 'five'], { 'close-unpinned-thread': ['unpinned', 'five'] }, 600);
await page.mouse(...(await js(`(() => { const r = document.querySelector('#pinned .pn-unpinned .pn-row[data-key=${JSON.stringify(FERRY)}]').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; })()`)));
await stillAt(`#pinned .pn-unpinned .pn-row[data-key="${FERRY}"] .pn-act[data-act="close-unpinned-thread"]`);
from = s.posts.length;
await twice(`#pinned .pn-unpinned .pn-row[data-key="${FERRY}"] .pn-act[data-act="close-unpinned-thread"]`);
await sleep(300);
a = await at();
check('a double click on a row\'s Close thread closes that row alone: the second press, on the row that came under the pointer, is refused ("The page moved. Click again.")',
  typesOf(from).join() === 'close-unpinned-thread' && a.rows.length === 4 && a.thread === OPEN && a.said.some((t) => t.includes('Click again')), { sent: typesOf(from), rows: a.rows, thread: a.thread, said: a.said });

// ---------- q: close, and the row leaves ----------

await start(['unpinned', 'listed'], { 'close-unpinned-thread': ['unpinned', 'unlisted'], 'close-thread': ['unpinned', 'closed'], 'undo-thread-move': ['unpinned', 'listed-none'] }, 700);
state.wait = 0;
await full();
state.wait = 700;
from = s.posts.length;
const q0 = Date.now();
await page.key('q');
a = await at();
const qTook = Date.now() - q0;
check('and the head says "Not pinned." alone at once: the row it said stays is gone', a.sentence === 'Not pinned.', a.sentence);
check('while the close waits for slk the key line names no key of the thread that is going (Pin, Follow with Claude Code, Reply, Close thread)', a.hints.length > 0 && !a.hints.some((h) => /Pin|Claude Code|Reply|Close thread/.test(h)), a.hints);
check('and the head\'s buttons show no key cap then: a key cap shows only where the key works', a.headKeys.length === 0, a.headKeys);
check(`q on a thread listed without a pin takes its row out at once, before slk answers (seen ${qTook} ms after the key; slk answers at 700)`, qTook < 600 && a.rows.length === 0 && a.label === '', { qTook, ...a });
await until(() => typesOf(from).length === 2, 1000);
check('the page asks slk to take the thread out of the sidebar, then to close it: the close moves slk\'s place, and comes second so slk refuses neither', typesOf(from).join() === 'close-unpinned-thread,close-thread' && posts(from, 'close-unpinned-thread')[0].thread === TS, typesOf(from));
await until(async () => (await at()).thread === '');
a = await at();
check('once slk answers the thread is closed, no row is left, the notice says Closed and offers Undo', a.thread === '' && a.rows.length === 0 && a.label === '' && a.toast.includes('Closed') && a.toast.includes(TITLE) && a.undo && a.view === 'thread', a);
await shot('closed');
state.wait = 0;
await stillAt('.pn-undo'); // he looks, then presses u
from = s.posts.length;
await page.key('u');
await until(async () => (await at()).rows.length === 1);
a = await at();
sent = posts(from, 'undo-thread-move');
check('u takes the close back: slk is asked to undo that move on that thread, and the row is listed again', sent.length === 1 && sent[0].thread === TS && sent[0].move === 73 && a.rows.join() === OPEN, { sent, ...a });

// The row's Close thread, on a row whose thread is not the open one.
await start(['unpinned', 'listed-away'], { 'close-unpinned-thread': ['unpinned', 'listed-away'] }, 600);
const away = (await at()).thread;
await page.mouse(...(await js(`(() => { const r = document.querySelector('#pinned .pn-unpinned .pn-row').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; })()`)));
await sleep(350);
from = s.posts.length;
await page.click('#pinned .pn-unpinned .pn-row .pn-act[data-act="close-unpinned-thread"]');
a = await at();
check('a click on Close thread of a row whose thread is not open takes the row out at once and asks slk for that alone: the open thread stays',
  a.rows.length === 0 && a.label === '' && typesOf(from).join() === 'close-unpinned-thread' && a.thread === away && away !== '' && away !== OPEN, { ...a, sent: typesOf(from) });
// slk kept it (the stand-in answers with the row still listed, as slk
// shows it when its write of the close failed): the row is back.
await until(async () => (await at()).rows.length === 1, 2000);
a = await at();
check('when slk answers with the thread still listed, its row shows again', a.rows.join() === OPEN, a);

// q with the keyboard on the row.
await start(['unpinned', 'five'], { 'close-unpinned-thread': ['unpinned', 'five'] }, 600);
await page.asReader(`(slk.pinnedList.enter(${JSON.stringify(FERRY)}), slk.keyline(), true)`);
from = s.posts.length;
await page.key('q');
a = await at();
check('q on a row in the sidebar takes that row out at once, asks slk for that alone, and the keyboard goes to the row after it',
  a.rows.length === 4 && !a.rows.some((r) => r.startsWith(FERRY)) && typesOf(from).join() === 'close-unpinned-thread' && posts(from, 'close-unpinned-thread')[0].channel === FERRY.split('/')[0] && a.kb === 'sidebar' && a.kbRow !== FERRY && a.kbRow !== '', { ...a, sent: typesOf(from) });

// q on a pinned thread is today's.
await start(['unpinned', 'pinned'], { 'close-thread': ['threadstate', 'none'] });
await full();
from = s.posts.length;
await page.key('q');
await until(async () => (await at()).thread === '');
a = await at();
check('q on a pinned thread closes it and asks nothing about the sidebar', typesOf(from).join() === 'close-thread' && a.thread === '', { sent: typesOf(from), ...a });

// ---------- s: a Claude Code session needs a pin ----------

// s on a listed thread shows the Claude Code panel a pinned thread has:
// the box, which takes his first message, over the thread's options.
// panelNow is what that panel shows.
const FOLLOW = '#session [data-action="start-session"][data-start="follow"]';
const panelNow = () => js(`(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const p = document.getElementById('session'), f = document.getElementById('session-box');
  return { shown: vis(p), cursor: document.activeElement === f, box: f.value, opts: [...p.querySelectorAll('.sp-opt')].filter(vis).length, follow: vis(p.querySelector('${FOLLOW}')),
    head: (p.querySelector('.sp-head')?.innerText || '').replace(/\\s+/g, ' ').trim() };
})()`);
const FIRST = 'Look at the kiosk bell';
await start(['unpinned', 'listed'], { 'undo-thread-move': ['unpinned', 'session-pin-undone'] });
state.first = { 'start-session': ['unpinned', 'session-pinned'] };
await full();
from = s.posts.length;
await page.key('s');
const boxShows = await until(async () => { const p = await panelNow(); return p.shown && p.opts > 0 && p.follow; });
a = await at();
let pn = await panelNow();
check('s on a thread listed without a pin shows the Claude Code panel with the cursor in its box, the thread\'s options and "Follow this thread": nothing starts, and the row stays under "Not pinned"',
  boxShows && pn.cursor && typesOf(from).join() === 'read-session-options' && a.rows.join() === `${OPEN}*` && a.inPinned === '', { boxShows, panel: pn, sent: typesOf(from), ...a });
await shot('session-prestart');
await page.type(FIRST);
await stillAt('#session .sp-opt'); // he reads the options, then presses Enter
state.wait = 1200;
state.firstWait = 400;
from = s.posts.length;
const s0 = Date.now();
await page.key('Enter');
const sPressed = await at();
const pnPressed = await panelNow();
await until(async () => { const x = await at(); return x.waiting.length === 0 && x.inPinned !== ''; }, 1000);
a = await at();
const sTook = Date.now() - s0;
sent = posts(from, 'start-session');
check('in the frame of his Enter the row is under "Pinned" already, dim and marked, and the "Not pinned" part is gone: the page draws the pin a start asks for, as it draws f\'s; and the panel says Starting',
  sPressed.waiting.join() === `pinned:${OPEN}` && sPressed.inPinned === 'marked' && sPressed.rows.length === 0 && sPressed.label === '' && sPressed.toast === '' && pnPressed.head.includes('Starting'), { ...sPressed, panel: pnPressed });
check(`his first message starts the session with his words, and the thread is pinned for it before the start is answered: its row is under "Pinned", marked, and the "Not pinned" part is gone (seen ${sTook} ms after the key; slk pins at 400 and answers the start at 1200)`,
  sTook < 1000 && a.waiting.length === 0 && sent.length === 1 && sent[0].channel === CH && sent[0].thread === TS && sent[0].text === FIRST && typesOf(from).join() === 'start-session' && a.inPinned === 'marked' && a.rows.length === 0 && a.label === '' && a.view === 'thread' && a.thread === OPEN, { sTook, sent: typesOf(from), ...a });
check('the notice says the thread was pinned for its Claude Code session, and offers Undo, and its row has no ring', a.undo && a.toast.includes('Pinned for its Claude Code session') && a.toast.includes(TITLE) && a.ring.length === 0, { toast: a.toast, ring: a.ring });
await shot('session-pinned');
await until(() => state.outcomes.some(([id, st]) => id === sent[0]?.id && st === 'done')); // slk answers the start
state.wait = 0;
await page.key('Escape'); // out of the box, to the panel's keys
await stillAt('.pn-undo'); // he looks, then presses u
from = s.posts.length;
await page.key('u');
await until(async () => (await at()).rows.length === 1);
a = await at();
sent = posts(from, 'undo-thread-move');
check('u takes that pin back: slk is asked to undo that move on that thread, and its row is under "Not pinned" again, marked, with no session word',
  sent.length === 1 && sent[0].thread === TS && sent[0].move === 75 && a.rows.join() === `${OPEN}*` && a.words === '' && a.inPinned === '', { sent, ...a });
await shot('session-pin-undone');

// "Follow this thread" starts a session too, and slk refuses this one:
// the row the page moved goes back where it was.
await start(['unpinned', 'listed'], { 'start-session': 'Join #kiosk-app first. slk gets no live news from a channel you have not joined.' });
await full();
await page.key('s');
await until(async () => (await panelNow()).follow);
await stillAt(FOLLOW, '#session .sp-opt'); // he reads the options, then presses the follow
state.wait = 900;
from = s.posts.length;
await page.click(FOLLOW);
const refusedStart = (await at()).waiting.join();
await until(async () => (await at()).said.length > 0);
a = await at();
pn = await panelNow();
sent = posts(from, 'start-session');
check('"Follow this thread" on a listed thread moves its row under "Pinned" in the press\'s own frame too; when slk refuses the start the row is back under "Not pinned", marked, nothing is under "Pinned" for it, slk\'s words show, and the follow is back',
  refusedStart === `pinned:${OPEN}` && a.waiting.length === 0 && a.rows.join() === `${OPEN}*` && a.inPinned === '' && a.said.some((t) => t.includes('Join #kiosk-app first')) && typesOf(from).join() === 'start-session' && sent.length === 1 && !('text' in sent[0]) && pn.follow,
  { refusedStart, sent: typesOf(from), panel: pn, ...a });
state.wait = 0;

// A row that waits for slk is not dragged: the order is slk's, and slk
// has no row for it yet (pinneddrag.js, rowAt). The row waits for a
// session's start here: while a pin's own request waits, no press of
// his reaches the sidebar at all.
await start(['unpinned', 'listed'], { 'start-session': 'Join #kiosk-app first. slk gets no live news from a channel you have not joined.' });
await full();
await page.key('s');
await until(async () => (await panelNow()).follow);
await stillAt(FOLLOW, '#session .sp-opt'); // he reads the options, then presses the follow
state.wait = 3000;
from = s.posts.length;
await page.click(FOLLOW);
await until(async () => (await at()).waiting.join() === `pinned:${OPEN}`);
const waitingAt = await js(`(() => { const r = document.querySelector('#pinned .pn-list .pn-row[data-waiting]')?.getBoundingClientRect(); return r ? [Math.round(r.left + 40), Math.round(r.top + 10)] : null; })()`);
let heldWaiting = { row: false };
if (waitingAt) {
  const [x, y] = waitingAt;
  await page.mouse(x, y);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 6; i++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y + i * 8, button: 'left', buttons: 1 });
    await sleep(20);
  }
  heldWaiting = await js(`({ row: true, waits: !!document.querySelector('#pinned .pn-list .pn-row[data-waiting]'), lifted: !!document.querySelector('#pinned .pn-lifted'), dragging: document.documentElement.classList.contains('pn-dragging'), chip: [...document.querySelectorAll('.pn-dragchip')].some((c) => !c.hidden) })`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: y + 48, button: 'left', buttons: 0, clickCount: 1 });
}
check('a row that waits for slk is not dragged: a press on it that moves lifts no row and shows no chip, and nothing but the start is sent',
  heldWaiting.row && heldWaiting.waits && !heldWaiting.lifted && !heldWaiting.dragging && !heldWaiting.chip && typesOf(from).join() === 'start-session', { ...heldWaiting, sent: typesOf(from) });
await until(async () => (await at()).waiting.length === 0, 6000);
state.wait = 0;

// His message to the stopped session of a listed thread continues it,
// and pins the thread as a start does.
await start(['unpinned', 'unpinned-in-place-session']);
state.first = { 'send-to-session': ['unpinned', 'session-pinned'] };
await full();
await until(() => js(`!!document.querySelector('#session [data-action="continue-session"]')?.getClientRects().length`));
await page.key('l');
await page.key('i');
await page.type('Try the other way');
await stillAt('#session .sp-opt'); // he reads what it resumes with, then presses Enter
state.wait = 1200;
state.firstWait = 400;
from = s.posts.length;
await page.key('Enter');
const wokePressed = await at();
await until(async () => { const x = await at(); return x.waiting.length === 0 && x.inPinned !== ''; }, 1000);
a = await at();
sent = posts(from, 'send-to-session');
check('his message to the stopped session of a listed thread continues it and pins the thread as a start does: in Enter\'s own frame its row is under "Pinned", dim and marked, and slk is asked once, with his words and what the session resumes with',
  wokePressed.waiting.join() === `pinned:${OPEN}` && wokePressed.inPinned === 'marked' && wokePressed.rows.length === 0 && sent.length === 1 && sent[0].text === 'Try the other way' && sent[0].shown === 'opus/high/auto/folder/on'
  && a.waiting.length === 0 && a.inPinned === 'marked' && a.rows.length === 0, { pressed: wokePressed, sent, ...a });
state.wait = 0;

// ---------- a Slack link, from the thread view ----------

// He is in the thread view on a pinned thread; the link names a reply of
// a thread that is neither pinned nor listed.
const AWAY = fx('unpinned', 'away', 'thread-state').match(/data-thread="([^"]*)"/)[1];
const REPLY = fx('unpinned', 'listed', 'thread').match(/id="m-(\d+\.\d+)"/g).at(-2).slice(6, -1);
const linkTo = (ts, thread) => `https://tidewater.slack.com/archives/${CH}/p${ts.replace('.', '')}${thread ? `?thread_ts=${thread}&cid=${CH}` : ''}`;
const lands = (fxOf, place, ts) => () => Object.assign(state, { fx: fxOf, landing: { place, ts }, landed: state.landed + 1 });
// jumpWith opens Jump and writes text in its field, as a paste into it
// does; the link's row has stood still when it returns.
const jumpWith = async (text) => {
  await page.key('p', { ctrl: true });
  await until(async () => (await at()).jump !== '');
  await page.type(text);
  await until(async () => (await at()).jump.link);
  await stillAt('.jump-link .jump-open');
};
// inThreadView is the page in the thread view on the pinned thread.
const inThreadView = async (plan, wait) => {
  await start(['unpinned', 'away'], plan, 0);
  await full();
  state.wait = wait;
};

await inThreadView({ 'open-slack-link': lands(['unpinned', 'listed'], OPEN, REPLY) }, 700);
await jumpWith(linkTo(REPLY, TS));
from = s.posts.length;
const l0 = Date.now();
await page.key('Enter');
a = await at();
const lTook = Date.now() - l0;
sent = posts(from, 'open-slack-link');
check(`a Slack link opened from the thread view shows a row for its thread at once, marked, saying "Opening…", before slk answers (seen ${lTook} ms after Enter; slk answers at 700)`,
  lTook < 600 && a.view === 'thread' && a.label === 'Not pinned' && a.rows.join() === `${OPEN}*~` && a.waiting.join() === `unpinned:${OPEN}` && a.titles.join() === 'Opening…' && a.current.join() === OPEN && a.thread === AWAY, { lTook, ...a });
check('the page tells slk it shows the thread view, so slk lists the thread the link opens (full)', sent.length === 1 && sent[0].full === true && sent[0].url === linkTo(REPLY, TS), sent);
const linkNamed = await until(async () => (await at()).hints.some((h) => h.endsWith('Stop waiting')), 500);
a = await at();
check('Jump shows the wait as the page shows every wait: the link\'s row carries the page\'s sign and is drawn as it was, and the key line names the wait ("Opening…") and Esc', linkNamed && a.jump.signed.join() === 'Open this Slack link' && a.jump.dim.length === 0 && a.hints.some((h) => h === 'Opening…'), { jump: a.jump, hints: a.hints });
await shot('link-opening');
await until(async () => (await at()).thread === OPEN);
a = await at();
check('once slk opened it the thread fills the view, its row is slk\'s own, marked, Jump is closed, and the linked reply is selected with his keys on it',
  a.view === 'thread' && a.thread === OPEN && a.rows.join() === `${OPEN}*` && a.titles.join() === TITLE && a.jump === '' && a.sel === `m-${REPLY}` && a.kb === 'thread', a);
await shot('link-landed');
await page.key('i');
a = await at();
check('i then writes in the thread\'s box: Enter and i from the link to the box', a.cursor === 'thread box' && a.thread === OPEN, a);
await page.key('Escape');

// The linked message has no thread: slk opens its conversation.
await inThreadView({ 'open-slack-link': lands(['threadstate', 'none'], `${CH}/`, BEFORE) }, 500);
await jumpWith(linkTo(BEFORE, ''));
from = s.posts.length;
await page.key('Enter');
const plainEarly = (await at()).rows.join();
await until(async () => (await at()).view === 'slack');
a = await at();
check('a link to a message that has no thread, opened from the thread view, shows the Slack view with that message selected and his keys on it: nothing opens out of sight, and no row is left',
  plainEarly === `${CH}/${BEFORE}*~` && a.view === 'slack' && a.channelShown && a.sel === `c-${BEFORE}` && a.kb === 'channel' && a.rows.length === 0 && a.label === '' && a.thread === '', { plainEarly, ...a });
await shot('link-plain');
await page.key('i');
a = await at();
check('i then writes in the conversation\'s box', a.cursor === 'conversation box', a);
await page.key('Escape');

// slk refuses the link.
await inThreadView({ 'open-slack-link': 'slk could not find that message.' }, 300);
await jumpWith(linkTo(REPLY, TS));
await page.key('Enter');
const refusedEarly = (await at()).rows.join();
await until(async () => (await at()).rows.length === 0);
a = await at();
check('when slk refuses the link its row goes, Jump stays open with slk\'s words, and he is where he was', refusedEarly === `${OPEN}*~` && a.rows.length === 0 && a.jump.note === 'slk could not find that message.' && a.thread === AWAY && a.view === 'thread' && a.current.join() === AWAY, { refusedEarly, ...a });
check('and the link\'s row in Jump has no sign then: the key line names Enter again', a.jump.signed.length === 0 && a.hints.some((h) => h.endsWith('Open link')), { jump: a.jump, hints: a.hints });
await page.key('Escape');

// From the Slack view the link lands as in Slack: the thread at the right.
await start(['unpinned', 'away'], { 'open-slack-link': lands(['threadstate', 'not-pinned'], OPEN, REPLY) }, 500);
await jumpWith(linkTo(REPLY, TS));
from = s.posts.length;
await page.key('Enter');
const slackEarly = await at();
await until(async () => (await at()).thread === OPEN);
a = await at();
sent = posts(from, 'open-slack-link');
check('from the Slack view the link opens its thread at the right of the conversation, the linked reply selected, and lists nothing: no row before slk answers or after, and the page does not say full',
  slackEarly.rows.length === 0 && sent.length === 1 && !('full' in sent[0]) && a.view === 'slack' && a.thread === OPEN && a.channelShown && a.threadShown && a.sel === `m-${REPLY}` && a.rows.length === 0, { early: slackEarly.rows, sent, ...a });
await page.key('i');
a = await at();
check('and i writes in the thread\'s box there', a.cursor === 'thread box', a);
await page.key('Escape');

// ---------- a link pasted with the cursor in no field ----------

// paste is a paste event the check makes, with text: never the Mac's
// clipboard. It answers whether the page left it to the browser.
const paste = (text) => page.asReader(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)}); return (document.activeElement || document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
await inThreadView({ 'open-slack-link': lands(['unpinned', 'listed'], OPEN, REPLY) }, 0);
from = s.posts.length;
await paste(linkTo(REPLY, TS));
await until(async () => (await at()).jump !== '');
a = await at();
check('a link to a Slack message pasted with the cursor in no field opens Jump holding it, with the row that opens it, and opens nothing by itself',
  a.jump.field === linkTo(REPLY, TS) && a.jump.link && a.cursor === 'jump' && typesOf(from).length === 0 && a.thread === AWAY && a.rows.length === 0, { ...a, sent: typesOf(from) });
await shot('paste-jump');
await stillAt('.jump-link .jump-open');
await page.key('Enter');
await until(async () => (await at()).thread === OPEN);
a = await at();
check('Enter then opens it: paste, Enter and i from a copied link to the thread\'s box', posts(from, 'open-slack-link').length === 1 && a.thread === OPEN && a.jump === '' && a.sel === `m-${REPLY}` && a.rows.join() === `${OPEN}*`, { ...a, sent: typesOf(from) });
const leftAlone = await paste('Two lines at most in the fix.');
a = await at();
check('a paste of anything else with the cursor in no field opens nothing', leftAlone === true && a.jump === '', { leftAlone, jump: a.jump });
await page.key('i');
await paste(linkTo(REPLY, TS));
a = await at();
check('a link pasted into a message box is the box\'s: Jump stays closed', a.jump === '' && a.cursor === 'thread box', a);
await page.key('Escape');

// ---------- Jump to a conversation, from the thread view ----------

await inThreadView({ jump: () => Object.assign(state, { fx: ['threadstate', 'none'], channel: 'rentals' }) }, 500);
await page.key('p', { ctrl: true });
await until(async () => (await at()).jump !== '');
await page.type('rent');
await until(() => js(`document.querySelectorAll('.jump-row').length === 1`));
await stillAt('.jump-row');
from = s.posts.length;
await page.key('Enter');
a = await at();
check('Jump to a conversation from the thread view shows the Slack view at once, in his act: the conversation will not open out of sight', a.view === 'slack' && posts(from, 'jump').length === 1 && posts(from, 'jump')[0].channel === 'C10', { ...a, sent: typesOf(from) });
const pickNamed = await until(async () => (await at()).hints.some((h) => h.endsWith('Stop waiting')), 400);
a = await at();
check('Jump shows the wait as the page shows every wait: the row he picked carries the page\'s sign and is drawn as it was, and the key line names the wait ("Opening…") and Esc', pickNamed && a.jump.signed.join() === 'rentals' && a.jump.dim.length === 0 && a.hints.some((h) => h === 'Opening…'), { jump: a.jump, hints: a.hints });
await page.key('Enter');
await until(async () => (await at()).conversation === 'C10/');
await until(async () => (await at()).jump === '');
a = await at();
check('once slk opened it the conversation shows, with his keys in it, and a second Enter while Jump waited asked for nothing more', a.view === 'slack' && a.conversation === 'C10/' && a.channelShown && a.kb === 'channel' && a.jump === '' && posts(from, 'jump').length === 1, a);
check('the head, the box and the channel list name the conversation slk opened, as slk draws them (the stand-in\'s parts are one conversation\'s)',
  a.chanHead.includes('rentals') && !a.chanHead.includes('kiosk-app') && a.chanBox === 'Message #rentals' && a.listAt === 'rentals', { chanHead: a.chanHead, chanBox: a.chanBox, listAt: a.listAt });
await shot('jump-from-thread-view');

// slk refuses the conversation: the row that waited is the row he chose,
// so his keys are where he left them.
const BUSY = 'slk is writing a message in the terminal. Send it or press Esc there first.';
await inThreadView({ jump: BUSY }, 300);
await page.key('p', { ctrl: true });
await until(async () => (await at()).jump !== '');
await page.type('rent');
await until(() => js(`document.querySelectorAll('.jump-row').length === 1`));
await stillAt('.jump-row');
from = s.posts.length;
await page.key('Enter');
const pickEarly = (await at()).jump.signed.join();
await until(async () => (await at()).jump.note !== '');
a = await at();
check('when slk refuses the conversation Jump stays open with slk\'s words, the row has no sign, and the key line names Enter again',
  pickEarly === 'rentals' && a.jump.note === BUSY && a.jump.signed.length === 0 && a.hints.some((h) => h.endsWith('Open')), { pickEarly, jump: a.jump, hints: a.hints });
await page.key('Enter');
await until(() => posts(from, 'jump').length === 2, 1500);
check('and Enter asks slk again', posts(from, 'jump').length === 2, typesOf(from));
await page.key('Escape');

// ---------- He stops waiting (Esc) ----------

// The page has one sign of a wait, on what he pressed (pending.js), and
// his Esc ends it: what he pressed takes the same press again. A row of
// Jump, the link's row and q draw no wait of their own beside it. slk
// answers after 4 s here, long after the rows are read.
const stopWaiting = async () => {
  const waited = await until(() => js('!!slk.chosen()?.waiting'));
  await page.key('Escape');
  return waited && (await until(() => js('!slk.chosen()?.waiting')));
};
await inThreadView({ jump: () => Object.assign(state, { fx: ['threadstate', 'none'], channel: 'rentals' }) }, 4000);
await page.key('p', { ctrl: true });
await until(async () => (await at()).jump !== '');
await page.type('rent');
await until(() => js(`document.querySelectorAll('.jump-row').length === 1`));
await stillAt('.jump-row');
from = s.posts.length;
await page.key('Enter');
await until(async () => (await at()).jump.signed.length === 1, 1000);
let waits = await at();
let stopped = await stopWaiting();
a = await at();
check('a row of Jump he picked carries the page\'s sign while slk has not answered, and nothing else of Jump says the wait: once he stops waiting (Esc) Jump is open, the row has no sign and is drawn as it was, and the key line names Enter and the arrows again',
  waits.jump.signed.join() === 'rentals' && waits.jump.dim.length === 0 && stopped && a.jump !== '' && a.jump.signed.length === 0 && a.jump.dim.length === 0 && a.hints.some((h) => h.endsWith('Open')) && a.hints.some((h) => h.endsWith('Move')), { waits: waits.jump, stopped, jump: a.jump, hints: a.hints });
await page.key('Enter');
await until(() => posts(from, 'jump').length === 2, 1500);
check('and the same Enter asks slk again', posts(from, 'jump').length === 2, typesOf(from));

await inThreadView({ 'open-slack-link': lands(['unpinned', 'listed'], OPEN, REPLY) }, 4000);
await jumpWith(linkTo(REPLY, TS));
from = s.posts.length;
await page.key('Enter');
await until(async () => (await at()).jump.signed.length === 1, 1000);
waits = await at();
stopped = await stopWaiting();
a = await at();
check('the link\'s row of Jump the same: the page\'s sign while slk has not answered, and once he stops waiting (Esc) the row has no sign, reads what Enter opens, and the key line names Enter again',
  waits.jump.signed.join() === 'Open this Slack link' && waits.jump.dim.length === 0 && stopped && a.jump !== '' && a.jump.signed.length === 0 && a.jump.dim.length === 0 && a.jump.link && a.hints.some((h) => h.endsWith('Open link')), { waits: waits.jump, stopped, jump: a.jump, hints: a.hints });
await page.key('Enter');
await until(() => posts(from, 'open-slack-link').length === 2, 1500);
check('and the same Enter asks slk again', posts(from, 'open-slack-link').length === 2, typesOf(from));
await page.key('Escape');

await start(['unpinned', 'pinned'], { 'close-thread': ['threadstate', 'none'] }, 4000);
await full();
const headBefore = (await at()).headKeys;
from = s.posts.length;
await page.key('q');
const headClosing = (await at()).headKeys;
stopped = await stopWaiting();
a = await at();
check('q the same: once he stops waiting for the close (Esc) the key line names the thread\'s keys again (Reply, Close thread) and the head\'s buttons show the key caps they showed before q',
  stopped && a.thread !== '' && ['Reply', 'Close thread'].every((w) => a.hints.some((h) => h.endsWith(w))) && headBefore.length > headClosing.length && a.headKeys.join() === headBefore.join(), { stopped, thread: a.thread, hints: a.hints, headBefore, headClosing, headKeys: a.headKeys });
await page.key('q');
await until(() => posts(from, 'close-thread').length === 2, 1500);
check('and the same q asks slk again', posts(from, 'close-thread').length === 2, typesOf(from));

// ---------- a row keeps the place it came in at ----------

// Five listed; slk shows the one listed longest ago, at the right of its
// conversation. t opens it again: no row moves, and slk hears he opened
// it. The sixth he opens then takes the place of another (slk's rule,
// internal/ui's tests; here its two states as the sidebar draws them).
await start(['unpinned', 'five-oldest'], { 'show-thread-full': ['unpinned', 'five-oldest'] });
const before5 = await at();
from = s.posts.length;
await page.key('t');
await until(() => posts(from, 'show-thread-full').length === 1, 1500);
await sleep(150);
a = await at();
const OLDEST = before5.rows.at(-1).replace('*', '');
check('t onto the thread listed longest ago shows it in the thread view, every row where it was, its own still last and marked, and tells slk he opened it',
  before5.rows.length === 5 && before5.rows.at(-1).endsWith('*') && a.view === 'thread' && a.rows.join() === before5.rows.join() && a.waiting.length === 0
    && posts(from, 'show-thread-full').length === 1 && `${posts(from, 'show-thread-full')[0].channel}/${posts(from, 'show-thread-full')[0].thread}` === OLDEST, { before: before5.rows, ...a, sent: typesOf(from) });
await shot('reopened-oldest');
await start(['unpinned', 'five-oldest-next']);
await full();
a = await at();
check('the sixth he then opens comes in first, and the thread he opened again keeps its row, last: another went, the one opened longest ago by then',
  a.rows.length === 5 && a.rows[0].endsWith('*') && a.rows.at(-1) === OLDEST && a.titles.at(-1) === before5.titles.at(-1) && !a.titles.includes(before5.titles.at(-2)), { before: before5.titles, after: a.titles });
await shot('reopened-oldest-sixth');

// ---------- slk's walks, from the thread view ----------

// a, A, Z, Ctrl+H, Ctrl+L and Ctrl+A have slk move to a conversation (or
// to Activity), which the thread view does not show. slk closes the
// thread as it goes, but for Ctrl+A, which keeps it (toRentals, keeps).
const toRentals = (keeps) => () => Object.assign(state, keeps ? { channel: 'rentals' } : { fx: ['threadstate', 'none'], channel: 'rentals' });
const walked = {};
for (const [name, key, mods, type] of [['a', 'a', {}, 'walk-unread'], ['A', 'A', {}, 'walk-unread'], ['Z', 'Z', {}, 'walk-mentions'], ['Ctrl+H', 'h', { ctrl: true }, 'walk-history'], ['Ctrl+L', 'l', { ctrl: true }, 'walk-history'], ['Ctrl+A', 'a', { ctrl: true }, 'toggle-activity']]) {
  await inThreadView({ [type]: toRentals(type === 'toggle-activity') }, 300);
  from = s.posts.length;
  await page.key(key, mods);
  const pressed = (await at()).view;
  await until(async () => (await at()).conversation === 'C10/');
  await until(async () => (await at()).view === 'slack', 1000);
  a = await at();
  walked[name] = { asked: posts(from, type).length, pressed, view: a.view, conversation: a.conversation, channelShown: a.channelShown, kb: a.kb, thread: a.thread !== '' && a.threadShown ? 'shown' : 'closed', keeps: type === 'toggle-activity' };
}
check('a, A, Z, Ctrl+H, Ctrl+L and Ctrl+A from the thread view: the thread view stays until slk has moved, then the Slack view shows where slk went, with his keys in the conversation; Ctrl+A keeps the thread, which shows beside it, and his keys go to the conversation all the same',
  Object.values(walked).every((w) => w.asked === 1 && w.pressed === 'thread' && w.view === 'slack' && w.conversation === 'C10/' && w.channelShown && w.kb === 'channel' && w.thread === (w.keeps ? 'shown' : 'closed')), walked);
await shot('walk-from-thread-view');
// He stops waiting (Esc) and goes on before slk has moved: in the thread
// (k), or to the sidebar (Esc again).
const wentOn = {};
for (const [name, key, kb, keeps = false] of [['k', 'k', 'channel'], ['Esc', 'Escape', 'sidebar'], ['k after Ctrl+A', 'k', 'thread', true]]) {
  await inThreadView({ [keeps ? 'toggle-activity' : 'walk-unread']: toRentals(keeps) }, 700);
  await page.key('a', { ctrl: keeps });
  await page.key('Escape');
  await page.key(key);
  const before = await at();
  await until(async () => (await at()).conversation === 'C10/');
  await until(async () => (await at()).view === 'slack', 1000);
  a = await at();
  wentOn[name] = { before: `${before.view} ${before.conversation} ${before.kb}`, view: a.view, conversation: a.conversation, channelShown: a.channelShown, kb: a.kb, wants: kb, thread: a.thread !== '' && a.threadShown ? 'shown' : 'closed', keeps };
}
check('a from the thread view, the reader having stopped waiting (Esc) and gone on in the thread (k) or to the sidebar (Esc): once slk has moved the Slack view shows where slk went all the same, keys he had in the thread are in the conversation, and keys he took to the sidebar stay there; after Ctrl+A, which keeps the thread, keys he had in the thread stay in it',
  Object.values(wentOn).every((w) => w.before.startsWith('thread ') && !w.before.includes(' C10/ ') && w.view === 'slack' && w.conversation === 'C10/' && w.channelShown && w.kb === w.wants && w.thread === (w.keeps ? 'shown' : 'closed')), wentOn);
// The picker (n) opened from the thread view goes back to it when he
// leaves (Esc) while it holds a thread. The thread closed while he
// picks: by a walk he stopped waiting for, or by slk on its own.
const picked = {};
for (const [name, walks] of [['a walk he stopped waiting for', true], ['slk closes the thread on its own', false]]) {
  await inThreadView({ 'walk-unread': () => Object.assign(state, { fx: ['threadstate', 'none'], channel: 'rentals' }) }, 700);
  if (walks) {
    await page.key('a');
    await page.key('Escape');
  }
  await page.key('n');
  const picking = await at();
  if (!walks) {
    state.fx = ['threadstate', 'none'];
    s.push(...slkParts, { by: '' });
  }
  await until(async () => (await at()).thread === '');
  await sleep(300);
  await page.key('Escape');
  await sleep(300);
  a = await at();
  picked[name] = { picking: `${picking.view} ${picking.thread === '' ? 'no thread' : 'thread'}`, view: a.view, thread: a.thread, kb: a.kb, channelShown: a.channelShown };
}
check('the picker (n) opened from the thread view, the thread closed while he picks (a walk he stopped waiting for; slk closing it on its own): Esc leaves the picker for the Slack view, his keys in the conversation, and not for a thread view with no thread',
  Object.values(picked).every((p) => p.picking === 'pick thread' && p.view === 'slack' && p.thread === '' && p.kb === 'channel' && p.channelShown), picked);
await inThreadView({ 'walk-unread': 'No other unread channels.' }, 300);
await page.key('a');
await until(() => js(`[...document.querySelectorAll('.move-note')].some((n) => n.textContent !== '')`));
a = await at();
const walkNote = await js(`[...document.querySelectorAll('.move-note')].filter((n) => n.getClientRects().length).map((n) => n.textContent).join('')`);
check('when slk has nowhere to go the thread view stays on its thread, and slk\'s words show under its header', a.view === 'thread' && a.thread !== '' && a.threadShown && walkNote === 'No other unread channels.', { walkNote, ...a });

// ---------- [ and ]: through every row ----------

await start(['unpinned', 'five'], { 'open-pinned-thread': ['unpinned', 'five'] });
await full();
from = s.posts.length;
await page.key(']');
await until(() => posts(from, 'open-pinned-thread').length === 1);
sent = posts(from, 'open-pinned-thread');
check('] in the thread view opens the next row\'s thread, a row listed without a pin as a pinned one', sent.length === 1 && `${sent[0].channel}/${sent[0].thread}` === FERRY, { sent, ...(await at()) });

// ---------- the slk look keeps its zoom ----------

await start(['threadstate', 'not-pinned']);
await page.key('e', { ctrl: true });
await until(async () => (await lookOf(page)).look === 'slk');
from = s.posts.length;
await page.key('t');
a = await at();
check('in the slk look t is the full screen it was: the thread fills the page, and slk is asked nothing', a.zoomed && typesOf(from).length === 0, { zoomed: a.zoomed, sent: typesOf(from) });
await page.key('t');
await page.key('e', { ctrl: true });
await until(async () => (await lookOf(page)).look === 't3');

check('no script of the page threw', page.scriptErrors().length === 0, page.scriptErrors());
done();
// page-test: areas=sidebar
