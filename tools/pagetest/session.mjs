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

const state = { name: 'following', session: null, thread: null, outcomes: [], hold: false, held: [] };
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
    // state.hold: slk answers a start once the session is drawn, as it
    // does (drawStarted); else every action is done at once.
    if (state.hold && b.type === 'start-session') return void state.held.push(b.id);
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

await page.timedPresses();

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
    const tone = st === 'crashed' ? 'amber' : TONE[wd]; // it failed: the amber of what needs him, as its card's line
    check(`${st} ${w}: the panel shows "Claude Code ${wd}" with its shape in ${tone}, and the line above the thread's box gives way to it`,
      d.shows && d.word?.text === wd && d.word.tone === tone && !!d.word.shape && d.head.startsWith(`Claude Code ${wd}`) && !d.line, d);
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
check('crashed: the card says why, the one button under it is the follow, and the stderr lines show as text, "<here>" and all',
  d.card.startsWith('Claude Code exited with code 3.') && !d.card.includes('starts a new session.') && d.card.endsWith('second line Follow this thread') && d.stderr === 'fake: something broke <here>\nfake: second line' && !d.tags.includes('here'), d);
check('crashed: the box takes his message, in the words it has before a session', !d.disabled && d.placeholder === 'Tell it what to do on this computer', d);
await show('stopped');
d = await drawn();
check('stopped by him: no card: the transcript\'s last line reads "Stopped by you.", and the one button over the box is the follow, with no key', d.card === 'Follow this thread' && d.talk.endsWith('Stopped by you.'), { card: d.card, talk: d.talk.slice(-60) });
await show('asks');
d = await drawn();
check('asks: the card asks "May it run Bash make build?" with Deny n and Allow y', d.card.startsWith('Waits for you May it run Bash make build ? Deny n Allow y'), d.card);
await show('working');
d = await drawn();
check('working: the transcript ends on what it does now, "Reading /tmp/fake-notes.md", and the box says what a prompt does now', d.talk.endsWith('Reading /tmp/fake-notes.md') && d.placeholder === 'It is working. Your message waits for its turn.' && !d.disabled, d);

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

// ---------- a layer's field takes the keyboard out of neither ----------
// Jump (Ctrl+P) puts the cursor in a field of its own. Closed with Esc,
// the keyboard is where it was, the panel or the sidebar's row, and
// nothing holds.
const jumpAndBack = async () => {
  await page.key('p', { ctrl: true });
  const opened = await until(() => js("slk.top()?.name === 'jump' && document.activeElement?.matches('.jump-panel input')"));
  await page.key('Escape');
  await sleep(200);
  const held = await page.banner();
  if (held) await page.endHold();
  return { opened, held: held?.cause || '' };
};
await page.key('l');
let back = await jumpAndBack();
d = await drawn();
check('Jump opened from the panel and closed with Esc leaves the keyboard in the panel, with no hold', back.opened && !back.held && d.keys, { ...back, keys: d.keys, hints: d.hints });
await inThread();
await page.key('h');
const sideRow = () => js("slk.pinnedList.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : ''");
const rowWas = await sideRow();
back = await jumpAndBack();
const rowNow = await sideRow();
check('Jump opened from a sidebar row and closed with Esc leaves the keyboard on that row, with no hold', back.opened && !back.held && !!rowWas && rowNow === rowWas, { ...back, rowWas, rowNow });
await inThread();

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
// x waits the still time of the turn's beginning, as a click on
// Interrupt does: the page's word for it is the button's.
await until(() => js("(() => { const b = document.querySelector('#session .sp-send'); return !!b && slk.keyStill(b, performance.now()); })()"));
await page.key('x');
await sleep(250);
sent = sessionPosts(from);
check('working: x interrupts the turn (interrupt-session, the Target only)', sent.length === 1 && sent[0].type === 'interrupt-session' && targetAnd(sent[0]), sent);

// ---------- X stops only on a Stop that held still ----------
// s hides the panel; s on the thread shows it again with the keyboard in
// it, and X right then (its Stop is new) does nothing. A frame shows the
// panel hidden before the second s: hidden and shown again with no frame
// between, the Stop never left the screen, and X stops the session.
await page.key('s');
d = await drawn();
const hid = !d.shows && !d.keys;
await js('new Promise((r) => requestAnimationFrame(() => r(0)))');
from = s.posts.length;
const panelBack = page.whenTrue("document.getElementById('session').getClientRects().length > 0");
await page.key('s');
const backAt = await panelBack;
await page.key('X', { unseen: true, at: backAt == null ? null : backAt + 20 });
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
// pressAsItShows sends key at the moment the page draws the card for
// request (a timed press, lib.mjs).
const pressAsItShows = async (name, k) => {
  const req = requestOf(name);
  const shown = page.whenTrue(`!!document.querySelector('#session .sp-ask[data-request="${req}"]')`);
  state.name = name;
  s.push('pinned', 'thread-state', 'session');
  const at = await shown;
  await page.key(k, { unseen: true, at });
  return at != null;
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
check('stopped: the key line names "i Write" and "s Hide", no key that starts a session, and no X or x', d.hints.includes('i Write') && d.hints.includes('s Hide') && !d.hints.some((h) => /^x |^X |Start/.test(h)), d.hints);
await page.key('s');
await sleep(250);
d = await drawn();
check('stopped: s in the panel hides it and starts nothing', !d.shows && !sessionPosts(from).length, { shows: d.shows, sent: sessionPosts(from) });
// s on the thread shows it again, with the cursor in the box: no process
// runs the session, and his message is what does something.
await page.key('s');
await sleep(250);
d = await drawn();
check('stopped: s on the thread shows the panel again with the cursor in its box', d.shows && d.cursor === 'session-box' && !sessionPosts(from).length, { shows: d.shows, cursor: d.cursor });
await page.type('Add a rain warning');
await until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
await page.key('Enter');
await sleep(250);
sent = sessionPosts(from);
check('stopped, and slk cannot continue it: his message starts a new session (start-session, the Target, the row it showed and his words as its text)',
  sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].shown === 'opus/high/auto/folder/on' && sent[0].text === 'Add a rain warning', sent);
// While that start is on its way the card is gone, the follow with it: a
// second press would start a second session. slk draws the stopped
// session again (the stub starts none), and the follow is back.
const gone = await js('document.querySelectorAll(\'#session [data-action="start-session"][data-start="follow"]\').length');
s.push('session');
await until(() => js('(() => { const b = document.querySelector(\'#session [data-action="start-session"][data-start="follow"]\'); return !!b && slk.keyStill(b, performance.now()); })()'));
check('stopped: while his start is on its way the card with "Follow this thread" is gone; it is back when slk draws the stopped session again', gone === 0, gone);
from = s.posts.length;
await page.click('#session [data-action="start-session"][data-start="follow"]');
await sleep(250);
sent = sessionPosts(from);
check('stopped: a click on "Follow this thread" starts a follow: start-session with the row it showed and no text', sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown'), sent);
await page.key('Escape');

// ---------- Enter starts a session only once that has held still ----------
// While the session runs, Enter in the box sends to it and s hides the
// panel. Once it stops, Enter starts a new one with the box's words. An
// Enter pressed just as it stops (or crashes) was meant for the session
// that ran: it starts nothing, says the panel changed and keeps his
// words; Enter after the still time starts one. s still hides the panel,
// whenever it comes: no key of the panel starts a session.
await js(`(() => { window.__keyAt = {}; window.addEventListener('keydown', (e) => { window.__keyAt[e.key] = e.timeStamp; }, true); return true; })()`);
// toasts gives the toasts the page raised since the last call.
await js("(() => { window.__toasts = []; const own = slk.toast; slk.toast = (...a) => { window.__toasts.push(a[0]); return own(...a); }; return true; })()");
const toasts = () => js("window.__toasts.splice(0).join(' | ')");
// changeThenKey pushes state name, waits until the page's document holds
// what drawnNow tests for, and presses k at ms after that on the page's
// clock (a timed press, lib.mjs). With still, an expression of the
// page's, it presses k once that holds instead: the page's own word that
// the still time is over, which it counts from its paint of the change.
// It gives how long after the change the key came, by the key's own
// timeStamp, in ms (a string: the change never came).
const changeThenKey = async (name, drawnNow, k, at, still = '') => {
  const shown = page.whenTrue(drawnNow);
  state.name = name;
  s.push('pinned', 'thread-state', 'session');
  const shownAt = await shown;
  if (shownAt == null) return js(`'never drawn: ' + JSON.stringify({ start: !!document.querySelector('#session [data-action="start-session"]'), chip: document.querySelector('#head .ts-chip')?.dataset.action ?? null, panel: !!document.getElementById('session').getClientRects().length })`);
  if (still) await until(() => js(still));
  await page.key(k, { unseen: true, at: still ? null : shownAt + at });
  await sleep(50);
  return Math.round(await js(`window.__keyAt[${JSON.stringify(k)}] - ${shownAt}`));
};
// stillNow is the page's word that a key on the control sel finds would
// act now: it and the options row have been still for the still time.
const stillNow = (sel) => `(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && [b, ...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now())); })()`;
const stoppedNow = `document.querySelector('#session .sp-stopped, #session .sp-ended') && document.querySelector('#head .ts-chip')?.dataset.s === 'stopped'`;
// afterStop runs one cell: the session runs, the keyboard in the panel
// or the cursor in the box after his words, the session stops or
// crashes, then s (panel) or Enter (box) at ms after (still: once the
// page says a press on the box's button would act).
const WORDS = 'and the lint';
const afterStop = async (how, where, at) => {
  await js("(() => { const f = document.getElementById('session-box'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
  await show('following');
  await inThread();
  await page.key('l');
  if (where === 'box') {
    await page.key('i');
    await page.type(WORDS);
  }
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  const after = await changeThenKey(how, stoppedNow, where === 'box' ? 'Enter' : 's', at, at === 'still' ? stillNow('#session .sp-send') : '');
  await sleep(300);
  return { after, sent: sessionPosts(from).map((p) => ({ type: p.type, text: p.text, shown: p.shown })), toast: await toasts(), shows: await js("!!document.getElementById('session').getClientRects().length"), box: await js("document.getElementById('session-box').value") };
};
for (const how of ['stopped', 'crashed']) {
  for (const at of [20, 120, 250]) {
    const r = await afterStop(how, 'box', at);
    measured[`enter-after-${how}-${at}`] = r.after;
    check(`${how}, his words in the box: Enter about ${at} ms after the session stopped sends nothing, starts nothing, says why and keeps his words`,
      typeof r.after === 'number' && r.after < 400 && !r.sent.length && r.toast.includes('The panel just changed. Look, then press Enter again.') && r.box === WORDS, r);
  }
  let r = await afterStop(how, 'box', 'still');
  check(`${how}, his words in the box: Enter after the still time starts one session with them`,
    typeof r.after === 'number' && JSON.stringify(r.sent) === JSON.stringify([{ type: 'start-session', text: WORDS, shown: 'opus/high/auto/folder/on' }]) && r.box === '', r);
  for (const at of [20, 'still']) {
    r = await afterStop(how, 'panel', at);
    check(`${how}, keyboard in the panel: s ${at === 'still' ? 'after the still time' : `about ${at} ms after the session stopped`} hides the panel and starts nothing`, typeof r.after === 'number' && !r.sent.length && !r.shows, r);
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

// ---------- Continue: c, with or without a card ----------
// A session the reader ended shows, after a restart, the items slk kept
// and, as the transcript's last line, that he stopped it: no card. c in
// the panel continues it, naming the row it showed, and so does his
// message. One that stopped by itself has Continue on its card, which a
// click presses. A c the page made, a c beside a stopped session slk
// cannot continue, a c pressed just as the session stops, and one just as
// the row changes continue nothing.
// runRow runs the row of the list of actions that reads label.
const runRow = async (label) => {
  await page.key('k', { ctrl: true });
  if (!(await until(() => js("slk.top()?.name === 'palette' && document.activeElement?.matches('.palette-shade input')"), 1500))) return false;
  await page.type(label.toLowerCase());
  await until(() => js(`(() => { const r = [...document.querySelectorAll('.palette-shade .jump-row .nm')].map((n) => n.textContent); return r.length === 1 && r[0] === ${JSON.stringify(label)}; })()`), 2500);
  await page.key('Enter');
  return until(() => js("slk.top()?.name !== 'palette'"), 1500);
};
// runRowWhen runs it too, and answers the time on the page's clock at
// which test, an expression of the page's, first held after the Enter
// that ran the row: a timed key is so long after it.
const runRowWhen = async (label, test) => {
  await page.key('k', { ctrl: true });
  await until(() => js("slk.top()?.name === 'palette' && document.activeElement?.matches('.palette-shade input')"), 1500);
  await page.type(label.toLowerCase());
  await until(() => js(`(() => { const r = [...document.querySelectorAll('.palette-shade .jump-row .nm')].map((n) => n.textContent); return r.length === 1 && r[0] === ${JSON.stringify(label)}; })()`), 2500);
  const held = page.whenTrue(test);
  await page.key('Enter');
  return held;
};
// boxStill waits until Enter in the box, or c, would act by the box's
// own still rule, as a reader who looks at what changed first.
const boxStill = () => until(() => js('slk.session.boxWaits() === 0'));
// toastGone waits until no toast is on the key line: one takes its share
// of the line, and the hints give way to it.
const toastGone = () => until(() => js("![...document.querySelectorAll('.toast')].some((t) => t.getClientRects().length)"), 6000);
const headSays = (word) => `document.querySelector('#session .sp-head .st')?.textContent.trim() === ${JSON.stringify(word)}`;
const rowStill = () => until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
// chipNow is the word of the thread header's Claude Code chip that shows.
const chipNow = () => js("(() => { const st = [...document.querySelectorAll('#head .ts-controls .ts-chip')].find((c) => !c.hidden)?.querySelector('.st'); return st ? { text: st.textContent.trim(), tone: st.dataset.tone, shape: st.querySelector('svg')?.innerHTML || '' } : null; })()");
const boxValue = () => js("document.getElementById('session-box').value");
const emptyBox = () => js("(() => { const f = document.getElementById('session-box'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
const hintsShown = () => js("[...document.getElementById('hints').children].filter((c) => c.getClientRects().length).map((c) => c.textContent.replace(/\\s+/g, ' ').trim())");
// endedGap is how far "Stopped by you." stands under what is above it.
const endedGap = () => js("(() => { const e = document.querySelector('#session .sp-scroll .sp-ended'); const p = e?.previousElementSibling; return e && p ? { px: Math.round(e.getBoundingClientRect().top - p.getBoundingClientRect().bottom), under: p.className } : null; })()");
await show('stopped');
await inThread();
await page.key('l');
const gapUnderReply = await endedGap();
await page.key('h');
await show('ended');
await inThread();
from = s.posts.length;
await js(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })); return true; })()`);
await sleep(250);
check('no continue-session on a key the page made itself', !posted(from, 'continue-session').length, posted(from));
await page.key('l');
d = await drawn();
check('ended: no card: the transcript\'s last line says he stopped it, nothing over the box starts another session, the key line names "c Continue", and its box takes his message and says it continues the session',
  d.card === '' && d.talk.endsWith('Stopped by you.') && d.hints.includes('c Continue') && !d.disabled && d.placeholder === 'Write to continue this session', d);
await page.shot('session-ended.png');
{
  const gap = await endedGap();
  check('"Stopped by you." stands as far under a line of work as under a reply (10 px between the boxes, 16 between the letters)',
    gap?.px === 10 && gapUnderReply?.px === 10 && /sp-turnfold/.test(gap.under) && /sp-text/.test(gapUnderReply.under), { gap, gapUnderReply });
  const chip = await chipNow();
  check('the thread header\'s chip of a session he ended says Stopped in grey with the square, as the panel\'s head does',
    chip?.text === 'Stopped' && chip.tone === 'grey' && d.word?.tone === 'grey' && chip.shape === d.word.shape, { chip, head: d.word });
  // A stopped session's narrow key line keeps its Esc: Scroll and Open
  // give way first.
  await size(760);
  const tight = await hintsShown();
  check('in a window 760 wide the stopped session\'s key line keeps "Esc Back to the thread" at its end and gives up "j k Scroll" and "o Open" first',
    tight.length > 1 && tight.at(-1) === 'Esc Back to the thread' && !tight.includes('j k Scroll') && !tight.includes('o Open') && d.hints.includes('j k Scroll') && d.hints.includes('o Open'), { tight, wide: d.hints });
  await size(1600);
}
await until(() => js(stillNow('#session .sp-send')));
await page.key('c');
await sleep(250);
sent = sessionPosts(from);
check('ended: c in the panel continues it (continue-session, the Target and the row it showed)', sent.length === 1 && sent[0].type === 'continue-session' && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
// The continue shows as taken in the frame of his c, as a start does:
// Continuing where Working will stand, until slk draws the session again.
{
  d = await drawn();
  const chip = await chipNow();
  check('ended: c shows as taken at once: the head and the thread header\'s chip say Continuing in Working\'s blue, the box says it is continuing, and the key line names no c',
    d.word?.text === 'Continuing' && d.word.tone === 'blue' && chip?.text === 'Continuing' && chip.tone === 'blue' && d.placeholder === 'It is continuing. Wait, then press Enter.' && !d.hints.includes('c Continue'),
    { head: d.word, chip, placeholder: d.placeholder, hints: d.hints });
  await page.shot('session-ended-continuing.png');
  from = s.posts.length;
  await toasts();
  await page.key('c');
  await sleep(150);
  const saidC = await toasts();
  await page.key('i');
  await page.type('too soon');
  await page.key('Enter');
  await sleep(250);
  const said = await toasts();
  check('while it continues, a second c and an Enter with words send nothing, each says it is continuing, and his words stay in the box',
    !sessionPosts(from).length && (await boxValue()) === 'too soon' && saidC.includes('Claude Code is continuing. Wait for it.') && said.includes('Claude Code is continuing. Wait for it, then press Enter again.'), { posts: sessionPosts(from), box: await boxValue(), saidC, said });
  await emptyBox();
  await page.key('Escape');
  // slk took the continue (the stub says done) and draws the session
  // again: here still stopped, since the stub starts nothing.
  s.push('session');
  const over = await until(() => js("document.querySelector('#session .sp-head .st')?.textContent.trim() === 'Stopped'"), 2000);
  check('slk drawing the session again after it took the continue ends that: here the stub drew it stopped, and the head and the chip say Stopped',
    over && (await chipNow())?.text === 'Stopped', { head: (await drawn()).word, chip: await chipNow() });
  await toasts();
}
// His message continues it too, with his words: Enter in the box is
// send-to-session, naming what the part says it resumes with.
{
  from = s.posts.length;
  await page.key('i');
  await page.type('Try the other way');
  d = await drawn();
  check('ended, his words in the box: the key line says Enter sends them', d.hints.includes('↵ Send'), d.hints);
  await page.shot('session-ended-with-words.png');
  await rowStill();
  await boxStill();
  await page.key('Enter');
  await sleep(250);
  sent = sessionPosts(from);
  check('ended: Enter in the box continues the session with his words (send-to-session, the Target, his words and what it resumes with)',
    sent.length === 1 && sent[0].type === 'send-to-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'Try the other way' && sent[0].shown === 'opus/high/auto/folder/on', sent);
  d = await drawn();
  const chip = await chipNow();
  check('ended: his message that continues it shows as taken too: Continuing in the head and the chip, his words at the transcript\'s end, and the box says it is continuing',
    d.word?.text === 'Continuing' && chip?.text === 'Continuing' && d.talk.endsWith('Try the other way') && d.placeholder === 'It is continuing. Wait, then press Enter.', { head: d.word, chip, talk: d.talk.slice(-60), placeholder: d.placeholder });
  await page.shot('session-ended-continuing-with-words.png');
  await page.key('Escape');
  await toasts();
}
// A new session beside it is a row of the list of actions and nothing in
// the panel. The row shows the panel as a new session's, and nothing is
// sent or dropped until his first message there: Esc from the panel's
// keys, or hiding the panel, shows the stopped session again.
{
  s.push('session'); // slk took his message and draws the session again: stopped here, since the stub starts nothing
  await until(() => js(headSays('Stopped')), 2000);
  from = s.posts.length;
  const ran = await runRow('Start a new session');
  d = await drawn();
  check('ended: "Start a new session" in the list of actions shows the panel as a new session\'s: a transcript with the way back alone, a grey "New session" where a session\'s word stands while the thread header\'s chip still says Stopped, the follow over the box, and the cursor in the box, which says what it says before a session; nothing is sent',
    ran && d.talk === 'Back to the stopped session' && d.word?.text === 'New session' && d.word.tone === 'grey' && d.word.shape === '' && (await chipNow())?.text === 'Stopped' && d.card === 'Follow this thread' && d.cursor === 'session-box' && d.placeholder === 'Tell it what to do on this computer' && !sessionPosts(from).length, { ...d, chip: await chipNow() });
  await page.shot('session-ended-as-new.png');
  await page.key('Escape');
  d = await drawn();
  check('Esc in its box stops writing, as in any box: the keys are the panel\'s, the new session\'s panel still shows, and the key line says "Esc Back to the stopped session" and offers no "j k Scroll" over a transcript with nothing to scroll',
    d.talk === 'Back to the stopped session' && d.word?.text === 'New session' && d.keys && d.cursor !== 'session-box' && d.hints.includes('Esc Back to the stopped session') && !d.hints.includes('j k Scroll'), d);
  // Where the line has no room for all of them, the way back is the one
  // that stays: the others give way to it, from the line's end.
  await toastGone();
  await size(760);
  const tightLine = await js("[...document.getElementById('hints').children].filter((c) => c.getClientRects().length).map((c) => c.textContent.replace(/\\s+/g, ' ').trim())");
  check('in a window 760 wide the new session\'s key line still ends with "Esc Back to the stopped session": the hints before it give way',
    tightLine.length > 1 && tightLine.length < d.hints.length && tightLine.at(-1) === 'Esc Back to the stopped session', { tightLine, wide: d.hints });
  await size(1600);
  await page.key('Escape');
  d = await drawn();
  check('Esc from there shows the stopped session again, the keys still in the panel, and its box says it continues the session',
    d.card === '' && d.talk.endsWith('Stopped by you.') && d.word?.text === 'Stopped' && d.keys && d.placeholder === 'Write to continue this session' && d.hints.includes('Esc Back to the thread'), d);
  // The follow shows over an empty box, and the new session's box is
  // its own: words in the stopped session's box do not hide it there.
  await page.key('i');
  await page.type('kept here');
  await page.key('Escape');
  await runRow('Start a new session');
  d = await drawn();
  check('with words in the stopped session\'s box, the new session\'s panel has the follow over its own empty box',
    d.word?.text === 'New session' && d.card === 'Follow this thread' && (await boxValue()) === '', { head: d.word, card: d.card, box: await boxValue() });
  await page.key('Escape');
  await page.key('Escape');
  await page.key('i');
  await emptyBox();
  await page.key('Escape');
  // Words he wrote for the new session stay in its box: they are never
  // in the stopped session's, where Enter would send them to that one.
  await runRow('Start a new session');
  await page.type('for the new one');
  await page.key('Escape');
  await page.key('Escape');
  d = await drawn();
  check('words he wrote in the new session\'s box are not in the stopped session\'s box after Esc Esc',
    d.word?.text === 'Stopped' && d.placeholder === 'Write to continue this session' && (await boxValue()) === '', { head: d.word, box: await boxValue() });
  await runRow('Start a new session');
  check('they stand in the new session\'s box when he shows it again', (await drawn()).word?.text === 'New session' && (await boxValue()) === 'for the new one', { box: await boxValue() });
  await page.key('Escape');
  await page.key('s');
  await page.key('s');
  d = await drawn();
  check('hiding the panel and showing it again shows the stopped session too, and its box is empty: the words are the new session\'s',
    d.shows && d.talk.endsWith('Stopped by you.') && d.word?.text === 'Stopped' && (await boxValue()) === '', { head: d.word, box: await boxValue() });
  // The way back he can see and click: the first line of the new
  // session's transcript, which stays while he has words in the box.
  await page.key('Escape');
  await runRow('Start a new session');
  const back = await js("(() => { const b = document.querySelector('#session .sp-scroll > :first-child .sp-back'); return b ? { text: b.textContent.trim(), kbd: !!b.querySelector('kbd'), shows: !!b.getClientRects().length } : null; })()");
  check('the new session\'s transcript starts with the way back, a button with no key cap that reads "Back to the stopped session", and it stays while he has words in the box',
    back?.text === 'Back to the stopped session' && !back.kbd && back.shows && (await boxValue()) === 'for the new one', back);
  await until(() => js("slk.keyStill(document.querySelector('#session .sp-back'), performance.now())"), 3000);
  from = s.posts.length;
  await page.click('#session .sp-back');
  await sleep(250);
  d = await drawn();
  check('a click on it shows the stopped session again, as Esc from the panel\'s keys does: nothing is sent, the keys are in the panel with the cursor in no box, and the box is the stopped session\'s, empty',
    d.word?.text === 'Stopped' && d.talk.endsWith('Stopped by you.') && d.keys && d.cursor !== 'session-box' && !sessionPosts(from).length && (await boxValue()) === '', { head: d.word, keys: d.keys, cursor: d.cursor, posts: sessionPosts(from), box: await boxValue() });
  // A press on the way back obeys the page's still rule, as a press on
  // any control: one that comes as the new session's panel appears does
  // nothing.
  let at = await runRowWhen('Start a new session', "!!document.querySelector('#session .sp-back')?.getClientRects().length");
  {
    const bp = await js("(() => { const r = document.querySelector('#session .sp-back').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()");
    page.refusedPress('a press on the way back about 150 ms after the new session\'s panel came', { at: at + 150 });
    await page.mouse(bp[0], bp[1], true);
    await sleep(250);
    d = await drawn();
    check('a press on the way back about 150 ms after the new session\'s panel came does nothing: the panel is still the new session\'s',
      typeof at === 'number' && d.word?.text === 'New session' && d.talk === 'Back to the stopped session', { at, head: d.word, talk: d.talk, said: await toasts() });
    await sleep(600);
    await page.endHold();
  }
  // The row of the list of actions that shows the stopped session again.
  await page.key('Escape');
  from = s.posts.length;
  const shownAgain = await runRow('Back to the stopped session');
  d = await drawn();
  check('the row "Back to the stopped session" of the list of actions, named as the button and the key line name it, shows the stopped session again, and nothing is sent',
    shownAgain && d.word?.text === 'Stopped' && d.talk.endsWith('Stopped by you.') && !sessionPosts(from).length, { shownAgain, head: d.word, posts: sessionPosts(from) });
  // c in the new session's panel continues nothing: the session c would
  // continue is not the one the panel shows.
  await runRow('Start a new session');
  await page.key('Escape');
  await until(() => js(stillNow('#session .sp-send')));
  from = s.posts.length;
  await page.key('c');
  await sleep(250);
  d = await drawn();
  check('c in the new session\'s panel sends nothing, and its key line names no c', !sessionPosts(from).length && d.word?.text === 'New session' && !d.hints.some((h) => /^c /.test(h)), { posts: sessionPosts(from), head: d.word, hints: d.hints });
  // A key inside the still time of the panel changing, either way, does
  // nothing. His words wait in each box: "for the new one" in the new
  // session's, and these in the stopped session's.
  await page.key('Escape');
  await until(() => js(headSays('Stopped')), 1500);
  await page.key('i');
  await page.type('one more thing');
  await page.key('Escape');
  await toasts();
  at = await runRowWhen('Start a new session', headSays('New session'));
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: at + 150 });
  await sleep(250);
  let said = await toasts();
  check('Enter about 150 ms after the new session\'s panel came, his words in its box: nothing starts, the words stay, and the page says to look and press again',
    typeof at === 'number' && !sessionPosts(from).length && (await boxValue()) === 'for the new one' && said.includes('Look, then press Enter again.'), { at, posts: sessionPosts(from), box: await boxValue(), said });
  await page.key('Escape');
  let backAt = page.whenTrue(headSays('Stopped'));
  await page.key('Escape');
  at = await backAt;
  from = s.posts.length;
  await page.key('c', { unseen: true, at: at + 150 });
  await sleep(250);
  said = await toasts();
  check('c about 150 ms after Esc showed the stopped session again continues nothing, and the page says the panel just changed, not that the session just stopped',
    typeof at === 'number' && !sessionPosts(from).length && said.includes('The panel just changed. Look, then press c again.') && !said.includes('The session just stopped'), { at, posts: sessionPosts(from), said });
  await runRow('Start a new session');
  await until(() => js('slk.enterWaits() === 0')); // past the page's own wait after a row ran: the refusal below is the box's
  await page.key('Escape');
  backAt = page.whenTrue(headSays('Stopped'));
  await page.key('Escape');
  at = await backAt;
  from = s.posts.length;
  await page.key('i', { unseen: true, at: at + 40 });
  await page.key('Enter', { unseen: true, at: at + 150 });
  await sleep(250);
  said = await toasts();
  check('Enter about 150 ms after Esc showed the stopped session again, his words in its box: nothing is sent, the words stay, and the page says the panel just changed',
    typeof at === 'number' && !sessionPosts(from).length && (await boxValue()) === 'one more thing' && said.includes('The panel just changed. Look, then press Enter again.'), { at, posts: sessionPosts(from), box: await boxValue(), said, cursor: (await drawn()).cursor });
  // After Esc back the box is the stopped session's: Enter, once the
  // panel held still, continues that session and starts none.
  await rowStill();
  await boxStill();
  from = s.posts.length;
  await page.key('Enter');
  await sleep(250);
  sent = sessionPosts(from);
  check('after Esc back, Enter in the box continues the stopped session with his words (send-to-session, what it resumes with) and starts no session',
    sent.length === 1 && sent[0].type === 'send-to-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'one more thing' && sent[0].shown === 'opus/high/auto/folder/on', sent);
  await page.key('Escape');
  s.push('session'); // slk took it and draws the session again: stopped here, since the stub starts nothing
  await until(() => js(headSays('Stopped')), 2000);
  await toasts();
  // The follow over the new session's box starts a follow with that
  // panel's row: a start with no text.
  await runRow('Start a new session');
  await emptyBox(); // the follow shows over an empty box
  await page.key('Escape');
  await until(() => js(stillNow('#session [data-action="start-session"][data-start="follow"]')));
  from = s.posts.length;
  await page.click('#session [data-action="start-session"][data-start="follow"]');
  await sleep(250);
  sent = sessionPosts(from);
  check('"Follow this thread" pressed in the new session\'s panel starts a follow with the row that panel shows: start-session, the Target and the row, no text',
    sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
  s.push('session'); // slk took the start: the stub starts nothing, and the new session's panel is as it was
  await until(() => js(headSays('New session')), 2000);
  await toasts();
  // The new session's panel is of the thread he is on: slk drawing
  // another thread's session in the panel forgets it, and the thread
  // shows its stopped session when he comes back.
  {
    const elsewhere = '1796835999.000100';
    state.session = fx('ended', 'session').replace(`data-thread="${OPEN}"`, `data-thread="${CH}/${elsewhere}"`);
    s.push('session');
    const left = await until(() => js("!document.getElementById('session').getClientRects().length"), 2000); // a part for another thread draws no panel
    state.session = null;
    s.push('session');
    const came = await until(() => js("!!document.getElementById('session').getClientRects().length"), 2000);
    await sleep(150);
    d = await drawn();
    check('another thread\'s session in the panel, then this thread\'s again: the panel shows the stopped session, not the new one he asked for before he left',
      left && came && d.word?.text === 'Stopped' && d.talk.endsWith('Stopped by you.') && d.placeholder === 'Write to continue this session', { left, came, head: d.word, placeholder: d.placeholder });
  }
  // Words he writes for a new session are not sent as a continue when
  // slk draws another stopped session of the thread under him: the box
  // is that session's from then, empty, and the first send from it is
  // kept back once, however long after (the page's send guard).
  {
    await inThread();
    await page.key('l');
    await runRow('Start a new session');
    await until(() => js(`document.activeElement?.id === 'session-box' && ${headSays('New session')}`), 1500);
    await emptyBox();
    await page.type('for a new one');
    const began = fx('ended', 'session').match(/data-began="(\d+)"/)[1];
    state.session = fx('ended', 'session').replaceAll(`"${began}"`, `"${Number(began) + 60}"`);
    const under = page.whenTrue(headSays('Stopped'));
    s.push('session');
    const drawnUnder = (await under) != null;
    const boxThen = await boxValue();
    await page.type('and this');
    await rowStill();
    await boxStill();
    await toasts();
    from = s.posts.length;
    await page.key('Enter');
    await sleep(250);
    const first = sessionPosts(from);
    said = await toasts();
    const kept = await boxValue();
    await boxStill(); // the refusal gave his words back: the box changed
    await page.key('Enter');
    await sleep(250);
    sent = sessionPosts(from);
    check('slk draws another stopped session under the new session\'s panel as he types: the box is that session\'s, without the words he wrote for the new one; his first Enter there sends nothing, says the box now writes to the stopped session and keeps his words; the second continues that session with them',
      drawnUnder && boxThen === '' && !first.length && said.includes('Not sent: this box now writes to the stopped session. Press Enter again to send.') && kept === 'and this' && sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'and this',
      { drawnUnder, boxThen, first, said, kept, sent });
    await page.key('Escape');
    state.session = null;
    s.push('session');
    await until(() => js(headSays('Stopped')), 2000);
    await sleep(150);
    await toasts();
  }
  await runRow('Start a new session');
  await emptyBox();
  await page.key('Escape');
  await page.key('Escape');
  await page.key('i');
  // s put the cursor in the box, where Ctrl+K is the field's own key:
  // the list of actions opens from the panel's keys.
  await page.key('Escape');
  const again = await runRow('Start a new session');
  await until(() => js("document.activeElement?.id === 'session-box' && document.querySelector('#session .sp-head .st')?.textContent.trim() === 'New session'"), 1500);
  await page.type('Start over on the bell');
  await rowStill();
  await until(() => js(stillNow('#session .sp-send')));
  from = s.posts.length;
  await page.key('Enter');
  await sleep(250);
  sent = sessionPosts(from);
  check('ended, the new session\'s panel: Enter in the box starts a new session with his words (start-session, the Target, the row that panel showed and his words as its text), and the box is empty',
    again && sent.length === 1 && sent[0].type === 'start-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'Start over on the bell' && sent[0].shown === 'opus/high/auto/folder/on' && (await js("document.getElementById('session-box').value")) === '', sent);
  d = await drawn();
  check('the way back leaves when his first message is sent: the transcript holds his words alone, and the head says Starting',
    d.talk === 'Start over on the bell' && d.word?.text === 'Starting' && !(await js("!!document.querySelector('#session .sp-back')")), { talk: d.talk, head: d.word });
  await page.key('Escape');
  await toasts();
  // The session his start from the new session's panel made, drawn. The
  // fake draws it here, and answers the start only then, as slk does
  // (state.hold). That session takes the new panel's box whole: the
  // letters he typed there between his Enter and the draw stay in it, a
  // draft left in the stopped session's box is dropped with that session
  // and never shows in the running one's box, and his next Enter goes to
  // the session his own start made without being kept back.
  {
    const drawStarted = async () => {
      state.name = 'following';
      for (const id of state.held.splice(0)) state.outcomes.push([id, 'done']);
      s.push('session', 'thread-state', 'pinned', 'outcomes');
      const ok = await until(async () => { const w = (await drawn()).word?.text; return !!w && !['Starting', 'New session', 'Stopped'].includes(w); }, 3000);
      await sleep(150);
      return ok;
    };
    const newPanel = () => until(() => js(`document.activeElement?.id === 'session-box' && ${headSays('New session')}`), 1500);
    s.push('session'); // the stub started nothing: the new session's panel is as it was
    await until(() => js(headSays('New session')), 2000);
    await page.key('Escape'); // from the panel's keys: the stopped session
    await until(() => js(headSays('Stopped')), 2000);
    await page.key('i');
    await page.type('an old draft');
    await page.key('Escape');
    await runRow('Start a new session');
    await newPanel();
    await page.type('Begin again');
    await rowStill();
    await until(() => js(stillNow('#session .sp-send')));
    await boxStill();
    state.hold = true;
    from = s.posts.length;
    await page.key('Enter');
    await until(() => js(headSays('Starting')), 2000);
    await page.type('and one more thing');
    const ran = await drawStarted();
    const boxThen = await boxValue();
    const kept = await js("JSON.parse(sessionStorage.getItem('slk.session.typed') || '[]').map(([k, t]) => (k.endsWith(' new') ? 'new box: ' : '') + t)");
    check('slk draws the session his message from the new session\'s panel started: its box holds what he typed in the new box since his Enter, never the draft left in the stopped session\'s box, which is dropped with that session',
      sessionPosts(from)[0]?.type === 'start-session' && ran && boxThen === 'and one more thing' && JSON.stringify(kept) === JSON.stringify(['and one more thing']), { ran, boxThen, kept });
    await rowStill();
    await boxStill();
    await toasts();
    from = s.posts.length;
    await page.key('Enter');
    await sleep(250);
    sent = sessionPosts(from);
    said = await toasts();
    check('his next Enter there goes to the session his own start made at once (send-to-session with those words): the page keeps nothing back',
      sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'and one more thing' && !said.includes('Not sent'), { sent, said });
    state.hold = false;
    await page.key('Escape');
    await show('ended');
    await until(() => js(headSays('Stopped')), 2000);
    const stoppedBox = await boxValue();
    await runRow('Start a new session');
    await newPanel();
    const nextNew = await boxValue();
    check('the stopped session he sees next has an empty box, and so has the thread\'s next new panel: neither the old draft nor the letters of the last new box come back',
      stoppedBox === '' && nextNew === '', { stoppedBox, nextNew });
    // "Follow this thread" in the new session's panel: slk draws the
    // thread again as soon as the start waits for Slack's link, with the
    // new session's panel still in the part (fixture ended-follow-waits),
    // so the page shows that panel, starting, until the session is drawn,
    // and his first message then goes to the session his Follow started.
    await emptyBox();
    await page.key('Escape');
    await until(() => js(stillNow('#session [data-action="start-session"][data-start="follow"]')));
    state.hold = true;
    from = s.posts.length;
    await page.click('#session [data-action="start-session"][data-start="follow"]');
    await until(() => js(headSays('Starting')), 2000);
    const started = sessionPosts(from);
    state.name = 'ended-follow-waits';
    s.push('session', 'thread-state', 'pinned');
    await sleep(300);
    d = await drawn();
    const waits = { head: d.word?.text, talk: d.talk };
    const ranFollow = await drawStarted();
    await page.key('i');
    await page.type('thanks');
    await rowStill();
    await boxStill();
    await toasts();
    from = s.posts.length;
    await page.key('Enter');
    await sleep(250);
    sent = sessionPosts(from);
    said = await toasts();
    check('"Follow this thread" pressed in the new session\'s panel, then slk\'s draw while the start waits for Slack\'s link: the panel still shows the new session, starting, not the stopped one; once slk draws the session his first message goes to it at once',
      started.length === 1 && started[0].type === 'start-session' && waits.head === 'Starting' && !waits.talk.includes('Stopped by you.') && ranFollow
        && sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'thanks' && !said.includes('Not sent'), { started, waits, ranFollow, sent, said });
    state.hold = false;
    await page.key('Escape');
    await show('ended');
    await until(() => js(headSays('Stopped')), 2000);
    await runRow('Start a new session'); // the next row draws another stopped session under the new session's panel
    await newPanel();
    await page.key('Escape');
    await toasts();
  }
}
// One that stopped by itself has its card, with Continue alone on it.
// The fake starts nothing, so the new session's panel still shows here:
// this part is another stopped session of the thread, and the page
// shows that session, not the new one he asked for beside the last.
await show('crashed-continues');
check('another stopped session of the thread drawn while the new session\'s panel shows: the panel is that session\'s, with its word in the head and its card',
  await until(() => js("!!document.querySelector('#session .sp-head .st') && !!document.querySelector('#session [data-action=\"continue-session\"]')"), 1500));
await inThread();
await page.key('l');
d = await drawn();
check('crashed, and slk can continue it: the card says why and its one button is Continue, with c; nothing over the box starts another session; the head\'s word is amber',
  d.card.startsWith('Claude Code exited with code 3.') && d.card.endsWith('second line Continue c') && d.word?.tone === 'amber' && d.hints.includes('c Continue') && d.placeholder === 'Write to continue this session', d);
{
  const chip = await chipNow();
  check('the thread header\'s chip of a session that stopped by itself has the head\'s sign: Stopped in amber with the triangle',
    chip?.text === 'Stopped' && chip.tone === 'amber' && d.word?.tone === 'amber' && chip.shape === d.word.shape, { chip, head: d.word });
}
await page.shot('session-crashed-continues.png');
await until(() => js(stillNow('#session [data-action="continue-session"]')));
from = s.posts.length;
await page.click('#session [data-action="continue-session"]');
await sleep(250);
sent = sessionPosts(from);
check('crashed, and slk can continue it: a click on Continue continues it', sent.length === 1 && sent[0].type === 'continue-session' && targetAnd(sent[0], 'shown'), sent);
// His message beside it continues it too, as beside one he ended.
{
  s.push('session'); // slk took the continue and draws the session again
  await until(() => js("!!document.querySelector('#session [data-action=\"continue-session\"]')"), 2000);
  await inThread();
  await page.key('l');
  await page.key('i');
  await page.type('Look at line 3');
  await rowStill();
  await boxStill();
  from = s.posts.length;
  await page.key('Enter');
  await sleep(250);
  sent = sessionPosts(from);
  check('crashed, and slk can continue it: Enter in the box continues it with his words (send-to-session, his words and what it resumes with), and starts no session',
    sent.length === 1 && sent[0].type === 'send-to-session' && targetAnd(sent[0], 'shown', 'text') && sent[0].text === 'Look at line 3' && sent[0].shown === 'opus/high/auto/folder/on', sent);
  await page.key('Escape');
  await toasts();
}
await show('ended');
await inThread();
await page.key('l');
// The row drawn again with another mode: c just then continues nothing
// and says the options changed; c once it held still names the new row.
// (At 1700 the row is one line with either word, with 50 px to spare.)
{
  await size(1700);
  await sleep(450);
  await toasts();
  from = s.posts.length;
  const changed = fx('ended', 'session').replace('data-choice="opus/high/auto/folder/on" data-continues="opus/high/auto/folder/on"', 'data-choice="opus/high/plan/folder/on" data-continues="opus/high/plan/folder/on"')
    .replace('aria-label="Mode: Auto"', 'aria-label="Mode: Plan"').replace('<b>Auto</b>', '<b>Plan</b>');
  const rowChanged = page.whenTrue("(document.querySelector('#session .sp-opt[data-option=\"mode\"] b')?.textContent || '') === 'Plan'");
  state.session = changed;
  s.push('session');
  const rowAt = await rowChanged;
  const rowRedrawn = rowAt != null;
  await page.key('c', { unseen: true, at: rowAt });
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
check('stopped by the reader, and slk cannot continue it: c continues nothing and the key line has no c', !sessionPosts(from).length && !d.hints.some((h) => /^c /.test(h)), { sent: sessionPosts(from), hints: d.hints });
const contNow = `!!document.querySelector('#session .sp-ended')`;
const cAfterQuit = async (at) => {
  await show('following');
  await inThread();
  await page.key('l');
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  const after = await changeThenKey('ended', contNow, 'c', at, at === 'still' ? stillNow('#session .sp-send') : '');
  await sleep(300);
  return { after, continues: posted(from, 'continue-session').length, toast: await toasts() };
};
for (const at of [20, 120, 250]) {
  const r = await cAfterQuit(at);
  measured[`c-after-quit-${at}`] = r.after;
  check(`c about ${at} ms after the session stopped continues nothing and says why`,
    typeof r.after === 'number' && r.after < 400 && r.continues === 0 && r.toast.includes('The session just stopped. Look, then press c again.'), r);
}
{
  const r = await cAfterQuit('still');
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
// hides the card and shows it again in place. The slk look draws no
// panel, so the first Ctrl+E takes his keys out of it, as his own act
// (settings.js, show), and l puts them back: y just after allows
// nothing, y after the still time allows it.
const yAfterLookSwitch = async (at) => {
  await show('asks');
  await inThread();
  await page.key('l');
  await sleep(450);
  await toasts();
  const from = s.posts.length;
  await page.key('e', { ctrl: true });
  await page.key('e', { ctrl: true });
  // at counts from the second Ctrl+E's keydown, on the page's clock (a
  // timed press, lib.mjs); the l is 10 ms before the y on that clock.
  const e = await js('window.__keyAt.e');
  if (at === 'still') {
    await page.untilClickActs(await js(`(() => { const r = document.querySelector('#session .sp-ask .sp-main').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    await page.key('l');
  } else {
    await page.key('l', { unseen: true, at: e + at - 10 });
  }
  await page.key('y', { unseen: true, at: at === 'still' ? null : e + at });
  const back = (await js('document.documentElement.dataset.look')) === 't3';
  await sleep(300);
  const after = Math.round(await js("window.__keyAt.y - window.__keyAt.e"));
  return { back, after, sent: sessionPosts(from), toast: await toasts() };
};
for (const at of [100, 250]) {
  const r = await yAfterLookSwitch(at);
  measured[`y-after-look-switch-${at}`] = r.after;
  check(`y about ${at} ms after Ctrl+E, Ctrl+E and l (a card hidden and shown again by the look, his keys back in the panel) allows nothing`, r.back && r.after < 400 && !r.sent.length, r);
}
{
  // The reader looks until the Allow button would take a press.
  const r = await yAfterLookSwitch('still');
  check('y after the still time that follows Ctrl+E, Ctrl+E, with l after it, allows the card, by its request',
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
// carries a pill (invented). The press is a timed press (lib.mjs): it
// has its time on the page's clock, so long after the thread grew,
// however late it gets to the page. The page's keepDue is counted while
// the panel shows (due): no keep of the content is due then, so no
// measure leaves the messages that went out for the next to judge.
const PILL = '<div class="reacts"><button type="button" class="react" data-emoji="thumbsup" title=":thumbsup:" aria-pressed="false"><span class="emoji">👍</span>1</button></div>';
for (const h of [900, 600]) {
  for (const what of ['message', 'react']) {
    for (const d of [40, 160, 350]) {
      let r = null;
      round: {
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
          g.boxes = new Map([...st.querySelectorAll('article.msg, article.msg .react')].map((el) => { const r = el.getBoundingClientRect(); return [el, [r.left, r.top, r.right, r.bottom]]; }));
          const toast = slk.toast;
          slk.toast = function (text, kind) { g.toasts.push(String(text)); return toast.call(this, text, kind); };
          addEventListener('pointerdown', (e) => { g.pd ??= e.timeStamp; }, { capture: true, once: true });
          return true;
        })()`);
        const n0 = s.posts.length;
        const grew = page.whenTrue(`thread.closest('.stream').clientHeight !== ${await js("thread.closest('.stream').clientHeight")}`, 1000);
        await page.key('s');
        const grewAt = await grew;
        const hidden = !(await drawn()).shows;
        // The page puts the thread back 120 px above its newest message a
        // frame after it grew, and the messages stand 120 px higher until
        // then: the point is chosen once it has.
        await until(async () => near((await placeOf()).fromEnd, 120), 1000);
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
        r = { shown, hidden, p, grew: grewAt != null, due: await js('window.__g.due'), calls: await js('window.__g.calls') };
        if (!p || !shown || !hidden || grewAt == null) break round;
        page.refusedPress(`a press on the ${what} the panel's hiding brought back, about ${d} ms after`, { at: grewAt + d });
        await page.mouse(p.x, p.y, true);
        await sleep(200);
        r.soon = await acted();
        r.pd = await js(`window.__g.pd == null ? null : Math.round(window.__g.pd - ${grewAt})`);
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
        r.shown && r.hidden && !!r.p && r.grew && refused && r.toasts.includes('The page moved. Click again.') && acts, r);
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
  round: {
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
      const toast = slk.toast;
      slk.toast = function (text, kind) { g.toasts.push(String(text)); return toast.call(this, text, kind); };
      addEventListener('pointerdown', (e) => { g.pd ??= e.timeStamp; }, { capture: true, once: true });
      return true;
    })()`);
    const n0 = s.posts.length;
    const grew = page.whenTrue(`thread.closest('.stream').clientHeight !== ${await js("thread.closest('.stream').clientHeight")}`, 2000);
    state.name = 'following';
    s.push('pinned', 'thread-state', 'session');
    const grewAt = await grew;
    if (under) await until(() => js(`!!document.elementFromPoint(${under.x}, ${under.y})?.closest('.react')`), 300);
    const p = under && (await js(`document.elementFromPoint(${under.x}, ${under.y})?.closest('article')?.id`)) === under.id ? under : null;
    r = { H, at, under, p, grew: grewAt != null };
    if (!p || !p.covered || grewAt == null) break round;
    page.refusedPress(`a press on the pill the state line uncovered, about ${d} ms after`, { at: grewAt + d });
    await page.mouse(p.x, p.y, true);
    await sleep(200);
    r.soon = posted(n0, 'react').length;
    r.pd = await js(`window.__g.pd == null ? null : Math.round(window.__g.pd - ${grewAt})`);
    r.toasts = await js('window.__g.toasts.slice()');
    await sleep(600);
    await page.endHold();
    await page.mouse(p.x, p.y, true);
    await sleep(300);
    r.late = posted(n0, 'react').length - r.soon;
  }
  measured[`uncovered-500-react-${d}`] = r;
  check(`500 px, the panel under the thread: the session asks and the ask ends, and a press on the reaction pill the state line stood over and gave back, about ${d} ms after, posts no react; after the still time it does`,
    !!r.p && r.p.covered && r.grew && r.soon === 0 && r.toasts.includes('The page moved. Click again.') && r.late === 1, r);
}
state.name = 'following';
if ((await drawn()).shows) await page.key('s');

// ---------- back to the wide page ----------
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
