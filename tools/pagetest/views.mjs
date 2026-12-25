// The views slk shows in place of a conversation (views.js and
// views-*.js): Threads, Activity and Drafts in the channel column, their
// rows at the top of the list, their keys and clicks, and the actions
// they send. The views' parts and the list are as internal/gui renders
// them from invented content (fixture/views, written by
// `tools/go.sh test ./internal/gui -run TestViewsFixtures -args
// -write-fixtures`); the channel and thread parts are built here.
//
//   node tools/pagetest/views.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('views', name), 'utf8');

// ---------- the stub slk ----------
const state = {
  view: 'threads', // the view slk shows, '' for the conversation
  thread: null, // [channel, ts] of the thread open in slk
  outcomes: [],
  refuse: '', // the reason the next action is refused with, if any
  late: 0, // how long slk takes to show what an action changed, when not at once
  filters: false, // slk does what activity-unread-only asks, in the commit that answers it
  marks: false, // slk does what activity-read asks of the item k1, in the commit that answers it
};
const threadKeys = [...fx('view-threads.html').matchAll(/data-channel="([^"]+)" data-thread="([^"]+)"/g)].map((m) => [m[1], m[2]]);

const parts = {
  list: () => fx(`list-${state.view || 'channel'}.html`),
  'channel-head': () => (state.view ? '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>'
    : '<div class="head-in" data-title="#kiosk-app"><span class="chan"><span class="hash">#</span>kiosk-app</span></div>'),
  channel: () => (state.view ? `<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing ${state.view}.</p></div>`
    : '<div class="msgs" data-team="T1" data-thread="C1/"><article class="msg" id="c-1.0"><time class="time">9:10<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>Morning. The kiosk build is out.</p></div></div></article></div>'),
  'channel-box': () => (state.view ? '<div data-thread=""></div>' : '<div data-team="T1" data-thread="C1/" data-draft="I checked the labels at 80%" data-blocked="" data-placeholder="Message #kiosk-app"></div>'),
  'view-threads': () => (state.view === 'threads' ? fx('view-threads.html') : ''),
  'view-activity': () => {
    if (state.view !== 'activity') return '';
    let html = fx(state.unreadOnly ? 'view-activity-unread-only.html' : 'view-activity.html');
    // k1Read: slk shows the unread item k1 as read.
    if (state.k1Read) html = html.replace('class="vrow arow unread" data-key="k1" data-read="false"', 'class="vrow arow" data-key="k1" data-read="true"');
    // k2Unread: slk shows the read item k2 as unread.
    return state.k2Unread ? html.replace('class="vrow arow" data-key="k2" data-read="true"', 'class="vrow arow unread" data-key="k2" data-read="false"') : html;
  },
  'view-drafts': () => (state.view === 'drafts' ? fx('view-drafts.html') : ''),
  head: () => (state.thread ? '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Mei-Lin Castell</span><span class="count">2 replies</span></div>'
    : '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>'),
  thread: () => {
    if (!state.thread) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    const [ch, ts] = state.thread;
    return `<div class="msgs" data-team="T1" data-thread="${esc(ch + '/' + ts)}"><div class="day" id="d-${esc(ts)}">Today</div>`
      + `<article class="msg" id="m-${esc(ts)}"><time class="time">9:10<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>The new map tiles are in. <span class="mention">@Rowan Ashby</span> can you check the <strong>Harbor Loop</strong> labels at small sizes?</p></div></div></article>`
      + '<article class="msg" id="m-2.0"><time class="time">9:44<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Rowan Ashby</span></div><div class="body"><p>On it. They wrap at the smallest size.</p></div></div></article>'
      + '<article class="msg" id="m-3.0"><time class="time">9:50<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Tomás Varga</span></div><div class="body"><p>Pier names too. I can shorten them to two lines.</p></div></div></article></div>';
  },
  box: () => (state.thread ? `<div data-team="T1" data-thread="${esc(state.thread.join('/'))}" data-draft="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : '<div data-thread=""></div>'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const all = Object.keys(parts);

const s = await stub({
  part: (name) => parts[name]?.(),
  parts: all,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (state.refuse) {
      state.outcomes.push([b.id, 'refused', state.refuse]);
      state.refuse = '';
      return s.push('outcomes');
    }
    state.outcomes.push([b.id, 'done', '']);
    if (b.type === 'open-view') state.view = b.view;
    if (b.type === 'threads-open') state.thread = [b.channel, b.thread];
    if (b.type === 'close-thread') state.thread = null;
    if (b.type === 'drafts-open') state.view = '';
    if (b.type === 'activity-unread-only' && state.filters) state.unreadOnly = b.on;
    if (b.type === 'activity-read' && state.marks) state.k1Read = b.read;
    setTimeout(() => s.push(...all), state.late || 30);
  },
});

const page = await browser({ width: 760, height: 900 });
await page.open(s.url);
await sleep(500);

const q = (sel) => page.js(`!!document.querySelector(${JSON.stringify(sel)})`);
const text = (sel) => page.js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
const visible = (sel) => page.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`);
const keyline = () => page.js("document.getElementById('hints').textContent");
// At 760 the line ends with "Ctrl+K Actions" and "? All keys" and has
// no room for all of a view's hints: a row about a later hint reads the
// line where it has room (1270), and comes back.
const roomyLine = async () => {
  await page.size(1270, 900);
  await settle();
  const k = await keyline();
  await page.size(760, 900);
  await settle();
  return k;
};
const selected = () => page.js("document.querySelector('.vin .vrow.at')?.dataset.key || ''");
const lastPost = () => s.posts.at(-1) || {};
const settle = () => sleep(250);

// ---------- the list's view rows ----------
check('the list has a row for Threads, Drafts and Activity, above the sections', await page.js("[...document.querySelectorAll('#list .lview .nm')].map((e) => e.textContent).join()") === 'Threads,Drafts,Activity'
  && await page.js("document.querySelector('#list .lviews').compareDocumentPosition(document.querySelector('#list .lsec')) === Node.DOCUMENT_POSITION_FOLLOWING"));
check('Threads carries its count bright, Drafts grey, Activity in the amber pill',
  await text('#list [data-view="threads"] .num') === '1' && await q('#list [data-view="drafts"] .num.quiet') && await text('#list [data-view="activity"] .pill') === '1');
check('the view slk shows is the open row, and no conversation is', await q('#list [data-view="threads"][aria-current]') && !await q('#list .lrow[data-id="C1"][aria-current]'));

// ---------- Threads in the channel column ----------
check('the column shows Threads in place of the conversation: its header, its rows, no box',
  await text('.vhead .chan') === 'Threads' && await page.js("document.querySelectorAll('.vin .vrow').length") === 3
  && !await visible('#chan-stream') && !await visible('#col-chan .dock') && await visible('.vstream'));
check('the page is titled for the view', await page.js('document.title') === 'Threads');
await page.shot('views-threads-760.png');

// Three rows: the first is already near the end, so every move is near
// it. Each key waits for slk's answer and its parts, so the view draws
// again between them.
let before = s.posts.length;
const asked = () => s.posts.slice(before).filter((p) => p.type === 'threads-more' && p.team === 'T1').length;
await page.key('j');
await settle();
check('j selects the first thread', await selected() === threadKeys[0].join('/'));
await page.key('j');
await settle();
await page.key('j');
await settle();
await page.key('k');
await settle();
check('j and k move the selection', await selected() === threadKeys[1].join('/'));
check('the key line names Move and Open', /Move/.test(await keyline()) && /Open/.test(await keyline()));
await page.key('G');
await settle();
check('G goes to the last thread; near the end the page asks slk for more once, and not again until slk gives more rows',
  await selected() === threadKeys[2].join('/') && asked() === 1, asked());
await page.key('g');
await page.key('g');
check('g g goes to the first', await selected() === threadKeys[0].join('/'));

await page.key('Enter');
await settle();
check('Enter opens the selected thread through slk: threads-open names its channel and thread',
  lastPost().type === 'threads-open' && lastPost().channel === threadKeys[0][0] && lastPost().thread === threadKeys[0][1] && lastPost().team === 'T1');
await sleep(300);
check('under 1280px the thread takes the column\'s place', await visible('#thread article.msg') && !await visible('.vstream'));
const back = await page.js("(() => { const w = document.querySelector('#head .where'); return w && { text: w.textContent, title: w.title, before: getComputedStyle(w, '::before').content }; })()");
check('its back link names Threads, where it goes back to, not the thread\'s channel', back?.text === 'Threads' && back.title === 'Back to Threads   q' && back.before === '"‹"', back);
await page.shot('views-threads-thread-760.png');
await page.key('q');
await sleep(400);
check('q closes it in slk, and Threads shows again with its selection', lastPost().type === 'close-thread' && await visible('.vstream') && await selected() === threadKeys[0].join('/'));

await page.size(1440, 900);
await page.click(`.vin .vrow[data-key="${threadKeys[1].join('/')}"] .who`);
await sleep(400);
check('a click on a thread opens it, and from 1280px it sits beside Threads',
  lastPost().type === 'threads-open' && lastPost().thread === threadKeys[1][1] && await visible('.vstream') && await visible('#thread article.msg'));
await page.mouse(100, 860); // off the rows, so the shot shows the selection only
await page.shot('views-threads-thread-1440.png');
// P1.5: under 1280 px the t3 look's Slack view keeps Threads in its
// middle column while the thread is open (picker.css's rooms). With the
// keyboard there the keys are the view's: j moves its row.
if ((await page.js('document.documentElement.dataset.look')) === 't3') {
  await page.size(1100, 900);
  await page.asReader("(slk.list?.leave(), slk.columns.go(document.getElementById('channel')))");
  await page.endHold();
  const was = await selected();
  await page.key('j');
  const now = { row: await selected(), view: await visible('.vstream'), col: await page.js('slk.col.id'), hints: await keyline() };
  check('under 1280 px in the Slack view, with a thread open beside Threads and the keyboard in Threads, j moves the view\'s row and the key line names its keys',
    now.view && now.col === 'channel' && was === threadKeys[1].join('/') && now.row === threadKeys[2].join('/') && /Open/.test(now.hints), { was, now });
  await page.key('k');
  await page.asReader("slk.columns.go(document.getElementById('thread'))");
  await page.size(1440, 900);
  await sleep(200);
}
await page.key('q');
await sleep(300);
await page.shot('views-threads-1440.png');

// A thread slk opens late for a row takes the keyboard from Threads
// while the reader waits for it: a j meanwhile does nothing (the key
// line says Opening…). Once he stopped waiting (Esc) and went on (j),
// the keyboard stays in the view, though the view hides the
// conversation's messages (select.js: the channel's column still shows).
state.late = 600;
const lateOpen = {};
for (const who of ['did nothing', 'pressed j', 'stopped waiting, then j']) {
  state.thread = null;
  s.push(...all);
  await sleep(700);
  await page.asReader("(slk.list?.leave(), slk.focusColumn(document.getElementById('channel')))");
  // The reset took away the thread the keys were in: that hold ends as
  // the reader ends it.
  await page.endHold();
  await page.key('g');
  await page.key('g');
  await page.key('Enter');
  if (who !== 'did nothing') await page.key(who === 'pressed j' ? 'j' : 'Escape');
  if (who === 'stopped waiting, then j') await page.key('j');
  await sleep(900);
  lateOpen[who] = { col: await page.js('slk.col.id'), thread: await visible('#thread article.msg'), view: await visible('.vstream') };
}
state.late = 0;
check('a thread slk opens late for a row of Threads takes the keyboard while the reader waits for it, and not once he stopped waiting and went on',
  JSON.stringify(lateOpen) === JSON.stringify({ 'did nothing': { col: 'thread', thread: true, view: true }, 'pressed j': { col: 'thread', thread: true, view: true }, 'stopped waiting, then j': { col: 'channel', thread: true, view: true } }), lateOpen);
// After his j the thread came as slk's own change: the reader goes on.
await page.endHold();
await page.key('q');
await sleep(300);

// ---------- search over a view, and back ----------
// Short enough that Threads scrolls: closing search goes back to where
// the view was, with its selection.
await page.size(1440, 260);
await settle();
const place = () => page.js("(() => { const v = document.querySelector('.vstream'); return { top: Math.round(v.scrollTop), max: v.scrollHeight - v.clientHeight }; })()");
await page.js("(() => { const v = document.querySelector('.vstream'); v.scrollTop = v.scrollHeight; })()");
await settle();
const under = { place: await place(), sel: await selected() };
await page.key('f', { ctrl: true });
await page.type('labels');
await settle();
check('search covers the view', await visible('.vin .search-in'));
await page.key('Escape');
await settle();
const after = { place: await place(), sel: await selected() };
check('closing search leaves the view where it was scrolled, with its selection', under.place.max > 0 && under.place.top > 0 && after.place.top === under.place.top && after.sel === under.sel && under.sel !== '', { under, after });
await page.size(1440, 900);
await settle();

// ---------- a refusal ----------
const busy = 'slk is writing a message in the terminal. Send it or press Esc there first.';
state.refuse = busy;
await page.click(`.vin .vrow[data-key="${threadKeys[2].join('/')}"] .who`);
await sleep(400);
check('a refusal says why under the view\'s header', await text('.vnote') === busy && await visible('.vnote'));
await page.endHold(); // slk refusing his own open holds the keys until he goes on

// ---------- choosing a view in the list ----------
await page.size(760, 900);
// P1.5: under 900 px the t3 look's Slack view shows Slack's list while
// the keyboard is in it (spec 8): h brings it in to click.
if (!(await page.js("document.getElementById('list').getClientRects().length > 0"))) await page.key('h');
await page.click('#list [data-view="activity"]');
await sleep(400);
check('a click on Activity in the list sends open-view, and the page follows slk', lastPost().type === 'open-view' && lastPost().view === 'activity'
  && await text('.vhead .chan') === 'Activity' && await q('#list [data-view="activity"][aria-current]'));
check('the refusal of another view is gone', await text('.vnote') === '');
await page.shot('views-activity-760.png');
await page.key('l');
await page.key('j');
check('in Activity, j selects the first item', await selected() === 'k1');
const firstBar = await page.js("(() => { const b = document.querySelector('.vrow.at > .vacts').getBoundingClientRect(); const s = document.querySelector('.vstream').getBoundingClientRect(); return { bar: Math.round(b.top), stream: Math.round(s.top), h: Math.round(b.height) }; })()");
check('the first item\'s buttons show whole, under the column\'s header', firstBar.h > 0 && firstBar.bar >= firstBar.stream, firstBar);
await page.shot('views-activity-first-760.png');
const viewLine = await roomyLine();
check('the key line names Mark read and, where it has room (1270), Show unread only', /Mark read/.test(await keyline()) && /Mark read/.test(viewLine) && /Show unread only/.test(viewLine), viewLine);
check('... and not Mark unread, which is a message\'s U', !/Mark unread/.test(viewLine), viewLine);
// All keys lists every key of every view, whatever the keyboard is on.
await page.key('?');
await settle();
const allViews = await page.js(`[...[...document.querySelectorAll('.allkeys section')].find((s) => s.querySelector('h3').textContent === 'Threads, Activity and Drafts')?.querySelectorAll('.row') || []].map((r) => r.querySelector('.keys').textContent.replace(/\\s+/g, '') + ' ' + r.querySelector('.what').textContent)`);
await page.key('Escape');
check('All keys from Activity lists every view\'s keys: Move, Open, U, u, an app\'s m, Drafts\' d and Threads\' i', JSON.stringify(allViews) === JSON.stringify(['jk Move', '↵ Open', 'U Mark read or unread', 'u Show unread only or all', "m The app's Home or Messages tab", 'd Delete draft…', 'i Reply in the open thread']), allViews);
const beforeU = s.posts.length;
// slk's answer to his U draws the item again, read now (state.marks): the
// bar of the keyboard's row is a new element on a new row and no new
// thing to him. It shows whole in the first frame, and no fade of it
// runs (motion.css).
await page.js(`(() => {
  const was = document.querySelector('.vin .vrow.at'), bar = was.querySelector(':scope > .vacts');
  const seen = window.__again = { fades: 0, first: null };
  addEventListener('transitionrun', (e) => { if (e.target.classList?.contains('vacts')) seen.fades++; }, true);
  new MutationObserver((_, o) => {
    const r = document.querySelector('.vin .vrow.at');
    if (!r || r === was) return;
    o.disconnect();
    requestAnimationFrame(() => {
      const b = r.querySelector(':scope > .vacts'), c = b && getComputedStyle(b);
      seen.first = { key: r.dataset.key, read: r.dataset.read, bar: !!b, whole: !!b && c.display !== 'none' && c.opacity === '1', again: b !== bar };
    });
  }).observe(document.querySelector('.vin'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  return 0;
})()`);
state.marks = true;
await page.key('U');
await settle();
check('U asks slk to mark the selected item read, and sends nothing else', lastPost().type === 'activity-read' && lastPost().key === 'k1' && lastPost().read === true && s.posts.length === beforeU + 1, s.posts.slice(beforeU));
{
  const again = await page.js('window.__again');
  check('slk draws the item he marked again, read now: the bar of the keyboard\'s row is whole in the first frame, with no second fade', again.first?.key === 'k1' && again.first.read === 'true' && again.first.bar && again.first.whole && again.first.again && again.fades === 0, again);
  // His U on it again marks it unread: the rows below read it so.
  await page.key('U');
  await settle();
  state.marks = false;
}
await page.key('u');
await settle();
check('u asks slk for unread items only', lastPost().type === 'activity-unread-only' && lastPost().on === true);
// u reads the view as slk draws it at the press, where a menu row keeps
// what it showed: slk draws the view again in the commit that changes it,
// so the key line and u agree with what shows. slk turns unread only on
// by itself: the key line says Show all, and u asks for all.
state.unreadOnly = true;
s.push('view-activity');
await settle();
const uHint = await roomyLine();
const beforeAll = s.posts.length;
await page.key('u');
await settle();
check('slk turns Unread only on by itself: the key line says Show all at once, and u asks slk for all', /Show all/.test(uHint) && !/unread only/.test(uHint) && s.posts.length === beforeAll + 1 && lastPost().type === 'activity-unread-only' && lastPost().on === false, { uHint, sent: s.posts.slice(beforeAll) });
state.unreadOnly = false;
s.push('view-activity');
await settle();
// Each item's button says what a click does to that item, as the key
// line does for the selected one.
const actTitles = () => page.js("[...document.querySelectorAll('.vin .vrow')].map((r) => [r.querySelector('.vact')?.title, r.querySelector('.vact')?.getAttribute('aria-label')].join(' / '))");
check("an unread item's button says Mark read and a read one's Mark unread, each with the key", JSON.stringify(await actTitles()) === JSON.stringify(['Mark read   U / Mark read', ...Array(4).fill('Mark unread   U / Mark unread')]), await actTitles());
state.k2Unread = true;
s.push('view-activity');
await settle();
check('... and once slk shows a read item as unread, its button says Mark read', (await actTitles())[1] === 'Mark read   U / Mark read', await actTitles());
state.k2Unread = false;
s.push('view-activity');
await settle();
// Unread only is a button of Activity's header too, pressed and with a
// check while it is on: the view says it is filtered, and a click or
// Enter on it does what u does.
const FILTER = '.vhead button[data-key="u"]';
const filter = () => page.js(`(() => { const b = document.querySelector(${JSON.stringify(FILTER)}); return b && { text: b.textContent.replace(/\\s+/g, ' ').trim(), pressed: b.getAttribute('aria-pressed'), title: b.title, tick: !!b.querySelector('svg')?.getClientRects().length }; })()`);
const unreadOnlyAsked = (from) => s.posts.slice(from).filter((p) => p.type === 'activity-unread-only').map((p) => p.on);
let f = await filter();
check("Activity's header has an Unread only button naming its key, not pressed while every item shows", f?.text === 'Unread only u' && f.pressed === 'false' && !f.tick && f.title === 'Show unread only   u', f);
state.filters = true;
let from = s.posts.length;
if (f) await page.click(FILTER);
await settle();
check('a click on it asks slk for unread items only, as u does', JSON.stringify(unreadOnlyAsked(from)) === '[true]', s.posts.slice(from));
f = await filter();
check('with unread only on the button is pressed and shows a check, its title says a click shows all, and nothing holds', f?.pressed === 'true' && f.tick && f.text === 'Unread only u' && f.title === 'Showing unread only. Click to show all   u' && !await page.js('slk.holding()'), f);
await page.mouse(400, 500);
await page.shot('views-activity-unread-only-760.png');
await page.size(760, 600);
await page.shot('views-activity-unread-only-760x600.png');
await page.size(1440, 900);
await page.shot('views-activity-unread-only-1440.png');
await page.size(760, 900);
from = s.posts.length;
if (f) await page.asReader(`document.querySelector(${JSON.stringify(FILTER)}).focus()`);
await page.key('Enter');
await settle();
check('Enter with the cursor on it asks slk for all, and opens no item', JSON.stringify(s.posts.slice(from).map((p) => [p.type, p.on])) === '[["activity-unread-only",false]]', s.posts.slice(from));
check('... and the button is as it was: not pressed', (await filter())?.pressed === 'false', await filter());
state.filters = false;
await page.shot('views-activity-all-760.png');
await page.asReader('document.activeElement?.blur?.()');
await page.key('j');
await page.key('Enter');
await settle();
check('Enter opens the item through slk', lastPost().type === 'activity-open' && lastPost().key === 'k2');
await page.size(1440, 900);
await sleep(200);
await page.shot('views-activity-1440.png');
// A mention in a row's text is a chip there, with no card to open: a
// click on it is a click on the row.
await page.click('.vin .vrow[data-key="k1"] .body .mention');
await settle();
check("a click on a mention in an item's text opens the item through slk", lastPost().type === 'activity-open' && lastPost().key === 'k1' && await selected() === 'k1', lastPost());
// A row's first line is the row's button to a screen reader, and to the
// pointer the text it is anywhere else on the page (page.js, rowButton):
// a drag along it selects its words.
{
  const at = await page.js(`(() => { const b = document.querySelector('.vin .vrow[data-key="k1"] .where .what').getBoundingClientRect(); return [b.left + 2, b.right - 2, b.top + b.height / 2]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[2], button: 'left', clickCount: 1 });
  for (const x of [(at[0] + at[1]) / 2, at[1]]) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: at[2], button: 'left', buttons: 1 });
  const dragged = (await page.js('getSelection().toString()')).trim();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[1], y: at[2], button: 'left', clickCount: 1 });
  await settle();
  check("a drag along a row's first line selects its words", dragged.length > 3 && 'Mention in #kiosk-app'.includes(dragged), dragged);
  await page.js('(getSelection().removeAllRanges(), 0)');
}

// ---------- Drafts ----------
await page.size(760, 900);
await page.key('h');
await page.key('k');
check('h puts the keyboard in the list, whose l reads Columns', /l\s*Columns/.test(await keyline()), await keyline());
const inList = s.posts.length;
await page.key('u');
await page.key('U');
await settle();
check('with the keyboard in the list, the view\'s keys do nothing', !s.posts.slice(inList).some((p) => p.type.startsWith('activity-')), s.posts.slice(inList));
for (let i = 0; i < 6 && !await q('#list .kb[data-view="drafts"]'); i++) await page.key('k');
await page.key('Enter');
await sleep(400);
check('Enter on Drafts in the list sends open-view for drafts', lastPost().type === 'open-view' && lastPost().view === 'drafts' && await text('.vhead .chan') === 'Drafts');
await page.key('l');
await page.key('j');
check('the keyboard goes back to the view with l', await selected() === 'Dr1');
const n = s.posts.length;
await page.key('d');
await sleep(100);
check('d asks under the draft before anything is sent', await visible('.vrow[data-key="Dr1"] .vask') && s.posts.length === n && /Delete/.test(await keyline()));
await page.shot('views-drafts-ask-760.png');
await page.key('Escape');
check('Esc keeps the draft', !await q('.vask') && s.posts.length === n);
await page.key('d');
await page.key('Tab');
s.push('view-drafts');
await settle();
const keepFocused = await page.js("document.activeElement?.matches('.vask .no')");
await page.key('Enter');
await settle();
check('Tab to Keep, then an update of the view: the focus stays on Keep, and Enter keeps the draft', keepFocused && !await q('.vask') && s.posts.length === n, { keepFocused, posts: s.posts.slice(n) });
// The question never outlives its draft: the row hidden (as a narrower
// window hides a column) ends it, and so does a click on another draft;
// Enter then deletes nothing.
await page.key('d');
await page.js(`document.querySelector('.vrow[data-key="Dr1"]').style.display = 'none'; dispatchEvent(new Event('resize'))`);
await sleep(100);
const hiddenAsk = await q('.vask');
await page.key('Enter');
await settle();
check('a hidden draft ends its question, and Enter deletes nothing', !hiddenAsk && !s.posts.slice(n).some((p) => p.type === 'drafts-delete'), { hiddenAsk, posts: s.posts.slice(n) });
// Enter opened the draft's conversation: back to Drafts.
state.view = 'drafts';
s.push(...all);
await settle();
await page.endHold(); // slk showed Drafts again: his Esc goes on
await page.js(`document.querySelector('.vrow[data-key="Dr1"]').style.display = ''`);
await page.key('l');
for (let i = 0; i < 6 && await selected() !== 'Dr1'; i++) await page.key('k');
await page.key('d');
await page.click('.vrow[data-key="Dr2"] .body p');
await settle();
const movedAsk = await q('.vask');
await page.key('Enter');
await settle();
check('a click on another draft ends the question, and Enter deletes nothing', !movedAsk && !s.posts.slice(n).some((p) => p.type === 'drafts-delete'), { movedAsk, posts: s.posts.slice(n) });
if (state.view !== 'drafts') {
  state.view = 'drafts';
  s.push(...all);
  await settle();
  await page.endHold();
}
for (let i = 0; i < 6 && await selected() !== 'Dr1'; i++) await page.key('k');
await page.key('d');
await page.key('Enter');
await settle();
check('d then Enter deletes it through slk, naming what its row showed', lastPost().type === 'drafts-delete' && lastPost().draft === 'Dr1' && lastPost().shown === 's-Dr1', lastPost());
await page.key('j');
await page.key('j');
await page.key('j');
await page.key('Enter');
await settle();
check('a draft with no recipient opens nothing, and says why', lastPost().type === 'drafts-delete' && /no recipient/.test(await text('.vnote')));
await page.key('k');
await page.key('Enter');
await sleep(400);
check('Enter on a draft opens its conversation through slk, and the page follows to it', lastPost().type === 'drafts-open' && lastPost().draft === 'Dr3'
  && !await visible('.vstream') && await visible('#chan-stream') && await q('#list .lrow[data-id="C1"][aria-current]'));
await page.size(1440, 900);
await page.click('#list [data-view="drafts"]');
await sleep(400);
await page.shot('views-drafts-1440.png');
await page.size(760, 900);
await sleep(200);
await page.shot('views-drafts-760.png');

// ---------- an ask for more that slk refuses ----------
await page.click('#list [data-view="threads"]');
await sleep(400);
await page.key('l');
before = s.posts.length;
state.refuse = 'slk is busy. Try again in a moment.';
await page.key('j');
await settle();
check('Threads again: a move near the end asks for more, and slk refuses', asked() === 1 && await text('.vnote') === 'slk is busy. Try again in a moment.', asked());
await page.key('j');
await settle();
check('... so the next move asks again', asked() === 2, asked());

// ---------- the page's plain keys run in a view ----------
// A view takes its own keys only (views.js), so a plain key of the
// page's still runs with the keyboard in it, and the list of actions
// shows that key on its row (slk.runnable).
const everyKeys = await page.js("Object.fromEntries(slk.runnable().at(-1).rows.map((r) => [r.label, r.keys.join()]))");
before = s.posts.length;
await page.key('a');
await settle();
check('in Threads the rows of Everywhere keep their plain keys in the list of actions (a, :), and a pressed there asks slk for the next unread conversation',
  everyKeys['Go to next unread conversation'] === 'a' && everyKeys["Open slk's command line"] === ':' && s.posts.slice(before).some((p) => p.type === 'walk-unread'), { everyKeys, posts: s.posts.slice(before).map((p) => p.type) });

// ---------- a press on a row's button, with the keyboard elsewhere ----------
// A draft's Delete button pressed while the keyboard is in the pinned
// sidebar (l out of Drafts with no thread open), in the channel list, in
// the thread beside Drafts, or with the cursor in that thread's reply
// box: the press brings the keyboard to Drafts, as a press on the row
// does, so its question holds, and the question's Delete deletes that
// draft once. The slk look draws no pinned sidebar.
await page.size(1440, 900);
const toDrafts = "slk.columns.go(document.getElementById('channel'))";
const placeNow = () => page.js("(() => { const p = slk.columns.at(); const name = typeof p === 'string' ? p : p?.id || ''; return document.activeElement?.id === 'box' ? name + ', in its reply box' : name; })()");
const elsewhere = { pinned: 'pinned', list: 'list', thread: 'thread', 'reply box': 'thread, in its reply box' };
const fromElsewhere = {};
for (const from of Object.keys(elsewhere)) {
  state.view = 'drafts';
  state.thread = from === 'thread' || from === 'reply box' ? threadKeys[0] : null;
  s.push(...all);
  await sleep(400);
  // slk showed Drafts, and the thread, on its own: his first key in the
  // view, and his first into the thread, holds, and he ends that hold.
  const goThere = async () => {
    await page.asReader(toDrafts);
    if (from === 'pinned') await page.key('l');
    else if (from === 'list') await page.asReader("slk.columns.go('list')");
    else await page.asReader("slk.columns.go(document.getElementById('thread'))");
    if (from === 'reply box') await page.asReader("slk.cursor(document.getElementById('box'))");
  };
  await page.asReader(toDrafts);
  await page.endHold();
  if (from === 'pinned' && !(await page.js('!!slk.pinnedList?.reachable()'))) continue;
  await goThere();
  if (await page.endHold()) await goThere();
  const was = `${await placeNow()}${(await page.js('slk.holding()')) ? ', held' : ''}`;
  const n0 = s.posts.length;
  const row = await page.js(`(() => { const r = document.querySelector('.vin .vrow[data-key="Dr2"] .body').getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`);
  await page.mouse(row[0], row[1]); // over the row, where its buttons show
  await page.click('.vin .vrow[data-key="Dr2"] .vact[aria-label="Delete draft"]');
  await sleep(100);
  const got = { was, now: await placeNow(), question: await visible('.vrow[data-key="Dr2"] .vask'), sentBeforeTheAnswer: s.posts.length - n0 };
  if (got.question) await page.click('.vrow[data-key="Dr2"] .vask .yes');
  await settle();
  fromElsewhere[from] = { ...got, deleted: s.posts.slice(n0).filter((p) => p.type === 'drafts-delete').map((p) => p.draft).join() };
}
const sidebar = (await page.js('document.documentElement.dataset.look')) === 't3';
const places = Object.keys(elsewhere).filter((from) => from !== 'pinned' || sidebar);
check("a press on a draft's Delete button with the keyboard in the pinned sidebar, in the channel list, in the thread beside Drafts or in that thread's reply box brings the keyboard to Drafts and asks under the draft, and the question's Delete deletes that draft once",
  JSON.stringify(fromElsewhere) === JSON.stringify(Object.fromEntries(places.map((from) => [from, { was: elsewhere[from], now: 'channel', question: true, sentBeforeTheAnswer: 0, deleted: 'Dr2' }]))), fromElsewhere);

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
