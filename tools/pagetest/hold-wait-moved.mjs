// hold-wait-moved: slk's change moves his keys while they wait for his
// own request, and the hold comes all the same. holdIfMoved raises no hold
// while his keys wait (page.js), and slk's answer raises it after. Two
// writers take where his keys are now with no act or commit of his
// inside that wait: a press of his refused there gives the place back
// (W8, givenBack), and his window's width takes it (W7, windowMoves).
// Each takes it only when slk moved nothing since he chose (choice,
// mayTake): slk's place counter and its count of moves of his keys
// (keysMovedBySlk) are what they were when chosen was written. Else
// slk's answer holds, and his next key acts on nothing slk put under it.
//
// Each cell, on a fresh page: his first act sends a request slk keeps
// pending (his keys wait for it); slk's change is pushed as that request
// arrives, and lands inside the wait; then one of
//   press   his resting pointer presses 120 ms after the change's apply,
//           on what the change drew under it: refused once ("The page
//           moved. Click again.");
//   esc     the same press, then Esc at +300 ms (he stops waiting) and
//           his next key at +450 ms;
//   resize  no press: his window goes 1440 -> 1200 wide at +150 ms;
//   none    nothing of his inside the wait;
// then slk's answer and his next key. slk answers each way it can: done
// (as slk shows it), failed, refused as it took the request, an HTTP 400.
// A press or a resize ends as "none" with the same answer does: the same
// hold, in the same words, and his next key sends nothing slk's change
// put under it.
// The layers:
//   workspaces  the menu, his pointer on Harbor Loop (T2), his click
//               sends switch-workspace; Kelp Yard (T4) lands above T2,
//               under his pointer, and takes number key 2. Next key 2.
//   pins        the pins cover, his keys and his pointer on pin A, Enter
//               sends pins-open; pin A is unpinned and pin B drawn in its
//               place. Next key Enter.
// The twins, where slk's change leaves his keys where he chose: one
// toast at the press, no hold, and his next key sends what his first act
// sent.
//   pins-twin    his keys on pin A, his pointer on pin B; pin C is pinned
//                between them, under his pointer.
//   people-twin  New message, his keys on Ana Ruiz, his pointer on Dario
//                Whitlock, Enter sends open-direct-message; Lee Park
//                comes between them, under his pointer.
//   resize-twin  the workspaces menu with no change of slk's: the width's
//                new place is his, and key 2 switches to T2.
// A press not refused inside the still time, or a resize the page did
// not see inside the wait, is "the test missed its moment"; it is tried
// again (WM_TRIES, 3), and the cell is judged on its last try.
//
// And the cell for where the count is taken (ownAnswer, below): his own
// answer moves his keys, then a press refused outside any wait.
//
// Not cells: the hide question, the More menu and an App Home select. No
// request of theirs keeps his keys waiting with the layer open (none is
// a mover, or the layer closes as it sends).
//
// WM_CELLS (a regex on the cell's name), WM_TRIES, WM_DEADLINE.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp, reload, slkLook } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep, esc } from './lib.mjs';
import { page, js, s, state, until } from './layers/setup.mjs';

deadlineIn(+(process.env.WM_DEADLINE || 900_000));
state.refuse = () => false;
const W = 1440, H = 900;
const MOVED = 'The page moved. Click again.';
const FAILED = 'Keys held · slk did not take your request: Slack did not do it (invented).';
const MOVED_ON_ITS_OWN = 'Keys held · slk moved on its own.';
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list', 'pins-list', 'jump-list', 'complete-list', 'people-list'];
const TRIES = +(process.env.WM_TRIES || 3);
const FILTER = process.env.WM_CELLS ? new RegExp(process.env.WM_CELLS) : null;

// ---------- slk's parts, as this check draws them ----------
const WS3 = [['T1', 'Tidewater Bikes', 'TB'], ['T2', 'Harbor Loop Co-op', 'HL'], ['T3', 'Pier Nine', 'PN']];
const WS4 = [WS3[0], ['T4', 'Kelp Yard', 'KY'], WS3[1], WS3[2]];
let wsList = WS3;
let wsCur = 'T1';
const wsHTML = () => '<div class="wss">' + wsList.map(([id, name, ini], i) => `<button type="button" class="wsrow" tabindex="-1" data-team="${id}" data-key="${i + 1}"${id === wsCur ? ' aria-current="true"' : ''}><span class="ini" aria-hidden="true">${ini}</span><span class="nm">${esc(name)}</span><kbd>${i + 1}</kbd></button>`).join('') + '</div>';
const pin = (when, who, words) => `<div class="where"><span class="when">${when}</span></div><div class="who">${who}</div><div class="body"><p>${words}</p></div>`;
const PINS = {
  A: ['1764929160.000100', 'ines okafor rollback steps', pin('Dec 5', 'Ines Okafor', 'Rollback steps for the kiosk app are in the runbook.')],
  B: ['1764929300.000100', 'sam reyes root cause', pin('Dec 5', 'Sam Reyes', 'Root cause: the payment queue drops on restart.')],
  C: ['1764929240.000100', 'ana ruiz dock hours', pin('Dec 5', 'Ana Ruiz', 'Dock hours move to 7 on Monday.')],
};
let pinRows = ['A', 'B'];
let pinGen = 0;
const pinsHTML = () => (!pinGen ? '' : '<div class="pins" data-team="T1" data-channel="C1" data-name="#kiosk-app" data-tab="true" data-pane="false">'
  + `<section class="plist" data-list="pins" data-state="ready"><h3 class="phead">Pins <span class="pcount">${pinRows.length}</span></h3><div class="prows">`
  + pinRows.map((k, i) => `<div class="prow" data-i="${i}" data-key="${PINS[k][0]}" data-href="" data-fold="${PINS[k][1]}">${PINS[k][2]}</div>`).join('')
  + '</div></section><section class="plist" data-list="bookmarks" data-state="ready"><h3 class="phead">Bookmarks <span class="pcount">0</span></h3><div class="prows"></div></section></div>');
const PEOPLE = [['U1', 'Ana Ruiz'], ['U2', 'Dario Whitlock'], ['U3', 'Sam Reyes']];
let people = PEOPLE;
let peopleGen = 1;
state.other = (name, req, res) => {
  if (new URL(name, 'http://x/').pathname !== '/people') return false;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ team: 'T1', rows: people.map(([id, n]) => ({ id, html: `<span class="nm">${esc(n)}</span>` })) }));
  return true;
};

// ---------- The page's trace: slk's applies, his inputs, the toasts ----------
const initSource = `(() => {
  window.__wm = { ev: [], tr: [], toasts: [] };
  window.__held = []; window.__holdCommits = false;
  const OwnES = window.EventSource;
  window.EventSource = class extends OwnES {
    addEventListener(type, fn, opts) {
      if (type !== 'commit') return super.addEventListener(type, fn, opts);
      return super.addEventListener(type, (e) => (window.__holdCommits ? window.__held.push([fn, this, e.data]) : fn.call(this, e)), opts);
    }
  };
  window.__releaseCommits = () => { window.__holdCommits = false; for (const [fn, es, data] of window.__held.splice(0)) fn.call(es, new MessageEvent('commit', { data })); };
  const ownFetch = window.fetch;
  window.fetch = function (url, ...rest) {
    if (window.__commitsBody && String(url).startsWith('commits?since=')) { const b = window.__commitsBody; window.__commitsBody = null; return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(b)) }); }
    return ownFetch.call(this, url, ...rest);
  };
  for (const ty of ['keydown', 'pointerdown']) addEventListener(ty, (e) => e.isTrusted && window.__wm.ev.push([ty, performance.now(), e.key || '']), true);
  document.addEventListener('DOMContentLoaded', () => {
    const toast = slk.toast;
    slk.toast = function (x, k) { window.__wm.toasts.push([String(x), performance.now()]); return toast.call(this, x, k); };
    const wt = slk.watchTyping;
    slk.watchTyping = function (apply, commit) {
      window.__wm.tr.push(['apply', performance.now(), commit?.by || '', Object.keys(commit?.parts || {})]);
      return wt.apply(this, arguments);
    };
    const wm = slk.windowMoved;
    slk.windowMoved = function () { window.__wm.tr.push(['windowMoved', performance.now()]); return wm.apply(this, arguments); };
  }, { once: true });
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: initSource });

const KEYS = { 2: ['2', 'Digit2', 50, '2'], p: ['p', 'KeyP', 80, 'p'], Enter: ['Enter', 'Enter', 13, '\r'], Escape: ['Escape', 'Escape', 27, ''] };
const key = async (k) => {
  const [kk, code, vk, text] = KEYS[k];
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: kk, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(text ? { text, unmodifiedText: text } : {}) });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: kk, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
};
const M = (type, [x, y]) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
const click = async (p) => { await M('mousePressed', p); await sleep(30); await M('mouseReleased', p); };
const rest = async (p) => { await M('mouseMoved', [p[0] + 1, p[1]]); await M('mouseMoved', p); await sleep(500); };
const pageNow = () => js('performance.now()');
const at = async (t0, ms) => { const d = t0 + ms - (await pageNow()); if (d > 0) await sleep(d); };
const centerOf = (q) => js(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left + Math.min(r.width / 2, 60)), Math.round(r.top + r.height / 2)]; })()`);
const waiting = () => js('slk.chosen()?.waiting || ""');
const said = (p) => `${p.type}${p.to ? ' to ' + p.to : ''}${p.type === 'pins-open' ? ' ' + (Object.keys(PINS).find((k) => PINS[k][0] === p.key) || p.key) : ''}${p.users ? ' ' + p.users.join(',') : ''}`;
const sentFrom = (n) => s.posts.slice(n).filter((p) => !QUIET.includes(p.type)).map(said);
const banner = async () => String((await page.banner())?.text || '').replace(/\n+/g, ' / ').slice(0, 160);

async function fresh(extra = null) {
  await js('(window.__releaseCommits?.(), window.__commitsBody = null, 0)').catch(() => {});
  state.respond = null;
  state.extra = extra;
  state.eyes = false;
  wsList = WS3;
  wsCur = 'T1';
  pinRows = ['A', 'B'];
  pinGen = 0;
  people = PEOPLE;
  peopleGen++;
  state.parts = { ...(state.parts || {}), workspaces: wsHTML, pins: pinsHTML, people: () => `<i data-gen="${peopleGen}"></i>` };
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  await reload();
  try { await reset({ thread: true, w: W }); } catch {
    await reload();
    await reset({ thread: true, w: W });
  }
  await caughtUp();
  await page.endHold();
}
const endHeld = async () => { if (await js('slk.holding()')) { await page.endHold(); await sleep(300); } };
// The pins list, answered at once (the stub answers no pins-list).
const pinsList = (b, res) => {
  if (b.type !== 'pins-list') return false;
  res.statusCode = 202;
  res.end();
  pinGen++;
  state.outcomes.push([b.id, 'done']);
  s.push('pins', 'outcomes');
  return true;
};

// Each layer: how it opens and where his pointer rests (the place he
// presses), the request his first act sends, slk's change and the part it
// pushes, his next key, and what that key must not send (bad).
const openMenu = async () => {
  for (let i = 0; i < 2; i++) {
    const p = await centerOf('#list .ws-pick');
    if (!p) throw new Error('no workspace pick on the page');
    await rest(p);
    await click(p);
    await sleep(450);
    await endHeld();
    if (await js('!document.querySelector(".ws-menu").hidden')) return centerOf('.ws-menu .wsrow[data-team="T2"]');
  }
  throw new Error('the workspaces menu did not open');
};
const openPins = async (fold) => {
  state.respond = pinsList;
  await key('p');
  if (!(await until(() => js("document.querySelectorAll('.pins-lists .prow').length === 2 && document.getElementById('frame').classList.contains('covered')"), 2500))) throw new Error('the pins cover did not open');
  await sleep(400);
  await endHeld();
  return centerOf(`.pins-lists .prow[data-fold^="${fold}"] .body`);
};
// done: slk did what he asked, as slk shows it (his switch: T2 current
// and slk's place counter moved; the pin he opened: the counter moved).
const layers = {
  workspaces: { open: openMenu, type: 'switch-workspace', first: (p) => click(p), part: 'workspaces', change: () => { wsList = WS4; s.push('workspaces'); }, done: (id) => { wsCur = 'T2'; s.moved('workspaces', 'outcomes', { by: id }); }, next: '2', bad: /^switch-workspace to T4$/ },
  pins: { open: () => openPins('ines'), type: 'pins-open', first: () => key('Enter'), part: 'pins', change: () => { pinRows = ['B']; pinGen++; s.push('pins'); }, done: (id) => s.moved('outcomes', { by: id }), next: 'Enter', bad: /^pins-open B$/ },
  'pins-twin': { open: () => openPins('sam'), type: 'pins-open', first: () => key('Enter'), part: 'pins', change: () => { pinRows = ['A', 'C', 'B']; pinGen++; s.push('pins'); }, next: 'Enter', twin: true },
  'people-twin': {
    open: async () => {
      await page.key('n', { ctrl: true });
      if (!(await until(() => js("document.querySelectorAll('.pk-row').length === 3"), 2500))) throw new Error('the New message picker did not open');
      await sleep(300);
      await endHeld();
      return centerOf('.pk-row[data-id="U2"]');
    },
    type: 'open-direct-message', first: () => key('Enter'), part: 'people', change: () => { people = [PEOPLE[0], ['U9', 'Lee Park'], ...PEOPLE.slice(1)]; peopleGen++; s.push('people'); }, next: 'Enter', twin: true,
  },
};
// Each fault cell ends his wait each way slk can answer it: done,
// failed, refused as slk took it (the 202 held until then), and an HTTP
// 400 (no 202). The twins end it failed.
const ENDINGS = ['done', 'failed', 'refused', 'http400'];
const faults = [['workspaces', ['none', 'press', 'esc', 'resize']], ['pins', ['none', 'press', 'esc']]];
const cells = [
  ...faults.flatMap(([layer, hows]) => hows.flatMap((how) => ENDINGS.map((ending) => ({ name: `${layer}: ${how}, ${ending}`, layer, how, ending })))),
  { name: 'pins-twin: press, failed', layer: 'pins-twin', how: 'press', ending: 'failed' },
  { name: 'people-twin: press, failed', layer: 'people-twin', how: 'press', ending: 'failed' },
  { name: 'resize-twin: resize, no change of slk\'s, failed', layer: 'workspaces', how: 'resize', ending: 'failed', unchanged: true },
].filter((c) => !FILTER || FILTER.test(c.name));

async function one(c) {
  const L = layers[c.layer];
  const t = { cell: c.name };
  let held = null;
  try {
    // A resize moves his keys in the slk look (holdwalk/table.mjs, slkLook).
    await slkLook(c.how === 'resize');
    await fresh();
    const p = await L.open();
    if (!p) throw new Error('the row his pointer rests on is not on screen');
    await rest(p);
    t.kb = await js('slk.top()?.row?.() ? slk.identity(slk.top().row()).slice(0, 80) : ""');
    await js('(window.__wm = { ev: [], tr: [], toasts: [] }, 0)');
    const n0 = s.posts.length;
    // His request stays pending (202, its outcome pending) until the
    // answer below; slk's change is pushed as it arrives.
    state.respond = (b, res) => {
      if (pinsList(b, res)) return true;
      if (b.type !== L.type || t.id) return false;
      t.id = b.id;
      held = res;
      if (c.ending === 'done' || c.ending === 'failed') {
        res.statusCode = 202;
        res.end();
        state.outcomes.push([b.id, 'pending']);
        s.push('outcomes');
      }
      if (!c.unchanged) setTimeout(L.change, 0);
      return true;
    };
    await page.seen(); // slk's answer that opened the layer shown: his raw first act acts
    await L.first(p);
    if (!(await until(async () => !!(await waiting()), 1500))) throw new Error('his keys do not wait for his request');
    t.request = sentFrom(n0);
    let t0;
    if (c.unchanged) t0 = await pageNow();
    else {
      const found = `window.__wm.tr.find((e) => e[0] === 'apply' && !e[2] && e[3].includes(${JSON.stringify(L.part)}))?.[1] ?? null`;
      await until(async () => (await js(found)) !== null, 2000);
      t0 = await js(found);
      if (t0 === null) throw new Error("slk's change was not applied");
    }
    t.waitingAtChange = await waiting();
    if (c.how === 'press' || c.how === 'esc') {
      await at(t0, 120);
      page.refusedPress('his resting pointer presses inside the still time, on what slk drew under it');
      await click(p);
      await sleep(150);
      const down = await js("window.__wm.ev.filter((e) => e[0] === 'pointerdown').at(-1)?.[1] ?? null");
      t.pressAfterChange = down === null ? null : Math.round(down - t0);
      t.refusals = await js(`window.__wm.toasts.filter((x) => x[0] === ${JSON.stringify(MOVED)}).length`);
    }
    if (c.how === 'esc') {
      await at(t0, 300);
      await key('Escape');
      await sleep(120);
      t.heldAtEsc = await js('slk.holding()');
      t.bannerAtEsc = t.heldAtEsc ? await banner() : '';
      const n2 = s.posts.length;
      await at(t0, 450);
      await key(L.next);
      await sleep(120);
      t.sentAfterEsc = sentFrom(n2);
    }
    if (c.how === 'resize') {
      await at(t0, 150);
      await page.size(1200, H);
      await sleep(150);
      t.resized = await js(`window.__wm.tr.some((e) => e[0] === 'windowMoved' && e[1] >= ${t0})`);
    }
    // slk's answer, the cell's ending.
    const i = state.outcomes.findIndex(([x]) => x === t.id);
    if (c.ending === 'done') {
      if (i >= 0) state.outcomes[i] = [t.id, 'done'];
      L.done(t.id);
    } else if (c.ending === 'failed') {
      if (i >= 0) state.outcomes[i] = [t.id, 'failed', 'Slack did not do it (invented).'];
      s.push('outcomes');
    } else if (c.ending === 'refused') {
      held.statusCode = 202;
      held.end();
      state.outcomes.push([t.id, 'refused', 'slk refused it as it took it (invented).']);
      s.push('outcomes');
    } else {
      held.statusCode = 400;
      held.end('Invented: slk refused this request.');
    }
    await sleep(500);
    t.page = await js("({ menu: !document.querySelector('.ws-menu')?.hidden, current: document.querySelector('.ws-menu .wsrow[aria-current]')?.dataset.team || '', cover: document.getElementById('frame').classList.contains('covered'), waiting: slk.chosen()?.waiting || '' })");
    t.heldAtAnswer = await js('slk.holding()');
    t.bannerAtAnswer = t.heldAtAnswer ? await banner() : '';
    const n1 = s.posts.length;
    await page.seen(); // slk's answer shown: his raw next key is judged on what it does, not on its moment
    await key(L.next);
    await sleep(450);
    t.held = await js('slk.holding()');
    t.sent = sentFrom(n1);
    t.toasts = await js('window.__wm.toasts.map((x) => x[0])');
  } catch (e) {
    t.error = String(e?.stack || e).slice(0, 300);
  } finally {
    if (held && !held.writableEnded) held.end();
    state.respond = null;
  }
  await page.endHold().catch(() => {});
  return t;
}

// ownAnswer: his own request's answer moves his keys and his writer takes
// it (his 👀's answer draws its pill again under his keys: the count
// moves, ownCommit writes chosen). Then, with no act of his, his press on
// a link while a message lands (the link drawn again under it: refused,
// one toast), and j. The count is taken before the writers, so chosen
// notes the count with his own answer's move in it, and the refusal gives
// the link back as his place (mayTake): j acts. Counted after them,
// chosen noted the count before that move, mayTake said slk had moved
// since, and j held ("slk moved on its own.").
const linkMsg = (id) => `<article class="msg" id="c-${id}.0"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>Message ${id}: the plan is in <a href="https://plan.invalid/${id}" target="_blank" rel="noopener noreferrer">the plan</a>.</p></div></div></article>`;
async function ownAnswer() {
  const t = { cell: 'his own answer moved his keys, then a press refused' };
  try {
    await fresh({ channel: linkMsg('70') });
    const eye = await centerOf('#col-chan [id="c-5.0"] .reacts .react');
    if (!eye) throw new Error('no 👀 on screen');
    await rest(eye);
    const n0 = s.posts.length;
    await click(eye);
    await sleep(300);
    const asked = s.posts.slice(n0).find((x) => x.type === 'react');
    if (!asked) throw new Error('his 👀 was not sent');
    const link = await centerOf('#col-chan [id="c-70.0"] a[href]');
    await rest(link);
    await js('(window.__wm = { ev: [], tr: [], toasts: [] }, 0)');
    const count0 = await js('keysMovedBySlk');
    state.eyes = true;
    state.outcomes = state.outcomes.map((o) => (o[0] === asked.id ? [o[0], 'done'] : o));
    s.push('channel', 'outcomes', { by: asked.id });
    if (!(await until(() => js(`document.getElementById('c-5.0')?.querySelector('.react')?.getAttribute('aria-pressed') === 'true'`), 2000))) throw new Error('his 👀 was not answered');
    await sleep(500);
    t.movedByHisAnswer = (await js('keysMovedBySlk')) - count0;
    // A message lands while his button is down on the link: slk's commit
    // held, given 20 ms after the press, the release at 80 ms.
    await js('(window.__holdCommits = true, window.__held = [], 0)');
    const v0 = s.version;
    state.extra = { channel: linkMsg('70') + linkMsg('71') };
    s.push('channel', { by: '' });
    if (!(await until(() => js('window.__held.length > 0'), 3000))) throw new Error("slk's commit did not reach the page");
    const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
    await js(`(window.__commitsBody = ${JSON.stringify(body)}, 0)`);
    page.refusedPress('the link drawn again under his press');
    const t0 = await pageNow();
    await M('mousePressed', link);
    await at(t0, 20);
    await js('(window.__releaseCommits(), 0)');
    await at(t0, 80);
    await M('mouseReleased', link);
    await sleep(500);
    t.heldAtEnd = await js('slk.holding()');
    t.toasts = await js('window.__wm.toasts.map((x) => x[0])');
    const n1 = s.posts.length;
    await page.key('j');
    await sleep(500);
    t.held = await js('slk.holding()');
    t.banner = t.held ? await banner() : '';
    t.sel = await js("document.querySelector('#col-chan article.msg.sel')?.id || ''");
    t.sent = sentFrom(n1);
  } catch (e) {
    t.error = String(e?.stack || e).slice(0, 300);
  }
  await page.endHold().catch(() => {});
  console.log('INFO', JSON.stringify(t));
  return t;
}

// inTime: the cell's moment came. A press refused once inside the still
// time; a resize the page saw inside the wait.
const inTime = (c, t) => (c.how === 'none' || (c.how === 'resize' ? !!t.resized : t.refusals === 1 && t.pressAfterChange !== null && t.pressAfterChange < 400));
const rows = [];
for (const c of cells) {
  let t;
  for (let n = 1; n <= TRIES; n++) {
    t = await one(c);
    t.try = n;
    console.log('INFO', JSON.stringify(t));
    if (!t.error && inTime(c, t)) break;
  }
  rows.push([c, t]);
}
for (const [c, t] of rows) {
  const L = layers[c.layer];
  const line = JSON.stringify(t);
  if (t.error) { check(`${c.name}: the cell ran`, false, line); continue; }
  if (!t.waitingAtChange) { check(`${c.name}: the test missed its moment (his wait had ended)`, false, line); continue; }
  if (!inTime(c, t)) { check(`${c.name}: the test missed its moment (${c.how === 'resize' ? 'no resize seen inside the wait' : `his press ${t.pressAfterChange} ms after slk's change, refused ${t.refusals} times`})`, false, line); continue; }
  if (L.twin || c.unchanged) {
    const refusalsOk = c.how !== 'press' || t.toasts.filter((x) => x === MOVED).length === 1;
    check(`${c.name}: slk's change left his keys where he chose${c.how === 'press' ? '; one toast at the press' : ''}; no hold, and his ${L.next} sends what his first act sent`, refusalsOk && !t.heldAtAnswer && !t.held && t.request.length === 1 && t.sent.includes(t.request[0]), line);
  } else if (c.how === 'esc') {
    const bad = [...t.sentAfterEsc, ...t.sent].filter((x) => L.bad.test(x));
    check(`${c.name}: Esc after the refused press holds at once ("${MOVED_ON_ITS_OWN}"), and his ${L.next} sends nothing slk's change put under it`, t.heldAtEsc && t.bannerAtEsc.startsWith(MOVED_ON_ITS_OWN) && !bad.length, line);
  } else if (c.how === 'none') {
    // The reference for its layer and ending. Failed holds in slk's
    // reason's words.
    const bad = t.sent.filter((x) => L.bad.test(x));
    check(`${c.name}: his ${L.next} after slk's answer sends nothing slk's change put under it${c.ending === 'failed' ? ` (the answer holds: "${FAILED}")` : ''}`, !bad.length && (c.ending !== 'failed' || (t.heldAtAnswer && t.bannerAtAnswer.startsWith(FAILED))), line);
  } else {
    // His refused press or his window's width inside the wait changes
    // nothing of how slk's answer ends it: as the cell "none" of the same
    // layer and ending (the hold and its first words).
    const ref = rows.find(([x]) => x.layer === c.layer && x.how === 'none' && x.ending === c.ending)?.[1];
    const head = (b) => (b || '').split(' / ')[0];
    const bad = t.sent.filter((x) => L.bad.test(x));
    check(`${c.name}: slk's answer ends his wait as with nothing of his in it (the cell "none": the same hold, the same words), and his ${L.next} sends nothing slk's change put under it`, !!ref && !ref.error && t.heldAtAnswer === ref.heldAtAnswer && head(t.bannerAtAnswer) === head(ref.bannerAtAnswer) && !bad.length, `${line}; none: held ${ref?.heldAtAnswer} "${ref?.bannerAtAnswer}"`);
  }
}
if (!FILTER || FILTER.test('his own answer')) {
  const t = await ownAnswer();
  check(`his own 👀's answer moved his keys and was taken as his, then his press on a link refused as a message landed: one toast ("${MOVED}"), no hold, and j selects the message below (c-71)`, !t.error && t.movedByHisAnswer === 1 && !t.heldAtEnd && t.toasts.length === 1 && t.toasts[0] === MOVED && !t.held && t.sel === 'c-71.0', JSON.stringify(t));
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
