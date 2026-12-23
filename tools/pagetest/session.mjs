// The Claude Code panel beside a pinned thread, in the t3 look
// (session.js; docs/fork.md, "Claude Code beside the thread"), drawn
// from the parts slk renders (fixture/session/<state>, written by
// internal/ui's TestSessionPageFixtures from scenarios the fake claude
// played; the thread itself is threadstate's "quiet"). Every state is
// shot at 1600, 1200 and 800: beside the thread half and half, beside
// it at 44%, under it at 47% of the column's height, nothing cut. The
// keys: l in, h and Esc out, i the box, Enter sends, x interrupts only
// while it works, X stops only on a Stop that has been still, y and n
// answer only a card that has been still and name its ask, s hides the
// panel or starts a new session, only from his own act and only once the
// start held still (s just as the session stops meant hide), and Enter
// in the box sends nothing just as an ask opens or closes. slk's words are
// shown as text: a stderr line with "<here>" in it is text. The slk look
// draws none of it. Run on lib.mjs's stub and headless Chrome; every
// name is invented.
//
//   node tools/pagetest/session.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const [CH, TS] = OPEN.split('/');
const STATES = ['working', 'following', 'long', 'asks', 'crashed', 'stopped'];
const WIDTHS = [1600, 1200, 800];
const TARGET = ['channel', 'id', 'message', 'place', 'team', 'thread', 'type'];
const requestOf = (st) => fx(st, 'session').match(/class="sp-ask" data-request="([^"]*)"/)?.[1] || '';

const state = { name: 'following', session: null, thread: null, outcomes: [] };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => state.thread ?? quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => state.session ?? fx(state.name, 'session'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${id}" data-state="${st}"></i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    s.push('outcomes');
  },
});

const page = await browser({ width: 1600, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const show = async (name, session = null) => {
  state.name = name;
  state.session = session;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && document.querySelector('#head .ts-controls')?.dataset.for === ${JSON.stringify(OPEN)}`));
  await sleep(250);
  return ok;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const sessionTypes = ['start-session', 'send-to-session', 'answer-session', 'interrupt-session', 'stop-session', 'continue-session'];
const sessionPosts = (from) => posted(from).filter((p) => sessionTypes.includes(p.type));
const view = async (v) => {
  await page.asReader(`slk.pinned.view(${JSON.stringify(v)})`);
  await sleep(150);
};
const inThread = async () => {
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await sleep(100);
};
const size = async (w) => {
  await page.size(w, 900);
  await sleep(200);
};
// targetOnly says p carries the Target of the open thread and the fields
// named, nothing else.
const targetAnd = (p, ...fields) => JSON.stringify(Object.keys(p).sort()) === JSON.stringify([...TARGET, ...fields].sort()) && p.team === 'T1' && p.channel === CH && p.thread === TS && p.message === '';

const SEEN = `const seen = (el) => { if (!el || !el.getClientRects().length) return ''; const out = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).visibility !== 'hidden') out.push(n.data);
  return out.join(' ').replace(/\\s+/g, ' ').trim(); };
  const ink = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const tone = (el) => { const c = getComputedStyle(el).color; return c === ink('--pn-amber') ? 'amber' : c === ink('--blue') ? 'blue' : c === ink('--ink-muted') ? 'grey' : c; };
  const box = (el) => { if (!el?.getClientRects().length) return null; const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };`;
// drawn is what the page draws of the panel now.
const drawn = () => js(`(() => { ${SEEN}
  const p = document.getElementById('session');
  const word = p.querySelector('.sp-head .st');
  const talk = p.querySelector('.sp-scroll');
  const a = document.activeElement;
  return {
    shows: !!p.getClientRects().length,
    word: word ? { text: seen(word), shape: word.querySelector('svg')?.innerHTML || '', tone: tone(word) } : null,
    head: seen(p.querySelector('.sp-head')), card: seen(p.querySelector('.sp-cardslot')), foot: seen(p.querySelector('.sp-foot')),
    talk: seen(talk), atEnd: !!talk && talk.scrollTop + talk.clientHeight >= talk.scrollHeight - 4, talkTop: talk?.scrollTop ?? 0,
    stderr: p.querySelector('.sp-stderr')?.textContent ?? null, tags: [...p.querySelectorAll('*')].map((e) => e.tagName.toLowerCase()).filter((t) => !['div', 'p', 'span', 'b', 'code', 'pre', 'button', 'kbd', 'svg', 'path', 'rect', 'circle', 'textarea', 'br'].includes(t)),
    placeholder: p.querySelector('#session-box').title /* slk's words whole: the placeholder is cut where the field is narrow */, disabled: p.querySelector('#session-box').disabled,
    line: seen(document.querySelector('.ts-linerow')),
    keys: slk.session.active(), cursor: a === document.body ? 'body' : a.id || a.tagName, col: slk.col.id,
    hints: [...document.querySelectorAll('#hints > *')].map((h) => seen(h)),
    panel: box(p), body: box(document.querySelector('#col-main > .colbody')), colBox: box(document.getElementById('col-main')),
  };
})()`);
// cut is what of the panel the window or another thing cuts or covers.
const cut = () => js(`(() => {
  const out = [];
  const p = document.getElementById('session');
  if (!p.getClientRects().length) return ['no panel'];
  const pr = p.getBoundingClientRect();
  const inside = (r) => r.left >= pr.left - 0.5 && r.right <= pr.right + 0.5 && r.top >= pr.top - 0.5 && r.bottom <= pr.bottom + 0.5;
  const covered = (el) => { const r = el.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(el === at || el.contains(at)); };
  for (const el of p.querySelectorAll('.sp-head > :not(.sp-gap), .sp-cardslot button, .sp-boxrow, .sp-send, .sp-foot')) {
    if (!el.getClientRects().length) continue;
    if (!inside(el.getBoundingClientRect()) || covered(el)) out.push(el.className || el.tagName);
  }
  if (p.scrollWidth > p.clientWidth + 1) out.push('panel scrolls sideways ' + p.scrollWidth + ' > ' + p.clientWidth);
  const ttl = p.querySelector('.sp-ttl');
  if (ttl && ttl.scrollWidth > ttl.clientWidth + 1) out.push('title cut');
  return out;
})()`);

const WORD = { working: 'Working', following: 'Following', long: 'Following', asks: 'Waits for you', crashed: 'Stopped', stopped: 'Stopped' };
const TONE = { Working: 'blue', Following: 'grey', 'Waits for you': 'amber', Stopped: 'grey' };

if (look !== 't3') {
  // ---------- the slk look: none of it ----------
  await show('asks');
  await inThread();
  const from = s.posts.length;
  await page.key('l');
  await page.key('y');
  await sleep(250);
  const d = await drawn();
  check('slk: no panel, and l and y send nothing', !d.shows && !sessionPosts(from).length, { d, sent: posted(from) });
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- every state, at every width ----------
await view('thread');
const measured = {};
for (const st of STATES) {
  await show(st);
  await inThread();
  for (const w of WIDTHS) {
    await size(w);
    const d = await drawn();
    measured[`${st} ${w}`] = { panel: d.panel, body: d.body, col: d.colBox, word: d.word };
    const wd = WORD[st];
    check(`${st} ${w}: the panel shows "Claude Code ${wd}" with its shape in ${TONE[wd]}, and the line above the thread's box gives way to it`,
      d.shows && d.word?.text === wd && d.word.tone === TONE[wd] && !!d.word.shape && d.head.startsWith(`Claude Code ${wd}`) && !d.line, d);
    let placed;
    let how;
    if (w >= 1500) {
      how = 'beside the thread, half and half';
      placed = d.panel[0] >= d.body[0] + d.body[2] - 1 && Math.abs(d.panel[2] - d.body[2]) <= 2;
    } else if (w >= 1100) {
      how = 'beside the thread, 44% of the column';
      placed = d.panel[0] >= d.body[0] + d.body[2] - 1 && Math.abs(d.panel[2] - 0.44 * d.colBox[2]) <= 2;
    } else {
      how = 'under the thread, 47% of the column\'s height';
      placed = d.panel[1] >= d.body[1] + d.body[3] - 1 && Math.abs(d.panel[3] - 0.47 * d.colBox[3]) <= 2 && d.panel[2] === d.colBox[2];
    }
    check(`${st} ${w}: the panel sits ${how}`, placed, { panel: d.panel, body: d.body, col: d.colBox });
    const c = await cut();
    check(`${st} ${w}: nothing of the panel's header, card, box or foot is cut or covered`, !c.length, c);
    check(`${st} ${w}: the transcript opens at its newest line`, d.atEnd, d.talkTop);
    const title = await js("(() => { const t = document.querySelector('#head .ts-title .tt'); return t ? Math.round(t.getBoundingClientRect().width) : 0; })()");
    check(`${st} ${w}: the thread's title keeps at least 120 px beside the chip`, title >= 120, title);
    await page.shot(`session-${st}-${w}.png`);
  }
}
await size(1600);

// ---------- slk's words are text ----------
await show('crashed');
let d = await drawn();
check('crashed: the card says why and how to start again, and the stderr lines show as text, "<here>" and all',
  d.card.startsWith('Claude Code exited with code 3.') && !d.card.includes('starts a new session.') && d.card.endsWith('Start a new session s') && d.stderr === 'fake: something broke <here>\nfake: second line' && !d.tags.includes('here'), d);
check('crashed: the box takes nothing, and says why', d.disabled && d.placeholder === 'The session stopped', d);
await show('stopped');
d = await drawn();
check('stopped: the card reads "Stopped by you." and its button carries the key', d.card === 'Stopped by you. Start a new session s', d.card);
await show('asks');
d = await drawn();
check('asks: the card asks "May it run Bash make build?" with Deny n and Allow y', d.card.startsWith('Waits for you May it run Bash make build ? Deny n Allow y'), d.card);
await show('working');
d = await drawn();
check('working: the transcript ends on Working, and the box says what a prompt does now', d.talk.endsWith('Working') && d.placeholder === 'It is working. Your message waits for its turn.' && !d.disabled, d);

// ---------- l in, h and Esc out ----------
await show('following');
await inThread();
await page.key('l');
d = await drawn();
check('l from the thread moves the keyboard into the panel, and the key line names its keys', d.keys && d.col === 'thread' && d.hints.includes('X End session') && d.hints.includes('s Hide') && d.hints.includes('Esc Back to the thread') && !d.hints.some((h) => h.startsWith('x ')), d.hints);
// Under some width the line has no room for all of them: the check looks
// for it from 1100 px down, since the room changes with what else the
// line holds. A hint that does not fit goes whole: none is cut at the
// line's edge and no key stays without its label, so "Esc Back to the
// thread" is whole or gone.
let narrow = [];
let narrowAt = 1100;
for (; narrowAt >= 700; narrowAt -= 50) {
  await size(narrowAt);
  narrow = await js(`(() => {
    const h = document.getElementById('hints');
    const right = h.getBoundingClientRect().right;
    return [...h.children].filter((c) => c.getClientRects().length).map((c) => ({ text: c.textContent.replace(/\\s+/g, ' ').trim(), keys: [...c.querySelectorAll('kbd')].map((k) => k.textContent).join(''), cut: c.getBoundingClientRect().right > right + 1 }));
  })()`);
  if (narrow.length < d.hints.length) break;
}
check('in a window too narrow for all the panel\'s hints, one the key line has no room for goes whole: none is cut at the line\'s edge and no key stays without its label',
  narrow.length > 0 && narrow.length < d.hints.length && narrow.every((h) => !h.cut && h.text.length > h.keys.length) && !narrow.some((h) => h.keys === 'Esc' && h.text !== 'Esc Back to the thread'), { at1600: d.hints, narrowAt, narrow });
await size(1600);
await page.key('h');
d = await drawn();
check('h moves it back to the thread', !d.keys && d.col === 'thread', d);
await page.key('l');
await page.key('Escape');
d = await drawn();
check('Esc moves it back to the thread', !d.keys && d.col === 'thread', d);

// ---------- the box ----------
await page.key('l');
await page.key('i');
d = await drawn();
check('i puts the cursor in the panel\'s box', d.cursor === 'session-box', d.cursor);
let from = s.posts.length;
await page.type('Run the unit tests for the kiosk');
await page.key('Enter');
await sleep(250);
let sent = sessionPosts(from);
d = await drawn();
check('Enter sends the box\'s text to the session (send-to-session, the Target and the text) and empties the box',
  sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'Run the unit tests for the kiosk' && targetAnd(sent[0], 'text')
  && (await js("document.getElementById('session-box').value")) === '', sent);
await page.key('Escape');
d = await drawn();
check('Esc leaves the box with the keyboard in the panel', d.cursor === 'body' && d.keys, d);

// ---------- x interrupts only while it works ----------
from = s.posts.length;
await page.key('x');
await sleep(200);
check('following: x sends nothing (no turn to interrupt)', !sessionPosts(from).length, posted(from));
await show('working');
await page.key('x');
await sleep(250);
sent = sessionPosts(from);
check('working: x interrupts the turn (interrupt-session, the Target only)', sent.length === 1 && sent[0].type === 'interrupt-session' && targetAnd(sent[0]), sent);

// ---------- X stops only on a Stop that held still ----------
// s hides the panel; s on the thread shows it again with the keyboard in
// it, and X right then (its Stop is new) does nothing.
await page.key('s');
d = await drawn();
const hid = !d.shows && !d.keys;
from = s.posts.length;
await page.key('s');
await page.key('X', { unseen: true });
await sleep(150);
const early = sessionPosts(from);
const toast = await js("[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')");
await sleep(500);
await page.key('X');
await sleep(250);
sent = sessionPosts(from);
check('s hides the panel and sends nothing; s shows it again, X as it appears stops nothing and says why, X after the still time stops the session (stop-session, the Target only)',
  hid && !early.length && toast.includes('The panel just changed') && sent.length === 1 && sent[0].type === 'stop-session' && targetAnd(sent[0]), { hid, early, toast, sent });

// ---------- y and n answer only a card that held still ----------
await show('following');
await inThread();
await page.key('l');
// pressAsItShows sends key the moment the card for request shows.
const pressAsItShows = async (name, k) => {
  const req = requestOf(name);
  const shown = js(`new Promise((done) => { const t0 = performance.now(); const tick = () => { if (document.querySelector('#session .sp-ask[data-request="${req}"]')) return done(true); if (performance.now() - t0 > 3000) return done(false); requestAnimationFrame(tick); }; tick(); })`);
  state.name = name;
  s.push('pinned', 'thread-state', 'session');
  const ok = await shown;
  await page.key(k, { unseen: true });
  return ok;
};
from = s.posts.length;
const first = await pressAsItShows('asks', 'y');
await sleep(150);
const second = await pressAsItShows('replaced', 'y');
await sleep(150);
const none = sessionPosts(from);
await sleep(500);
await page.key('y');
await sleep(250);
sent = sessionPosts(from);
check('y pressed as the first card shows, and again as a second card replaces it, allows nothing; y after the still time allows the card shown, by its request',
  first && second && !none.length && sent.length === 1 && sent[0].type === 'answer-session' && sent[0].allow === true && sent[0].request === requestOf('replaced') && sent[0].text === '' && targetAnd(sent[0], 'request', 'allow', 'text'),
  { first, second, none, sent, want: requestOf('replaced') });
from = s.posts.length;
await page.key('n');
await sleep(250);
sent = sessionPosts(from);
check('n denies the card shown, by its request', sent.length === 1 && sent[0].type === 'answer-session' && sent[0].allow === false && sent[0].request === requestOf('replaced'), sent);
// With a card open, Enter in the box denies it in his words.
await page.key('i');
from = s.posts.length;
await page.type('Explain what make test changes first');
await page.key('Enter');
await sleep(250);
sent = sessionPosts(from);
check('with a card open, Enter in the box denies it with his words, by its request', sent.length === 1 && sent[0].type === 'answer-session' && sent[0].allow === false && sent[0].text === 'Explain what make test changes first' && sent[0].request === requestOf('replaced'), sent);
await page.key('Escape');
// A click on Allow after the still time allows it.
from = s.posts.length;
await page.click('#session .sp-ask .sp-main');
await sleep(250);
sent = sessionPosts(from);
check('a click on Allow allows the card shown, by its request', sent.length === 1 && sent[0].allow === true && sent[0].request === requestOf('replaced'), sent);

// ---------- only his own act starts a session ----------
await show('stopped');
await inThread();
from = s.posts.length;
for (let i = 0; i < 3; i++) {
  s.push('session', 'thread-state');
  await sleep(120);
}
await js(`(() => { const b = document.querySelector('#session [data-action="start-session"]'); b.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })); return true; })()`);
await sleep(250);
check('no start-session on a redraw, or a click or key the page made itself', !posted(from, 'start-session').length, posted(from));
await page.key('l');
d = await drawn();
check('stopped: the key line names "s Start a new session", and no X or x', d.hints.includes('s Start a new session') && !d.hints.some((h) => /^x |^X /.test(h)), d.hints);
await page.key('s');
await sleep(250);
sent = sessionPosts(from);
check('stopped: s in the panel starts a new session (start-session, the Target and the row it showed)', sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
from = s.posts.length;
await page.click('#session [data-action="start-session"]');
await sleep(250);
sent = sessionPosts(from);
check('stopped: a click on "Start a new session" starts one', sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown'), sent);

// ---------- s means "start" only once its start has held still ----------
// While the session runs, s hides the panel; once it stops, s in the
// panel starts a new one. s pressed just as it stops (or crashes) meant
// hide: it starts nothing, from the panel (and says the page moved) and
// from the thread (where s shows or hides the panel, never starts). s
// after the still time starts one: in the panel at once, from the
// thread once s has shown the panel again and s in it held still.
await js(`(() => { window.__keyAt = {}; window.addEventListener('keydown', (e) => { window.__keyAt[e.key] = e.timeStamp; }, true); return true; })()`);
// toasts gives the toasts the page raised since the last call.
await js("(() => { window.__toasts = []; const own = slk.toast; slk.toast = (...a) => { window.__toasts.push(a[0]); return own(...a); }; return true; })()");
const toasts = () => js("window.__toasts.splice(0).join(' | ')");
// changeThenKey pushes state name, waits until the page draws what
// drawnNow tests for, and presses k about at ms later; it gives how long
// after the draw the key came, in ms (null: the draw never came).
const changeThenKey = async (name, drawnNow, k, at) => {
  const shown = js(`new Promise((done) => { const t0 = performance.now(); const tick = () => { if (${drawnNow}) { window.__shownAt = performance.now(); return done(true); } if (performance.now() - t0 > 3000) return done(false); requestAnimationFrame(tick); }; tick(); })`);
  state.name = name;
  s.push('pinned', 'thread-state', 'session');
  if (!(await shown)) return js(`'never drawn: ' + JSON.stringify({ start: !!document.querySelector('#session [data-action="start-session"]'), chip: document.querySelector('#head .ts-chip')?.dataset.action ?? null, panel: !!document.getElementById('session').getClientRects().length })`);
  if (at > 25) await sleep(at - 15);
  await page.key(k, { unseen: true });
  await sleep(50);
  return Math.round(await js(`window.__keyAt[${JSON.stringify(k)}] - window.__shownAt`));
};
const stoppedNow = `document.querySelector('#session [data-action="start-session"]') && document.querySelector('#head .ts-chip')?.dataset.s === 'stopped'`;
// sAfterStop runs one cell: the session runs, the keyboard in the panel
// or in the thread, the session stops or crashes, s about at ms after.
const sAfterStop = async (how, where, at) => {
  await show('following');
  await inThread();
  if (where === 'panel') await page.key('l');
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  const after = await changeThenKey(how, stoppedNow, 's', at);
  await sleep(300);
  // From the thread s hid the panel: s shows it again with the keys in
  // it, and s on its Start, once still, starts.
  if (where === 'thread' && at >= 400) {
    await page.key('s');
    await until(() => js("(() => { const b = document.querySelector('#session [data-action=\"start-session\"]'); return !!b && b.getClientRects().length > 0 && slk.keyStill(b, performance.now()); })()"));
    await page.key('s');
    await sleep(300);
  }
  return { after, starts: posted(from, 'start-session').length, toast: await toasts() };
};
for (const how of ['stopped', 'crashed']) {
  for (const where of ['panel', 'thread']) {
    for (const at of [20, 120, 250]) {
      const r = await sAfterStop(how, where, at);
      measured[`s-after-${how}-${where}-${at}`] = r.after;
      check(`${how}, keyboard in the ${where}: s about ${at} ms after the session stopped starts nothing${where === 'panel' ? ' and says why' : ' (it hides the panel)'}`,
        typeof r.after === 'number' && r.after < 400 && r.starts === 0 && (where === 'thread' || r.toast.includes('The session just stopped. Look, then press s again.')), r);
    }
    const r = await sAfterStop(how, where, 600);
    check(`${how}, keyboard in the ${where}: s after the still time starts one session`, r.after >= 400 && r.starts === 1, r);
  }
}

// ---------- The claude host lost: the foot says slk reconnects ----------
await show('reconnecting');
await inThread();
d = await drawn();
{
  const foot = await js(`(() => { const f = document.querySelector('#session .sp-foot'), h = f.querySelector('.sp-host'), r = h.getBoundingClientRect(), fr = f.getBoundingClientRect(); return { oneLine: r.height < 2 * parseFloat(getComputedStyle(h).lineHeight || 20), inside: r.right <= fr.right + 0.5 }; })()`);
  check('reconnecting: the foot says "Reconnecting to the claude host…" on one line, and the session still reads working',
    d.foot.includes('· Reconnecting to the claude host…') && foot.oneLine && foot.inside && d.word?.text === 'Working', { foot: d.foot, word: d.word, ...foot });
}

// ---------- Continue: c, only on a Continue that held still ----------
// A session the reader ended shows, after a restart, the items slk kept,
// stopped, with Continue. c in the panel or a click on Continue continues it, naming
// the row it showed; a c the page made, a c on a stopped card with no
// Continue, a c pressed just as the card with Continue appears, and one
// just as the row changes continue nothing.
await show('ended');
await inThread();
from = s.posts.length;
await js(`(() => { document.querySelector('#session [data-action="continue-session"]').click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })); return true; })()`);
await sleep(250);
check('no continue-session on a click or key the page made itself', !posted(from, 'continue-session').length, posted(from));
await page.key('l');
d = await drawn();
check('ended: the card says he stopped it, and its buttons continue it (c) or start a new one (s); the key line names "c Continue"; its box takes nothing',
  d.card === 'Stopped by you. Start a new session s Continue c' && d.hints.includes('c Continue') && d.disabled, d);
await page.shot('session-ended.png');
await page.key('c');
await sleep(250);
sent = sessionPosts(from);
check('ended: c in the panel continues it (continue-session, the Target and the row it showed)', sent.length === 1 && sent[0].type === 'continue-session' && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
from = s.posts.length;
await page.click('#session [data-action="continue-session"]');
await sleep(250);
sent = sessionPosts(from);
check('ended: a click on Continue continues it', sent.length === 1 && sent[0].type === 'continue-session' && targetAnd(sent[0], 'shown'), sent);
// The row drawn again with another mode: c just then continues nothing
// and says the options changed; c once it held still names the new row.
// (At 1700 the row is one line with either word, with 50 px to spare. At
// 1600 it fits by 1 px with Plan and wraps with Auto, which moves the
// card and its Continue, and c then says the session just stopped.)
{
  await size(1700);
  await sleep(450);
  await toasts();
  from = s.posts.length;
  const changed = fx('ended', 'session').replace('data-choice="opus/high/auto/folder/on" data-continues="opus/high/auto/folder/on"', 'data-choice="opus/high/plan/folder/on" data-continues="opus/high/plan/folder/on"')
    .replace('<span class="sp-on">Mode</span> <b>Auto</b>', '<span class="sp-on">Mode</span> <b>Plan</b>');
  const rowChanged = js("new Promise((ok) => { const t0 = performance.now(); const tick = () => { if ((document.querySelector('#session .sp-opt[data-option=\"mode\"] b')?.textContent || '') === 'Plan') return ok(true); if (performance.now() - t0 > 3000) return ok(false); requestAnimationFrame(tick); }; tick(); })");
  state.session = changed;
  s.push('session');
  const rowRedrawn = await rowChanged;
  await page.key('c', { unseen: true });
  await sleep(200);
  const early = posted(from, 'continue-session');
  const said = await toasts();
  await until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
  await page.key('c');
  await sleep(250);
  sent = posted(from, 'continue-session');
  check('ended: the row drawn again changed: c just then continues nothing and says so in the sentence slk refuses such a continue with; c once it held still names the new row',
    rowRedrawn && !early.length && said.includes("The session's options changed as you pressed Continue, so nothing was continued.") && sent.length === 1 && sent[0].shown === 'opus/high/plan/folder/on', { rowRedrawn, early, said, sent });
  state.session = null;
  await size(1600);
}
await show('stopped');
await inThread();
await page.key('l');
await sleep(450);
from = s.posts.length;
await page.key('c');
await sleep(250);
d = await drawn();
check('stopped by the reader (no Continue): c continues nothing and the key line has no c', !sessionPosts(from).length && !d.hints.some((h) => /^c /.test(h)), { sent: sessionPosts(from), hints: d.hints });
const contNow = `!!document.querySelector('#session [data-action="continue-session"]')`;
const cAfterQuit = async (at) => {
  await show('following');
  await inThread();
  await page.key('l');
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  const after = await changeThenKey('ended', contNow, 'c', at);
  await sleep(300);
  return { after, continues: posted(from, 'continue-session').length, toast: await toasts() };
};
for (const at of [20, 120, 250]) {
  const r = await cAfterQuit(at);
  measured[`c-after-quit-${at}`] = r.after;
  check(`c about ${at} ms after Continue appears continues nothing and says why`,
    typeof r.after === 'number' && r.after < 400 && r.continues === 0 && r.toast.includes('The session just stopped. Look, then press c again.'), r);
}
{
  const r = await cAfterQuit(600);
  check('c after the still time continues it once', r.after >= 400 && r.continues === 1, r);
}

// ---------- Enter in the box means "deny" only once the card held still ----------
// With an ask open, Enter in the box denies it in the reader's words;
// with none, it sends them as a prompt. Enter just as a card opens, or
// just as it closes, sends nothing and keeps the text; Enter after the
// still time sends.
const enterAround = async (before, after, at) => {
  await show(before);
  await inThread();
  await page.key('l');
  await page.key('i');
  await js("(document.getElementById('session-box').value = '', true)");
  await page.type('Check the kiosk logs first', { unseen: true });
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  const drawnNow = after === 'asks' ? `!!document.querySelector('#session .sp-ask')` : `!document.querySelector('#session .sp-ask')`;
  const when = await changeThenKey(after, drawnNow, 'Enter', at);
  await sleep(300);
  const r = { when, sent: sessionPosts(from), toast: await toasts(), box: await js("document.getElementById('session-box').value") };
  await page.key('Escape');
  return r;
};
for (const at of [20, 120, 250]) {
  let r = await enterAround('following', 'asks', at);
  check(`Enter about ${at} ms after a card opens sends nothing, keeps the text and says why`,
    typeof r.when === 'number' && r.when < 400 && !r.sent.length && r.box === 'Check the kiosk logs first' && r.toast.includes('A question just came. Read it, then press Enter again.'), r);
  r = await enterAround('asks', 'following', at);
  check(`Enter about ${at} ms after the card closes sends nothing, keeps the text and says why`,
    typeof r.when === 'number' && r.when < 400 && !r.sent.length && r.box === 'Check the kiosk logs first' && r.toast.includes('The panel just changed. Look, then press Enter again.'), r);
}
{
  let r = await enterAround('following', 'asks', 600);
  check('Enter after the card held still denies it in the reader\'s words',
    r.when >= 400 && r.sent.length === 1 && r.sent[0].type === 'answer-session' && r.sent[0].allow === false && r.sent[0].text === 'Check the kiosk logs first', r);
  r = await enterAround('asks', 'following', 600);
  check('Enter after the card closed and the box held still sends the words as a prompt',
    r.when >= 400 && r.sent.length === 1 && r.sent[0].type === 'send-to-session' && r.sent[0].text === 'Check the kiosk logs first', r);
}

// ---------- y after a look switch ----------
// With a card at rest, Ctrl+E twice (the look goes to slk and back to t3)
// hides the card by CSS alone and shows it again in place: y just after
// allows nothing, y after the still time allows it.
const yAfterLookSwitch = async (at) => {
  await show('asks');
  await inThread();
  await page.key('l');
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  await page.key('e', { ctrl: true });
  await page.key('e', { ctrl: true });
  // at counts from the second Ctrl+E's keydown, on the page's clock.
  const since = await js('performance.now() - window.__keyAt.e');
  if (at === 'still') await page.untilClickActs(await js(`(() => { const r = document.querySelector('#session .sp-ask .sp-main').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
  else if (at - since > 15) await sleep(at - since - 10);
  await page.key('y', { unseen: true });
  const back = (await js('document.documentElement.dataset.look')) === 't3';
  await sleep(300);
  const after = Math.round(await js("window.__keyAt.y - window.__keyAt.e"));
  return { back, after, sent: sessionPosts(from), toast: await toasts() };
};
for (const at of [100, 250]) {
  const r = await yAfterLookSwitch(at);
  measured[`y-after-look-switch-${at}`] = r.after;
  check(`y about ${at} ms after Ctrl+E, Ctrl+E (a card hidden and shown again by the look) allows nothing`, r.back && r.after < 400 && !r.sent.length, r);
}
{
  // The reader looks until the Allow button would take a press.
  const r = await yAfterLookSwitch('still');
  check('y after the still time that follows Ctrl+E, Ctrl+E allows the card, by its request',
    r.back && r.after >= 400 && r.sent.length === 1 && r.sent[0].type === 'answer-session' && r.sent[0].allow === true && r.sent[0].request === requestOf('asks'), r);
}

// ---------- the thread keeps its place as the panel opens and hides ----------
// Under 1100 px the panel sits under the thread and takes its height. As
// the thread's view shrinks or grows, the message at its bottom edge
// stays where it is (page.js, as in Slack), and hiding the panel and
// showing it again brings the thread back to where it was: never to its
// newest message. The thread is the quiet one five times over, so it
// scrolls at every height.
const longThread = () => {
  const h = quiet('thread');
  const msgs = h.match(/<article[\s\S]*<\/article>/)[0];
  let more = '';
  for (let k = 1; k <= 4; k++) more += msgs.replace(/id="m-(\d+)\.000100"/g, (_, ts) => `id="m-${ts}.00010${k}"`);
  return h.replace(/<\/div>\s*$/, more + '</div>');
};
const placeOf = () => js(`(() => {
  const st = thread.closest('.stream');
  return { scroll: Math.round(st.scrollTop), fromEnd: Math.round(st.scrollHeight - st.scrollTop - st.clientHeight), height: st.clientHeight,
    panel: !!document.getElementById('session').getClientRects().length };
})()`);
const near = (a, b) => Math.abs(a - b) <= 2;
for (const h of [900, 600]) {
  for (const from of ['open', 'hidden']) {
    await page.size(800, h);
    await sleep(200);
    state.thread = longThread();
    await show('following');
    await inThread();
    if ((await drawn()).shows !== (from === 'open')) await page.key('s');
    await sleep(300);
    await js("(() => { const st = thread.closest('.stream'); st.scrollTop = st.scrollHeight - st.clientHeight - 120; return true; })()");
    await sleep(300);
    const first = await placeOf();
    await page.key('s');
    await sleep(400);
    const then = await placeOf();
    await page.key('s');
    await sleep(400);
    const back = await placeOf();
    measured[`place-800x${h}-from-${from}`] = { first, then, back };
    check(`800x${h}, the panel under the thread, ${from} first: s keeps the message at the thread's bottom edge (120 px above its newest), and s again brings the thread back where it was`,
      first.panel === (from === 'open') && then.panel !== first.panel && back.panel === first.panel && first.height !== then.height
      && near(first.fromEnd, 120) && near(then.fromEnd, 120) && near(back.scroll, first.scroll), { first, then, back });
  }
}

// ---------- what came back under the pointer as the panel hid ----------
// The panel under the thread, hidden, the thread 120 px above its newest
// message: s shows the panel (the thread's view shrinks, the messages at
// its top go out of view), nothing else changes, and s hides it again.
// Each of those messages comes back to the box it had, where another one
// stood a moment ago: a press there about 40, 160 and 350 ms after the
// thread grew selects nothing, and one on a reaction pill posts no react;
// once the still time has passed, the same press acts. Every message
// carries a pill (invented). The press's time is when it was sent: a
// press the page refuses never reaches the window. The page's keepDue is
// counted while the panel shows (due): no keep of the content is due
// then, so no measure leaves the messages that went out for the next to
// judge. A round whose press went out too late is run again.
const PILL = '<div class="reacts"><button type="button" class="react" data-emoji="thumbsup" title=":thumbsup:" aria-pressed="false"><span class="emoji">👍</span>1</button></div>';
for (const h of [900, 600]) {
  for (const what of ['message', 'react']) {
    for (const d of [40, 160, 350]) {
      let r = null;
      // A soon press that reached the page at 380 ms or later (pd) missed
      // its moment: the page dates the change a frame after grew.
      for (let tries = 0; tries < 3 && !(r?.p && r.sent < 390 && !(r.pd >= 380)); tries++) {
        await page.size(800, h);
        await sleep(200);
        state.thread = longThread().replaceAll('</div></div></article>', `</div>${PILL}</div></article>`);
        await show('following');
        await page.endHold();
        await inThread();
        if ((await drawn()).shows) await page.key('s');
        await sleep(300);
        await js("(() => { const st = thread.closest('.stream'); st.scrollTop = st.scrollHeight - st.clientHeight - 120; return true; })()");
        await sleep(300);
        await js(`(() => { const g = window.__g = { due: 0, calls: 0, toasts: [] }; const own = slk.keepDue; slk.keepDue = (s) => { const r = own(s); g.calls++; if (r) g.due++; return r; }; g.own = own; return true; })()`);
        await page.key('s');
        await sleep(700);
        const shown = (await drawn()).shows;
        await js(`(() => {
          const g = window.__g;
          slk.keepDue = g.own;
          const st = thread.closest('.stream');
          const h0 = st.clientHeight;
          g.boxes = new Map([...st.querySelectorAll('article.msg, article.msg .react')].map((el) => { const r = el.getBoundingClientRect(); return [el, [r.left, r.top, r.right, r.bottom]]; }));
          const toast = slk.toast;
          slk.toast = function (text, kind) { g.toasts.push(String(text)); return toast.call(this, text, kind); };
          addEventListener('pointerdown', (e) => { g.pd ??= e.timeStamp; }, { capture: true, once: true });
          const tick = () => { if (st.clientHeight !== h0) g.grew = performance.now(); else requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
          return true;
        })()`);
        const n0 = s.posts.length;
        await page.key('s');
        await until(() => js('window.__g.grew != null'), 1000);
        const hidden = !(await drawn()).shows;
        // The point: in what came back, outside the box it had while the
        // panel showed, on no message already selected.
        const p = await js(`(() => {
          const g = window.__g;
          const sr = thread.closest('.stream').getBoundingClientRect();
          for (const el of document.querySelectorAll(${JSON.stringify(what === 'react' ? '#thread article.msg .react' : '#thread article.msg:not(.sel)')})) {
            const r = el.getBoundingClientRect();
            const old = g.boxes.get(el);
            if (!old || old[3] > sr.top || r.top < sr.top + 4 || r.bottom > sr.bottom - 4) continue;
            const x = Math.round(r.left + Math.min(20, r.width / 2));
            const y = Math.round((r.top + r.bottom) / 2);
            const at = document.elementFromPoint(x, y);
            if (at && (el === at || el.contains(at))) return { id: el.closest('article').id, x, y };
          }
          return null;
        })()`);
        const acted = () => (what === 'react' ? s.posts.slice(n0).filter((q) => q.type === 'react').length : js(`document.querySelector('#thread .sel')?.id === ${JSON.stringify(p?.id)}`));
        r = { shown, hidden, p, due: await js('window.__g.due'), calls: await js('window.__g.calls') };
        if (!p || !shown || !hidden) break;
        const wait = d - Math.round(await js('performance.now() - window.__g.grew'));
        if (wait > 0) await sleep(wait);
        r.sent = Math.round(await js('performance.now() - window.__g.grew'));
        page.refusedPress(`a press on the ${what} the panel's hiding brought back, about ${d} ms after`);
        await page.mouse(p.x, p.y, true);
        await sleep(200);
        r.soon = await acted();
        r.pd = await js('window.__g.pd == null ? null : Math.round(window.__g.pd - window.__g.grew)');
        r.toasts = await js('window.__g.toasts.slice()');
        await sleep(600);
        await page.endHold();
        await page.mouse(p.x, p.y, true);
        await sleep(300);
        r.late = await acted();
        await page.key('Escape');
        await sleep(150);
      }
      measured[`back-800x${h}-${what}-${d}`] = r;
      const refused = what === 'react' ? r.soon === 0 : r.soon === false;
      const acts = what === 'react' ? r.late === 1 : r.late === true;
      check(`800x${h}, s shows the panel under the thread and s hides it: a press on a ${what === 'react' ? 'reaction pill' : 'message'} that came back to its box, about ${d} ms after, is refused${what === 'react' ? ' (no react)' : ''}; after the still time it acts`,
        r.shown && r.hidden && !!r.p && r.sent < 390 && refused && r.toasts.includes('The page moved. Click again.') && acts, r);
    }
  }
}

// ---------- what the state line uncovered as it shrank ----------
// 500 px wide, the panel under the thread, the thread at its newest
// message and a reaction pill 4 px under the thread's top edge. The
// session asks: the state line reads "Waits for you…" on three lines, the
// thread's top edge goes down 42 px, the panel takes the height its ask
// needs from the thread's bottom, and the pill is clipped above the
// thread, the line over where it stood. The ask ends: the line is one
// row again and the pill is back where it stood. A press on it about 40, 160 and 350 ms
// after posts no react; after the still time it does. The window's
// height is set so the pill lands there.
for (const d of [40, 160, 350]) {
  let r = null;
  for (let tries = 0; tries < 3 && !(r?.p && r.sent < 390 && !(r.pd >= 380)); tries++) {
    await page.size(500, 900);
    await sleep(200);
    state.thread = longThread().replaceAll('</div></div></article>', `</div>${PILL}</div></article>`);
    await show('following');
    await page.endHold();
    await inThread();
    if (!(await drawn()).shows) await page.key('s');
    await sleep(300);
    let H = 900;
    let at = null;
    for (let k = 0; k < 4; k++) {
      await js("(() => { const st = thread.closest('.stream'); st.scrollTop = st.scrollHeight; return true; })()");
      await sleep(250);
      at = await js(`(() => { const sr = thread.closest('.stream').getBoundingClientRect();
        const t = [...thread.querySelectorAll('article.msg .react')].map((p) => p.getBoundingClientRect().top).filter((t) => t >= sr.top).sort((a, b) => a - b)[0];
        return { off: Math.round(t - sr.top), top: Math.round(sr.top) }; })()`);
      if (at.off === 4) break;
      H += Math.round((4 - at.off) / 0.53);
      await page.size(500, H);
      await sleep(250);
    }
    const pill = await js(`(() => { const sr = thread.closest('.stream').getBoundingClientRect();
      const pl = [...thread.querySelectorAll('article.msg .react')].find((p) => Math.round(p.getBoundingClientRect().top - sr.top) === ${at.off});
      if (!pl) return null; const b = pl.getBoundingClientRect();
      return { id: pl.closest('article').id, x: Math.round(b.left + Math.min(20, b.width / 2)), y: Math.round((b.top + b.bottom) / 2) }; })()`);
    state.name = 'asks';
    s.push('pinned', 'thread-state', 'session');
    await until(() => js(`thread.closest('.stream').getBoundingClientRect().top > ${at.top + 5}`), 2000);
    await sleep(700);
    const under = pill && { ...pill, covered: await js(`!document.elementFromPoint(${pill.x}, ${pill.y})?.closest('.react') && ${pill.y} < thread.closest('.stream').getBoundingClientRect().top`) };
    await js(`(() => {
      const g = window.__g = { toasts: [] };
      const st = thread.closest('.stream');
      const h0 = st.clientHeight;
      const toast = slk.toast;
      slk.toast = function (text, kind) { g.toasts.push(String(text)); return toast.call(this, text, kind); };
      addEventListener('pointerdown', (e) => { g.pd ??= e.timeStamp; }, { capture: true, once: true });
      const tick = () => { if (st.clientHeight !== h0) g.grew = performance.now(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      return true;
    })()`);
    const n0 = s.posts.length;
    state.name = 'following';
    s.push('pinned', 'thread-state', 'session');
    await until(() => js('window.__g.grew != null'), 2000);
    if (under) await until(() => js(`!!document.elementFromPoint(${under.x}, ${under.y})?.closest('.react')`), 300);
    const p = under && (await js(`document.elementFromPoint(${under.x}, ${under.y})?.closest('article')?.id`)) === under.id ? under : null;
    r = { H, at, under, p };
    if (!p || !p.covered) break;
    const wait = d - Math.round(await js('performance.now() - window.__g.grew'));
    if (wait > 0) await sleep(wait);
    r.sent = Math.round(await js('performance.now() - window.__g.grew'));
    page.refusedPress(`a press on the pill the state line uncovered, about ${d} ms after`);
    await page.mouse(p.x, p.y, true);
    await sleep(200);
    r.soon = posted(n0, 'react').length;
    r.pd = await js('window.__g.pd == null ? null : Math.round(window.__g.pd - window.__g.grew)');
    r.toasts = await js('window.__g.toasts.slice()');
    await sleep(600);
    await page.endHold();
    await page.mouse(p.x, p.y, true);
    await sleep(300);
    r.late = posted(n0, 'react').length - r.soon;
  }
  measured[`uncovered-500-react-${d}`] = r;
  check(`500 px, the panel under the thread: the session asks and the ask ends, and a press on the reaction pill the state line stood over and gave back, about ${d} ms after, posts no react; after the still time it does`,
    !!r.p && r.p.covered && r.sent < 390 && r.soon === 0 && r.toasts.includes('The page moved. Click again.') && r.late === 1, r);
}
state.name = 'following';
if ((await drawn()).shows) await page.key('s');

// ---------- what the hold banner uncovered as it went ----------
// 800 px, the reader's keys in the thread, at its newest message: slk
// shows another thread on its own (chosen.mjs, slkMoves), the keys are
// held and the banner, drawn over the bottom of the reading area and
// taking no room, covers a reaction pill of the new thread whole. A
// second later Escape ends the hold and the banner goes; the pill never
// left its box. A press on it sent about 40, 160 and 250 ms after posts
// no react; after the still time it does. The page takes a press here
// about 100 ms after it is sent, so 250 is a press inside the still time.
for (const d of [40, 160, 250]) {
  let r = null;
  for (let tries = 0; tries < 3 && !(r?.p && r.sent < 390 && !(r.pd >= 380)); tries++) {
    await page.size(800, 900);
    await sleep(200);
    state.thread = longThread().replaceAll('</div></div></article>', `</div>${PILL}</div></article>`);
    await show('following');
    await page.endHold();
    await inThread();
    if ((await drawn()).shows) await page.key('s');
    await sleep(300);
    await js("(() => { const st = thread.closest('.stream'); st.scrollTop = st.scrollHeight; return true; })()");
    await sleep(600);
    state.thread = longThread().replaceAll('</div></div></article>', `</div>${PILL}</div></article>`)
      .replace(/data-thread="[^"]*"/, 'data-thread="C12/1796839999.000100"').replace(/id="m-(\d+)\.00010(\d)"/g, 'id="m-$1.00020$2"');
    s.push('head', 'thread', 'box');
    const held = await until(() => js("slk.holding() && !document.getElementById('held').hidden"), 3000);
    await sleep(1000);
    const p = held && await js(`(() => { const hb = document.getElementById('held').getBoundingClientRect(); const st = thread.closest('.stream').getBoundingClientRect();
      for (const pl of thread.querySelectorAll('article.msg .react')) { const b = pl.getBoundingClientRect();
        if (b.top >= st.top && b.bottom <= st.bottom && b.top >= hb.top && b.bottom <= hb.bottom && b.left >= hb.left && b.right <= hb.right) return { id: pl.closest('article').id, x: Math.round((b.left + b.right) / 2), y: Math.round((b.top + b.bottom) / 2) }; }
      return null; })()`);
    r = { held, p };
    if (!p) break;
    await js(`(() => {
      const g = window.__g = { toasts: [] };
      const el = document.getElementById('held');
      const toast = slk.toast;
      slk.toast = function (text, kind) { g.toasts.push(String(text)); return toast.call(this, text, kind); };
      addEventListener('pointerdown', (e) => { g.pd ??= e.timeStamp; }, { capture: true, once: true });
      const tick = () => { if (el.hidden || !el.getClientRects().length) g.gone = performance.now(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      return true;
    })()`);
    const n0 = s.posts.length;
    await page.key('Escape');
    await until(() => js('window.__g.gone != null'), 1000);
    r.under = await js(`document.elementFromPoint(${p.x}, ${p.y})?.closest('.react')?.closest('article')?.id ?? null`);
    if (r.under !== p.id) break;
    const wait = d - Math.round(await js('performance.now() - window.__g.gone'));
    if (wait > 0) await sleep(wait);
    r.sent = Math.round(await js('performance.now() - window.__g.gone'));
    page.refusedPress(`a press on the pill the hold banner uncovered, about ${d} ms after`);
    await page.mouse(p.x, p.y, true);
    await sleep(200);
    r.soon = posted(n0, 'react').length;
    r.pd = await js('window.__g.pd == null ? null : Math.round(window.__g.pd - window.__g.gone)');
    r.toasts = await js('window.__g.toasts.slice()');
    await sleep(600);
    await page.endHold();
    await page.mouse(p.x, p.y, true);
    await sleep(300);
    r.late = posted(n0, 'react').length - r.soon;
  }
  measured[`banner-800-react-${d}`] = r;
  check(`800 px, slk shows another thread and the keys are held: a press on the reaction pill the banner covered, about ${d} ms after Escape ends the hold, posts no react; after the still time it does`,
    !!r.p && r.under === r.p.id && r.sent < 390 && r.soon === 0 && r.toasts.includes('The page moved. Click again.') && r.late === 1, r);
}
await page.endHold();
state.thread = null;
await page.size(1600, 900);
await show('following');

// ---------- the panel follows the open thread ----------
await show('following', fx('following', 'session').replaceAll(OPEN, 'C99/1796835999.000100'));
d = await drawn();
check('a session part for another thread draws no panel', !d.shows, d.panel);
await show('following');
await view('slack');
d = await drawn();
check('the Slack view draws no panel', !d.shows, d.panel);
await view('thread');

for (const [k, v] of Object.entries(measured)) console.log(`MEASURE ${k} ${JSON.stringify(v)}`);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
