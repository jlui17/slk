// press-double: a double click is two presses (page.js: a dblclick
// starts no act and raises nothing). His mouse double-clicks c-990 while
// another person's message lands at the end of the channel with the
// stream at the bottom: the page keeps the newest in view, so c-990 moves
// up one card under the pointer and c-991 comes under it. Targets on
// c-990: its text, its link, its reaction, its Block Kit button, its
// replies line. And every other mover a pointer can reach twice, with a
// new row landing right above the pressed one: a list row (C3, C9 lands),
// a row of the workspace menu (T2, T4 lands), a Threads view row, a Jump
// to result (C3, C9 lands). The workspace switch and the jump stay
// pending, as while Slack answers, so the menu and Jump to stay open
// under the second press (each closes once its request is done). A mover's first click makes his keys wait for
// slk's answer, which the cell holds back with the change: the second
// press comes while the wait stands, and is judged all the same.
// "between": the new message given to the page (slk's commit held, then
// given) after the first click and before the second press. "second":
// given between the second mousedown and its mouseup. "late": as
// "second", with the second press 260 ms after the first release, still
// inside the multi-click's 500 ms, when the first press's act has ended.
// Where the first click made his keys wait for slk's answer (WAITS: a
// mover, an app's button) that wait stops the press: its pointerdown
// brings no mousedown and no mouseup, and when slk drew its row anew
// (Jump to's results, the workspace menu) no click either; it is refused
// all the same, at its pointerup. The act ends by a timer, 100 ms after
// the release, which a busy machine runs late: a press that comes before
// it joins the first press's act, is not stopped and brings its
// mousedown, and that cell has missed its moment. "put back": as
// "late", with no change of slk's: the page takes what he pressed out
// and puts the same element back while the stopped press is down, so
// Chrome sends it no click; refused at its pointerup. "unmoved": the
// reaction count of the message above changes between the clicks
// (nothing moves). "control": the same double click with no change.
// "held" and "answered", on the app's button: slk answers the first click
// after the second press, or before it. They hold that a second press on an
// app's button before slk's answer to the first is not sent. The
// rule (page.js, aimed and refuse): the second press of a multi-click
// acts only on the control and in the message the first one hit, else it
// is refused once ("The page moved. Click again."), and that is all the
// page says: on the workspace row too, where slk's change during the
// second press also changed what the menu's number keys do (T4 takes
// key 2). On the workspace row nothing is sent beyond the first click's
// switch. With T4 landing between the clicks, slk then answers that
// switch: failed, refused as it took it, or with an HTTP 400, the page
// says nothing of slk moving, and his next 2 does what key 2 does in the
// menu as it is shown (T4 is its second row). Done: slk shows T2, his
// own switch, the menu is closed, nothing is said, and his 2 is the
// page's key for the second workspace as it is shown (T4).
// What the first click did is his (a link's
// first click opened its tab and put his keys on the link, even when
// that tab hid the page before the click's end was judged). Each cell
// records what is selected, what is sent (with the message it names), the
// tabs opened, the toasts, and the targets of every pointer
// event. A link's first click opens a tab, which hides the page some
// 20 ms later, before the second press: when a busy machine hides it
// only while the second press is down, the page ends that press with no
// word (page.js, pressGone), as it does when his window goes behind
// another, and that cell has missed its moment.
//
// Not a cell: a change between the first mouseup and its click. Chrome
// delivers a mouse's mouseup and click in one input event, so nothing of
// slk's can land between them.
//
// Then a double click on each question's first answer (below).
//
// Not every target runs every case: the page has one rule for all of
// them, so each moment and each thing a press can do (an app's action, a
// reaction, a link, a mover, a question's answer) is here at least once
// (GATE, QGATE). A landing's gate runs that short set; the full pass on
// main (PAGE_TEST_FULL=1, or DC_ALL=1 for this check by hand) runs every
// target and question in every case.
// A cell whose change did not land at its moment, which a busy machine
// brings about, runs again, TRIES times in all.
//
// DC_REPS (2 for every cell, 1 for the short set; the questions run one
// fewer, one at least), DC_TARGETS, DC_CASES, DC_QUESTIONS, DC_ANSWERS (each split
// by |, none for none; naming one runs it in every case), DC_QREPS (the
// questions' reps), DC_DEADLINE.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import fs from 'node:fs';
import { done, deadlineIn, sleep, fixture } from './lib.mjs';
import { page, js, s, state, until, parts, showView, layers } from './layers/setup.mjs';

deadlineIn(+(process.env.DC_DEADLINE || 1_200_000));
state.refuse = () => false;
// closeOtherTabs closes every tab but the page's own (a link a cell
// opened) and brings the page's tab to the front again.
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
const env = (k, d) => (process.env[k] ? process.env[k].split('|') : d);
const W = 1440, H = 900;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const MOVED = 'The page moved. Click again.';
// NOTICE is every word of a notice of slk moving that the page shows
// (none: the page has no such notice).
const NOTICE = "document.body.innerText.match(/Keys held|slk moved|on its own|Go on/g) || []";
const TRIES = 4;
const ALL = ['PAGE_TEST_FULL', 'DC_ALL', 'DC_TARGETS', 'DC_CASES'].some((k) => process.env[k]);
const QALL = ['PAGE_TEST_FULL', 'DC_ALL', 'DC_QUESTIONS', 'DC_ANSWERS'].some((k) => process.env[k]);
const REPS = +(process.env.DC_REPS || (ALL ? 2 : 1));

const btn = (i, action, label) => `<button type="button" class="btn press" data-index="${i}" data-block="b9" data-action="${action}" data-drawn="aa11bb22cc33dd44">${label}</button>`;
const pill = (emoji, ch, n) => `<button type="button" class="react" data-emoji="${emoji}" title=":${emoji}:" aria-pressed="false"><span class="emoji">${ch}</span>${n}</button>`;
const card = ({ id = '990', href = 'https://first.example/plan', lead = 'The plan is in', label = 'the plan doc', buttons = btn(0, 'approve', 'Approve'), reacts = pill('tada', '🎉', 2) } = {}) => `<article class="msg" id="c-${id}.0"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>${lead} <a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>.</p><div class="bk"><div class="acts-bk">${buttons}</div></div><div class="reacts">${reacts}</div><button type="button" class="replies"><span>2 replies</span></button></div></div></article>`;
const ABOVE = card({ id: '989', href: 'https://above.example/a', lead: 'Notes from the long review on Tuesday are in', label: 'the review doc', buttons: btn(0, 'approve-above', 'Approve') });
const BELOW = card({ id: '991', href: 'https://below.example/b', lead: 'Notes from the long review on Tuesday are in', label: 'the review doc', buttons: btn(0, 'approve-below', 'Approve') });
const ORIGINAL = ABOVE + card() + BELOW;
const LATER = card({ id: '992', href: 'https://later.example/c', lead: 'One more thing on the plan from Ana', label: 'her notes', buttons: btn(0, 'approve-later', 'Approve') });
const ABOVE_COUNTED = card({ id: '989', href: 'https://above.example/a', lead: 'Notes from the long review on Tuesday are in', label: 'the review doc', buttons: btn(0, 'approve-above', 'Approve'), reacts: pill('tada', '🎉', 3) });
state.extra = { channel: ORIGINAL };

const initSource = `(() => {
  window.__ev = []; window.__held = []; window.__holdCommits = false;
  const now = () => Math.round(performance.now());
  const name = (t) => !t || !t.tagName ? String(t && t.nodeName) : t.tagName + (t.className && typeof t.className === 'string' ? '.' + t.className.split(' ')[0] : '') + (t.closest?.('article.msg') ? '@' + t.closest('article.msg').id : t.closest?.('[data-id], [data-team], [data-key]') ? '@' + (t.closest('[data-id], [data-team], [data-key]').dataset.id || t.closest('[data-id], [data-team], [data-key]').dataset.key || t.closest('[data-id], [data-team], [data-key]').dataset.team) : '');
  for (const ty of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) addEventListener(ty, (e) => e.isTrusted && window.__ev.push([ty, now(), name(e.target), e.detail, e.timeStamp]), true);
  document.addEventListener('visibilitychange', () => window.__ev.push([document.hidden ? 'hidden' : 'shown', now(), '', 0]), true);
  // Whether a link's click was followed: its default, read once the
  // click's dispatch is over.
  addEventListener('click', (e) => { const a = e.isTrusted && e.target.closest?.('a[href]'); if (a) setTimeout(() => window.__ev.push(['link-click', now(), e.defaultPrevented ? 'prevented' : 'followed', e.detail])); }, true);
  const OwnES = window.EventSource;
  window.EventSource = class extends OwnES {
    addEventListener(type, fn, opts) {
      if (type !== 'commit') return super.addEventListener(type, fn, opts);
      return super.addEventListener(type, (e) => (window.__holdCommits ? window.__held.push([fn, this, e.data]) : fn.call(this, e)), opts);
    }
  };
  window.__releaseCommits = () => {
    window.__holdCommits = false;
    for (const [fn, es, data] of window.__held.splice(0)) fn.call(es, new MessageEvent('commit', { data }));
  };
  const ownFetch = window.fetch;
  window.fetch = function (url, ...rest) {
    if (window.__commitsBody && String(url).startsWith('commits?since=')) {
      const b = window.__commitsBody;
      window.__commitsBody = null;
      return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(b)) });
    }
    return ownFetch.call(this, url, ...rest);
  };
  new MutationObserver(() => {
    if (window.__landed || !document.querySelector(window.__landedSel || '[id="c-992.0"]')) return;
    window.__landed = now();
    window.__ev.push(['landed', now(), 'target top ' + Math.round(document.querySelector(window.__targetSel || '[id="c-990.0"]')?.getBoundingClientRect().top ?? -1), 0]);
  }).observe(document, { childList: true, subtree: true });
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: initSource });
await page.reload();
await page.seen();

const toastSpy = () => js(`(() => { window.__toasts = []; window.__ev = []; window.__landed = 0; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
const center = (q) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.top < 60 || r.bottom > innerHeight - 60) continue; const x = Math.round(r.left + Math.min(r.width / 2, 30)), y = Math.round(r.top + r.height / 2); const at = document.elementFromPoint(x, y); if (at && (e.contains(at) || at === e)) return [x, y]; } return null; })()`);
const M = (type, xy, n = 1) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : n });
// The movers a pointer can reach twice, each with a new row landing
// right above the pressed one, so the new row comes under the pointer.
const listFx = fs.readFileSync(fixture('merged', 'nothread', 'list.html'), 'utf8');
const rowRe = (id) => new RegExp(`<button type="button" class="lrow[^"]*" tabindex="-1" data-id="${id}"[\\s\\S]*?</button>`);
const rowOf = (id) => listFx.match(rowRe(id))?.[0] || (() => { throw new Error(`no list row ${id}`); })();
const LIST_WITH_C9 = listFx.replace(rowOf('C3'), rowOf('C4').replace('data-id="C4"', 'data-id="C9"').replace(/<span class="nm">[^<]*</, '<span class="nm">harbor-loop<') + rowOf('C3'));
const T2 = 'class="wsrow" tabindex="-1" data-team="T2"';
// slk numbers the menu's rows by place: T4 takes 2 and T2 becomes 3.
const wsWithT4 = () => {
  const w = parts.workspaces();
  const row = w.match(new RegExp(`<button type="button" ${T2}[\\s\\S]*?</button>`))[0];
  let k = 0, n = 0;
  return w.replace(row, row.replace('data-team="T2"', 'data-team="T4"').replace('Harbor Loop Co-op', 'Dockside Rentals').replace('>HL<', '>DR<') + row)
    .replace(/data-key="\d+"/g, () => `data-key="${++k}"`).replace(/<kbd>\d+<\/kbd>/g, () => `<kbd>${++n}</kbd>`);
};
const threadsFx = fs.readFileSync(fixture('views', 'view-threads.html'), 'utf8');
const vrowRe = (k) => new RegExp(`<article class="vrow[^"]*" data-key="${k.replace(/[./]/g, '\\$&')}"[\\s\\S]*?</article>`);
const VKEY = [...threadsFx.matchAll(/<article class="vrow[^"]*" data-key="([^"]*)"/g)][1][1];
const vrow = threadsFx.match(vrowRe(VKEY))[0];
const THREADS_WITH_NEW = threadsFx.replace(vrow, vrow.replaceAll(VKEY.split('/')[1], '1796299999.000100') + vrow);
const jumpRow = (id, n) => ({ id, group: 'rest', unread: false, html: `<span class="g" aria-hidden="true">#</span><span class="nm">${n}</span>`, name: `#${n}` });
const JUMP = [jumpRow('C2', 'launches'), jumpRow('C3', 'payments'), jumpRow('C4', 'field-ops')];
const JUMP_WITH_C9 = [JUMP[0], jumpRow('C9', 'harbor-loop'), ...JUMP.slice(1)];
const inChannel = { change: () => { state.extra = { channel: ORIGINAL + LATER }; s.push('channel', { by: '' }); }, landed: '[id="c-992.0"]', other: /99[12]/ };
// waits: the first click makes his keys wait for slk's answer, which the
// cell holds back, so a press that is a new act is stopped.
const targets = {
  'its text': { q: '#col-chan [id="c-990.0"] .body > p', ...inChannel },
  'its link': { q: '#col-chan [id="c-990.0"] .body a[href]', ...inChannel },
  'its reaction': { q: '#col-chan [id="c-990.0"] .reacts .react', ...inChannel },
  'its Block Kit button': { waits: true, q: '#col-chan [id="c-990.0"] button.press', ...inChannel },
  'its replies line (open-thread, a mover)': { waits: true, q: '#col-chan [id="c-990.0"] .replies', ...inChannel },
  'a list row (C3: open-conversation, a mover), C9 landing above it': { waits: true, q: '#list .lrow[data-id="C3"]', change: () => { state.list = LIST_WITH_C9; s.push('list', { by: '' }); }, landed: '#list .lrow[data-id="C9"]', other: /C9/ },
  'a row of the workspace menu (T2: switch-workspace, a mover), T4 landing above it': { waits: true, q: '.ws-menu .wsrow[data-team="T2"]', numbered: true, open: async () => { state.slow = new Set(['switch-workspace']); await page.click('#list .ws-pick'); await until(() => js("!!document.querySelector('.ws-menu:not([hidden]) .wsrow')")); }, change: () => { state.parts.workspaces = wsWithT4; s.push('workspaces', { by: '' }); }, landed: '.ws-menu .wsrow[data-team="T4"]', other: /T4/ },
  "a Threads view row (open-thread, a mover), a new thread landing above it": { waits: true, q: `.vin .vrow[data-key="${VKEY}"] .body p`, open: async () => { await showView('threads'); }, change: () => { state.threadsView = THREADS_WITH_NEW; s.push('view-threads', { by: '' }); }, landed: '.vin .vrow[data-key$="1796299999.000100"]', other: /1796299999/ },
  "a Jump to result (C3: jump, a mover), C9 landing above it": { waits: true, q: '.jump-shade .jump-row[data-id="C3"]', open: async () => { state.slow = new Set(['jump']); await page.key('p', { ctrl: true }); await until(() => js(`!!document.querySelector('.jump-shade .jump-row[data-id="C3"]')`)); }, change: () => { state.jumpRows = JUMP_WITH_C9; state.parts.jump = () => '<i data-team="T1" data-gen="2" data-wait="300"></i>'; s.push('jump', { by: '' }); }, landed: '.jump-shade .jump-row[data-id="C9"]', other: /C9/ },
};
// Jump's rows, as slk's finder gives them (layers/setup.mjs answers none).
state.other = (name, req, res) => {
  if (!name.startsWith('jump?')) return false;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ team: 'T1', rows: state.jumpRows || JUMP }));
  return true;
};
const TARGETS = env('DC_TARGETS', Object.keys(targets)).filter((t) => t !== 'none');
const ONLY = env('DC_CASES', null);
const CASES0 = [
  { name: 'control: double click, no change', control: true },
  { name: 'between: the message lands after the first click, before the second press', between: true },
  { name: 'second: the message lands between the second mousedown and its mouseup', second: true },
  { name: 'late: the second press comes after the first press\'s act ended, and the message lands before its release', second: true, late: true },
  { name: 'put back: the second press comes after the first press\'s act ended, and what he pressed is taken out of the page and put back before its release', second: true, late: true, putBack: true },
  { name: 'unmoved: the reaction count of the message above changes between the clicks', between: true, unmoved: true },
  { name: "held: slk's answer to the first click comes after the second press", answer: 'held' },
  { name: "answered: slk's answer to the first click comes before the second press", answer: 'first' },
  // The workspace row's "between" ends the first click's switch failed;
  // these end it each other way slk can answer (that row alone).
  { name: 'between, the switch done: the message lands after the first click, before the second press', between: true, ending: 'done' },
  { name: 'between, the switch refused as slk took it: the message lands after the first click, before the second press', between: true, ending: 'refused' },
  { name: 'between, the switch answered HTTP 400: the message lands after the first click, before the second press', between: true, ending: 'http400' },
];
// GATE is the cases each target runs, by the first word or words of their
// names; a target not here runs none.
const GATE = {
  'its Block Kit button': ['control', 'between:', 'second', 'late', 'put back', 'unmoved', 'held', 'answered'],
  'its link': ['control', 'between:'],
  'its reaction': ['control', 'second'],
  'a list row': ['control', 'late'],
  'a row of the workspace menu': ['control', 'between:', 'between, the switch done'],
};
const inGate = (tn, c) => ALL || Object.entries(GATE).some(([t, cases]) => tn.startsWith(t) && cases.some((x) => c.name.startsWith(x)));
const CASES = CASES0.filter((c) => !ONLY || ONLY.some((o) => c.name.startsWith(o)));

async function fresh(t) {
  await js('(window.__releaseCommits?.(), window.__commitsBody = null, window.__landedSel = null, window.__targetSel = null, 0)').catch(() => {});
  await page.size(W, H);
  await closeOtherTabs();
  state.extra = { channel: ORIGINAL };
  Object.assign(state, { list: null, parts: {}, threadsView: null, jumpRows: null, view: '', slow: null });
  await page.reload();
  await page.seen();
  state.drop = new Set();
  try { await reset({ thread: true, w: W }); } catch (e) {
    await page.reload();
    await page.seen();
    await reset({ thread: true, w: W });
  }
  s.push('channel', 'list', 'workspaces', 'view-threads');
  await caughtUp();
  if (t.open) {
    await t.open();
    await caughtUp();
  }
}
async function one(tn, c, rep) {
  const r = { rep, target: tn, case: c.name };
  const t = targets[tn];
  let heldPost = null;
  try {
    await fresh(t);
    const xy = await center(t.q);
    if (!xy) throw new Error('the target is not on screen');
    r.top0 = await js(`Math.round(document.querySelector(${JSON.stringify(t.q)}).getBoundingClientRect().top)`);
    await js(`(window.__targetSel = ${JSON.stringify(t.q)}, window.__landedSel = ${JSON.stringify(t.landed)}, 0)`);
    await M('mouseMoved', xy);
    await sleep(600);
    await toastSpy();
    r.selBefore = await js("document.querySelector('#col-chan article.msg.sel')?.id || ''");
    const n0 = s.posts.length;
    const tabs0 = new Set((await page.tabs()).map((t) => t.id));
    if (!c.control && !c.answer) {
      await js('(window.__holdCommits = true, window.__held = [], 0)');
      const v0 = s.version;
      if (c.unmoved) { state.extra = { channel: ABOVE_COUNTED + card() + BELOW }; s.push('channel', { by: '' }); }
      else if (!c.putBack) t.change();
      if (!c.putBack) {
        if (!(await until(() => js('window.__held.length > 0'), 3000))) throw new Error("slk's commit did not reach the page");
        const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
        await js(`(window.__commitsBody = ${JSON.stringify(body)}, 0)`);
      }
    }
    // Refused as slk took it, or an HTTP 400: the switch's POST is held
    // unanswered until slk's answer below.
    if (c.ending === 'refused' || c.ending === 'http400') state.respond = (b, res) => (b.type === 'switch-workspace' && !heldPost ? ((heldPost = [b, res]), true) : false);
    if (c.answer === 'held') state.respond = (b, res) => (b.type === 'press' && !heldPost ? ((heldPost = [b, res]), true) : false);
    // The first click.
    await M('mousePressed', xy, 1);
    await sleep(40);
    await M('mouseReleased', xy, 1);
    if (c.between) {
      await js(`(window.__releaseCommits(), ${c.unmoved ? "window.__ev.push(['landed', Math.round(performance.now()), 'given', 0]), window.__landed = 1, " : ''}0)`);
      await until(() => js('window.__landed > 0'), 2000);
      await sleep(30);
    } else if (c.answer) {
      r.answerMoment = await until(() => (c.answer === 'held' ? !!heldPost : s.posts.length > n0 && js(`version >= ${s.version} && document.querySelector(${JSON.stringify(t.q)}).getAttribute('aria-disabled') !== 'true'`)), 300);
    } else await sleep(c.late ? 260 : 50);
    // The second press, within the page's 500 ms and 4 px of a multi-click:
    // sent at its moment, whether what lies under it moved or not. Its
    // moment is inside the first press's act, which ends 100 ms after its
    // release (page.js, actBackstop): a press later than that is a new
    // act, which his keys' wait for the first click's answer stops with
    // no mousedown and no mouseup, and the cell has missed its moment.
    // The wait above leaves the machine half of those 100 ms to be late.
    // A late cell's moment is the other side: 260 ms leave that act's
    // timer 160 ms to be late, and the press 200 ms.
    page.refusedPress('the second press of a double click comes at its moment');
    await M('mousePressed', xy, 2);
    if (c.putBack) {
      await sleep(20);
      await js(`(() => { const el = document.querySelector(${JSON.stringify(t.q)}); const p = el.parentNode, n = el.nextSibling; el.remove(); p.insertBefore(el, n); window.__landed = Math.round(performance.now()); window.__ev.push(['landed', window.__landed, 'put back', 0]); return 0; })()`);
      await sleep(20);
    } else if (c.second) {
      await sleep(20);
      await js('(window.__releaseCommits(), 0)');
      await until(() => js('window.__landed > 0'), 2000);
      await sleep(20);
    } else await sleep(40);
    await M('mouseReleased', xy, 2);
    await sleep(ALL ? 900 : 400);
    r.selAfter = await js("document.querySelector('#col-chan article.msg.sel')?.id || ''");
    r.toasts = await js('window.__toasts');
    r.notice = await js(NOTICE);
    // What a request names, without its own random id (a uuid can hold
    // 991) and without slk's place counter, whose process id is random too.
    const named = (p) => JSON.stringify({ ...p, id: '', place: '' });
    r.sent = s.posts.slice(n0).filter((p) => !QUIET.includes(p.type)).map((p) => `${p.type} ${named(p).match(/c-?\d{3}|\b99\d\b/g)?.join('/') || JSON.stringify(p).slice(0, 120)}`);
    r.newTabs = (await page.tabs()).filter((x) => !tabs0.has(x.id)).map((x) => x.url);
    r.onOther = s.posts.slice(n0).filter((p) => !QUIET.includes(p.type) && t.other.test(named(p))).map((p) => p.type);
    const ev = await js('window.__ev');
    const t0 = ev.find((e) => e[0] === 'pointerdown')?.[1] ?? ev[0]?.[1] ?? 0;
    r.events = ev.map((e) => `${e[0]}${e[3] ? '#' + e[3] : ''} ${e[2]}@${e[1] - t0}`).join(' | ');
    const downs = ev.filter((e) => e[0] === 'pointerdown');
    const landed = ev.find((e) => e[0] === 'landed')?.[1];
    const ups = ev.filter((e) => e[0] === 'mouseup');
    // in time: between: after the first mouseup, before the second pointerdown; second: between the second pointerdown and mouseup.
    // late: between the second pointerdown and its pointerup (a press his
    // keys' wait stops has no mouseup), the second pointerdown inside the
    // multi-click's 500 ms by the events' own times, as the page counts
    // them, and after the first press's act ended: where his keys wait,
    // the press was stopped (no mousedown came with it); elsewhere, where
    // nothing shows which act took it, 100 ms or more after the first
    // release.
    const pups = ev.filter((e) => e[0] === 'pointerup');
    const stopped = !!downs[1] && !ev.slice(ev.indexOf(downs[1])).some((e) => e[0] === 'mousedown');
    r.stopped = stopped;
    // The page hidden (a link's tab) while the second press was down.
    const hid = ev.find((e) => e[0] === 'hidden');
    r.hidden = !!hid && !!downs[1] && !!pups[1] && ev.indexOf(hid) > ev.indexOf(downs[1]) && ev.indexOf(hid) < ev.indexOf(pups[1]);
    r.inTime = c.control ? true : c.answer ? !!r.answerMoment && !!downs[1] && downs[1][4] - downs[0][4] < 500 && (c.answer !== 'held' || !heldPost[1].writableEnded) : r.hidden ? false : c.between ? landed != null && ups[0] && downs[1] && landed >= ups[0][1] && landed <= downs[1][1] : c.late ? landed != null && downs[1] && pups[1] && downs[1][4] - downs[0][4] < 500 && (t.waits ? stopped : downs[1][1] - pups[0][1] >= 100) && landed >= downs[1][1] && landed <= pups[1][1] : landed != null && downs[1] && ups[1] && landed >= downs[1][1] && landed <= ups[1][1];
    r.secondOn = downs[1]?.[2] || 'no second press';
    r.top1 = await js(`Math.round(document.querySelector(${JSON.stringify(t.q)})?.getBoundingClientRect().top ?? -1)`);
    // The workspace row, T4 landing between the clicks: slk's answer to
    // the first click's switch (the case's ending, else failed), then his
    // key 2.
    if (t.numbered && c.between && !c.unmoved) {
      const sw = s.posts.slice(n0).find((p) => p.type === 'switch-workspace');
      const i = sw ? state.outcomes.findIndex(([id]) => id === sw.id) : -1;
      r.ending = c.ending || 'failed';
      if (r.ending === 'done') {
        if (i >= 0) state.outcomes[i] = [sw.id, 'done'];
        s.moved('workspaces', 'outcomes', { by: sw.id });
      } else if (r.ending === 'failed') {
        if (i >= 0) state.outcomes[i] = [sw.id, 'failed', 'Slack did not do it (invented).'];
        s.push('outcomes');
      } else if (!heldPost) throw new Error('the switch was not sent');
      else if (r.ending === 'refused') {
        heldPost[1].statusCode = 202;
        heldPost[1].end();
        state.outcomes.push([heldPost[0].id, 'refused', 'slk refused it as it took it (invented).']);
        s.push('outcomes');
      } else {
        heldPost[1].statusCode = 400;
        heldPost[1].end('Invented: slk refused this request.');
      }
      await sleep(500);
      r.menu = await js("!document.querySelector('.ws-menu')?.hidden");
      r.noticeAtAnswer = await js(NOTICE);
      const n2 = s.posts.length;
      await page.key('2');
      await sleep(450);
      r.sentBy2 = s.posts.slice(n2).filter((p) => !QUIET.includes(p.type)).map((p) => `${p.type}${p.to ? ' to ' + p.to : ''}`);
    }
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  state.respond = null;
  if (heldPost && !heldPost[1].writableEnded) heldPost[1].end();
  console.log('INFO', JSON.stringify(r));
  return r;
}
const BUTTON = 'its Block Kit button';
const rows = [];
for (let rep = 0; rep < REPS; rep++) for (const tn of TARGETS) for (const c of CASES) if (inGate(tn, c) && (!c.ending || targets[tn].numbered) && (!c.putBack || targets[tn].waits) && (!c.answer || tn === BUTTON)) {
  let r = await one(tn, c, rep);
  for (let n = 1; n < TRIES && !r.error && !r.inTime; n++) r = await one(tn, c, rep);
  rows.push(r);
}

const ran = rows.filter((r) => !r.error);
const line = (r) => [r.target, r.case, `rep ${r.rep}`, `second press on ${r.secondOn}`, `sel ${r.selBefore || '-'} -> ${r.selAfter || '-'}`, `sent ${JSON.stringify(r.sent)}`, `tabs ${JSON.stringify(r.newTabs)}`, `notice ${JSON.stringify(r.notice)}`, JSON.stringify(r.toasts), r.events];
check(`(listed for reading) every double click (${rows.length}, ${ran.length} ran)`, true, rows.map((r) => (r.error ? [r.target, r.case, `rep ${r.rep}`, 'ERROR ' + r.error] : line(r))));
const off = ran.filter((r) => !r.inTime);
check('every double click had the change land at its moment', !off.length, off.map(line));
// What lands on c-991 (the message moved under the pointer) or on c-992.
const onOther = (r) => r.onOther.length > 0 || r.newTabs.some((u) => /below|later/.test(u)) || ['c-991.0', 'c-992.0'].includes(r.selAfter);
const ctl = ran.filter((r) => r.case.startsWith('control'));
const ctlOf = (tn) => ctl.filter((r) => r.target === tn);
check('(listed for reading) the control double clicks: what a double click does on each target', true, ctl.map(line));
const ctlBad = ctl.filter((r) => onOther(r) || r.toasts.includes(MOVED) || r.notice.length || !(r.target === 'its text' ? r.selAfter === 'c-990.0' : r.target === 'its link' ? r.newTabs.length >= 1 : r.sent.length >= 1));
check('with no change the double click acts on what he pressed, is not refused, and the page says nothing', !ctlBad.length, ctlBad.map(line));
const moved = ran.filter((r) => (r.case.startsWith('between') || r.case.startsWith('second') || r.case.startsWith('late') || r.case.startsWith('put back')) && r.inTime);
const beyondControl = (r) => r.sent.length > Math.min(...ctlOf(r.target).map((x) => x.sent.length), 9) || r.newTabs.length > Math.min(...ctlOf(r.target).map((x) => x.newTabs.length), 9);
const movedBad = moved.filter((r) => onOther(r) || beyondControl(r) || (targets[r.target].numbered && r.sent.length > 1) || !(r.toasts.filter((x) => x === MOVED).length === 1 && !r.notice.length));
check(`c-991 moved under his second press: refused once ("${MOVED}"), and the page says nothing else of it, on the workspace menu's row too, also when the press came after the first press's act ended and his keys' wait stopped it (late), and when the page took what that stopped press was on out and put it back (put back); nothing sent, opened or selected on another message, and no more than the control did (${moved.length} double clicks)`, (moved.length || !TARGETS.length) && !movedBad.length, movedBad.map(line));
const wsBetween = moved.filter((r) => targets[r.target].numbered && r.case.startsWith('between'));
// The first click's switch failed, was refused as slk took it, or got an
// HTTP 400: the page says nothing of slk moving, the menu is as it is
// shown (T4 its second row), and his 2 does what key 2 does there. Done
// shows T2, his own switch.
const wsLine = (r) => [...line(r), `ended ${r.ending}: menu open ${r.menu}, notice ${JSON.stringify(r.noticeAtAnswer)}, key 2 sent ${JSON.stringify(r.sentBy2)}`];
const wsBad = wsBetween.filter((r) => !(!r.noticeAtAnswer.length && r.menu === (r.ending !== 'done') && JSON.stringify(r.sentBy2) === JSON.stringify(['switch-workspace to T4'])));
check(`the workspace row, T4 landing between the clicks: slk's answer to the first click's switch, failed, refused as slk took it or an HTTP 400, leaves the menu open with nothing said of slk moving, and his next 2 switches to T4, the menu's second row as it is shown; done, the menu is closed on his own switch with nothing said, and his next 2 is the page's key for the second workspace as it is shown, T4 (${wsBetween.length})`, !wsBad.length, wsBad.map(wsLine));
check('(listed for reading) the workspace row, T4 landing between the clicks: each ending of the first click\'s switch, what the page shows and what his 2 sends', true, wsBetween.map(wsLine));
const unm = ran.filter((r) => r.case.startsWith('unmoved') && r.inTime);
// A Block Kit button's press waits for slk's answer (his keys wait with
// it), and a second press before that answer is stopped: whether the
// double click sends once or twice is when slk answered, in the control as
// here, and the two can differ. So a cell sends what the controls send, at
// least once and no more often than a control did (twice, on the button: it
// is two presses), and opens and selects what they do.
const did = (r) => JSON.stringify([[...new Set(r.sent.map((x) => x.split(' ')[0]))], r.newTabs.length, r.selAfter]);
const sends = (r) => r.sent.length >= Math.min(1, ...ctlOf(r.target).map((x) => x.sent.length)) && r.sent.length <= Math.max(r.target === BUTTON ? 2 : 0, ...ctlOf(r.target).map((x) => x.sent.length));
const unmBad = unm.filter((r) => r.top0 !== r.top1 ? false : onOther(r) || r.toasts.includes(MOVED) || r.notice.length || !sends(r) || !ctlOf(r.target).some((x) => did(x) === did(r)));
check(`nothing moved (a neighbour's reaction count changed between the clicks): the double click does what a control did, is not refused, and the page says nothing (${unm.length})`, !unmBad.length, unmBad.map(line));
// slk's answer to the first press held, or given before the second: the
// two moments the rows above leave to the machine.
for (const [when, n, words] of [['held', 1, "before slk's answer to the first is not sent: one press"], ['answered', 2, "after slk's answer to the first is sent: two presses"]]) {
  const cells = ran.filter((r) => r.case.startsWith(when) && r.inTime);
  const bad = cells.filter((r) => r.sent.length !== n || r.sent.some((x) => !x.startsWith('press ')) || r.toasts.includes(MOVED));
  check(`the second press of a double click on an app's button ${words} (${cells.length})`, (cells.length || !TARGETS.includes(BUTTON) || !CASES.some((c) => c.name.startsWith(when))) && !bad.length, bad.map(line));
}
check(`no cell errors (${rows.filter((r) => r.error).length} of ${rows.length})`, !rows.some((r) => r.error), rows.filter((r) => r.error).map((r) => [r.target, r.case, r.error]));

// ---------- a double click on a question's first answer ----------
// The first click answers the question and it closes, so what lay under
// it is under the resting pointer when the second press comes, inside
// the multi-click time. slk's answer to the first click (held by the
// stub, state.answer) comes before the second pointerdown, between it
// and its release, or after its click. The rule: the second press acts
// on nothing that came under the pointer, and ends in exactly one result:
// one toast. What the first press did
// is said beside it, once, where its answer has a confirmation
// (CONFIRMS). (The checker's question double click, gate 9.)
const QUESTIONS = env('DC_QUESTIONS', ['delete', 'remove-preview', 'join', 'confirm', 'hide', 'view-question', 'apphome-confirm']).filter((q) => q !== 'none');
const ANSWERS = env('DC_ANSWERS', ['before the second pointerdown', 'between the second pointerdown and its release', 'after the second click']);
const firstAnswer = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const b of el.querySelectorAll('button')) { if (slk.acting(b) !== b || b.disabled) continue; const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); if (h && (b === h || b.contains(h))) return [x, y, (b.textContent || '').trim().slice(0, 30)]; } return null; })()`);
const QQUIET = [...QUIET, 'forward-list', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list'];
let asked = null;
// SLK_SAYS is the words slk's "done" carries where its handler answers in
// words (pageHideAuthor: what slk said as it hid the author); the page
// shows them as the answer's confirmation (header.js, hide).
const SLK_SAYS = { 'hide-author': 'Hiding their messages in #kiosk-app.' };
const giveAnswer = async () => {
  if (!asked) return 'no request held';
  state.outcomes.push([asked.id, 'done', SLK_SAYS[asked.type] || '']);
  s.push('outcomes');
  await until(() => js('!slk.chosen?.()?.waiting'), 1500).catch(() => false);
  return 'given';
};
async function question(l, ans, rep) {
  const r = { rep, layer: l.name, answer: ans };
  try {
    state.answer = null;
    asked = null;
    state.extra = {};
    await page.size(W, H);
    await closeOtherTabs();
    await page.reload();
    await page.seen();
    state.drop = new Set();
    await reset({ thread: true, w: W });
    await l.open();
    await caughtUp();
    await sleep(150);
    const a = await firstAnswer();
    if (!a) throw new Error('no answer button on top');
    const xy = a.slice(0, 2);
    r.label = a[2];
    await M('mouseMoved', xy);
    await sleep(500);
    await toastSpy();
    const n0 = s.posts.length;
    const tabs0 = (await page.tabs()).length;
    state.answer = (b) => {
      if (asked || QQUIET.includes(b.type)) return false;
      asked = b;
      return true;
    };
    await M('mousePressed', xy, 1);
    await sleep(40);
    await M('mouseReleased', xy, 1);
    await until(() => !!asked, 600);
    r.first = asked?.type || '';
    await until(async () => !(await js(`slk.top()?.name === ${JSON.stringify(l.name)}`)), 300);
    if (ans.startsWith('before')) r.answered = await giveAnswer();
    await sleep(30);
    page.refusedPress('the second press of a double click comes at its moment');
    await M('mousePressed', xy, 2);
    if (ans.startsWith('between')) { await sleep(20); r.answered = await giveAnswer(); } else await sleep(40);
    await M('mouseReleased', xy, 2);
    if (ans.startsWith('after')) { await sleep(60); r.answered = await giveAnswer(); }
    await sleep(QALL ? 700 : 400);
    r.toasts = await js('window.__toasts');
    const posts = s.posts.slice(n0).filter((p) => !QQUIET.includes(p.type));
    r.beyond = posts.filter((p) => p.id !== asked?.id).map((p) => `${p.type} ${p.message || p.channel || p.ts || ''}`.trim());
    r.tabs = (await page.tabs()).length - tabs0;
    const ev = await js('window.__ev');
    const t0 = ev.find((e) => e[0] === 'pointerdown')?.[1] ?? 0;
    r.events = ev.map((e) => `${e[0]}${e[3] ? '#' + e[3] : ''} ${e[2]}@${e[1] - t0}`).join(' | ');
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  state.answer = null;
  console.log('INFO', JSON.stringify(r));
  return r;
}
const qrows = [];
const QREPS = +(process.env.DC_QREPS || Math.max(1, REPS - 1));
const QGATE = { delete: ANSWERS, confirm: ['before the second pointerdown'], hide: ['after the second click'] };
for (let rep = 0; rep < QREPS; rep++) for (const ln of QUESTIONS) for (const ans of ANSWERS) if (QALL || QGATE[ln]?.includes(ans)) qrows.push(await question(layers.find((x) => x.name === ln), ans, rep));
const qran = qrows.filter((r) => !r.error);
const qline = (r) => [r.layer, r.label, r.answer, `rep ${r.rep}`, `first ${r.first}`, `beyond the first answer ${JSON.stringify(r.beyond)}`, `tabs ${r.tabs}`, JSON.stringify(r.toasts), r.events];
// The second press is the later press of a multi-click, and lands off
// the answer the first one pressed (the question closed under it): it is
// refused once, with the toast, and a link under it is not followed.
// CONFIRMS is the confirmation slk's "done" to the first press's answer
// shows, a toast of its own: the page's words (more.js, did) or slk's
// (SLK_SAYS). He sees it once beside the refusal. An answer with none
// here shows the refusal alone.
const CONFIRMS = { 'remove-preview': 'Preview removed. It goes once Slack sends the message again.', hide: SLK_SAYS['hide-author'] };
const toastsOf = (r) => [MOVED, ...(CONFIRMS[r.layer] ? [CONFIRMS[r.layer]] : [])];
const oneToast = (r) => JSON.stringify([...r.toasts].sort()) === JSON.stringify(toastsOf(r).sort());
const followed = (r) => /link-click#\d+ followed/.test(r.events);
const qbad = qran.filter((r) => r.beyond.length || r.tabs || !oneToast(r) || followed(r));
check(`a double click on a question's answer: the second press sends nothing beyond the first answer, opens nothing, follows no link, and is refused once with the one toast; what the first press did is confirmed once where its answer has a confirmation (Remove's "Preview removed. …", and slk's words for a hide), and nothing else is said (${qran.length} of ${qrows.length} ran)`, qran.length === qrows.length && !qbad.length, qbad.map(qline));
const onLinks = qran.filter((r) => /link-click/.test(r.events));
check(`(listed for reading) the second presses whose click came on a link (${onLinks.length}, ${onLinks.filter(followed).length} followed)`, true, onLinks.map((r) => [r.layer, r.answer, `rep ${r.rep}`, (r.events.match(/link-click#\d+ \w+/g) || []).join(', ')]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press
