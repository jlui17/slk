// Every list on the page, scrolled by the reader's wheel alone: the
// lists that load more as they scroll load their next rows, and no list
// posts what slk.post refuses (page.js: a request with no act behind it
// goes only for a type slk lists in postedAlone, and a scroll event comes
// after the wheel's act is over). The table is the page's own: a row for
// each view the page registers (slk.viewDefs), each script that covers
// the conversation's column with a view of its own (slk.cover), each part
// slk renders with data-more (internal/gui), and the element of every
// scroll, wheel or intersection listener the page's scripts add; the
// check fails on any it has no row for. A message box is such an
// element: what it draws of its text follows the text's scroll
// (richview.js), so each box is scrolled too, with more text in it than
// it shows. Every person and message is invented.
//
//   node tools/pagetest/scroll-more.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture, assets } from './lib.mjs';

const fx = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const N = 40; // rows in each list, enough to scroll at 1440 by 600

// ---------- the stub slk ----------
const state = {
  view: '', // the view slk shows in the conversation's column
  chan: Array.from({ length: N }, (_, i) => 100 + i), // the conversation's messages, by ts
  more: true, // older messages wait in Slack
  wide: false, // slk widened its window to older messages
  threads: N, // rows the Threads view holds; Slack has 15 more, and no more
  pins: 0, // pins slk sent (pins-list)
  outcomes: [],
};
const msg = (prefix, ts, who, text) => `<article class="msg" id="${prefix}${ts}.0"><time class="time">9:${String(ts % 60).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body"><p>${esc(text)}</p></div></div></article>`;
const PEOPLE = ['Ines Okafor', 'Rowan Ashby', 'Tomás Varga', 'Mei-Lin Castell'];
// grow repeats a view's rows until it holds n, each with its own key.
function grow(html, n) {
  const rows = html.match(/<article class="vrow[\s\S]*?<\/article>/g) || [];
  const out = Array.from({ length: n }, (_, i) => rows[i % rows.length].replace(/data-key="([^"]*)"/, `data-key="$1-${i}"`).replace(/data-shown="([^"]*)"/, `data-shown="$1-${i}"`)).join('');
  const first = html.indexOf(rows[0]);
  const last = html.lastIndexOf(rows.at(-1)) + rows.at(-1).length;
  return html.slice(0, first) + out + html.slice(last);
}
const view = (name, html) => (state.view === name ? html() : '');
const parts = {
  list: () => fx('views', `list-${['threads', 'drafts', 'activity'].includes(state.view) ? state.view : 'channel'}.html`),
  'channel-head': () => '<div class="head-in" data-title="#kiosk-app"><span class="chan"><span class="hash">#</span>kiosk-app</span></div>',
  channel: () => `<div class="msgs" data-team="T1" data-thread="C1/"${state.more ? ' data-more="1"' : ''}${state.wide ? ' data-wide="1"' : ''}>`
    + state.chan.map((ts) => msg('c-', ts, PEOPLE[ts % 4], `Field report ${ts} from the pier kiosks.`)).join('') + '</div>',
  'channel-box': () => '<div data-team="T1" data-thread="C1/" data-draft="" data-blocked="" data-placeholder="Message #kiosk-app"></div>',
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/100.0">' + Array.from({ length: N }, (_, i) => msg('m-', 100 + i, PEOPLE[i % 4], `Reply ${i} about the card readers.`)).join('') + '</div>',
  box: () => '<div data-team="T1" data-thread="C1/100.0" data-draft="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
  'view-threads': () => view('threads', () => {
    const html = grow(fx('views', 'view-threads.html'), state.threads);
    return state.threads > N ? html.replace(' data-more="1"', '') : html;
  }),
  'view-activity': () => view('activity', () => grow(fx('views', 'view-activity.html'), N)),
  'view-drafts': () => view('drafts', () => grow(fx('views', 'view-drafts.html'), N)),
  'view-apphome': () => view('apphome', () => fx('apps', 'apphome.html').replace('<div class="hblock">', Array.from({ length: N }, (_, i) => `<div class="hblock"><div class="bk"><p>Report ${i} about a kiosk on the pier.</p></div></div>`).join('') + '<div class="hblock">')),
  inbox: () => grow(fx('inbox', 'inbox.html'), N),
  // The t3 look's pinned sidebar of fifty threads, and the Claude Code
  // panel of a long session that follows the open thread (session.js).
  pinned: () => fx('pinned', 'fifty.html'),
  session: () => (state.session ? fx('session', 'long', 'session.html').replace(/data-team="[^"]*" data-thread="[^"]*"/, 'data-team="T1" data-thread="C1/100.0"') : ''),
  pins: () => (state.pins ? '<div class="pins" data-team="T1" data-channel="C1" data-name="#kiosk-app" data-tab="true" data-pane="false">'
    + `<section class="plist" data-list="pins" data-state="ready"><h3 class="phead">Pins <span class="pcount">${N}</span></h3><div class="prows">`
    + Array.from({ length: N }, (_, i) => `<div class="prow" role="button" data-i="${i}" data-key="${100 + i}.0" data-href="" data-fold="pin ${i}"><div class="where"><span class="when">Dec 5</span></div><div class="who">${PEOPLE[i % 4]}</div><div class="body"><p>Pin ${i}: the runbook, section ${i}.</p></div></div>`).join('')
    + '</div></section><section class="plist" data-list="bookmarks" data-state="ready"><h3 class="phead">Bookmarks <span class="pcount">0</span></h3><div class="prows"></div></section></div>' : ''),
};
const all = Object.keys(parts);
const hit = (i) => `<div class="hit" id="s-${i}" data-channel="C1" data-ts="${100 + i}.0" data-thread="" data-name="kiosk-app"><div class="where" role="button"><b># kiosk-app</b> · Thursday, December 3rd</div>${msg('h-', 100 + i, PEOPLE[i % 4], `The rentals queue, report ${i}.`)}</div>`;

const s = await stub({
  part: (n) => parts[n]?.(),
  parts: all,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    const changed = ['outcomes'];
    if (b.type === 'older') {
      const first = state.chan[0];
      state.chan = [...Array.from({ length: 20 }, (_, i) => first - 20 + i), ...state.chan];
      state.wide = true;
      state.more = false; // Slack had 20 older, and no more
      changed.push('channel');
    }
    if (b.type === 'newest') {
      state.chan = state.chan.slice(-N);
      state.wide = false;
      changed.push('channel');
    }
    if (b.type === 'threads-more') {
      state.threads += 15;
      changed.push('view-threads');
    }
    if (b.type === 'pins-list') {
      state.pins++;
      changed.push('pins');
    }
    setTimeout(() => s.push(...changed), 30);
  },
  other(name, req, res) {
    if (name !== 'search') return false;
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ team: 'T1', total: N, count: N, html: `<div class="hits">${Array.from({ length: N }, (_, i) => hit(i)).join('')}</div>` }));
    });
    return true;
  },
});

// ---------- headless Chrome, with the page's scroll listeners noted ----------
// Wide enough for the thread beside the conversation.
const page = await browser({ width: 1440, height: 600 });
const { js } = page;
// Before the page's scripts run: every scroll, scrollend and wheel
// listener a script adds, and every element an IntersectionObserver
// watches, with the script and line that added it.
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const sites = window.__scrollSites = [];
  const at = () => (new Error().stack.split('\\n').slice(2).map((l) => l.match(/\\/([\\w-]+\\.js):(\\d+):\\d+\\)?$/)).find(Boolean) || []).slice(1, 3).join(':');
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (type === 'scroll' || type === 'scrollend' || type === 'wheel') sites.push({ type, at: at(), el: this });
    return add.call(this, type, ...rest);
  };
  const observe = IntersectionObserver.prototype.observe;
  IntersectionObserver.prototype.observe = function (el) {
    sites.push({ type: 'intersection', at: at(), el });
    return observe.call(this, el);
  };
})()` });
await page.open(s.url);
await page.js("new Promise((r) => { const f = () => (document.getElementById('c-139.0') ? r() : setTimeout(f, 50)); f(); })");

const until = async (fn, ms = 3000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms;) {
    if (await fn()) return true;
    await sleep(40);
  }
  return false;
};
const caughtUp = () => until(() => js(`(() => { const told = ${JSON.stringify(s.versions)}; return [...slk.parts].every(([n, p]) => !(n in told) || p.seen === told[n]); })()`));
const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const showView = async (name) => {
  state.view = name;
  s.push(...all);
  await caughtUp();
  await until(() => js(`(document.querySelector('.vin .vw')?.dataset.view || '') === ${JSON.stringify(name)}`));
  // slk showing a view moved the keys his pointer rested on: the hold
  // stands until he goes on, and the page under it takes no wheel.
  await page.endHold();
};
const closeCover = async () => {
  await page.endHold();
  if (await js("document.getElementById('frame').classList.contains('covered')")) {
    // Esc goes back from the column the cover is in.
    if (!(await js("document.activeElement?.matches('input')"))) await page.asReader("slk.focusColumn(document.getElementById('channel'))");
    await page.key('Escape');
    await until(async () => !(await js("document.getElementById('frame').classList.contains('covered')")));
  }
};

// ---------- the rows ----------
// Each: where the reader arrives (arrive, by his own keys and clicks, or
// slk showing a view), the element he scrolls (host), the rows it holds,
// which end he scrolls to, and what of the page's it stands for: a view
// (slk.viewDefs), a cover's script, a part slk renders with data-more
// (its .go file).
// box is the row of a message box: field is its textarea, into the
// reader's keys by into(). It is given forty lines, which leaves it
// scrolled to its last; the wheel takes it to its first. Its text is
// taken out again, and the keys leave it, before the next row.
const layerOf = (field) => `.rv-wrap:has(> :is(${field})) > .rv-layer`; // the layer a box draws its text on
const box = (name, field, into) => ({
  name, host: field, text: true, rows: `${layerOf(field)} > .rv-ln`, drawn: layerOf(field), end: 'top', more: async () => false,
  arrive: async () => {
    await into();
    await until(() => js(`document.activeElement === document.querySelector(${JSON.stringify(field)})`));
    await page.type(Array.from({ length: N }, (_, i) => `Line ${i} of a long report from the pier.`).join('\n'));
    await until(async () => (await count(`${layerOf(field)} > .rv-ln`)) >= N);
    await page.endHold();
  },
  leave: async () => {
    await page.asReader(`(() => { const f = document.querySelector(${JSON.stringify(field)}); f.focus(); f.select(); return document.execCommand('delete'); })()`);
    await page.key('Escape');
  },
});
// toPanel brings the reader's keys to the Claude Code panel, out of its
// box; optionMenu opens one of its option menus with its key, after the
// still time of what the keys came to.
const toPanel = async () => {
  await page.asReader("(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
  await page.key('l');
};
const optionMenu = async (key, kind) => {
  await sleep(450);
  await page.key(key);
  await until(() => js(`!!document.querySelector('.sp-menu${kind}')?.getClientRects().length`));
};
const rows = [
  { name: 'the conversation, up to its oldest', host: '#chan-stream', rows: '#channel article.msg', end: 'top', go: 'channel.go', more: () => js("!!document.querySelector('#channel > .msgs')?.dataset.more"), arrive: async () => { state.view = ''; s.push(...all); await caughtUp(); } },
  { name: 'the conversation, back down to its newest', host: '#chan-stream', rows: '#channel article.msg', end: 'bottom', more: () => js("!!document.querySelector('#channel > .msgs')?.dataset.wide"), arrive: async () => {} },
  { name: 'the thread', host: '#stream', rows: '#thread article.msg', end: 'top', more: async () => false, arrive: async () => {} },
  ...['threads', 'activity', 'drafts', 'apphome'].map((v) => ({
    name: `the ${v} view`, view: v, host: '.vstream', rows: '.vin .vrow, .vin .hblock', end: 'bottom', go: v === 'threads' ? 'threadsview.go' : undefined,
    more: () => js("!!document.querySelector('.vin .vw')?.dataset.more"), arrive: () => showView(v),
  })),
  { name: 'the Inbox', cover: 'inbox.js', host: '.vstream', rows: '.vin .irow', end: 'bottom', more: async () => false, arrive: async () => { await showView(''); await page.asReader('slk.ownViews.inbox()'); await until(async () => (await count('.vin .irow')) >= N); } },
  { name: 'pins and bookmarks', cover: 'pins.js', host: '.vstream', rows: '.vin .prow', end: 'bottom', more: async () => false, arrive: async () => { await closeCover(); await page.asReader("slk.focusColumn(document.getElementById('channel'))"); await page.key('p'); await until(async () => (await count('.vin .prow')) >= N);; } },
  { name: 'search results', cover: 'search.js', host: '.vstream', rows: '.vin .hit', end: 'bottom', more: async () => false, arrive: async () => { await closeCover(); await page.key('f', { ctrl: true }); await page.type('rentals'); await page.key('Enter'); await until(async () => (await count('.vin .hit')) >= N); } },
  // A message box holding more text than it shows (text: it holds no
  // list). The box draws its text on a layer over its textarea, which
  // hears the textarea's scroll and goes where it went (richview.js):
  // drawn is that layer, and after the wheel it is where the text is.
  // The scroll asks slk for nothing.
  box('the reply box', '#box', async () => { await closeCover(); await page.asReader("slk.focusColumn(document.getElementById('thread'))"); await page.key('i'); }),
  box("the channel's message box", '#col-chan .box textarea', async () => { await page.asReader("slk.focusColumn(document.getElementById('channel'))"); await page.key('i'); }),
  // The t3 look's alone (the slk look draws neither): the pinned
  // sidebar's list (pinned.js marks it scrolled) and the Claude Code
  // panel's transcript, in the thread view (session.js keeps it at its
  // end). hears is an element whose capture listener hears the scroll.
  { name: 'the pinned sidebar', t3: true, host: '#pinned .pn-list', hears: '#pinned', rows: '#pinned .pn-row', end: 'bottom', more: async () => false, arrive: async () => { await closeCover(); await until(async () => (await count('#pinned .pn-row')) >= N); } },
  { name: 'the Claude Code panel', t3: true, host: '#session .sp-scroll', rows: '#session .sp-scroll > *', end: 'top', more: async () => false, arrive: async () => { state.session = true; s.push('session'); await caughtUp(); await page.asReader("slk.pinned.view('thread')"); await until(() => js("!!document.querySelector('#session .sp-scroll')?.getClientRects().length")); } },
  { ...box("the Claude Code panel's box", '#session-box', async () => { await page.asReader("(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)"); await page.key('l'); await page.key('i'); }), t3: true },
  // The panel's option menus, in a window too short for them (260 px:
  // each then holds over 100 px more than it shows). The mode's menu
  // scrolls itself; the model's picker scrolls its lists, and the menu
  // hears their scroll to say which edge hides rows (session.js, sayMore).
  { name: "the Claude Code panel's mode menu, in a short window", t3: true, host: '.sp-menu', rows: '.sp-menu .sp-oi', end: 'bottom', more: async () => false,
    arrive: async () => { await page.size(1440, 260); await sleep(300); await page.endHold(); await toPanel(); await optionMenu('p', ':not(.sp-cols)'); },
    leave: () => page.key('Escape') },
  { name: "the effort list of the Claude Code panel's model picker, in a short window", t3: true, host: '.sp-menu .sp-mc:nth-of-type(2)', hears: '.sp-menu', rows: '.sp-menu .sp-mc:nth-of-type(2) .sp-oi', end: 'bottom', more: async () => false,
    arrive: () => optionMenu('m', '.sp-cols'),
    leave: async () => { await page.key('Escape'); await page.size(1440, 600); await sleep(300); await page.endHold(); } },
];

// wheel scrolls host to its end with the wheel alone: the pointer comes
// to rest over the list, then each turn of the wheel scrolls it as the
// reader's would, until it is there. Says whether it got there.
async function wheel(row) {
  const at = await js(`(() => { const b = document.querySelector(${JSON.stringify(row.host)}).getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()`);
  await page.mouse(at[0], at[1]);
  const where = () => js(`(() => { const e = document.querySelector(${JSON.stringify(row.host)}); return { top: e.scrollTop, max: e.scrollHeight - e.clientHeight }; })()`);
  for (let i = 0; i < 80; i++) {
    const w = await where();
    if (row.end === 'top' ? w.top <= 0 : w.top >= w.max - 1) return true;
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: row.end === 'top' ? -240 : 240 });
    await sleep(50);
  }
  return false;
}

const walked = new Set(); // the hosts scrolled
const t3 = (await js('document.documentElement.dataset.look')) === 't3';
for (const row of rows) {
  if (row.t3 && !t3) {
    check(`${row.name}: the slk look does not draw it`, !(await js(`!!document.querySelector(${JSON.stringify(row.host)})?.getClientRects().length`)));
    walked.add(row.hears || row.host);
    continue;
  }
  await row.arrive();
  await sleep(200);
  const pages = await row.more();
  const r0 = await count(row.rows);
  const p0 = s.posts.length;
  const c0 = page.consoleLines.length;
  const scrolled = r0 > 0 && (await js(`(() => { const e = document.querySelector(${JSON.stringify(row.host)}); return e.scrollHeight > e.clientHeight + 100; })()`));
  // where is how far the box's text and what it draws of it are scrolled.
  const where = () => js(`[${JSON.stringify(row.host)}, ${JSON.stringify(row.drawn)}].map((q) => Math.round(document.querySelector(q).scrollTop))`);
  const drawnAt = row.drawn ? await where() : null;
  const there = await wheel(row);
  walked.add(row.host);
  if (row.hears) walked.add(row.hears);
  // What the scroll asks of slk comes in; then the page draws it.
  await sleep(400);
  await caughtUp();
  const grew = pages ? await until(async () => (await count(row.rows)) !== r0, 3000) : false;
  const asked = s.posts.slice(p0).filter((p) => p.type !== 'look').map((p) => p.type);
  const errors = page.consoleLines.slice(c0).filter((l) => !l.includes('Failed to load resource'));
  const refused = errors.filter((l) => l.includes('slk.post refused'));
  const what = { rows: [r0, await count(row.rows)], asked, refused, errors: errors.slice(0, 4) };
  check(`${row.name}: ${row.text ? 'its text' : 'the list'} is long enough to scroll, and the wheel alone scrolls it to its ${row.end === 'top' ? 'top' : 'end'}`, scrolled && there, what);
  if (row.drawn) {
    const after = await where();
    check(`${row.name}: what it draws of its text is where the text is, at its last line before the wheel and at its first after`, drawnAt[0] > 100 && drawnAt[1] === drawnAt[0] && after[0] === 0 && after[1] === 0, { before: drawnAt, after });
  }
  if (pages) check(`${row.name}: at its ${row.end === 'top' ? 'top' : 'end'} it loads its next rows, with no key or click after arriving`, grew && asked.length > 0 && !refused.length, what);
  else console.log(`INFO ${row.name}: its part carries no data-more, and its scroll asked slk for ${JSON.stringify(asked)}`);
  check(`${row.name}: the scroll throws no script error and slk.post refuses nothing`, !errors.length, what);
  await row.leave?.();
}
await closeCover();

// ---------- the table is the page's ----------
const defs = await js('slk.viewDefs.map((d) => ({ name: d.name, more: d.more || "" }))');
const noRow = defs.filter((d) => !rows.some((r) => r.view === d.name));
check('every view the page registers (slk.viewDefs) has a row', defs.length > 0 && !noRow.length, { defs, noRow });
check('a view that asks for more (def.more) has a row that checks its next rows load', defs.filter((d) => d.more).every((d) => rows.some((r) => r.view === d.name && r.go)), defs);
const covers = fs.readdirSync(assets).filter((f) => f.endsWith('.js') && f !== 'views.js' && /slk\.cover\((?!null)/.test(fs.readFileSync(path.join(assets, f), 'utf8')));
check('every script that covers the column with a view of its own has a row', covers.length > 0 && covers.every((f) => rows.some((r) => r.cover === f)), { covers });
const goDir = path.join(assets, '..');
const paged = fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go') && fs.readFileSync(path.join(goDir, f), 'utf8').includes('data-more'));
check('every part slk renders with data-more has a row that scrolls it to load more', paged.length > 0 && paged.every((f) => rows.some((r) => r.go === f)), { paged });
const sites = await js(`(() => {
  const walked = ${JSON.stringify([...walked])}.map((s) => document.querySelector(s));
  return window.__scrollSites.map((x) => ({ type: x.type, at: x.at, on: x.el instanceof Element ? (x.el.id ? '#' + x.el.id : x.el.className || x.el.tagName) : x.el === document ? 'document' : x.el === window ? 'window' : 'visualViewport', walked: !(x.el instanceof Element) || walked.some((w) => w && (w === x.el || w.contains(x.el))) }));
})()`);
const unwalked = sites.filter((x) => !x.walked);
console.log('INFO scroll, wheel and intersection listeners:', JSON.stringify(sites.map((x) => `${x.type} ${x.at} on ${x.on}`)));
check('every element a script listens on for scroll, wheel or intersection is in a list the walk scrolled', sites.length > 0 && !unwalked.length, unwalked);

done();
