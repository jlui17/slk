// The picker (P1.5) and the open thread (P1.6) as one flow, in the t3
// look: from the sidebar, n opens the picker, k moves to a thread, Enter
// pins it and opens it in the thread view with its own header and
// sentence and the keyboard in its column, the pin's notice offers Undo,
// Esc goes to the sidebar on its row, and Undo unpins it and brings the
// picker back on the same row. The header's Pin (f, or a click) on a
// thread that is not pinned pins it, and the header then offers Unpin.
// Then every view (thread, slack, pick) at 1440, 1100 and 760, with the
// keyboard in each column the view draws, takes h, l, Esc, q, n and
// Enter: the keyboard is in a drawn column before and after each key,
// and no two rules move it back and forth. Every step of the flow is
// shot at 1440, 1100 and 760. The slk look draws none of it.
//
// The open thread's parts are slk's own (fixture/threadstate, written by
// internal/ui's TestThreadStateFixtures): one thread, "Kiosk receipt
// layout", before its pin (not-pinned) and once pinned with one new
// reply (new-1); with no thread open, none. The channel beside it and
// the picker's preview of its threads are this check's own, built from
// the same thread's messages and the shell of slk's preview
// (fixture/picker). Run on lib.mjs's stub and headless Chrome; every
// name is invented.
//
//   node tools/pagetest/pinflow.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const ts = (st, n) => fs.readFileSync(fixture('threadstate', st, `${n}.html`), 'utf8');
const OPEN = ts('not-pinned', 'thread-state').match(/data-thread="([^"]*)"/)[1];
const [CH, TS] = OPEN.split('/');
const TITLE = 'Kiosk receipt layout';
if (ts('new-1', 'thread-state').match(/data-thread="([^"]*)"/)[1] !== OPEN) throw new Error('fixture/threadstate: not-pinned and new-1 are not one thread');

// ---------- this check's channel and previews ----------

// The channel: a thread before the one he pins and a message after it,
// so the picker opens on the newest and k moves to the thread.
const BEFORE = '1796831000.000100';
const AFTER = '1796839900.000100';
const rootOf = (html) => html.match(/<article class="msg" id="m-[\d.]+"[^>]*>[\s\S]*?<\/article>/)[0];
const openRoot = rootOf(ts('not-pinned', 'thread')).replace(`id="m-${TS}"`, `id="c-${TS}"`).replace('</div></div></article>', '<button type="button" class="replies"><span>5 replies</span></button></div></div></article>');
const msg = (t, who, text, replies) => `<article class="msg" id="c-${t}"><time class="time" title="Today">${t === BEFORE ? '8:10' : '9:58'}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body"><p>${text}</p>${replies ? `<button type="button" class="replies"><span>${replies}</span></button>` : ''}</div></div></article>`;
// Older messages first, so the conversation scrolls.
const DOCKS = ['Harbor Loop', 'Dockside', 'Lighthouse Point', 'the ferry stop', 'the market'];
const older = Array.from({ length: 24 }, (_, i) => {
  const t = `${1796820000 + i * 300}.000100`;
  return `<article class="msg" id="c-${t}"><time class="time" title="Today">7:${String(10 + i).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Kiosk ${i + 1} at ${DOCKS[i % DOCKS.length]} is checked and charging.</p></div></div></article>`;
}).join('');
// The newest is the reader's own (a question: Delete message?).
const channelHTML = `<div class="msgs" data-team="T1" data-thread="${CH}/"><div class="day" id="cd-${BEFORE}">Today</div>${older}${msg(BEFORE, 'Owen Pike', 'The rental kiosk shows yesterday\'s prices.', '2 replies')}${openRoot}${msg(AFTER, 'Rowan Ashby', 'Who has the spare kiosk keys this week?', '').replace('<article class="msg"', '<article class="msg own"')}</div>`;

// previewOf is slk's preview (the shell of fixture/picker/preview-2) of
// the thread t, titled title, its stream the messages msgs (ids as the
// preview renders them, p- and pd-).
const shell = fs.readFileSync(fixture('picker', 'preview-2.html'), 'utf8');
const shellKey = shell.match(/data-key="([^"]*)"/)[1];
const shellTitle = shell.match(/data-draft="([^"]*)"/)[1];
const previewOf = (t, title, msgs) => {
  const [sch, sts] = shellKey.split('/');
  return shell.split(shellKey).join(`${CH}/${t}`).replace(`data-channel="${sch}"`, `data-channel="${CH}"`).replace(`data-thread="${sts}"`, `data-thread="${t}"`)
    .split(shellTitle).join(title)
    .replace(/<div class="pv-meta"><div class="in">[\s\S]*?<\/div><\/div>/, `<div class="pv-meta"><div class="in">${metaOf(msgs)}</div></div>`)
    .replace(/<div class="msgs"[\s\S]*<\/div><\/div><\/div><p class="pv-foot">/, `${msgs}</div></div><p class="pv-foot">`);
};
// metaOf is the preview's meta line for the messages msgs, by slk's
// rules (previewReplies, previewPeople): the replies under the root, and
// who wrote, an agent (its APP tag) named apart. The shell's own line is
// its 3-reply thread's.
function metaOf(msgs) {
  const replies = (msgs.match(/<article /g) || []).length - 1;
  const names = [...msgs.matchAll(/class="name">([^<]*)<\/span>(<span class="tag">APP)?/g)];
  const agent = names.find((n) => n[2])?.[1] || '';
  const people = new Set(names.filter((n) => !n[2]).map((n) => n[1])).size;
  const words = (people === 1 ? '1 person' : `${people} people`) + (agent ? ` and ${agent}` : '');
  const count = replies === 0 ? 'No replies yet' : replies === 1 ? '1 reply' : `${replies} replies`;
  return `<span>${count}</span><span class="sep" aria-hidden="true">·</span><span>${words}</span>`;
}
const asPreview = (msgs) => msgs.replace(/id="m-/g, 'id="p-').replace(/id="d-/g, 'id="pd-');
const previews = {
  [TS]: previewOf(TS, TITLE, asPreview(ts('not-pinned', 'thread'))),
  [BEFORE]: previewOf(BEFORE, 'The rental kiosk shows yesterday\'s prices.', `<div class="msgs" data-team="T1" data-thread="${CH}/${BEFORE}">${msg(BEFORE, 'Owen Pike', 'The rental kiosk shows yesterday\'s prices.', '').replace(/id="c-/, 'id="p-')}</div>`),
  [AFTER]: previewOf(AFTER, 'Who has the spare kiosk keys this week?', `<div class="msgs" data-team="T1" data-thread="${CH}/${AFTER}">${msg(AFTER, 'Rowan Ashby', 'Who has the spare kiosk keys this week?', '').replace(/id="c-/, 'id="p-')}</div>`),
};

// The pin's notice, as slk draws it into the sidebar's part (pinned.js shows it as a toast).
const noticeOf = (id) => `<div class="pn-notice" role="status" data-id="${id}" data-ring="${esc(OPEN)}" data-channel="${CH}" data-thread="${TS}" hidden><span class="t"><b>Pinned. It is in your list</b><span class="tt">${TITLE}</span></span><button type="button" class="pn-undo" tabindex="-1">Undo</button></div>`;
const withNotice = (html, id) => html.replace('<div class="pn-snooze"', `${noticeOf(id)}<div class="pn-snooze"`);

// ---------- the stub ----------

// slk's state: which thread is open (none, or OPEN), whether it is
// pinned, and the notice of the last pin.
const state = { open: false, pinned: false, notice: 0, outcomes: [], preview: fx0(), pills: false };
function fx0() {
  return fs.readFileSync(fixture('picker', 'preview-none.html'), 'utf8');
}
const threadPart = (n) => () => (state.open ? ts(state.pinned ? 'new-1' : 'not-pinned', n) : ts('none', n));
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => base(n)])),
  // pills: every message with a reaction pill (invented), for the jump cells.
  channel: () => (state.pills ? channelHTML.replaceAll('</p></div></div></article>', '</p></div><div class="reacts"><button type="button" class="react" data-emoji="thumbsup" title=":thumbsup:" aria-pressed="false"><span class="emoji">👍</span>1</button></div></div></article>') : channelHTML),
  head: threadPart('head'),
  thread: threadPart('thread'),
  box: threadPart('box'),
  'thread-state': threadPart('thread-state'),
  // The sidebar: not-pinned's (OPEN is not a row), or new-1's (OPEN is
  // the open row), with the last pin's notice.
  pinned: () => (state.pinned ? (state.notice ? withNotice(ts('new-1', 'pinned'), state.notice) : ts('new-1', 'pinned')) : ts('not-pinned', 'pinned')),
  'thread-preview': () => state.preview,
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
};
const slkParts = ['head', 'thread', 'box', 'thread-state', 'pinned'];
let notices = 60;
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'preview-thread') {
      setTimeout(() => {
        state.preview = previews[b.thread] || fx0();
        s.push('thread-preview');
      }, 20);
      return;
    }
    // slk pins the thread (and with open, opens it), or unpins it on Undo.
    if (b.type === 'pin-thread' && `${b.channel}/${b.thread}` === OPEN) {
      state.pinned = true;
      state.notice = ++notices;
      if (b.open) state.open = true;
      s.push(...slkParts, { by: b.id }); // the request's own commit, as slk's
    }
    // Enter on its root opens the thread in slk, q closes it.
    if (b.type === 'open-thread' && b.channel === CH && (b.thread || b.message) === TS) {
      state.open = true;
      s.push(...slkParts, { by: b.id }); // the request's own commit, as slk's
    }
    if (b.type === 'close-thread') {
      state.open = false;
      s.push(...slkParts, { by: b.id }); // the request's own commit, as slk's
    }
    if (b.type === 'undo-thread-move' && `${b.channel}/${b.thread}` === OPEN) {
      state.pinned = false;
      state.notice = 0;
      s.push(...slkParts, { by: b.id }); // the request's own commit, as slk's
    }
    setTimeout(() => {
      state.outcomes.push([b.id, 'done']);
      s.push('outcomes');
    }, 30);
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
// The presses below that come so long after a change name their time
// (soonThenLate): this row first, which proves Chrome keeps it.
await page.timedPresses();
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);

// where is the keyboard, the view and what the page draws of the open
// thread; drawn says whether the keyboard's own column shows.
const where = () => js(`(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().right > 0 && el.getBoundingClientRect().left < innerWidth;
  const kb = slk.pinnedList.active() ? 'sidebar' : slk.list.active() ? 'list' : slk.picker?.active() ? 'preview' : slk.col.id;
  const colEl = { sidebar: document.getElementById('pinned'), list: document.getElementById('list'), preview: document.getElementById('col-side'), channel: channel.closest('.col'), thread: thread.closest('.col') }[kb];
  const c = document.querySelector('#head .ts-controls');
  const sen = document.querySelector('.ts-row .ts-sentence');
  return {
    view: frameEl.dataset.view, kb, drawn: vis(colEl),
    sel: document.querySelector('#channel article.msg.sel')?.id.slice(2) || '',
    row: slk.pinnedList.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : '',
    pv: document.querySelector('#col-side > .pv:not(.stale)')?.dataset.key ?? null,
    title: vis(document.querySelector('#head .ts-title')) ? document.querySelector('#head .ts-title .tt').textContent : '',
    for: c?.dataset.for ?? '',
    controls: c ? [...c.querySelectorAll('[data-action]')].filter(vis).map((b) => b.dataset.action) : [],
    sentence: vis(sen) ? sen.textContent.trim() : '',
    undo: vis(document.querySelector('#pn-toast .pn-undo')),
    hints: [...document.querySelectorAll('#hints > *')].filter(vis).map((h) => h.textContent.replace(/\\s+/g, ' ').trim()),
    esc: vis(document.querySelector('#keyline .ts-esc')) && document.querySelector('#keyline .ts-esc').nextElementSibling?.id === 'keyline-right',
    right: [...(document.getElementById('keyline-right')?.children ?? [])].filter((c) => !c.hidden).map((c) => c.textContent.trim()).join(' ').trim(),
  };
})()`);
const named = (w, word) => w.hints.some((h) => h.includes(word));
// showSlk is a commit of slk on its own (by no request of the page's):
// one that moves slk's place holds the keys (page.js), and the reader's
// Esc goes on (endHold), as the setups below do.
const showSlk = () => s.push(...slkParts, 'channel');
// reset puts slk back to no thread open, nothing pinned, and the page
// in the thread view with the keyboard in the sidebar, the reader's act.
// A thread slk closed on its own under his keys holds them (page.js),
// and his keys' arrival in its column says so again: his Esc goes on.
const reset = async () => {
  for (let i = 0; i < 3; i++) await page.key('Escape');
  state.open = false;
  state.pinned = false;
  state.notice = 0;
  showSlk();
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === '' && !document.querySelector('#pinned .pn-row[data-key="${OPEN}"]')`));
  await page.endHold();
  await page.asReader("(slk.list.leave(), slk.pinned.view('thread'), slk.pinnedList.enter(), slk.keyline(), true)");
  await page.endHold();
  await sleep(250);
};
const shot = async (name) => {
  if (look === 't3') await page.shot(`pinflow-${name}.png`);
};

if (look !== 't3') {
  // ---------- the slk look: nothing of it ----------
  const before = s.posts.length;
  for (const k of ['n', 'f']) await page.key(k);
  await sleep(300);
  const w = await js("({ view: frameEl.dataset.view ?? null, ts: !!document.querySelector('#head .ts-controls [data-action]'), bar: !!document.querySelector('.pickbar')?.getClientRects().length })");
  check('slk: n opens no picker and draws no thread state', w.view !== 'pick' && !w.ts && !w.bar, w);
  check('slk: n and f send no pin', !posted(before, 'pin-thread').length, posted(before));
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- the flow, at each width ----------

for (const width of [1440, 1100, 760]) {
  // A fresh page: the picker opens where the reader last was in Slack,
  // and the last width's Undo left him on the thread.
  await page.open(s.url);
  await page.size(width, 900);
  await reset();
  let w = await where();
  // At 760 the sidebar's line has no room for it before "Ctrl+K Actions"
  // and "? All keys", which end the line: the list of actions and All
  // keys have it.
  check(`${width}: from the sidebar (no thread open), the key line names "n New thread"${width > 760 ? '' : ' where it has room: the keyboard is in the sidebar'}`, w.kb === 'sidebar' && w.drawn && (width === 760 || named(w, 'New thread')), w);
  await shot(`0-sidebar-${width}`);

  let from = s.posts.length;
  await page.key('n');
  await until(async () => (await where()).view === 'pick');
  await sleep(200);
  w = await where();
  check(`${width}: n opens the picker with the keyboard in the conversation, on its newest message`, w.view === 'pick' && w.kb === 'channel' && w.drawn && w.sel === AFTER, w);

  await page.key('k');
  await until(async () => (await where()).pv === OPEN);
  w = await where();
  check(`${width}: k moves to the thread, and the preview shows it`, w.sel === TS && w.pv === OPEN && w.kb === 'channel' && w.drawn, w);
  const counts = await js(`(() => { const pv = document.querySelector('.pv'); return { root: document.getElementById('c-${TS}')?.querySelector('.replies')?.textContent.trim(), meta: pv?.querySelector('.pv-meta .in span')?.textContent.trim(), drawn: pv ? pv.querySelectorAll('article.msg').length - 1 : -1 }; })()`);
  check(`${width}: the preview counts the replies the conversation counts and it draws ("5 replies")`, counts.root === '5 replies' && counts.meta === '5 replies' && counts.drawn === 5, counts);
  check(`${width}: moving sent no pin and opened no thread`, !posted(from).some((p) => p.type !== 'preview-thread'), posted(from));
  await shot(`1-picker-${width}`);

  from = s.posts.length;
  await page.key('Enter');
  const landed = await until(async () => {
    const x = await where();
    return x.view === 'thread' && x.for === OPEN && x.undo;
  });
  await sleep(250);
  w = await where();
  const pin = posted(from, 'pin-thread');
  check(`${width}: Enter sends one pin of the thread, open`, pin.length === 1 && pin[0].open === true && `${pin[0].channel}/${pin[0].thread}` === OPEN, pin);
  check(`${width}: it lands in the thread view, the keyboard in the thread's column, which shows`, landed && w.view === 'thread' && w.kb === 'thread' && w.drawn, w);
  check(`${width}: the header and sentence are the thread just pinned's: "${TITLE}", Unpin among its controls, "1 new."`, w.title === TITLE && w.for === OPEN && w.controls.includes('unpin-thread') && !w.controls.includes('pin-thread') && w.sentence.startsWith('1 new.'), w);
  // The line ends with "Ctrl+K Actions" and "? All keys" at every width.
  // At 760 it has no room for all three of the thread's keys: it keeps
  // Settle and drops from its end what does not fit, as it drops any
  // hint. The header's controls, the list of actions and All keys have
  // them.
  check(`${width}: the key line names the open thread's keys (Settle${width > 760 ? ', Snooze, Unpin' : ''}), with "Esc Sidebar" just before "Ctrl+K Actions" and "? All keys"`, named(w, 'Settle') && (width === 760 || (named(w, 'Snooze') && named(w, 'Unpin'))) && w.esc && w.right === 'Ctrl+K Actions ? All keys', w);
  // n New thread follows a message's own keys on the line (P1.5), so at
  // 760, with the thread's reply selected, it is cut for room; ? lists it.
  if (width > 760) check(`${width}: the same key line names "n New thread" beside "Esc Sidebar"`, named(w, 'New thread') && w.esc, w);
  check(`${width}: the pin's notice shows with Undo`, w.undo, w);
  await shot(`2-pinned-open-${width}`);

  await page.key('Escape');
  await until(async () => (await where()).kb === 'sidebar');
  w = await where();
  check(`${width}: Esc moves the keyboard to the sidebar, on the thread's row`, w.kb === 'sidebar' && w.drawn && w.row === OPEN && w.view === 'thread', w);
  await shot(`3-sidebar-row-${width}`);

  from = s.posts.length;
  await page.click('#pn-toast .pn-undo');
  const back = await until(async () => {
    const x = await where();
    return x.view === 'pick' && x.sel === TS;
  });
  await sleep(250);
  w = await where();
  check(`${width}: Undo sends the undo of that pin`, posted(from, 'undo-thread-move').length === 1, posted(from));
  check(`${width}: Undo brings the picker back on the same row, the keyboard in the conversation`, back && w.view === 'pick' && w.kb === 'channel' && w.drawn && w.sel === TS, w);
  await shot(`4-undo-picker-${width}`);
}

// ---------- the header's Pin on a thread that is not pinned ----------

for (const [width, how] of [[1440, 'f'], [1100, 'click'], [760, 'f']]) {
  await page.size(width, 900);
  await reset();
  state.open = true;
  showSlk();
  await until(async () => (await where()).for === OPEN);
  await page.endHold();
  await page.asReader("(slk.pinnedList.leave(), slk.focusColumn(thread), slk.keyline(), true)");
  await sleep(200);
  let w = await where();
  check(`${width}: a thread that is not pinned shows "Pin" in its header, and "Not pinned."`, w.controls.join() === 'pin-thread' && w.sentence.startsWith('Not pinned.') && w.kb === 'thread', w);
  await shot(`5-not-pinned-${width}`);
  const was = { kb: w.kb, sel: await js("slk.selected()?.id || ''") };
  const from = s.posts.length;
  if (how === 'f') await page.key('f');
  else await page.click('#head .ts-controls [data-action="pin-thread"]');
  await until(async () => (await where()).controls.includes('unpin-thread'));
  await sleep(250);
  w = await where();
  const pin = posted(from, 'pin-thread');
  check(`${width}: ${how === 'f' ? 'f' : 'a click on Pin'} sends the pin, not open`, pin.length === 1 && pin[0].open === false && `${pin[0].channel}/${pin[0].thread}` === OPEN, pin);
  check(`${width}: the thread is pinned: the header then shows Unpin and no Pin, and the sentence no "Not pinned."`, w.controls.includes('unpin-thread') && !w.controls.includes('pin-thread') && !w.sentence.startsWith('Not pinned.'), w);
  check(`${width}: the pin moved no keyboard and no selection`, w.kb === was.kb && (await js("slk.selected()?.id || ''")) === was.sel && w.view === 'thread', { w, was });
  await shot(`6-pinned-here-${width}`);
}

// ---------- the picker's bar breaks in balanced lines ----------

// Under 900 px the bar's sentence wraps in balanced lines: no line is
// one word alone, and no sentence leaves its last word to the next line
// ("… pins it and opens / it. Esc pins nothing." was).
const barLines = () => js(`(() => {
  const tx = document.querySelector('.pickbar .tx');
  const words = [];
  const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    for (const m of n.data.matchAll(/\\S+/g)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      words.push({ w: m[0], top: Math.round(r.getClientRects()[0]?.top ?? -1) });
    }
  }
  const lines = [];
  for (const x of words) {
    if (!lines.length || Math.abs(lines.at(-1).top - x.top) > 4) lines.push({ top: x.top, words: [] });
    lines.at(-1).words.push(x.w);
  }
  return lines.map((l) => l.words.join(' '));
})()`);
await page.open(s.url);
await reset();
await page.key('n');
await until(async () => (await where()).view === 'pick');
for (const width of [760, 820, 899]) {
  await page.size(width, 900);
  await sleep(200);
  const lines = await barLines();
  check(`${width}: the picker's bar wraps with more than one word on every line, the last too, and no line starts with the last word of a sentence`, lines.length >= 1 && lines.every((l) => l.split(' ').length > 1) && !lines.slice(1).some((l) => /[.?!]$/.test(l.split(' ')[0])), lines);
  if (width === 760) await shot('7-bar-760');
}
await page.key('Escape');

// ---------- plain Slack with a thread open: h, l, n and Esc ----------

// The Slack view's columns are P1.5's rooms, which show the keyboard's
// column; P1.6's rule (keyboardShows) moves the keyboard out of the
// thread's column only while no thread is open, and columns.js's rule
// under besideFrom (the thread takes the channel's place) is the thread
// view's alone. Each key lands where it names, at every width.
for (const width of [1440, 1100, 760]) {
  await page.open(s.url);
  await page.size(width, 900);
  await reset();
  state.open = true;
  state.pinned = true;
  showSlk();
  await until(async () => (await where()).for === OPEN);
  await page.endHold();
  await page.asReader("(slk.pinnedList.leave(), slk.pinned.view('slack'), slk.focusColumn(thread), slk.keyline(), true)");
  await sleep(250);
  const steps = [];
  for (const k of ['h', 'l', 'h', 'n', 'Escape']) {
    await page.key(k);
    await sleep(350);
    const x = await where();
    steps.push({ key: k, view: x.view, kb: x.kb, drawn: x.drawn });
  }
  const want = [['slack', 'channel'], ['slack', 'thread'], ['slack', 'channel'], ['pick', 'channel'], ['slack', 'channel']];
  check(`${width}: in plain Slack with a thread open, h l h n Esc put the keyboard in the channel, the thread, the channel, the picker's conversation and back in the channel, each drawn`, steps.every((x, i) => x.view === want[i][0] && x.kb === want[i][1] && x.drawn), steps);
}

// ---------- the narrow window: what P1.5 decided, and a resize ----------

const cols = () => js(`(() => { const v = (el) => !!el && el.getClientRects().length > 0;
  return { chan: v(channel.closest('.col')), thread: v(thread.closest('.col')), top: slk.top()?.name || '', moreAt: document.querySelector('#more-menu') ? true : false,
    sel: slk.selected()?.id || '', selShown: (() => { const el = slk.selected()?.el; if (!el) return false; const r = el.getBoundingClientRect(); return v(el) && r.bottom > 0 && r.top < innerHeight; })(),
    box: document.activeElement?.tagName === 'TEXTAREA' ? document.activeElement.value : null, boxShown: document.activeElement?.tagName === 'TEXTAREA' && v(document.activeElement),
    scroll: Math.round(chanStream.scrollTop), bottom: chanStream.scrollTop + chanStream.clientHeight >= chanStream.scrollHeight - 4 }; })()`);

// The reader opens a thread under 900 px (Enter, his own key): it takes
// the one column and the keyboard goes with it; q brings the
// conversation back where it was scrolled.
await page.open(s.url);
await page.size(760, 900);
await reset();
await page.asReader(`(slk.pinnedList.leave(), slk.pinned.view('slack'), slk.focusColumn(channel), select(document.getElementById('c-${TS}')), slk.keyline(), true)`);
await sleep(250);
await js('(chanStream.scrollTop = Math.max(0, chanStream.scrollTop - 120), true)');
await sleep(250);
let before = { ...(await where()), ...(await cols()) };
let from = s.posts.length;
await page.key('Enter');
await until(async () => (await where()).kb === 'thread');
await sleep(300);
let w = { ...(await where()), ...(await cols()) };
check('760: Enter on a root in plain Slack opens its thread in slk', posted(from, 'open-thread').length === 1, posted(from));
check('760: the thread the reader opened takes the one column, and the keyboard goes with it', w.view === 'slack' && w.kb === 'thread' && w.thread && !w.chan, { before, w });
await shot('8-opened-760');
from = s.posts.length;
await page.key('q');
await until(async () => (await where()).kb === 'channel');
await sleep(300);
w = { ...(await where()), ...(await cols()) };
check('760: q closes it, and the conversation comes back with the keyboard, scrolled where it was', posted(from, 'close-thread').length === 1 && w.kb === 'channel' && w.chan && !before.bottom && Math.abs(w.scroll - before.scroll) <= 2, { before: { scroll: before.scroll, bottom: before.bottom }, w });

// A resize is no key of his: with a thread open and the keyboard in the
// conversation, narrowing keeps the conversation and the keyboard in it,
// the thread is a named key away, and widening shows both again. What he
// had open stays and acts only on what shows.
await page.size(1440, 900);
await reset();
state.open = true;
showSlk();
await until(async () => (await where()).for === OPEN);
await page.endHold();
await page.asReader(`(slk.pinnedList.leave(), slk.pinned.view('slack'), slk.focusColumn(channel), select(document.getElementById('c-${TS}')), slk.keyline(), true)`);
await sleep(250);
w = { ...(await where()), ...(await cols()) };
check('1440: plain Slack with a thread open shows both columns, the keyboard in the conversation', w.kb === 'channel' && w.chan && w.thread, w);
// A menu on the selected message.
await page.key('M');
await until(async () => (await cols()).top === 'more');
await page.size(760, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()) };
check('760: narrowing with the More menu open keeps the conversation, the keyboard and the menu on its message, which shows', w.kb === 'channel' && w.chan && !w.thread && w.top === 'more' && w.selShown, w);
await page.size(1440, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()) };
check('1440: widening again shows both columns, the menu still on its message, the keyboard where it was', w.kb === 'channel' && w.chan && w.thread && w.top === 'more' && w.selShown, w);
await page.key('Escape');
await sleep(200);
// A question on the reader's own message.
await page.asReader(`(select(document.getElementById('c-${AFTER}')), slk.keyline(), true)`);
await page.key('D');
await until(() => js('!!slk.ask.current()'));
await page.size(760, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()), asked: await js('!!slk.ask.current()') };
check('760: narrowing with a question open (Delete message?) keeps it on its message, which shows, the keyboard in the conversation', w.asked && w.kb === 'channel' && w.chan && w.selShown && w.sel === `c-${AFTER}`, w);
await page.size(1440, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()), asked: await js('!!slk.ask.current()') };
check('1440: widening again keeps the question on its message, both columns shown', w.asked && w.chan && w.thread && w.selShown, w);
from = s.posts.length;
await page.key('Escape');
await sleep(250);
check('Esc closes the question and deletes nothing', !(await js('!!slk.ask.current()')) && !posted(from).some((p) => /delete/.test(p.type)), posted(from));
await page.asReader(`(select(document.getElementById('c-${TS}')), slk.keyline(), true)`);
// Text in the conversation's box.
await page.key('i');
await sleep(200);
for (const ch of 'van keys') await page.key(ch);
await page.size(760, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()) };
check('760: narrowing with text in the conversation\'s box keeps the box, its text and the cursor, and shows them', w.box === 'van keys' && w.boxShown && w.chan && !w.thread, w);
await page.size(1440, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()) };
check('1440: widening again keeps the text and the cursor, both columns shown', w.box === 'van keys' && w.boxShown && w.chan && w.thread, w);
await page.key('Escape');
await sleep(200);
// Narrow again: the thread is reached by l, which the key line names.
await page.size(760, 900);
await sleep(400);
w = await where();
check('760: the key line names "Columns" (h l), the way to the thread', named(w, 'Columns') && w.kb === 'channel', w);
await page.key('l');
await sleep(350);
w = { ...(await where()), ...(await cols()) };
check('760: l takes the keyboard to the thread, which then shows', w.kb === 'thread' && w.thread && w.drawn, w);
await page.size(1440, 900);
await sleep(400);
w = { ...(await where()), ...(await cols()) };
check('1440: widening shows both columns with the keyboard still in the thread', w.kb === 'thread' && w.chan && w.thread, w);
await js("(document.querySelector('#chan-dock textarea, textarea') && (document.querySelectorAll('textarea').forEach((t) => { t.value = ''; t.dispatchEvent(new Event('input')); })), true)");

// ---------- the two keyboard rules together ----------

// Every view at every width, with the keyboard in each column the view
// draws, takes h, l, Esc, q, n and Enter. Before and after each key the
// keyboard is in a column that is drawn; a sampler every frame records
// where it is, and it may move once, never back. The thread OPEN is open
// and pinned, so every column has something.
await js(`(() => { window.__kbTrail = []; const at = () => (slk.pinnedList.active() ? 'sidebar' : slk.list.active() ? 'list' : slk.picker?.active() ? 'preview' : slk.col.id); const tick = () => { const a = at(); if (window.__kbTrail.at(-1) !== a) window.__kbTrail.push(a); requestAnimationFrame(tick); }; tick(); })()`);
const into = {
  sidebar: "slk.pinnedList.enter()",
  list: "(slk.pinnedList.leave(), slk.list.enter())",
  channel: "(slk.pinnedList.leave(), slk.list.leave(), slk.focusColumn(channel))",
  thread: "(slk.pinnedList.leave(), slk.list.leave(), slk.focusColumn(thread))",
  preview: "(slk.pinnedList.leave(), slk.list.leave(), slk.picker.enter())",
};
const walk = { cases: 0, bad: [], flaps: [], skipped: [] };
for (const width of [1440, 1100, 760]) {
  await page.size(width, 900);
  for (const v of ['thread', 'slack', 'pick']) {
    for (const col of Object.keys(into)) {
      for (const key of ['h', 'l', 'Escape', 'q', 'n', 'Enter']) {
        // The same start for every key: OPEN open and pinned, view v, the
        // keyboard put into col by the reader's act.
        for (let i = 0; i < 3; i++) await page.key('Escape');
        state.open = true;
        state.pinned = true;
        state.notice = 0;
        showSlk();
        await until(async () => (await where()).for === OPEN);
        await page.endHold();
        // The preview takes the keyboard once it is drawn: a second act.
        await page.asReader(`(slk.pinned.view(${JSON.stringify(v)}), ${col === 'preview' ? into.channel : into[col]}, slk.keyline(), true)`);
        if (v === 'pick') await until(async () => (await where()).pv !== null, 1000);
        if (col === 'preview' && v === 'pick') await page.asReader(`(${into.preview}, slk.keyline(), true)`);
        await sleep(150);
        const start = await where();
        if (start.view !== v || start.kb !== col) {
          // The view does not draw this column at this width (or will not
          // take the keyboard there): the rules moved it, or it never went.
          if (!start.drawn) walk.bad.push({ width, v, col, key, at: 'start', start });
          walk.skipped.push(`${width} ${v} ${col} (to ${start.kb})`);
          break;
        }
        if (!start.drawn) {
          walk.bad.push({ width, v, col, key, at: 'start', start });
          continue;
        }
        await js('(window.__kbTrail = [window.__kbTrail.at(-1)], true)');
        await page.key(key);
        await sleep(350);
        const end = await where();
        const trail = await js('window.__kbTrail');
        walk.cases++;
        if (!end.drawn) walk.bad.push({ width, v, col, key, end });
        if (new Set(trail).size !== trail.length) walk.flaps.push({ width, v, col, key, trail });
      }
    }
  }
}
const skipped = [...new Set(walk.skipped)];
check(`every view at 1440, 1100 and 760, the keyboard in each column the view draws, h l Esc q n Enter: the keyboard is in a drawn column before and after each key (${walk.cases} keys; columns a view does not draw: ${skipped.length})`, walk.cases > 100 && !walk.bad.length, walk.bad.slice(0, 6));
check('no key moves the keyboard back to a column it left (the two rules never fight)', !walk.flaps.length, walk.flaps.slice(0, 6));
console.log('WALK not drawn, skipped: ' + JSON.stringify(skipped));

// The same in the slk look, where a thread takes the conversation's
// column under 1280 px (slk.layout.besideFrom), so at 1100 too.
await page.size(1100, 900);
await reset();
await page.key('e', { ctrl: true });
await until(async () => (await lookOf(page)).look === 'slk');
await reset();
await page.asReader(`(slk.pinnedList.leave(), slk.pinned.view('slack'), slk.focusColumn(channel), select(document.getElementById('c-${TS}')), slk.keyline(), true)`);
await sleep(250);
await js('(chanStream.scrollTop = Math.max(0, chanStream.scrollTop - 120), true)');
await sleep(250);
before = await cols();
await page.key('Enter');
await until(async () => (await where()).kb === 'thread');
await sleep(300);
const taken = await cols();
from = s.posts.length;
await page.key('q');
await until(async () => (await where()).kb === 'channel');
await sleep(300);
w = { ...(await where()), ...(await cols()) };
check('slk look, 1100: the thread takes the conversation\'s column, and q brings the conversation back scrolled where it was', taken.thread && !taken.chan && posted(from, 'close-thread').length === 1 && w.chan && !before.bottom && Math.abs(w.scroll - before.scroll) <= 2, { before: { scroll: before.scroll, bottom: before.bottom }, taken: { chan: taken.chan, thread: taken.thread }, w });

// Back to the t3 look for the cells below.
await page.key('e', { ctrl: true });
await until(async () => (await lookOf(page)).look === 't3');

// A press soon after a change, then one after the still time, on p. The
// soon one is a timed press (lib.mjs): it carries the time d ms after the
// anchor (the first frame of the change, window.__a) on the page's clock,
// which is what the page judges it by however late a loaded machine
// delivers it; a sleep on this side's clock sent it 110 to 180 ms late
// there, past the still time. A press the page refuses never reaches the
// window. arm notes the toasts and the anchor's frame, the first in which
// changed() holds.
const arm = (changed) => js(`(() => {
  const a = window.__a = { at: null, pd: null, toasts: [] };
  addEventListener('pointerdown', (e) => { a.pd ??= e.timeStamp; }, { capture: true, once: true });
  const toast = slk.toast;
  slk.toast = function (text, kind) { a.toasts.push(String(text)); return toast.call(this, text, kind); };
  const changed = ${changed};
  const tick = () => { if (changed()) a.at = performance.now(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  return true;
})()`);
const soonThenLate = async (p, d, why, acted) => {
  const sent = d;
  page.refusedPress(why, { at: (await js('window.__a.at')) + d });
  await page.mouse(p.x, p.y, true);
  await sleep(200);
  // pd: when the press reached the window, if the page let it (null: refused).
  const soon = { sent, pd: await js('window.__a.pd == null ? null : Math.round(window.__a.pd - window.__a.at)'), acted: await acted(), toasts: await js('window.__a.toasts.slice()') };
  await sleep(600);
  await page.endHold();
  await page.mouse(p.x, p.y, true);
  await sleep(300);
  return { soon, late: await acted() };
};
const refusedThenActs = (r) => !!r.p && !r.soon.acted && r.soon.toasts.includes('The page moved. Click again.') && r.late;

// At 760 a thread slk opens takes the conversation's column, and q gives
// the conversation back at the place it had: each message comes back to
// the box it had before the thread, where the thread stood a moment ago.
// A press on one about 120, 180 and 350 ms after the conversation shows
// again selects nothing; once the still time has passed, the same press
// selects it.
await page.size(760, 900);
for (const d of [120, 180, 350]) {
  let r = null;
  do {
    await reset();
    await page.asReader(`(slk.pinnedList.leave(), slk.pinned.view('slack'), slk.focusColumn(channel), select(document.getElementById('c-${TS}')), slk.keyline(), true)`);
    await sleep(250);
    await js('(chanStream.scrollTop = Math.max(0, chanStream.scrollTop - 120), true)');
    await sleep(250);
    state.open = true;
    s.push(...slkParts);
    await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)}`));
    await sleep(800);
    const opened = await cols();
    if (!opened.thread || opened.chan) {
      r = { opened };
      break;
    }
    // q is his first key since slk opened the thread: it acts where his
    // keys are, in the thread, the one column that shows.
    await arm('() => chanStream.clientHeight > 0');
    await page.key('q');
    await until(() => js('window.__a.at != null'), 1000);
    const p = await js(`(() => {
      const sr = chanStream.getBoundingClientRect();
      for (const el of chanStream.querySelectorAll('article.msg:not(.sel)')) {
        const r = el.getBoundingClientRect();
        if (r.top < sr.top + 4 || r.bottom > sr.bottom - 4) continue;
        const x = Math.round(r.left + 60);
        const y = Math.round((r.top + r.bottom) / 2);
        const at = document.elementFromPoint(x, y);
        if (at && el.contains(at) && !slk.acting(at)) return { id: el.id, x, y };
      }
      return null;
    })()`);
    if (!p) {
      r = { opened, p, afterQ: await cols(), posts: s.posts.slice(-3).map((x) => x.type) };
      break;
    }
    r = { opened, p, ...(await soonThenLate(p, d, `a press on a message q brought back, about ${d} ms after`, () => js(`slk.selected()?.id === ${JSON.stringify(p.id)}`))) };
  } while (false);
  check(`760: q gives the conversation back, and a press on a message there about ${d} ms after selects nothing; after the still time it selects it`, !!r.soon && refusedThenActs(r), r);
}

// g g (First) takes the newest messages out of view in one jump, and G
// (Newest) brings them back to the boxes they had, where older ones stood
// a moment ago. A key of his that jumps moves what is in view as much as
// a change of the page's: a press on a reaction pill back in its box about
// 40, 160 and 350 ms after G posts no react; once the still time has
// passed, the same press posts one.
await page.size(800, 900);
state.pills = true;
const pillBoxes = () => js(`Object.fromEntries([...chanStream.querySelectorAll('article.msg .react')].map((el) => { const r = el.getBoundingClientRect(); const sr = chanStream.getBoundingClientRect(); return [el.closest('article').id, r.bottom > sr.top && r.top < sr.bottom ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null]; }))`);
for (const d of [40, 160, 350]) {
  let r = null;
  do {
    await reset();
    await page.asReader(`(slk.pinnedList.leave(), slk.pinned.view('slack'), slk.focusColumn(channel), select(document.getElementById('c-${AFTER}')), slk.keyline(), true)`);
    await sleep(300);
    await page.key('G');
    await sleep(500);
    const start = await pillBoxes();
    await page.key('g');
    await page.key('g');
    await sleep(500);
    const up = await pillBoxes();
    await arm(`((s0) => () => chanStream.scrollTop !== s0)(chanStream.scrollTop)`);
    const from = s.posts.length;
    await page.key('G');
    await until(() => js('window.__a.at != null'), 1000);
    const now = await pillBoxes();
    const id = Object.keys(now).find((k) => now[k] && start[k] && !up[k] && now[k].join() === start[k].join());
    const p = id && { id, x: Math.round(now[id][0] + Math.min(12, (now[id][2] - now[id][0]) / 2)), y: Math.round((now[id][1] + now[id][3]) / 2) };
    if (!p) {
      r = { p, start, up, now };
      break;
    }
    r = { p, ...(await soonThenLate(p, d, `a press on a pill G brought back, about ${d} ms after`, async () => posted(from, 'react').length)) };
    r.soon.acted = r.soon.acted > 0;
    r.late = r.late === 1;
  } while (false);
  check(`800: g g then G, and a press on a reaction pill back in its box about ${d} ms after posts no react; after the still time it posts one`, !!r.soon && refusedThenActs(r), r);
}
state.pills = false;

// The header's Snooze with a draft in the reply box: the menu takes the
// cursor (page.js, cursorToTop), so Enter chooses in it and posts the
// snooze, never the draft as a reply; Tab then Enter does the same; a
// letter closes the menu and goes nowhere. Each time the draft and its
// caret are as the reader left them.
await page.size(1440, 900);
await reset();
state.open = true;
state.pinned = true;
showSlk();
await until(() => js(`!!document.querySelector('#head .ts-controls [data-action="snooze"]') && !!document.querySelector('#pinned .pn-row[data-key="${OPEN}"]') && !!document.querySelector('#compose:not([hidden]) textarea')`));
await page.endHold();
await sleep(400);
const boxNow = () => js("(() => { const b = document.querySelector('#compose textarea'); const a = document.activeElement; return { value: b?.value ?? null, caret: a === b ? [b.selectionStart, b.selectionEnd] : null, menu: [...document.querySelectorAll('.pn-menu')].find((m) => !m.hidden)?.dataset.menu || '' }; })()");
const headSnooze = [];
// The reply box asks slk how its draft will read (draft-preview, a
// read), one ask at a time (box.js, askNow): an ask for this draft can
// be posted two seconds after he typed it, inside a later turn's keys.
// To the open thread with the draft's words it is no act of his; any
// other post counts.
const draftAsk = (p) => p.type === 'draft-preview' && p.team === 'T1' && p.channel === CH && p.thread === TS && p.text === 'hello world';
for (const keys of [['Enter'], ['Tab', 'Enter'], ['x']]) {
  await page.asReader("(slk.pinned.view('thread'), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)");
  await sleep(100);
  await page.key('i');
  await sleep(100);
  await page.asReader("(document.activeElement.value = '', document.activeElement.dispatchEvent(new Event('input', { bubbles: true })), true)");
  await page.type('hello world');
  await page.asReader('(slk.caret(document.activeElement, 5, 5), true)');
  await sleep(100);
  await page.endHold();
  await page.click('#head .ts-controls [data-action="snooze"]');
  await sleep(200);
  const opened = await boxNow();
  const from = s.posts.length;
  for (const k of keys) {
    await page.key(k);
    await sleep(150);
  }
  await sleep(250);
  const after = await boxNow();
  headSnooze.push({ keys: keys.join('+'), opened: opened.menu, posts: posted(from).filter((p) => !draftAsk(p)).map((p) => p.type), ...after });
  for (let i = 0; i < 2; i++) await page.key('Escape');
  await page.endHold();
  await sleep(150);
}
check('with a draft in the reply box and the caret in it, the header\'s Snooze then Enter (or Tab then Enter) posts the snooze and no reply, and a letter closes the menu and goes nowhere; the draft and its caret are kept each time',
  headSnooze.every((h) => h.opened === 'snooze' && !h.posts.includes('reply') && h.value === 'hello world' && JSON.stringify(h.caret) === '[5,5]' && !h.menu) && headSnooze.slice(0, 2).every((h) => h.posts.includes('snooze-thread')) && !headSnooze[2].posts.length, headSnooze);

// q in the thread view: the thread closes and his keys stay his. The
// view draws no conversation, so they stay in the thread's column, where
// the view says no thread is open, and nothing holds them.
for (let i = 0; i < 3; i++) await page.key('Escape');
state.open = true;
state.pinned = true;
state.notice = 0;
showSlk();
await until(async () => (await where()).for === OPEN);
await page.endHold();
await page.asReader("(slk.pinned.view('thread'), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), slk.keyline(), true)");
await page.endHold();
await sleep(200);
{
  const from = s.posts.length;
  await page.key('q');
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ''`));
  await sleep(300);
  const w = await where();
  const held = await js("slk.holding() ? document.getElementById('held').textContent.replace(/\\s+/g, ' ').slice(0, 160) : ''");
  check('q in the thread view closes the thread and holds no keys: they stay in the thread\'s column, where the view says no thread is open',
    posted(from, 'close-thread').length === 1 && held === '' && w.view === 'thread' && w.kb === 'thread' && w.drawn, { held, view: w.view, kb: w.kb, drawn: w.drawn });
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
