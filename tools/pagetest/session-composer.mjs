// The Claude Code panel's box and its button (session.js), in the t3
// look at 1440 px, as T3 Code's composer: one round control in the foot
// row's right end, a shape and no word or key cap (its title says the
// word and the key, its aria-label the word). While the session works
// and the box is empty it is Interrupt (x's move, a square); with text
// typed it is Queue (Claude Code takes it when its turn ends) with a
// second Interrupt beside; when idle it is Send, dim while nothing is
// typed. An interrupt shows at once as pending, and a second click then
// does nothing. When slk changes its
// meaning (a turn ends or begins) it is a new button: a click aimed at
// the old one within the still time sends nothing and interrupts
// nothing. Enter never interrupts; x interrupts only with the keys in the
// panel. The header's control ends the session and says so. The box is as
// tall as its text, as T3 Code's composer is: two lines at least, 208 px
// at most with the text scrolling inside, two lines again after a send.
// The parts
// are fixture/session (internal/ui's TestSessionPageFixtures). Every name
// is invented.
//
//   node tools/pagetest/session-composer.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
// Another thread with a session of its own: every part as drawn for the
// open one, under another thread's name (state.other), or the same
// thread in another workspace (state.team). state.refuses has the stub
// answer a send 409 (slk did not take it). Real slk takes a session send
// (202) and refuses it later in the outcomes part: state.outcomes.
const OTHER = `${OPEN.slice(0, -1)}7`;
const TS = OPEN.split('/')[1];

const state = { name: 'following', refuses: false, outcomes: [], team: '', mine: false };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => fx(state.name, 'session'),
  outcomes: () => `<div>${state.outcomes.map(([id, why, st = 'refused']) => `<i data-id="${id}" data-state="${st}">${why}</i>`).join('')}</div>`,
};
const s = await stub({
  part: (n) => {
    let html = parts[n]?.();
    if (html && state.other) html = html.replaceAll(TS, (state.other === true ? OTHER : state.other).split('/')[1]);
    if (html && state.team) html = html.replaceAll('data-team="T1"', `data-team="${state.team}"`);
    return html;
  },
  parts: Object.keys(parts),
  answersMovers: () => state.slow,
  // sendBox's send is the check's to end, later (refuse, the outcomes
  // part); the stub ends every other one as slk does.
  answersSends: () => state.mine && !(state.mine = false),
  action(b, res) {
    if (state.refuses && b.type === 'send-to-session') {
      res.statusCode = 409;
      return res.end('Not now (an invented refusal).');
    }
    res.statusCode = 202;
    res.end();
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// applied waits until the page applied commit c (page.js, version). A
// row that waits for a state to come must first see the state before it
// on the page: one that began before the page applied the push before
// took the old state for the new one, and timed its press from then.
const applied = (c) => until(() => js(`typeof version === 'number' && version >= ${c.version}`));
const show = async (name, other = false) => {
  state.name = name;
  state.other = other;
  await applied(s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session'));
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(other === true ? OTHER : other || OPEN)} && !!document.querySelector('#session .sp-opts')`));
  await sleep(250);
};
const intoPanel = async () => {
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
};
const posts = (from) => s.posts.slice(from).filter((p) => /session/.test(p.type));
// button is the box's button and the Interrupt beside it as the reader
// reads them: word is its name (aria-label) and the key its title ends
// in; says is the text and the key caps drawn in it (none); box is where
// it is and its size; none says it is dim (nothing to send), busy that
// an interrupt is on its way.
const button = () => js(`(() => { const b = document.querySelector('#session .sp-send'); const i = document.querySelector('#session .sp-int');
  const key = (el) => (el.title.match(/\\(([^()]+)\\)$/) || [])[1] || '';
  const r = b.getBoundingClientRect();
  return { word: (b.getAttribute('aria-label') + ' ' + key(b)).trim(), title: b.title, says: b.textContent.trim() + [...b.querySelectorAll('kbd')].length, action: b.dataset.action, square: !!b.querySelector('svg.sq'),
    box: [r.left, r.top, r.width, r.height].map(Math.round), round: getComputedStyle(b).borderRadius, shapes: b.querySelectorAll('svg').length,
    none: b.classList.contains('sp-none'), busy: b.getAttribute('aria-busy') === 'true', ring: !!b.querySelector('.busy svg'),
    int: i && !i.hidden && i.getClientRects().length ? i.getAttribute('aria-label') : '', intBusy: !!i && i.getAttribute('aria-busy') === 'true' }; })()`);
// oneRound says a look of the button is the round control: 32 px each
// way, one shape in it and no word or key cap.
const oneRound = (b) => b.box[2] === 32 && b.box[3] === 32 && b.round === '50%' && b.shapes === 1 && b.says === '0';
const centre = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const setBox = (text) => page.asReader(`(() => { const f = document.getElementById('session-box'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

if (look !== 't3') {
  check('the slk look draws no session panel', !(await js("!!document.querySelector('#session')?.getClientRects().length")));
  done();
}
await page.asReader("slk.pinned.view('thread')");

await page.timedPresses();

// ---------- Its words, by state ----------
await show('following');
await intoPanel();
let b = await button();
check('idle: the button is Send, its key ↵ in its title, with no Interrupt beside it', b.word === 'Send ↵' && b.title === 'Send (↵)' && b.action === 'send-to-session' && !b.square && !b.int, b);
const idle = b;
check('the button is one round control, 32 px each way, with a shape and no word or key cap in it', oneRound(b), b);
await page.shot('session-composer-idle.png');
await page.key('i');
await page.type('Look at the build');
const idleTyped = await button();
check('idle with nothing typed the button is dim, there is nothing to send; with text typed it is not, and it is the same control in the same place', idle.none && !idleTyped.none && idleTyped.word === 'Send ↵' && JSON.stringify(idleTyped.box) === JSON.stringify(idle.box), { idle, idleTyped });
await page.shot('session-composer-idle-text.png');
await setBox('');
await page.key('Escape');
const head = await js("document.querySelector('#session .sp-head')?.textContent.replace(/\\s+/g, ' ').trim()");
check('the header ends the session in its own words, End session, and says no Stop', head.includes('End session') && !/\bStop\b/.test(head), head);
await page.shot('session-composer-header.png');

await show('working');
await intoPanel();
b = await button();
check('working with the box empty: the button is Interrupt, its key x in its title, with its square shape, in Send\'s place at Send\'s size and not dim', b.word === 'Interrupt x' && b.action === 'interrupt-session' && b.square && !b.int && oneRound(b) && !b.none && JSON.stringify(b.box) === JSON.stringify(idle.box), { b, idle });
await page.shot('session-composer-working-empty.png');
let from = s.posts.length;
await page.click('#session .sp-send');
await sleep(250);
let sent = posts(from);
check('a click on Interrupt, held still, interrupts the turn (interrupt-session) and sends nothing else', sent.length === 1 && sent[0].type === 'interrupt-session', sent);
// The interrupt shows on the button at once, and until the turn ends the
// button takes no other press.
b = await button();
check('the interrupt on its way shows on the button: the dotted ring in the square\'s place, the same control (Interrupt) in the same place', b.busy && b.ring && !b.square && b.word === 'Interrupt' && oneRound(b) && JSON.stringify(b.box) === JSON.stringify(idle.box), b);
await page.shot('session-composer-interrupt-pending.png');
await page.click('#session .sp-send');
await sleep(250);
check('a second click on it while the interrupt is on its way sends nothing more', posts(from).length === 1, posts(from));
// On its way, the box says so in its hint's place and the button in its
// title; the key line names only keys that act, so not x, and x sends
// nothing more.
const pending = async () => ({ ...(await js("(() => { const f = document.getElementById('session-box'); return { hint: f.placeholder, title: document.querySelector('#session .sp-send').title, keys: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim()) }; })()")) });
let pend = await pending();
await page.key('x');
await sleep(250);
check('an interrupt on its way: the empty box says "Interrupting…" where its hint was, the button\'s title says the same, the key line no longer names x, and x sends nothing more',
  pend.hint === 'Interrupting…' && pend.title === 'Interrupting…' && !pend.keys.some((k) => /Interrupt/.test(k)) && pend.keys.some((k) => /Write/.test(k)) && posts(from).length === 1, { pend, sent: posts(from) });

await page.key('i');
await page.type('Check the logs first');
b = await button();
check('working with text typed: the button is Queue, its key ↵ in its title, in the same place at the same size, and a second Interrupt sits beside it, still showing the interrupt on its way', b.word === 'Queue ↵' && b.action === 'send-to-session' && b.int === 'Interrupt' && b.intBusy && oneRound(b) && JSON.stringify(b.box) === JSON.stringify(idle.box), b);
await page.shot('session-composer-working-text.png');
from = s.posts.length;
await page.type('x');
await sleep(150);
check('x typed in the box is text: it interrupts nothing', !posts(from).length && (await js("document.getElementById('session-box').value")).endsWith('x'), posts(from));
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('Enter in the box queues the text (send-to-session), and never interrupts', sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'Check the logs firstx', sent);
await page.key('Escape');

// ---------- The button changes under the pointer ----------
// flipThenClick rests the pointer on the button in state before (with
// text in the box), has slk draw state after, and clicks there at ms
// after the page drew the new button, on the page's clock (a timed
// press, lib.mjs); it gives what was posted.
const flipThenClick = async (before, after, text, at) => {
  await show(before);
  await intoPanel();
  await setBox(text);
  const [x, y] = await centre('#session .sp-send');
  await page.mouse(x, y);
  const was = await js("document.querySelector('#session .sp-send').dataset.mode");
  const flipped = page.whenTrue(`(document.querySelector('#session .sp-send')?.dataset.mode || ${JSON.stringify(was)}) !== ${JSON.stringify(was)}`);
  state.name = after;
  s.push('session', 'thread-state', 'pinned');
  const from = s.posts.length;
  const flipAt = await flipped;
  if (flipAt == null) return { flipped: false };
  page.refusedPress(`a click ${at} ms after the button changed`, { at: flipAt + at });
  await page.mouse(x, y, true);
  await sleep(250);
  return { flipped: true, sent: posts(from) };
};
for (const at of [30, 120]) {
  const r = await flipThenClick('working', 'following', '', at);
  check(`the pointer rests on Interrupt and the turn ends: a click about ${at} ms later sends nothing and interrupts nothing`, r.flipped && !r.sent.length, r);
}
{
  // Once the new Send held still, a click with the box empty does
  // nothing; with text, it sends.
  await show('working');
  await intoPanel();
  const [x, y] = await centre('#session .sp-send');
  await page.mouse(x, y);
  state.name = 'following';
  s.push('session', 'thread-state', 'pinned');
  await until(() => js("document.querySelector('#session .sp-send')?.dataset.mode === 'send'"));
  from = s.posts.length;
  await page.mouse(x, y, true);
  await sleep(250);
  const empty = posts(from);
  await setBox('Now the tests');
  await page.mouse(x, y, true);
  await sleep(250);
  sent = posts(from);
  check('after the still time, a click on Send with the box empty does nothing; with text it sends', !empty.length && sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'Now the tests', { empty, sent });
}
for (const at of [30, 120]) {
  const r = await flipThenClick('following', 'working', 'Run the build', at);
  check(`the pointer rests on Send with text typed and a turn begins: a click about ${at} ms later neither sends nor interrupts`, r.flipped && !r.sent.length, r);
}

// ---------- Deny is for the question shown ----------
// The box's Deny answers the open question with the words typed. When
// slk replaces the question with another, Deny is a new button: a click
// (or Enter) aimed at the old one within the still time sends nothing and
// keeps the words; after it, Deny answers the question now shown.
const requestOf = (st) => fx(st, 'session').match(/class="sp-ask" data-request="([^"]*)"/)?.[1] || '';
const swapThen = async (how, at) => {
  await show('asks');
  await intoPanel();
  await setBox('Not that one');
  const [x, y] = await centre('#session .sp-send');
  if (how === 'click') await page.mouse(x, y);
  else await page.asReader("(document.getElementById('session-box').focus(), true)");
  const first = await js(`document.querySelector('#session .sp-ask')?.dataset.request === ${JSON.stringify(requestOf('asks'))}`);
  const swapped = page.whenTrue(`document.querySelector('#session .sp-ask')?.dataset.request === ${JSON.stringify(requestOf('replaced'))}`);
  state.name = 'replaced';
  s.push('session', 'thread-state', 'pinned');
  const swapAt = await swapped;
  if (swapAt == null || !first) return { swapped: false, first };
  const from = s.posts.length;
  if (how === 'click') {
    page.refusedPress(`a click ${at} ms after the question changed`, { at: swapAt + at });
    await page.mouse(x, y, true);
  } else {
    await page.key('Enter', { unseen: true, at: swapAt + at });
  }
  await sleep(250);
  return { swapped: true, sent: posts(from), box: await js("document.getElementById('session-box').value") };
};
for (const how of ['click', 'Enter']) {
  for (const at of [50, 110, 200]) {
    const r = await swapThen(how, at);
    check(`the words typed for one question, slk replaces it: ${how === 'click' ? 'a click on Deny' : 'Enter'} about ${at} ms later sends nothing and keeps the words`,
      r.swapped && !r.sent.length && r.box === 'Not that one', r);
  }
}
{
  // After the still time, Deny answers the question now shown.
  await show('asks');
  await intoPanel();
  await setBox('Not that one');
  state.name = 'replaced';
  s.push('session', 'thread-state', 'pinned');
  await until(() => js(`document.querySelector('#session .sp-ask')?.dataset.request === ${JSON.stringify(requestOf('replaced'))}`));
  from = s.posts.length;
  await page.click('#session .sp-send');
  await sleep(250);
  sent = posts(from);
  check('a click on Deny after the still time denies the question now shown, with the words', sent.length === 1 && sent[0].type === 'answer-session' && sent[0].request === requestOf('replaced') && sent[0].allow === false && sent[0].text === 'Not that one', sent);
}

// ---------- The box keeps what he typed until he sends it ----------
// Each thread's box holds what he wrote there and did not send: the panel
// hidden and shown again, slk drawing the panel again, another thread's
// panel and back, and a reload lose none of it. A send empties the box,
// and the button says at once what a press does now; a send slk refuses
// gives the words back.
const boxHolds = () => js("(() => { const f = document.getElementById('session-box'); return { value: f.value, caret: f.selectionStart, shown: !!f.getClientRects().length, thread: document.querySelector('#thread > .msgs')?.dataset.thread }; })()");
// hideAndShow hides the panel with s on the thread and shows it again; it
// says whether the panel went.
const hideAndShow = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('s');
  await sleep(400);
  const went = !(await js("document.getElementById('session').getClientRects().length"));
  await page.key('s');
  await sleep(500);
  return went;
};
const WORDS = 'Check the logs first, then the build';
const THERE = 'Only for the other thread';
await show('working');
await intoPanel();
await setBox(WORDS);
await js("(document.getElementById('session-box').setSelectionRange(9, 9), true)");
let went = await hideAndShow();
let bx = await boxHolds();
check('the panel hidden and shown again: the box still holds what he typed, the caret where he left it', went && bx.shown && bx.value === WORDS && bx.caret === 9, { went, bx });
await show('following');
await show('working');
bx = await boxHolds();
check('slk draws the panel again (a turn ends, another begins): the box still holds what he typed', bx.shown && bx.value === WORDS, bx);
await show('working', true);
await page.endHold();
bx = await boxHolds();
check("another thread's panel shows: its box is its own, empty, with none of the first thread's words", bx.shown && bx.thread === OTHER && bx.value === '', bx);
await setBox(THERE);
await show('working');
await page.endHold();
bx = await boxHolds();
check("back on the first thread: its box holds the words he typed there, not the other thread's", bx.shown && bx.thread === OPEN && bx.value === WORDS, bx);
await show('working', true);
await page.endHold();
bx = await boxHolds();
check('and on the other thread again: its box holds its own words', bx.shown && bx.thread === OTHER && bx.value === THERE, bx);
await page.open(s.url);
await page.asReader("slk.pinned.view('thread')");
await show('working');
await page.endHold();
bx = await boxHolds();
check('after a reload the box holds what he typed on that thread and did not send', bx.shown && bx.thread === OPEN && bx.value === WORDS, bx);

// A send empties the box, and the button is right at once: Interrupt,
// with no second Interrupt beside it, before slk draws anything.
await intoPanel();
await setBox(WORDS);
await page.key('i');
b = await button();
const asked = b.word === 'Queue ↵' && b.int === 'Interrupt';
from = s.posts.length;
await sleep(450);
await page.key('Enter');
await sleep(120);
b = await button();
bx = await boxHolds();
sent = posts(from);
check('a send while it works empties the box, and at once the button is Interrupt x with no second Interrupt beside it', asked && sent.length === 1 && sent[0].text === WORDS && bx.value === '' && b.word === 'Interrupt x' && b.square && !b.int, { asked, sent, bx, b });
await page.key('Escape');
went = await hideAndShow();
bx = await boxHolds();
check('what he sent does not come back: the panel hidden and shown again, the box is empty', went && bx.shown && bx.value === '', { went, bx });
// What he sent is gone from every place it was kept: another thread's
// panel and back, and a reload, bring none of it back.
const there = async () => {
  await show('working', true);
  await page.endHold();
};
const here = async () => {
  await show('working');
  await page.endHold();
};
const reload = async () => {
  await page.open(s.url);
  await page.asReader("slk.pinned.view('thread')");
  await here();
};
await there();
await here();
bx = await boxHolds();
const backEmpty = bx.thread === OPEN && bx.value === '';
await reload();
bx = await boxHolds();
check("what he sent does not come back: another thread's panel and back, and a reload, leave the box empty", backEmpty && bx.shown && bx.thread === OPEN && bx.value === '', { backEmpty, bx });

// A send slk refuses. slk takes a session send (202) and refuses it
// later, in the outcomes part: refuse does that to the send posted since
// from, and waits until the page said why.
const refuseSend = async (id, why) => {
  state.outcomes.push([id, why]);
  s.push('outcomes');
  return until(() => js(`[...document.querySelectorAll('.toast, .toast-card')].some((t) => t.textContent.includes(${JSON.stringify(why)}))`));
};
const refuse = async (from, why) => (await until(() => posts(from).length > 0)) && refuseSend(posts(from).at(-1).id, why);
// sendBox types text into the box and presses Enter once the button
// held still; it gives where the posts stood before.
const sendBox = async (text) => {
  await intoPanel();
  await setBox(text);
  await page.key('i');
  await sleep(450);
  const from = s.posts.length;
  state.mine = true;
  await page.key('Enter');
  return from;
};
from = await sendBox('Not yet');
let said = await refuse(from, 'Not now (an invented refusal).');
b = await button();
bx = await boxHolds();
check('a send slk refuses gives the words back, and at once the button is Queue with the second Interrupt beside it', said && posts(from).length === 1 && bx.value === 'Not yet' && b.word === 'Queue ↵' && b.int === 'Interrupt', { said, bx, b });
await page.key('Escape');
await there();
await here();
bx = await boxHolds();
const backHolds = bx.thread === OPEN && bx.value === 'Not yet';
await reload();
bx = await boxHolds();
check("the words a refusal gave back are kept too: another thread's panel and back, and a reload, and the box holds them", backHolds && bx.shown && bx.thread === OPEN && bx.value === 'Not yet', { backHolds, bx });

// A refusal that comes after he went on to another thread gives the words
// back to the thread he sent them on, and nothing to the box that shows:
// the other thread's box keeps its own words, or none, and Enter there
// can never send the first thread's.
const kept = () => js("JSON.parse(sessionStorage.getItem('slk.session.typed') || '[]')");
const LATE = 'For the first thread only';
from = await sendBox(LATE);
await until(() => posts(from).length > 0);
await page.key('Escape');
await there();
const thereBefore = await boxHolds();
said = await refuse(from, 'Too late (an invented refusal).');
let thereAfter = await boxHolds();
let k = await kept();
await here();
bx = await boxHolds();
check("a refusal that comes once another thread's panel shows, its box holding words of its own: that box keeps its words, and the refused words are back in the box of the thread he sent them on",
  said && thereBefore.thread === OTHER && thereBefore.value === THERE && thereAfter.value === THERE && bx.thread === OPEN && bx.value === LATE && k.some(([at, text]) => at.endsWith(OPEN) && text === LATE) && !k.some(([at, text]) => at.endsWith(OTHER) && text === LATE),
  { said, thereBefore, thereAfter, bx, k });
await there();
await setBox('');
await here();
from = await sendBox(LATE);
await until(() => posts(from).length > 0);
await page.key('Escape');
await there();
said = await refuse(from, 'Later still (an invented refusal).');
thereAfter = await boxHolds();
k = await kept();
await reload();
bx = await boxHolds();
check("the same with the other thread's box empty: it stays empty and nothing is kept for it, and after a reload the first thread's box holds the refused words",
  said && posts(from).length === 1 && posts(from)[0].text === LATE && thereAfter.thread === OTHER && thereAfter.value === '' && !k.some(([at]) => at.endsWith(OTHER)) && bx.thread === OPEN && bx.value === LATE,
  { said, sent: posts(from), thereAfter, k, bx });

// Words the page puts in the box (another thread's kept words, a
// refusal's) start the still time for every press on the box: a press
// that came less than the still time after the reader could first see
// them sends nothing, interrupts nothing and keeps them: Enter, a click
// on Queue, a click on the second Interrupt (timed presses, lib.mjs:
// each carries its time, however late it reaches the page). The page
// stops a press dated before it painted the change at its gate (a
// hold); these rows are for the panel's own still time (session.js,
// primarySlkAt), which counts from that paint, so each press is dated
// 50 ms after it (pressTime) and the panel must be what refuses it.
//
// Each row measures what its press is judged by, on the page's clock,
// and says it, passed or failed: when the page put the words in the box
// (wordsInBoxAt: the box's own value, as the page sets it), when the
// reader could first see them (the page's own whenShown, asked in the
// step that set them, so it is the time the page's stamp gets), the
// time the page read on the press (pressAt, its event's timeStamp; none
// when the gate stopped it), and the still time (pressStillMs,
// session.js). A press that did something inside the still time is the
// page's fault; a row whose press the panel did not judge (the words
// were in the box before it began, the gate held the press) is not
// aimed, and fails as that. A click is refused by the panel or, before
// it gets there, by the page's still rule: the panel's controls name
// their thread (slk.identity), so one over another thread's session is
// a control that just came. watchPress(late) holds the page's next
// frame back late ms after the words are set, as a busy machine does.
const STILL = 400;
const MOVED = 'The page moved. Click again.';
const pressTime = ({ paintedAt }) => (paintedAt == null ? null : paintedAt + 50);
const watchPress = (late = 0) => js(`(() => {
  const f = document.getElementById('session-box');
  const own = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  window.boxSets = [];
  Object.defineProperty(f, 'value', { configurable: true, get() { return own.get.call(this); }, set(v) {
    const set = [performance.now(), String(v), null];
    window.boxSets.push(set);
    whenShown((t) => { set[2] = t; });
    if (${late}) queueMicrotask(() => { for (const end = performance.now() + ${late}; performance.now() < end;); });
    own.set.call(this, v);
  } });
  window.pressAt = null;
  window.pressSeen = (e) => { if ((e.type === 'click' || ['Enter', 'x', 'X'].includes(e.key)) && window.pressAt == null) window.pressAt = e.timeStamp; };
  for (const type of ['keydown', 'click']) addEventListener(type, window.pressSeen, true);
  window.pressToasts = [];
  window.ownToast = slk.toast;
  slk.toast = (...a) => { window.pressToasts.push(String(a[0])); return window.ownToast(...a); };
  return true;
})()`);
const wordsIn = async (words = THERE) => {
  await until(() => js(`window.boxSets.some(([, v, painted]) => v === ${JSON.stringify(words)} && painted != null)`));
  const sets = (await js('window.boxSets')).filter(([, v]) => v === words);
  return { timesSet: sets.length, arrivedAt: sets.at(-1)?.[0] ?? null, paintedAt: sets.at(-1)?.[2] ?? null };
};
// told ends the watch and gives what the row measured: on is the thread
// whose words came into the box, from where the posts stood at the press.
const told = async ({ what, mineFirst, timesSet, arrivedAt, paintedAt, from, on, under = '', words = THERE, named = null }) => {
  const seen = await js(`(() => {
    for (const type of ['keydown', 'click']) removeEventListener(type, window.pressSeen, true);
    delete document.getElementById('session-box').value;
    slk.toast = window.ownToast;
    return { pressAt: window.pressAt, toasts: window.pressToasts };
  })()`);
  const held = !!(await page.banner());
  if (held) await page.endHold();
  const bx = await boxHolds();
  // A click the page's still rule refuses stops at its pointerdown and
  // reaches no listener of the check's: its toast says the page judged
  // it, at the time the check named for it.
  if (seen.pressAt == null && seen.toasts.includes(MOVED)) seen.pressAt = named;
  const after = arrivedAt == null || seen.pressAt == null ? null : Math.round(seen.pressAt - arrivedAt);
  const r = {
    what, wordsInBoxAt: arrivedAt == null ? null : Math.round(arrivedAt), paintedAfterWords: arrivedAt == null || paintedAt == null ? null : Math.round(paintedAt - arrivedAt), pressAt: seen.pressAt == null ? null : Math.round(seen.pressAt), pressAfterWords: after, still: STILL,
    refusedBy: seen.toasts.some((t) => /just (changed|came)/.test(t)) ? 'the panel' : seen.toasts.includes(MOVED) ? 'the still rule' : held ? 'the gate (a hold)' : '', toasts: seen.toasts, timesSet, mineFirst, under, bx, sent: posts(from),
  };
  r.sinceShown = paintedAt == null || seen.pressAt == null ? null : Math.round(seen.pressAt - paintedAt);
  r.aimed = mineFirst && timesSet === 1 && r.sinceShown != null && r.sinceShown >= 0 && r.sinceShown < STILL;
  r.ok = r.aimed && (r.refusedBy === 'the panel' || (what.startsWith('a click') && r.refusedBy === 'the still rule')) && bx.thread === on && bx.value === words && !r.sent.length;
  console.log(`INFO a press as another thread's words arrive: ${JSON.stringify({ ...r, bx: undefined, toasts: undefined, sent: r.sent.length })}`);
  return r;
};
const mineShows = () => until(async () => { const x = await boxHolds(); return x.thread === OPEN && x.value === LATE; });

// Two sends slk refuses, one after the other: both come back, the later
// under the earlier on a new line, in the order he sent them; and words
// he wrote since stay where they are, his caret in them, the refused
// ones under them. Nothing he typed or sent is thrown away.
const FIRST = 'First, look at the logs';
const SECOND = 'Second, run the build';
const sendTwo = async () => {
  const from = await sendBox(FIRST);
  await until(() => posts(from).length === 1);
  await sendBox(SECOND);
  await until(() => posts(from).length === 2);
  return posts(from).map((p) => p.id);
};
let ids = await sendTwo();
said = ids.length === 2 && (await refuseSend(ids[0], 'Not the first (an invented refusal).')) && (await refuseSend(ids[1], 'Not the second (an invented refusal).'));
bx = await boxHolds();
check('two sends slk refuses, one after the other: the box holds both, the later under the earlier on a new line', said && bx.thread === OPEN && bx.value === `${FIRST}\n${SECOND}`, { said, bx });
ids = await sendTwo();
await page.key('Escape');
await there();
said = ids.length === 2 && (await refuseSend(ids[0], 'Nor the first (an invented refusal).')) && (await refuseSend(ids[1], 'Nor the second (an invented refusal).'));
thereAfter = await boxHolds();
await here();
bx = await boxHolds();
check("the same two refused once another thread's panel shows: its box takes neither, and back on the first thread the box holds both in that order", said && thereAfter.thread === OTHER && thereAfter.value === '' && bx.thread === OPEN && bx.value === `${FIRST}\n${SECOND}`, { said, thereAfter, bx });
const SINCE = 'Written since';
from = await sendBox(FIRST);
await until(() => posts(from).length === 1);
await setBox(SINCE);
await js("(document.getElementById('session-box').setSelectionRange(3, 3), true)");
await watchPress();
said = await refuse(from, 'Not that either (an invented refusal).');
bx = await boxHolds();
check('a send slk refuses after he wrote more in the box: his words stay, his caret where it was in them, and the refused words are under them on a new line', said && bx.value === `${SINCE}\n${FIRST}` && bx.caret === 3, { said, bx });
{
  // The box's words changed under his Enter: one inside the still time
  // sends nothing of them.
  const words = await wordsIn(`${SINCE}\n${FIRST}`);
  const sentFrom = s.posts.length;
  await page.key('Enter', { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: 'Enter', mineFirst: said, ...words, from: sentFrom, on: OPEN, words: `${SINCE}\n${FIRST}` });
  check('the refused words came under his own as he pressed Enter: an Enter less than the still time after sends nothing and keeps both', r.ok, r);
}
{
  // The same with the frame that shows them held 450 ms back.
  from = await sendBox(FIRST);
  await until(() => posts(from).length === 1);
  await setBox(SINCE);
  await watchPress(450);
  said = await refuse(from, 'Nor that (an invented refusal).');
  const words = await wordsIn(`${SINCE}\n${FIRST}`);
  const sentFrom = s.posts.length;
  await page.key('Enter', { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: 'Enter', mineFirst: said, ...words, from: sentFrom, on: OPEN, words: `${SINCE}\n${FIRST}` });
  check("the page paints the refused words 450 ms late: an Enter 50 ms after they were on screen, more than the still time after they were set, sends nothing", r.ok && r.paintedAfterWords >= STILL, r);
}
await intoPanel();
await setBox(LATE);

// Enter, with the keyboard in the box: slk shows the other thread.
const enterAsWordsArrive = async (late = 0) => {
  await there();
  await setBox(THERE);
  await here();
  const mineFirst = await mineShows();
  await intoPanel();
  await page.key('i');
  await watchPress(late);
  await show('working', true);
  const words = await wordsIn();
  await page.endHold();
  await intoPanel();
  await page.key('i');
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: 'Enter', mineFirst, ...words, from, on: OTHER });
  await setBox('');
  await here();
  return r;
};
let entered = await enterAsWordsArrive();
check("an Enter less than the still time after another thread's kept words came into the box sends nothing and keeps them", entered.ok, entered);
// The still time counts from the paint, not from the draw: with the
// frame held 450 ms back, an Enter 50 ms after the words were on screen
// is more than the still time after the page drew them.
entered = await enterAsWordsArrive(450);
check("the page paints another thread's kept words 450 ms late: an Enter 50 ms after they were on screen, more than the still time after they were set, sends nothing", entered.ok && entered.paintedAfterWords >= STILL, entered);

// A refusal and a question in one commit: slk refuses his message as the
// session asks. The words come back under a button that now denies the
// question: an Enter inside the still time denies nothing with them.
{
  await show('working');
  await page.endHold();
  const ASKED = 'Stop and show me the diff';
  from = await sendBox(ASKED);
  const went = await until(() => posts(from).length === 1);
  await watchPress();
  state.name = 'asks';
  state.outcomes.push([posts(from)[0]?.id, 'It is asking you something (an invented refusal).']);
  s.push('session', 'thread-state', 'pinned', 'outcomes');
  const words = await wordsIn(ASKED);
  const mode = await js("document.querySelector('#session .sp-send').dataset.mode");
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: 'Enter', mineFirst: went, ...words, from, on: OPEN, words: ASKED });
  check('slk refuses his message in the commit that brings a question: the words are back under Deny, and an Enter less than the still time after denies nothing with them', r.ok && mode === 'deny', { mode, ...r });
  await show('working');
  await page.endHold();
  await intoPanel();
  await setBox(LATE);
}

// A click, as it happens to him: he clicks a pinned thread's row in the
// sidebar, slk is slow to answer, he rests the pointer on the box's
// button; slk's answer shows that thread, its kept words now in the box
// under the same button, and his click comes inside the still time.
const PINNED = await js("document.querySelector('#pinned .pn-row').dataset.key");
const clickAsWordsArrive = async (what, sel) => {
  await show('working', PINNED);
  await page.endHold();
  await intoPanel();
  await setBox(THERE);
  await here();
  const mineFirst = await mineShows();
  state.slow = true;
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  const asked = s.posts.length;
  await page.mouse(...(await centre(`#pinned .pn-row[data-key="${PINNED}"]`)), true);
  await until(() => s.posts.slice(asked).some((p) => p.type === 'open-pinned-thread'));
  const ask = s.posts.slice(asked).find((p) => p.type === 'open-pinned-thread');
  const point = await centre(sel);
  await page.mouse(...point);
  // The hold he just ended (here, above) had its banner over the box's
  // buttons, so they came into sight when it went and the page's gate
  // refuses a click on them for the still time (the row above). He
  // rests the pointer and looks while slk is slow: once the gate has
  // nothing left to say of a click here, the other thread's words
  // arrive, and the panel's own rule is what judges the click.
  const rested = await page.untilClickActs(point);
  await watchPress();
  state.other = PINNED;
  state.outcomes.push([ask?.id, '', 'done']);
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session', 'outcomes', { by: ask?.id });
  state.slow = false;
  const words = await wordsIn();
  const from = s.posts.length;
  const under = await js(`(() => { const b = document.elementFromPoint(${point[0]}, ${point[1]})?.closest(${JSON.stringify(sel)}); return b?.textContent.trim() || b?.getAttribute('aria-label') || ''; })()`);
  const named = pressTime(words);
  page.refusedPress("a click less than the still time after another thread's words came into the box", { at: named });
  await page.mouse(...point, true);
  await sleep(300);
  const r = await told({ what, mineFirst: mineFirst && !!ask, ...words, from, on: PINNED, under, named });
  r.rested = { waited: Math.round(rested.waited), left: Math.round(rested.left) };
  await intoPanel();
  await setBox('');
  await here();
  return r;
};
// The hold's banner lies over the bottom of the column his keys are in
// (page.css, .hold-banner), and in the panel that is the box's foot row,
// where Queue and the second Interrupt are: he cannot see them under it.
// When the hold ends they come into sight, so a click on one inside the
// still time after does nothing and the page says it moved; once it has
// been in sight for the still time the click sends.
{
  await show('working', PINNED);
  await page.endHold();
  await intoPanel();
  await setBox(THERE);
  await show('working');
  const mine = await mineShows();
  const lay = await js(`(() => { const R = (e) => { if (!e || e.hidden || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    const over = (a, c) => !!a && !!c && a[0] < c[2] && a[2] > c[0] && a[1] < c[3] && a[3] > c[1];
    const h = R(document.getElementById('held')), send = R(document.querySelector('#session .sp-send')), int = R(document.querySelector('#session .sp-int'));
    return { banner: h, send, int, overSend: over(h, send), overInt: over(h, int) }; })()`);
  const point = await centre('#session .sp-send');
  await js("(window.bannerToasts = [], window.toastBefore = slk.toast, slk.toast = (...a) => { window.bannerToasts.push(String(a[0])); return window.toastBefore(...a); }, true)");
  const gone = page.whenTrue("document.getElementById('held').hidden");
  const held = await page.endHold();
  const goneAt = await gone;
  let from = s.posts.length;
  page.refusedPress("a click less than the still time after the hold's banner went from over the button", { at: goneAt == null ? null : goneAt + 50 });
  await page.mouse(...point, true);
  await sleep(300);
  const early = { sent: posts(from), toasts: await js('window.bannerToasts.slice()'), holds: !!(await page.banner()), bx: await boxHolds() };
  const rested = await page.untilClickActs(point);
  from = s.posts.length;
  await page.mouse(...point, true);
  await until(() => posts(from).length > 0, 1500);
  const late = { sent: posts(from).map((x) => [x.type, x.text]), rested: Math.round(rested.waited), left: Math.round(rested.left) };
  await js('(slk.toast = window.toastBefore, true)');
  check("the hold's banner lies over the box's buttons, so they come into sight when the hold ends: a click on Queue less than the still time after sends nothing, keeps the words and says the page moved; a click once it has been in sight for the still time sends them",
    mine && held && lay.overSend && lay.overInt && !early.sent.length && early.toasts.includes('The page moved. Click again.') && !early.holds && early.bx.value === LATE
    && late.sent.length === 1 && late.sent[0][0] === 'send-to-session' && late.sent[0][1] === LATE, { mine, held, lay, goneAt, early, late });
  // The rows after count on the first thread's kept words: the send took them.
  await intoPanel();
  await setBox(LATE);
  await here();
}
let clicked = await clickAsWordsArrive('a click on Queue', '#session .sp-send');
check("a click on Queue less than the still time after another thread's kept words came under it sends nothing and keeps them", clicked.ok && /^Queue/.test(clicked.under), clicked);
clicked = await clickAsWordsArrive('a click on the second Interrupt', '#session .sp-int');
check("a click on the second Interrupt less than the still time after another thread's panel came under it interrupts nothing", clicked.ok && clicked.under === 'Interrupt', clicked);
// The panel's other controls are the same elements over another
// thread's session (slk draws the part again in place, and its words
// are the same): End session in the header.
clicked = await clickAsWordsArrive('a click on End session', '#session .sp-head [data-action="stop-session"]');
check("a click on End session less than the still time after another thread's panel came under it ends nothing", clicked.ok && clicked.under === 'End session', clicked);
// Enter on End session with the cursor on it is a click the browser
// makes with no pointer press: the page's still rule never judges it,
// and the panel's own check of the button is what refuses it.
{
  const END = '#session .sp-head [data-action="stop-session"]';
  const focusEnd = () => page.asReader(`(slk.session.leave(), document.querySelector(${JSON.stringify(END)}).focus(), document.activeElement?.matches(${JSON.stringify(END)}))`);
  await there();
  await setBox(THERE);
  await here();
  const mineFirst = await mineShows();
  await focusEnd();
  await watchPress();
  await show('working', true);
  const words = await wordsIn();
  await page.endHold();
  const focused = await focusEnd();
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: 'Enter on End session', mineFirst: mineFirst && focused, ...words, from, on: OTHER });
  check("Enter on End session, the cursor on it, less than the still time after another thread's panel came ends nothing: the panel's own check of the button refuses it", r.ok, r);
  await setBox('');
  await here();
}

// The panel's keys, with the keyboard in it as slk shows the other
// thread, its turn running too: x would interrupt a turn he has not
// seen, X end a session he has not seen.
for (const k of ['x', 'X']) {
  await there();
  await setBox(THERE);
  await here();
  const mineFirst = await mineShows();
  await intoPanel();
  await watchPress();
  await show('working', true);
  const words = await wordsIn();
  await page.endHold();
  await intoPanel();
  from = s.posts.length;
  await page.key(k, { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: k, mineFirst, ...words, from, on: OTHER });
  check(`${k}, with the keys in the panel, less than the still time after another thread's panel came ${k === 'x' ? 'interrupts nothing' : 'ends nothing'}`, r.ok, r);
  await setBox('');
  await here();
}
// x as a turn begins on the thread he reads: the same still time, which
// a click on Interrupt has by its new button. shownWhen is the time the
// reader could first see the change that made test hold (the page's own
// whenShown, asked in that change).
const shownWhen = (test) => js(`new Promise((done) => {
  const holds = () => (${test});
  const o = new MutationObserver(() => { if (!holds()) return; o.disconnect(); clearTimeout(t); whenShown(done); });
  const t = setTimeout(() => { o.disconnect(); done(null); }, 3000);
  o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
})`);
{
  await show('following');
  await page.endHold();
  await intoPanel();
  await watchPress();
  const began = shownWhen("['queue', 'interrupt'].includes(document.querySelector('#session .sp-send')?.dataset.mode)");
  state.name = 'working';
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  const beganAt = await began;
  from = s.posts.length;
  await page.key('x', { unseen: true, at: beganAt == null ? null : beganAt + 50 });
  await sleep(300);
  const r = await told({ what: 'x', mineFirst: true, timesSet: 1, arrivedAt: beganAt, paintedAt: beganAt, from, on: OPEN, words: LATE });
  check('x, with the keys in the panel, less than the still time after a turn began interrupts nothing', r.ok, r);
  await show('working');
  await page.endHold();
}

// His move to a thread whose panel he hid: the panel stays hidden, and
// the box in it is not his to press. s shows the panel: the box holds
// that thread's words, none of the first thread's, and the still time
// starts then.
const toThread = () => page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
const panelShows = () => js("!!document.getElementById('session').getClientRects().length");
{
  await there();
  await intoPanel();
  await setBox(THERE);
  await toThread();
  await page.key('s');
  const hid = await until(async () => !(await panelShows()));
  await here();
  const mineFirst = await mineShows();
  await there();
  const stillHid = !(await panelShows());
  const focusIn = await js("document.activeElement === document.getElementById('session-box')");
  await watchPress();
  await toThread();
  await page.key('s');
  const words = await wordsIn();
  bx = await boxHolds();
  await page.key('i');
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: pressTime(words) });
  await sleep(300);
  const r = await told({ what: 'Enter', mineFirst: mineFirst && hid && stillHid && !focusIn, ...words, from, on: OTHER });
  check("his move to a thread whose panel he hid, and s shows it: the box holds that thread's words, none of the first thread's, and an Enter less than the still time after sends nothing", r.ok && bx.value === THERE, { hid, stillHid, focusIn, shown: bx, ...r });
  await setBox('');
  await here();
}

// The panel hidden when slk refuses his message in the commit that brings
// a question: s shows it later, the words back under Deny, and the still
// time starts as it shows.
{
  await show('working');
  await page.endHold();
  const WAIT = 'Wait, show me the plan first';
  from = await sendBox(WAIT);
  const went = await until(() => posts(from).length === 1);
  await toThread();
  await page.key('s');
  const hid = await until(async () => !(await panelShows()));
  state.name = 'asks';
  state.outcomes.push([posts(from)[0]?.id, 'It is asking you something else (an invented refusal).']);
  await applied(s.push('session', 'thread-state', 'pinned', 'outcomes'));
  await sleep(600);
  const stillHid = !(await panelShows());
  await watchPress();
  await js(`(window.panelShownAt = null, new MutationObserver((l, o) => {
    if (!frameEl.classList.contains('session-open')) return;
    o.disconnect();
    whenShown((t) => { window.panelShownAt = t; });
  }).observe(frameEl, { attributes: true, attributeFilter: ['class'] }), true)`);
  await page.key('s');
  await until(() => js('window.panelShownAt != null'));
  const shownAt = await js('window.panelShownAt');
  const mode = await js("document.querySelector('#session .sp-send').dataset.mode");
  await page.key('i');
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: shownAt == null ? null : shownAt + 50 });
  await sleep(300);
  const r = await told({ what: 'Enter', mineFirst: went && hid && stillHid, timesSet: 1, arrivedAt: shownAt, paintedAt: shownAt, from, on: OPEN, words: WAIT });
  check('the panel hidden when slk refuses his message in the commit that brings a question: s shows it, the words back under Deny, and an Enter less than the still time after denies nothing', r.ok && mode === 'deny', { mode, ...r });
  await show('working');
  await page.endHold();
  await intoPanel();
  await setBox(LATE);
}

// A double click on Queue: his first click sends the words and turns the
// button into Interrupt under the pointer; the second click interrupts
// nothing. Enter held down, the key repeating, sends once too.
await js("(window.clickAts = [], addEventListener('click', (e) => window.clickAts.push(e.timeStamp), true), true)");
for (const gap of [60, 150, 300]) {
  await show('working');
  await intoPanel();
  await setBox('Check the logs first');
  const [x, y] = await centre('#session .sp-send');
  await js('(window.clickAts.length = 0, true)');
  from = s.posts.length;
  await page.mouse(x, y, true);
  await until(() => posts(from).length > 0);
  const firstAt = (await js('window.clickAts'))[0] ?? null;
  const turned = await js("document.querySelector('#session .sp-send').dataset.mode");
  page.refusedPress(`the second click of a double click, ${gap} ms after the first`, { at: firstAt == null ? null : firstAt + gap });
  await page.mouse(x, y, true);
  await sleep(300);
  const types = posts(from).map((p) => p.type);
  check(`a double click on Queue, the second click ${gap} ms after the first: the words are sent once and the turn is not interrupted`, firstAt != null && turned === 'interrupt' && JSON.stringify(types) === '["send-to-session"]', { gap, turned, types });
}
{
  await show('working');
  await intoPanel();
  await setBox('Check the logs first');
  await page.key('i');
  await sleep(450);
  from = s.posts.length;
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' };
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...enter });
  for (let i = 0; i < 4; i++) {
    await sleep(40);
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...enter, autoRepeat: true });
  }
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(300);
  const types = posts(from).map((p) => p.type);
  check('Enter held down in the box, the key repeating: the words are sent once and nothing is interrupted', JSON.stringify(types) === '["send-to-session"]', types);
  await page.key('Escape');
  await show('working');
  await intoPanel();
  await setBox(LATE);
}

// The same thread's name in another workspace is another thread: its box
// has none of this one's words.
await intoPanel();
await setBox(LATE);
const inTeam = async (team) => {
  state.team = team === 'T1' ? '' : team;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  // The panel shows only while the thread part and the session part
  // name one workspace, so shown under team's thread it is team's.
  const ok = await until(() => js(`document.querySelector('#thread > .msgs')?.dataset.team === ${JSON.stringify(team)} && !!document.getElementById('session').getClientRects().length`));
  await sleep(250);
  await page.endHold();
  return ok;
};
const otherTeam = await inTeam('T2');
bx = await boxHolds();
const backHere = await inTeam('T1');
const mine = await boxHolds();
check("a thread of the same name in another workspace shows: its box has none of this thread's words; back here they are in the box", otherTeam && backHere && bx.shown && bx.value === '' && mine.value === LATE, { otherTeam, backHere, bx, mine });
// The options menu lies outside the panel, so its rows do not name the
// thread: it closes when the same thread's name in another workspace
// comes, and Enter then sets no option there. The box is empty for it:
// with words in this thread's box the menu's own still time refused the
// key as the other workspace's empty box came, on the old page too.
{
  await intoPanel();
  await setBox('');
  await page.key('p');
  await until(() => js("!document.querySelector('.sp-menu').hidden"));
  await page.key('j');
  await until(() => js("(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return !!i && slk.keyStill(i, performance.now()); })()"));
  const onRow = await js("(() => { const i = document.querySelector('.sp-menu .sp-oi.at'); return i ? `${i.dataset.option}=${i.dataset.value} chosen=${i.getAttribute('aria-checked')}` : ''; })()");
  const came = shownWhen("document.querySelector('#thread > .msgs')?.dataset.team === 'T2' && !!document.getElementById('session').getClientRects().length");
  state.team = 'T2';
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  const cameAt = await came;
  const open = await js("!document.querySelector('.sp-menu').hidden");
  await page.endHold();
  from = s.posts.length;
  await page.key('Enter', { unseen: true, at: cameAt == null ? null : cameAt + 50 });
  await sleep(300);
  check("the options menu open, the keyboard on a row not chosen, as the same thread's name in another workspace comes: the menu closes, and Enter less than the still time after sets no option there",
    cameAt != null && onRow.endsWith('chosen=false') && !open && !posts(from).length, { onRow, cameAt, open, sent: posts(from) });
  await page.key('Escape');
  await inTeam('T1');
  await setBox(LATE);
}

// The browser's storage full (every write refused): what he sends then
// does not come back after a reload.
await js("(Storage.prototype.setItem = function () { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }, true)");
from = await sendBox(LATE);
await until(() => posts(from).length > 0);
await page.key('Escape');
await reload();
bx = await boxHolds();
check('with the browser refusing every write to its storage, words he sent do not come back after a reload', posts(from).length === 1 && bx.shown && bx.thread === OPEN && bx.value === '', { sent: posts(from), bx });
await setBox('');

// ---------- At the narrowest panel the reader can drag to ----------
// resize.js keeps the panel at 360 px at least: the box with its chips,
// Queue and the second Interrupt, all inside it.
const narrow = async () => js("(frameEl.classList.add('session-sized'), document.getElementById('session').style.setProperty('--session-w', '360px'), true)");
// fits says what of the panel at 360 px is outside it, what overlaps
// (the header's pieces, the row's options), what text is cut short, and
// the box's width.
const fits = () => js(`(() => { const p = document.getElementById('session').getBoundingClientRect(); const out = [], overlap = [], cut = [];
  const seen = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length);
  for (const el of seen('#session .sp-opt, #session .sp-send, #session .sp-int:not([hidden]), #session .sp-head > :not(.sp-gap)')) { const r = el.getBoundingClientRect(); if (r.left < p.left - 0.5 || r.right > p.right + 0.5) out.push(el.className + ' ' + Math.round(r.left) + '-' + Math.round(r.right)); }
  for (const group of ['#session .sp-head > :not(.sp-gap)', '#session .sp-opt']) { const els = seen(group); for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect(); if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlap.push(els[i].className + ' / ' + els[j].className); } }
  for (const el of seen('#session .sp-opt b, #session .sp-head .st, #session .sp-end .nm')) if (el.scrollWidth > el.clientWidth + 1) cut.push(el.textContent);
  const f = document.getElementById('session-box').getBoundingClientRect(); return { width: Math.round(p.width), out, overlap, cut, field: Math.round(f.width) }; })()`);
await show('working');
await narrow();
await intoPanel();
await setBox('');
await page.key('i');
await page.type('Check the logs first');
let fit = await fits();
check('at 360 px, working with text typed: the chips, Queue, the second Interrupt and the header fit inside the panel, nothing overlaps or is cut short, the box keeps 120 px', fit.width <= 362 && !fit.out.length && !fit.overlap.length && !fit.cut.length && fit.field >= 120, fit);
await page.shot('session-composer-360-working-text.png');
await page.key('Escape');
await show('stopped');
fit = await fits();
check('at 360 px, a stopped session: the row with Next session fits inside the panel, nothing overlaps or is cut short', fit.width <= 362 && !fit.out.length && !fit.overlap.length && !fit.cut.length, fit);
await page.shot('session-composer-360-stopped.png');
await js("(frameEl.classList.remove('session-sized'), document.getElementById('session').style.removeProperty('--session-w'), true)");

// ---------- The box's height, as T3 Code's composer's ----------
// T3 Code's composer (ComposerPromptEditorTiptap.tsx) is two lines tall at
// least, as tall as its text up to 208 px (max-h-52), scrolls its text
// inside past that, shrinks as text is deleted, is two lines again after
// a send, and has no handle to drag. The box here does the same, whatever
// changed its text: his typing, a send, a refusal that gives the text
// back, the page itself. The transcript above stays at its end, or at the
// line the reader scrolled it to. In a panel too short for the box (under
// the thread, in a short window) it stops where the foot would leave
// the panel, and scrolls inside from there.
const TWO = 2 * 22 + 2; // px: two lines of the field and its 1 px above and below
const MOST = 208; // px: T3 Code's max-h-52
// boxNow is the box as drawn: its height (h), the height its text needs at
// its width (text, measured on a twin with no least or most height),
// whether the text scrolls inside it and shows its last line, where the
// caret is (the browser shows the caret, which can leave a few pixels
// under the line out of view), the
// button's place in the box's corner, where the transcript is, and what
// of the panel is in view.
const boxNow = async () => {
  await sleep(150);
  return js(`(() => {
    const f = document.getElementById('session-box'); const row = f.closest('.sp-boxrow'); const p = document.getElementById('session'); const t = p.querySelector('.sp-scroll');
    const twin = f.cloneNode(); twin.removeAttribute('id'); twin.rows = 1; twin.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;flex:none;height:auto;min-height:0;max-height:none;width:' + f.offsetWidth + 'px';
    row.append(twin); twin.value = f.value; const text = twin.scrollHeight; twin.remove();
    const r = row.getBoundingClientRect(), b = p.querySelector('.sp-send').getBoundingClientRect(), pr = p.getBoundingClientRect();
    const seen = (el) => { const q = el?.getBoundingClientRect(); return !!q && q.height > 0 && q.top >= pr.top - 0.5 && q.bottom <= Math.min(pr.bottom, innerHeight) + 0.5; };
    return { h: f.offsetHeight, text, scrolls: f.scrollHeight > f.clientHeight + 1, caretLine: f.scrollTop >= f.scrollHeight - f.clientHeight - 8, len: f.value.length, caret: f.selectionStart,
      corner: [Math.round(r.right - b.right), Math.round(r.bottom - b.bottom)], inBox: b.top >= r.top && b.left >= r.left && b.right <= r.right && b.bottom <= r.bottom,
      fromEnd: Math.round(t.scrollHeight - t.scrollTop - t.clientHeight), top: Math.round(t.scrollTop), talk: t.clientHeight,
      opts: seen(p.querySelector('.sp-opts')), foot: seen(p.querySelector('.sp-foot')), boxSeen: seen(row), keyline: document.getElementById('keyline').getBoundingClientRect().bottom <= innerHeight + 0.5, over: p.scrollHeight - p.clientHeight };
  })()`);
};
const fitted = (b) => b.h === Math.min(MOST, Math.max(TWO, b.text));
const intoBox = () => page.asReader("(document.getElementById('session-box').focus(), true)");
// emptyBox deletes the box's text as he would: all of it selected, then deleted.
const emptyBox = () => page.asReader("(() => { const f = document.getElementById('session-box'); f.focus(); f.select(); return document.execCommand('delete'); })()");
const SAID = 'The sidebar keeps the order the reader gave it, and the rows under a group move with the group when it is dragged. ';
const prompt = (n) => Array.from({ length: n }, (_, i) => `${i + 1}. ${SAID}`).join('').trim();
await page.size(1440, 900);
await show('working');
await intoPanel();
await intoBox();
await emptyBox();
const empty = await boxNow();
check('the box empty, its placeholder alone in it, is two lines tall', empty.h === TWO && empty.len === 0, empty);
await page.type('Check the logs first');
const one = await boxNow();
check('with one line typed the box is still two lines tall', one.h === TWO, one);
await page.type('\nthen the build\nthen the tests\nand say which failed');
const four = await boxNow();
check('with four lines typed the box is four lines tall, the height of its text', four.h === 4 * 22 + 2 && fitted(four), four);
await page.shot('session-composer-box-four-lines.png');
await emptyBox();
let now = await boxNow();
check('the text deleted by hand, the box is as tall as it was empty', now.len === 0 && now.h === empty.h, now);
await page.type(prompt(3));
const wrapped = await boxNow();
check('with text that wraps to more lines the box is the height of its text, between two lines and 208 px', wrapped.text > 4 * 22 + 2 && wrapped.text < MOST && fitted(wrapped), wrapped);
await page.type(` ${prompt(12)}`);
const most = await boxNow();
check('with more text than fits the box is 208 px tall, T3 Code\'s most, and the text scrolls inside it with the caret\'s line in view', most.h === MOST && most.text > MOST && most.scrolls && most.caretLine, most);
check('the button stays in the box\'s corner at every height: inside the box, as far from its right and bottom edges empty, at four lines and at its tallest',
  [empty, four, most].every((b) => b.inBox && b.corner[0] === empty.corner[0] && b.corner[1] === empty.corner[1]), [empty.corner, four.corner, most.corner]);
check('the transcript above stays at its end as the box grows', [empty, four, most].every((b) => b.fromEnd <= 1), [empty.fromEnd, four.fromEnd, most.fromEnd]);
await page.shot('session-composer-box-tallest.png');
// A box that hides text above it fades the top of its text (text-above,
// page.js): it never looks like a box that shows all it holds. The fade
// is a line deep (deep, in px, beside the line's height), and 8 px in a
// box that shows one line, whose line keeps its ink below that.
const fade = async () => {
  await sleep(200);
  return js("(() => { const f = document.getElementById('session-box'); const cs = getComputedStyle(f); const mask = cs.webkitMaskImage || cs.maskImage || 'none'; const line = parseFloat(cs.lineHeight); return { top: Math.round(f.scrollTop), most: f.scrollHeight - f.clientHeight, fades: mask !== 'none', deep: parseFloat((mask.match(/([\\d.]+)px\\)$/) || [])[1]), line, shown: Math.floor(f.clientHeight / line), len: f.value.length }; })()");
};
const fades = { tallest: await fade() };
await page.asReader("(document.getElementById('session-box').scrollTop = 0, true)");
fades.atTop = await fade();
await page.shot('session-composer-box-tallest-at-top.png');
await page.asReader("(() => { const f = document.getElementById('session-box'); f.scrollTop = f.scrollHeight; return true; })()");
fades.back = await fade();
check('more text than the box shows, its first lines scrolled out above: the top of its text fades', fades.tallest.top > 0 && fades.tallest.fades, fades.tallest);
check('the box shows more than one line of it: the fade is one line deep', fades.tallest.shown >= 2 && fades.tallest.deep === fades.tallest.line, fades.tallest);
check('the same text scrolled back to its top: nothing fades; scrolled down again, it fades again', fades.atTop.most > 0 && fades.atTop.top === 0 && !fades.atTop.fades && fades.back.top > 0 && fades.back.fades, fades);
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = posts(from);
now = await boxNow();
check('a send empties the box and leaves it as tall as it was empty, not as tall as the prompt it sent', sent.length === 1 && sent[0].type === 'send-to-session' && now.len === 0 && now.h === empty.h, { sent: sent.length, now, empty: empty.h });
check('after the send the transcript is at its end and the button in the box\'s corner', now.fromEnd <= 1 && now.inBox && now.corner[0] === empty.corner[0] && now.corner[1] === empty.corner[1], now);
fades.sent = await fade();
check('a send empties the box, and nothing fades', fades.sent.len === 0 && fades.sent.top === 0 && !fades.sent.fades, fades.sent);
await page.shot('session-composer-box-after-send.png');

// A send slk refuses gives the text back, at the height of the text.
state.refuses = true;
await intoBox();
await page.type(prompt(2));
const whole = await boxNow();
// The box as the page left it when it gave the words back, before any
// frame: read in a microtask of the task that says the refusal.
await js(`(() => { const toast = slk.toast; window.atRefusal = null; slk.toast = (...a) => {
  slk.toast = toast;
  queueMicrotask(() => { const f = document.getElementById('session-box'); window.atRefusal = { len: f.value.length, h: f.offsetHeight }; });
  return toast(...a);
}; return true; })()`);
from = s.posts.length;
await page.key('Enter');
await until(() => posts(from).length > 0);
await until(async () => (await boxNow()).len === whole.len);
state.refuses = false;
const atRefusal = await js('window.atRefusal');
now = await boxNow();
check('a send slk refuses gives the text back, and the box is the height of that text again', now.len === whole.len && now.h === whole.h && fitted(now), { whole, now });
check('the box is that height as soon as the words are back in it, the button beside it already Queue: no frame has it at another', atRefusal?.len === whole.len && atRefusal?.h === whole.h, { whole: { len: whole.len, h: whole.h }, atRefusal });

// Hidden and shown again: the box holds what it held, as tall as that
// is (the page keeps the box's words through it).
await page.key('Escape');
await page.asReader('(slk.session.leave(), slk.focusColumn(thread), true)');
await page.key('s');
await sleep(400);
const gone = !(await js("document.getElementById('session').getClientRects().length"));
await page.key('s');
await sleep(500);
now = await boxNow();
check('the panel hidden and shown again: the box holds what it held, at the height of that text', gone && now.len === whole.len && now.h === whole.h && fitted(now), { gone, whole, now });

// The panel dragged narrower and wider: the text wraps anew, and the box
// is the height the text needs at each width.
await intoBox();
await emptyBox();
await page.type(prompt(2));
const wide = await boxNow();
await narrow();
await sleep(300);
const thin = await boxNow();
check('the panel dragged to 360 px with text in the box: the text wraps to more lines, and the box is the height it needs now', fitted(wide) && thin.text > wide.text && thin.len === wide.len && fitted(thin), { wide, thin });
await intoBox();
await emptyBox();
now = await boxNow();
check('at 360 px the placeholder wraps, and the empty box is still two lines tall', now.len === 0 && now.h === TWO, now);
await page.type(prompt(2));
const thinOne = await boxNow();
await js("(frameEl.classList.remove('session-sized'), document.getElementById('session').style.removeProperty('--session-w'), true)");
await sleep(300);
now = await boxNow();
check('the panel wide again: the text wraps to fewer lines, and the box is the height it needs now', now.text < thinOne.text && fitted(thinOne) && fitted(now), { thinOne, now });
// The field is the box's width whatever buttons its foot row shows: here
// the second Interrupt is taken away by hand, as a button's change does.
const beside = now;
await js("(document.querySelector('#session .sp-int').hidden = true, true)");
await sleep(200);
now = await boxNow();
check('a button of the foot row gone: the field is as wide as it was, the box\'s width, and its text wraps as it did', now.len === beside.len && now.text === beside.text && fitted(now), { beside, now });
await js("(document.querySelector('#session .sp-int').hidden = false, true)");
await sleep(200);
await emptyBox();

// Many lines put in at once, as a paste does (the clipboard is not used).
await page.asReader(`(() => { const f = document.getElementById('session-box'); f.focus(); return document.execCommand('insertText', false, ${JSON.stringify(Array.from({ length: 14 }, (_, i) => `line ${i + 1} of what was pasted`).join('\n'))}); })()`);
now = await boxNow();
check('fourteen lines put in at once, as a paste does: the box is 208 px tall and the text scrolls inside it with the caret\'s line in view', now.h === MOST && now.text > MOST && now.scrolls && now.caretLine, now);
await emptyBox();
now = await boxNow();
check('the pasted lines deleted, the box is as tall as it was empty', now.len === 0 && now.h === empty.h, now);
// A placeholder is not text: one that wraps to more lines than the box's
// two leaves the empty box at two lines (the next draw puts slk's
// placeholder back).
await js(`(document.getElementById('session-box').placeholder = ${JSON.stringify(prompt(2))}, true)`);
await page.type('x');
await emptyBox();
now = await boxNow();
check('a placeholder that wraps to more lines than two, a letter typed and deleted: the empty box is still two lines tall', now.len === 0 && now.h === TWO, now);

// Text the page itself puts in the box has its height at slk's next
// change. That text was set with no input of his, so the page keeps none
// of it: after a reload the box is empty and two lines tall. Text he
// typed is kept, and after a reload the box holds it at its height.
await js(`(document.getElementById('session-box').value = ${JSON.stringify(prompt(2))}, true)`);
await show('following');
now = await boxNow();
check('text the page puts in the box with no key of his is given its height when slk next draws the panel', now.len === whole.len && fitted(now), now);
await page.open(s.url);
await page.asReader("slk.pinned.view('thread')");
await show('working');
now = await boxNow();
check('after a reload the box holds none of the text set with no input of his, and is two lines tall', now.len === 0 && now.h === TWO, now);
await intoBox();
await page.type(prompt(2));
const typedTall = await boxNow();
await page.open(s.url);
await page.asReader("slk.pinned.view('thread')");
await show('working');
now = await boxNow();
check('after a reload the box holds the text he typed, at the height of that text', now.len === typedTall.len && now.h === typedTall.h && fitted(now), { typedTall, now });
await intoBox();
await emptyBox();

// The transcript, longer than its view, with the reader above its end.
await show('long');
await intoPanel();
await intoBox();
await page.type(prompt(8));
const longEnd = await boxNow();
check('a long transcript at its end stays at its end with the box at its tallest', longEnd.h === MOST && longEnd.fromEnd <= 1 && longEnd.talk > 200, longEnd);
// At its end the transcript may rest up to 4 px short of it, so that the
// line at its top edge is whole (session.js, endSlack and trimTop).
const END_SLACK = 4;
for (const up of [60, 400]) {
  await page.asReader(`(() => { const t = document.querySelector('#session .sp-scroll'); slk.ownScroll(t, (t) => { t.scrollTop = t.scrollHeight - t.clientHeight - ${up}; }); return true; })()`);
  await sleep(300);
  await intoBox();
  const before = await boxNow();
  await page.type('x');
  const typed = await boxNow();
  await emptyBox();
  const shrunk = await boxNow();
  check(`the reader ${up} px above the transcript's end, the box at its tallest: a letter typed moves no line of the transcript, and with the text deleted its top line is where it was${up < 162 ? ', or the transcript at its end where the taller view reaches it' : ''}`,
    before.fromEnd === up && typed.top === before.top && typed.h === MOST && (shrunk.top === before.top || (up < 162 && shrunk.fromEnd <= END_SLACK && shrunk.top < before.top)) && shrunk.h === TWO, { before: [before.top, before.fromEnd], typed: [typed.top, typed.fromEnd], shrunk: [shrunk.top, shrunk.fromEnd, shrunk.h] });
  await page.type(prompt(8));
}
await emptyBox();
await page.asReader("(() => { const t = document.querySelector('#session .sp-scroll'); slk.ownScroll(t, (t) => { t.scrollTop = t.scrollHeight; }); return true; })()");

// Short and narrow windows: the panel is under the thread, with less
// height than the box at its tallest wants. At 960x450 it has room for
// one line of the box.
for (const [w, h] of [[960, 520], [960, 450], [760, 900]]) {
  await page.size(w, h);
  await show('working');
  await intoPanel();
  await intoBox();
  await emptyBox();
  const bare = await boxNow();
  await page.type(prompt(12));
  const full = await boxNow();
  check(`${w}x${h}: the box empty, and with more text than fits, leaves its chips, the foot and the key line in view, stays inside the panel with its button in its corner, and is whole lines tall, 208 px at most`,
    [bare, full].every((b) => b.opts && b.foot && b.keyline && b.boxSeen && b.inBox && b.over <= 0 && b.h <= MOST && (b.h === MOST || (b.h - 2) % 22 === 0)) && full.h >= bare.h && full.scrolls && full.caretLine, { bare, full });
  const faded = await fade();
  check(h === 450
    ? `${w}x${h}: the box shows one line, with text above it: the fade is 8 px deep, and the line he types keeps its ink below that`
    : `${w}x${h}: the box shows more than one line, with text above them: the fade is one line deep`,
  faded.top > 0 && faded.fades && (h === 450 ? faded.shown === 1 && faded.deep === 8 && faded.line === 22 : faded.shown >= 2 && faded.deep === faded.line), faded);
  await page.shot(`session-composer-box-${w}x${h}.png`);
  await emptyBox();
}
await page.size(1440, 900);

// ---------- x interrupts only with the keys in the panel ----------
await show('working');
await intoPanel();
from = s.posts.length;
await page.key('x');
await sleep(250);
sent = posts(from);
check('x with the keys in the panel interrupts while it works', sent.length === 1 && sent[0].type === 'interrupt-session', sent);
await show('following');
await intoPanel();
from = s.posts.length;
await page.key('x');
await sleep(250);
check('x while idle interrupts nothing', !posts(from).length, posts(from));

// ---------- the notice's Undo key passes through the panel ----------
await intoPanel();
await js("(window.__reached = [], document.addEventListener('keydown', (e) => window.__reached.push([e.key, e.defaultPrevented])), true)");
await page.key('u');
await page.key('q');
await sleep(150);
const reached = await js('window.__reached');
check('with the keys in the panel, u goes on to the notice (Undo), and a key the panel does not know stops there', JSON.stringify(reached) === JSON.stringify([['u', false]]), reached);

done();
