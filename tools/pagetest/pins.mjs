// Pins and bookmarks (pins.js, landing.js): p, B and the conversation
// header's ⋯ menu open slk's lists over the conversation's column; the
// dialog's keys move, filter and open; a pin's message is selected once
// slk is there. Run on lib.mjs's stub and headless Chrome; every person,
// message and link is invented.
//
//   node tools/pagetest/pins.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const PIN = '1764929160.000100'; // a message in the channel's fixture
const REPLY = '1764929300.000100';

// The pins part as internal/gui renders it (pins.go), from the rows
// below. A long title and a long text check the column's edges.
const state = {
  thread: false, // slk shows a thread beside the conversation
  outcomes: [], landing: 0, failed: false, answer: ['done', ''], gen: 0,
  pins: [
    { who: 'Ines Okafor', day: 'Dec 5', text: 'Rollback steps for the kiosk app are in the runbook, section four.', key: PIN },
    { who: 'Sam Reyes', day: 'Dec 5', text: 'Root cause: the payment queue is dropped when the app restarts while offline for more than ten minutes at a time.', key: REPLY, thread: true },
    { who: 'Refund Desk', day: 'Dec 4', text: 'refund-policy.pdf', file: true, link: 'https://files.example/refund-policy.pdf' },
  ],
  bookmarks: [
    { title: 'Kiosk runbook', site: 'wiki.example/kiosk/runbook', link: 'https://wiki.example/kiosk/runbook' },
    { title: 'The decision on offline queues, written up after the field trial at Dockside and Harbor Loop', site: 'tidewater.slack.com/archives/C2/p1764929160000100', link: 'https://tidewater.slack.com/archives/C2/p1764929160000100', app: true, folder: 'Decisions' },
  ],
};
const fold = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC').toLowerCase();
function pinsHTML() {
  if (!state.gen) return '';
  const list = (name, title, rows, row) => {
    const st = state.loading ? 'loading' : state.failed && name === 'pins' ? 'failed' : 'ready';
    let out = `<section class="plist" data-list="${name}" data-state="${st}"><h3 class="phead">${title}${st === 'ready' ? ` <span class="pcount">${rows.length}</span>` : ''}</h3>`;
    if (st === 'loading') out += '<p class="pempty">Loading…</p>';
    else if (st === 'failed') out += '<p class="note" data-kind="failed" role="status">Loading failed: ratelimited. Press r to retry.</p>';
    out += '<div class="prows">' + (st === 'ready' ? rows.map(row).join('') : '') + '</div></section>';
    return out;
  };
  return `<div class="pins" data-team="T1" data-channel="C1" data-name="#kiosk-app" data-tab="true" data-pane="false">`
    + list('pins', 'Pins', state.pins, (r, i) => `<div class="prow" role="button" data-i="${i}" data-key="${r.file ? '' : r.key}" data-href="${esc(r.link || '')}" data-fold="${esc(fold(r.who + ' ' + r.text))}"><div class="where">${r.file ? '<span class="tag">File</span>' : ''}${r.thread ? '<span class="tag">In a thread</span>' : ''}<span class="when">${r.day}</span></div><div class="who">${esc(r.who)}</div><div class="body"><p>${esc(r.text)}</p></div></div>`)
    + list('bookmarks', 'Bookmarks', state.bookmarks, (r, i) => `<div class="prow" role="button" data-i="${i}" data-key="${esc(r.link)}" data-href="${r.app ? '' : esc(r.link)}"${r.app ? ' data-app' : ''} data-fold="${esc(fold(r.title + ' ' + r.site + ' ' + (r.folder || '')))}"><div class="where"><span class="conv"><span class="cn">${esc(r.site)}</span></span>${r.folder ? `<span class="tag">${esc(r.folder)}</span>` : ''}${r.app ? '<span class="tag">Opens in slk</span>' : ''}</div><div class="who">${esc(r.title)}</div></div>`)
    + '</div>';
}
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>',
  thread: () => (state.thread
    ? '<div class="msgs" data-team="T1" data-thread="C1/9.0"><article class="msg" id="m-9.0"><time class="time">9:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Rafa Linde</span></div><div class="body"><p>The dock opens at nine.</p></div></div></article><article class="msg" id="m-9.1"><time class="time">9:01<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Racks are in.</p></div></div></article></div>'
    : '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk.</p></div>'),
  box: () => '<div data-thread=""></div>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  commands: () => '<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i></div>',
  pins: () => pinsHTML(),
  landing: () => (state.landing ? `<div data-gen="${state.landing}" data-place="T1 C1/" data-ts="${PIN}"></div>` : ''),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'pins-list') {
      state.gen++;
      state.loading = true;
      const o = [b.id, 'pending'];
      state.outcomes.push(o);
      s.push('pins', 'outcomes');
      // slk has the lists: it is done in the update that draws them.
      setTimeout(() => {
        state.loading = false;
        o[1] = 'done';
        s.push('pins', 'outcomes');
      }, 150);
      return;
    }
    if (b.type === 'pins-open') {
      state.outcomes.push([b.id, ...state.answer]);
      if (state.answer[0] === 'done' && b.list === 'pins') state.landing++;
      return s.push('outcomes', 'landing');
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
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const covered = () => js("!!document.querySelector('.pins-in') && document.querySelector('.pins-in').isConnected");
const at = () => js("document.querySelector('.pins-in .prow.at')?.querySelector('.who')?.textContent || ''");
const keyline = () => js("document.getElementById('hints').textContent");
const shown = () => js("[...document.querySelectorAll('.pins-in .prow')].filter((r) => !r.hidden).map((r) => r.querySelector('.who').textContent)");
await page.asReader("slk.focusColumn(document.getElementById('channel'))");

// ---------- p opens the pins ----------
await page.key('p');
check('p asks slk for the lists of the conversation slk shows', await until(() => posts('pins-list').length === 1) && posts('pins-list')[0].team === 'T1' && posts('pins-list')[0].channel === 'C1' && posts('pins-list')[0].thread === '', posts('pins-list'));
check('the view covers the conversation, named for it', await covered() && (await js("document.querySelector('.pins-head').textContent")).includes('#kiosk-app'));
await until(async () => (await at()) !== '');
check('the keyboard starts on the first pin', (await at()) === 'Ines Okafor', await at());
check('the key line is the view\'s', (await keyline()).includes('Open') && (await keyline()).includes('Back'), await keyline());
await shot('pins-760.png');

// ---------- moving ----------
await page.key('j');
await page.key('j');
await page.key('j');
check('j moves through the pins and on into the bookmarks', (await at()) === 'Kiosk runbook', await at());
await page.key('k');
check('k moves back into the pins', (await at()) === 'Refund Desk', await at());
// The key line's "Ctrl+K Actions" is offered over the view, and the key
// does it: it is not the view's k.
const offer = await js("[...document.querySelectorAll('#keyline-right > button')].filter((b) => b.getClientRects().length).map((b) => b.textContent.replace(/\\s+/g, ' ').trim())");
await page.key('k', { ctrl: true });
const actions = { offer, top: await js("slk.top()?.name || ''"), at: await at() };
check('Ctrl+K, which the key line offers over the view ("Ctrl+K Actions"), opens the list of actions and moves no row', offer.includes('Ctrl+K Actions') && actions.top === 'palette' && actions.at === 'Refund Desk', actions);
if (actions.top) await page.key('Escape');
check('... and Esc closes it with the view open and the keyboard on the same row', await covered() && !(await js("slk.top()?.name || ''")) && (await at()) === actions.at, await at());
await page.key('Tab');
check('Tab moves to the other list', (await at()) === 'Kiosk runbook', await at());
await page.key('G');
check('G goes to the end of the list', (await at()).startsWith('The decision'), await at());
await page.key('g');
await page.key('g');
check('g g goes to the start of the list', (await at()) === 'Kiosk runbook', await at());
await page.key('p');
check('p moves to the pins from the bookmarks', (await at()) === 'Ines Okafor', await at());

// ---------- page keys under it do nothing ----------
const before = s.posts.length;
for (const k of ['r', 'E', 'D', 'i', 'a']) await page.key(k);
check("the conversation's keys under the view do nothing", s.posts.length === before && await covered(), s.posts.slice(before));

// ---------- filter ----------
await page.key('/');
check('/ puts the cursor in the filter', await js("document.activeElement?.closest('.pins-filter') !== null"));
await page.type('ROOT');
check('the filter keeps the rows that hold it, case aside', JSON.stringify(await shown()) === JSON.stringify(['Sam Reyes']), await shown());
check('the keyboard is on a row that shows', (await at()) === 'Sam Reyes', await at());
await page.key('Escape');
check('Esc in the filter drops it and leaves the field', (await shown()).length === 5 && !(await js("document.activeElement?.closest('.pins-filter')")), await shown());

// ---------- O opens in herdr ----------
await page.key('O');
await until(() => posts('pins-open').length === 1);
const o = posts('pins-open')[0];
check('O asks slk to open the row the keyboard is on in a new herdr tab', o?.in === 'tab' && o.list === 'pins' && o.key === REPLY && o.index === 1, o);
// The view closes on slk's done; p before that is the view's own p.
check("the view closes on slk's done", await until(async () => !(await covered())));

// ---------- Enter on a pin ----------
await page.asReader("slk.focusColumn(document.getElementById('channel'))");
await page.key('p');
await until(covered);
await until(async () => (await at()) !== '');
await page.key('Enter', { repeat: 4 });
await until(() => posts('pins-open').length === 2);
await sleep(200);
const e = posts('pins-open')[1];
check('Enter, held too, asks slk once to open the pin, naming its row', posts('pins-open').length === 2 && e?.in === '' && e.list === 'pins' && e.index === 0 && e.key === PIN && e.channel === 'C1', { e, n: posts('pins-open').length });
check('the view closes once slk opened it', await until(async () => !(await covered())));
check('the page selects the pinned message', await until(() => js(`document.querySelector('.msg.sel')?.id === 'c-${PIN}'`)), await js("document.querySelector('.msg.sel')?.id"));
// Enter still held as slk's answer lands: a repeat before the page
// painted it holds the keys, and he goes on.
await page.endHold();

// ---------- a refusal ----------
state.answer = ['refused', 'That pin is no longer in the list. Open the pins again.'];
await page.key('p');
await until(async () => (await at()) !== '');
await page.key('j');
await page.key('Enter');
check('a refusal shows in the view and it stays', await until(() => js("document.querySelector('.pins-note').textContent === 'That pin is no longer in the list. Open the pins again.'")) && await covered());
// A row is a button to a screen reader, and to the pointer what it is
// anywhere on the page (page.js, rowButton): a click on one with the
// cursor in the filter takes the cursor out of the field, and the keys
// after it are the view's.
await page.key('/');
const clicks = posts('pins-open').length;
await page.click('.pins-in .plist[data-list="pins"] .prow[data-i="1"] .where');
await until(() => posts('pins-open').length === clicks + 1);
check('a click on a pin, the cursor in the filter, asks slk for that pin and takes the cursor out of the field',
  posts('pins-open').at(-1)?.key === REPLY && !(await js("document.activeElement?.closest('.pins-filter')")) && (await at()) === 'Sam Reyes', { post: posts('pins-open').at(-1), at: await at() });
await page.key('j');
check('... and the next j moves the keyboard down a row and types nothing in the filter', (await at()) === 'Refund Desk' && (await js("document.querySelector('.pins-filter input').value")) === '', await at());
await page.key('k');
state.answer = ['done', ''];
// Opening a pin moves the keys, but slk refused it in its own commit with
// its place as it was: the keys stay in the view (page.js, settles).
check('... and, slk\'s place as it was, holds nothing', !(await js('slk.holding()')), await keyline());

// ---------- a file and a bookmark to the web open in a new tab ----------
const tabs = (await page.tabs()).length;
const opens = posts('pins-open').length;
await page.key('j');
await page.key('Enter');
check('a pinned file opens in a new tab, not through slk', await until(async () => (await page.tabs()).length === tabs + 1) && posts('pins-open').length === opens);
// The reader comes back to the page's tab, where it paints again.
await page.cdp('Page.bringToFront');
check('and the view closes', !(await covered()));

// ---------- the ⋯ menu ----------
await page.click('#chan-head .cmd-more');
const rows = await js("[...document.querySelectorAll('.cmd-menu .cmd-item')].map((b) => b.textContent)");
check('the conversation\'s ⋯ menu has Pins and Bookmarks, with their keys', rows.includes('Pinsp') && rows.includes('BookmarksB'), rows);
await page.asReader("[...document.querySelectorAll('.cmd-menu .cmd-item')].find((b) => b.textContent === 'BookmarksB').click()");
await until(async () => (await at()) !== '');
check('Bookmarks in the menu opens the view on the bookmarks', (await at()) === 'Kiosk runbook', await at());
await page.key('B');
check('B on the bookmarks closes the view, as in slk', await until(async () => !(await covered())));

// ---------- a list that failed ----------
state.failed = true;
await page.key('p');
await until(() => js("!!document.querySelector('.plist[data-state=\"failed\"]')"));
check("a failed list says why, in slk's words", (await js("document.querySelector('.plist[data-list=\"pins\"] .note')?.textContent")) === 'Loading failed: ratelimited. Press r to retry.');
check('the keyboard goes to the bookmarks, which loaded', (await at()) === 'Kiosk runbook', await at());
const asks = posts('pins-list').length;
state.failed = false;
await page.key('r');
check('r asks slk again', await until(() => posts('pins-list').length === asks + 1));
// He presses Esc once the lists he asked for are drawn, as he sees them.
await until(() => js("document.querySelector('.plist[data-list=\"pins\"]')?.dataset.state === 'ready'"));
await page.key('Escape');
check('Esc closes the view', await until(async () => !(await covered())));

// ---------- no conversation: nothing opens ----------
const asked = posts('pins-list').length;
await js("document.getElementById('channel').replaceChildren(Object.assign(document.createElement('div'), { className: 'msgs' }))");
// The conversation went with no act of his: his next key shows the hold,
// and he goes on.
await page.asReader('0');
await page.endHold();
await page.key('p');
await sleep(150);
check('with no conversation shown, p says so and asks nothing', !(await covered()) && posts('pins-list').length === asked && (await js("document.querySelector('.move-note')?.textContent")).includes('Open a conversation'));

// ---------- looks ----------
s.push('channel');
await sleep(300);
await page.asReader("slk.focusColumn(document.getElementById('channel'))");
await page.endHold(); // the conversation came back with no act of his
await page.key('B');
await until(async () => (await at()) !== '');
await page.key('j');
const edges = await js(`(() => {
  const col = document.querySelector('.pins-in').getBoundingClientRect();
  const out = [];
  for (const el of document.querySelectorAll('.pins-in .prow *, .pins-head > *')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > col.right + 1 || r.left < col.left - 30)) out.push(el.className + ' ' + Math.round(r.right));
  }
  return out;
})()`);
check('nothing runs past the column at 760px', edges.length === 0, edges);
await shot('bookmarks-760.png');
await size(1440, 900);
await page.key('p');
await page.key('j');
// The filter is a field beside the title, never half the header.
const filterWidth = await js(`Math.round(document.querySelector('.pins-filter').getBoundingClientRect().width)`);
check('at 1440px the filter keeps a field\'s width', filterWidth > 150 && filterWidth <= 280, filterWidth);
await shot('pins-1440.png');
await size(600, 900);
const edges600 = await js(`(() => {
  const col = document.querySelector('.pins-in').getBoundingClientRect();
  return [...document.querySelectorAll('.pins-in .prow *, .pins-head > *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.right > col.right + 1; }).map((el) => el.className);
})()`);
check('nothing runs past the column at 600px', edges600.length === 0, edges600);
await shot('pins-600.png');

// p or B with the keyboard in the thread beside the conversation: the
// view opens in the conversation's column, and the keyboard goes there,
// as slk's dialog takes the keys from either pane.
await size(1440, 900);
await page.key('Escape');
await until(async () => !(await covered()));
state.thread = true;
s.push('thread');
await until(() => js("!!document.getElementById('m-9.1')"));
await page.endHold(); // slk opened the thread on its own: the reader goes on
await page.asReader("(() => { const el = document.getElementById('m-9.0'); slk.focusColumn(document.getElementById('thread')); select(el); slk.keyline(); })()");
await page.endHold(); // his keys arrive in that thread, which he has not approved: he goes on again
const fromThread = [];
for (const k of ['p', 'B']) {
  await page.key(k);
  await until(covered);
  await until(async () => (await at()) !== '');
  const first = await at();
  await page.key('j');
  fromThread.push({ k, col: await js('slk.col.id'), first, moved: await at(), threadSel: await js("document.querySelector('#thread .msg.sel')?.id || ''") });
  await page.key('Escape');
  await until(async () => !(await covered()));
  await page.asReader("(() => { slk.focusColumn(document.getElementById('thread')); slk.keyline(); })()");
}
check('p or B from the thread column puts the keyboard in the view: j moves its rows, not the thread',
  fromThread.every((f) => f.col === 'channel' && f.first && f.moved && f.moved !== f.first && f.threadSel === 'm-9.0'), fromThread);
state.thread = false;
s.push('thread');

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
