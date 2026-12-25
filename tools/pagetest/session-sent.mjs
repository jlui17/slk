// The reader's message in the Claude Code panel before slk has it
// (session.js, showSent; session.css): Enter draws it at once where slk
// will draw it, at the transcript's end above the line that says what
// runs now, his bubble an outline with the quiet ink and a dotted ring
// at its left. slk's own draw of the message takes the bubble's place,
// filled: the same box at the same place, and no line above it moves. A
// message sent while the turn works ends the stretch of work above it
// (sessionturns.go): as slk draws the message that work folds under its
// line, the bubble that much higher, and the new stretch's line comes
// under the bubble, above the line that says what runs now. A
// message slk refuses, cannot send, or says nothing of in time keeps its
// place and its box: the ring goes, and under the bubble, in the
// transcript's column, stand a triangle, "Not sent." in amber and slk's
// reason, whole at every width; no line over the bubble moves, and those
// under it go down by that line alone. His words are back in the box and
// the key line's toast says the reason too; the bubble goes at his next
// message.
//
// The states are the fake claude's "work in steps" turn (fixture/session/
// stream-NN) and his next message as slk draws it (stream-sent,
// stream-queued, stream-queued-thinking). Shot at 1440, at 1100 where
// the panel is narrowest, and at 760. Run on lib.mjs's stub and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/session-sent.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture, shots } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const TEXT = 'And tag the release v2.4.1 with the changelog and the notes for the kiosk team, then tell the channel';

// A frame is the session part alone, as in session-stream.mjs. answer is
// how slk answers a request: 202, or a status with its words.
const state = { name: 'stream-32', session: null, outcomes: [], answer: 202 };
const beside = () => ({ 'session-working': 'steps-running', 'session-waits': 'steps-asks' })[fx(state.name, 'session').match(/data-state="([^"]*)"/)[1]] || 'steps';
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(beside(), 'pinned'),
  'thread-state': () => fx(beside(), 'thread-state'),
  session: () => state.session ?? fx(state.name, 'session'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${id}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  answersSends: true, // settle says how each ends
  action(b, res) {
    res.statusCode = state.answer;
    res.end(state.answer === 202 ? '' : 'slk is busy. Try again in a moment.');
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
const shown = () => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head .st')`);
// show has slk draw the frame name; the page has drawn it when the
// transcript holds the frame's text (his own lines may stand among it).
const show = async (name, ...more) => {
  state.name = name;
  s.push(...more, 'head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(shown);
  await until(() => js(`(() => {
    const want = new DOMParser().parseFromString(${JSON.stringify(fx(name, 'session'))}, 'text/html').querySelector('[data-slot="talk"]');
    const own = [...document.querySelectorAll('#session .sp-scroll > *')].filter((e) => !e.matches('.sp-pending')).map((e) => e.textContent).join('');
    return own === want.textContent;
  })()`));
  await sleep(120);
  await page.endHold(); // slk drew another state under the reader's keys
};
// lines is the transcript's lines top to bottom, as session-stream.mjs
// has them, each with its place from the transcript's first line; mine
// is his last bubble: its box, its ink, and the mark beside it.
const lines = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll');
  const first = talk.firstElementChild.getBoundingClientRect().top;
  const words = (e) => (e.matches('details') ? e.querySelector('summary').innerText : (e.matches('.sp-pending') ? e.querySelector('p') : e).textContent).replace(/\\s+/g, ' ').trim();
  return [...talk.children].map((e) => { const b = e.getBoundingClientRect(); return { kind: e.className.split(' ').pop(), words: words(e), top: Math.round((b.top - first) * 10) / 10, height: Math.round(b.height * 10) / 10 }; });
})()`);
const mine = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll'), box = talk.getBoundingClientRect();
  const you = [...talk.querySelectorAll(':scope > div.sp-you')].at(-1);
  if (!you) return null;
  const ink = (v) => { const i = document.createElement('i'); i.style.color = 'var(' + v + ')'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
  const tone = (e) => { const c = getComputedStyle(e).color; return c === ink('--pn-amber') ? 'amber' : c === ink('--blue') ? 'blue' : c === ink('--ink-muted') ? 'quiet' : c === ink('--ink-bold') ? 'bold' : c; };
  const first = talk.firstElementChild.getBoundingClientRect().top;
  // The bubble of one that was not sent is its words' box: .sp-you then
  // holds the bubble and the line under it.
  const bubble = you.matches('.sp-unsent') ? you.querySelector('p') : you;
  const b = bubble.getBoundingClientRect(), r = (n) => Math.round(n * 10) / 10;
  const mark = you.querySelector('.sp-sendmark'), m = mark?.getBoundingClientRect();
  return {
    text: (you.matches('.sp-pending') ? you.querySelector('p') : you).textContent, pending: you.classList.contains('sp-pending'), unsent: you.classList.contains('sp-unsent'), ink: tone(you), outline: getComputedStyle(bubble).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(bubble).boxShadow !== 'none',
    box: [r(b.left - box.left), r(b.top - first), r(b.width), r(b.height)], lines: Math.round(you.querySelector('p').getBoundingClientRect().height / 22),
    inside: b.left >= box.left && b.right <= box.right + 0.5, last: you === talk.lastElementChild,
    // The mark: the ring at the bubble's left (gap is from its right
    // edge to the bubble, mid its middle above the bubble's foot), or
    // under the bubble the triangle, "Not sent." (said) and slk's reason:
    // below says it starts under the bubble, ends how far its right edge
    // is from the bubble's, past how far it stands left of the column
    // the transcript's lines start in, cut whether any of it is hidden.
    mark: mark ? { label: mark.getAttribute('aria-label'), title: mark.title, says: mark.textContent, turns: !!mark.querySelector('svg.spin'), dotted: !!mark.querySelector('svg circle[stroke-dasharray]'), triangle: !!mark.querySelector('svg path[d^="M8 2.4"]'),
      ink: tone(mark), said: mark.querySelector('b') ? tone(mark.querySelector('b')) : '', outside: m.right <= b.left && m.left >= box.left, beside: m.top >= b.top && m.bottom <= b.bottom, below: m.top >= b.bottom, ends: r(Math.abs(b.right - m.right)),
      cut: mark.scrollWidth > mark.clientWidth + 1 || m.right > box.right + 0.5, gap: r(b.left - m.right), mid: r(b.bottom - (m.top + m.bottom) / 2), lines: Math.round(m.height / 16), past: r(Math.max(0, box.left + parseFloat(getComputedStyle(talk).paddingLeft) - m.left)) } : null,
    under: you.nextElementSibling ? you.nextElementSibling.className : '',
    atEnd: talk.scrollTop + talk.clientHeight >= talk.scrollHeight - 4, wide: talk.scrollWidth > talk.clientWidth + 1,
  };
})()`);
const boxText = () => js(`document.getElementById('session-box').value`);
const toasts = () => js('window.__toasts.slice()');
const inBox = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await until(() => js('slk.session.active()'), 1000);
  await page.key('i');
  await until(() => js(`document.activeElement?.id === 'session-box'`), 1000);
};
// say types text into the panel's box and sends it with Enter, once what
// slk drew has been still for the press's still time; it answers with
// the request slk got.
const say = async (text = TEXT) => {
  await inBox();
  await js(`(() => { const f = document.getElementById('session-box'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await page.type(text);
  await sleep(450);
  const from = s.posts.length;
  await page.key('Enter');
  await until(() => s.posts.length > from, 1500);
  await sleep(120);
  return s.posts.slice(from).filter((p) => p.type === 'send-to-session');
};
// settle has slk say how the request ended, and with frame, draw the
// session in that commit too.
const settle = async (req, st, why = '') => {
  state.outcomes.push([req.id, st, why]);
  s.push('outcomes');
  await sleep(200);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// moved is the lines of before that did not keep their place, height
// and words in after.
const moved = (before, after) => before.filter((l, i) => !after[i] || after[i].top !== l.top || after[i].height !== l.height || after[i].words !== l.words);
const sized = async (w) => {
  await page.size(w, 900);
  await page.endHold(); // a window made narrower holds the reader's next key
  await sleep(150);
};

if (look !== 't3') {
  await show('stream-32');
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}

await page.asReader(`slk.pinned.view('thread')`);
await js(`(() => { window.__toasts = []; const own = slk.toast; slk.toast = function (t, k) { window.__toasts.push(String(t)); return own.call(this, t, k); }; return true; })()`);

// ---------- sent after a turn's end: drawn at once, then slk's own in its place ----------
for (const w of [1440, 1100, 760]) {
  await sized(w);
  await show('stream-32');
  const before = await lines();
  const [req] = await say();
  const at = { lines: await lines(), mine: await mine(), box: await boxText() };
  if (w !== 1100) await page.shot(`session-sent-${w}-sending.png`);
  check(`${w} wide, Enter in the box: before slk says a word, his message is the transcript's last line, his bubble an outline with the quiet ink, the box empty and the transcript at its end; no line above it moved`,
    req?.text === TEXT && at.mine?.text === TEXT && at.mine.pending && at.mine.ink === 'quiet' && at.mine.outline && at.mine.last && at.mine.inside && at.box === '' && at.mine.atEnd && !at.mine.wide
    && at.lines.length === before.length + 1 && moved(before, at.lines).length === 0, { req, mine: at.mine, moved: moved(before, at.lines) });
  check(`${w} wide: a dotted ring stands at the bubble's left, grey and still, outside its box and beside its last line, labelled "Sending", and its title says what it means`,
    at.mine?.mark?.label === 'Sending' && at.mine.mark.title === 'Sending: slk has not said yet that it took this message' && at.mine.mark.dotted && !at.mine.mark.turns && at.mine.mark.ink === 'quiet' && at.mine.mark.outside && at.mine.mark.beside, at.mine?.mark);
  await settle(req, 'done');
  const taken = { lines: await lines(), mine: await mine() };
  check(`${w} wide, slk says it took the message and has not drawn it yet: the bubble stands as it was`, same(taken.mine, at.mine) && same(taken.lines, at.lines), taken.mine);
  await show('stream-sent');
  const real = { lines: await lines(), mine: await mine() };
  check(`${w} wide, slk draws the session with his message in it: slk's bubble is where his own stood, the same left, top, width and height (${at.mine?.box.join(', ')}), filled, in the bold ink with no ring, and every line above is where it was`,
    real.mine?.text === TEXT && !real.mine.pending && !real.mine.mark && !real.mine.outline && real.mine.ink === 'bold' && same(real.mine.box, at.mine.box) && real.mine.lines === at.mine.lines && moved(at.lines.slice(0, -1), real.lines).length === 0
    && real.lines.filter((l) => l.kind === 'sp-you').length === 2, { was: at.mine?.box, is: real.mine?.box, moved: moved(at.lines.slice(0, -1), real.lines) });
  check(`${w} wide: under it the turn's line and "Thinking" are new lines, below everything that stood`,
    real.lines.at(-2).kind === 'sp-turnfold' && real.lines.at(-2).words === 'Working for 0 s' && real.lines.at(-1).words === 'Thinking' && real.lines.length === at.lines.length + 2, real.lines.slice(-3));
}
check('at 760 the message is more than one line in its bubble: the measures above are of a bubble that wraps', (await mine()).lines >= 2, await mine());
await sized(1440);

// ---------- sent while a call runs, and while the turn thinks ----------
for (const [from, to, now] of [['stream-17', 'stream-queued', 'Running go test ./internal/cache/'], ['stream-20', 'stream-queued-thinking', 'Thinking']]) {
  await show(from);
  const before = await lines();
  const [req] = await say();
  const at = { lines: await lines(), mine: await mine(), turning: await js(`[...document.querySelectorAll('#session .sp-scroll .spin')].filter((e) => e.getClientRects().length).length`) };
  if (from === 'stream-17') await page.shot('session-sent-1440-queued.png');
  check(`sent while the turn works (${now}): his message stands above the line that says what runs now, which stays the transcript's last line and the one thing that turns in it; no line above the message moved`,
    at.mine?.text === TEXT && at.mine.pending && !at.mine.last && at.lines.at(-1).words === now && at.lines.at(-2).kind === 'sp-pending' && moved(before.slice(0, -1), at.lines).length === 0 && at.mine.atEnd && at.turning === 1,
    { mine: at.mine, last: at.lines.slice(-2), moved: moved(before.slice(0, -1), at.lines), turning: at.turning });
  await settle(req, 'done');
  await show(to);
  // His message ended the stretch above it: its work folds, over a moment.
  await until(() => js(`document.querySelector('#session details.sp-turnfold')?.open === false`), 1500);
  await sleep(150);
  const real = { lines: await lines(), mine: await mine() };
  const took = Math.round((at.lines[1].height - real.lines[1]?.height) * 10) / 10, across = (m) => [m?.box[0], m?.box[2], m?.box[3]];
  check(`slk draws it (${now}): his message ends the stretch of work above it, which folds under its line (${took} px shorter), and slk's bubble is his own that much higher, with the same left, width and height. Under it stands the new stretch's line, "Working for 0 s", and the line that says what runs now is the transcript's last still, 21 px under that line's top`,
    real.mine?.text === TEXT && !real.mine.pending && same(across(real.mine), across(at.mine)) && took > 20 && Math.abs(at.mine.box[1] - real.mine.box[1] - took) <= 0.5
    && real.lines.map((l) => l.kind).join() === 'sp-you,sp-turnfold,sp-you,sp-turnfold,sp-working' && real.lines[1].height === 18 && /^Worked for \d+ s/.test(real.lines[1].words) && real.lines[3].words === 'Working for 0 s'
    && real.lines[4].words === now && real.lines[4].height === at.lines.at(-1).height && Math.abs(real.lines[4].top - real.lines[3].top - 21) <= 0.1,
    { was: at.mine?.box, is: real.mine?.box, took, lines: [at.lines, real.lines] });
}

// ---------- slk's count of his prompts says the message is drawn ----------
// The panel shows the transcript's newest items, so his oldest message
// can leave it as the new one comes: slk then draws as many of his
// messages as stood there before.
{
  await show('stream-32');
  const [sentReq] = await say();
  state.session = fx('stream-sent', 'session').replace(/<div class="sp-you">[\s\S]*?<\/div>/, '');
  s.push('session');
  await until(async () => (await mine())?.pending === false);
  await sleep(150);
  const got = { mine: await mine(), lines: await lines(), counts: [fx('stream-32', 'session'), state.session].map((h) => [h.match(/data-prompts="(\d+)"/)[1], h.split('<div class="sp-you">').length - 1]) };
  check('his oldest message leaves the panel as the new one comes, so slk draws one message of his where one stood: slk\'s count of his prompts (1, then 2) says the new one is drawn, and the page\'s own is gone',
    same(got.counts, [['1', 1], ['2', 1]]) && got.mine?.text === TEXT && !got.mine.pending && got.lines.filter((l) => ['sp-you', 'sp-pending'].includes(l.kind)).length === 1, got);
  await settle(sentReq, 'done');
  state.session = null;
}

// ---------- slk refuses it ----------
// The lines of each moment, for the measures beside the pictures.
const measured = [];
const WHY = 'No claude host is running. Start it, then send again.';
for (const w of [1440, 1100]) {
  await sized(w);
  await show('stream-17');
  await js('(window.__toasts.length = 0, true)');
  const before = await lines();
  const [req] = await say();
  const sending = { mine: await mine(), lines: await lines() };
  await settle(req, 'refused', WHY);
  let d = { mine: await mine(), box: await boxText(), toasts: await toasts(), lines: await lines() };
  await page.shot(`session-sent-${w}-refused.png`);
  if (w === 1440) measured.push(['before he sends', before], ['sent, slk has not said', sending.lines], ['slk refused it', d.lines]);
  check(`${w} wide, slk refuses the message: the ring goes, and under the bubble, ending at its right edge and inside the lines' column, stand a triangle, "Not sent." in amber and slk's reason in the quiet ink, whole; the bubble keeps its box, its outline and its quiet ink`,
    d.mine?.unsent && d.mine.mark?.triangle && !d.mine.mark.dotted && d.mine.mark.says === 'Not sent. ' + WHY && d.mine.mark.said === 'amber' && d.mine.mark.ink === 'quiet' && d.mine.mark.below && d.mine.mark.ends <= 0.5 && d.mine.mark.past === 0 && !d.mine.mark.cut
    && d.mine.ink === 'quiet' && d.mine.outline && same(d.mine.box, sending.mine.box) && !d.mine.wide, { sending: sending.mine, refused: d.mine });
  // The lines over the bubble stay; those under it go down by the
  // height of the line that says why, and no line changes.
  const at = d.lines.findIndex((l) => l.kind === 'sp-unsent'), grew = at < 0 ? 0 : Math.round((d.lines[at].height - sending.lines[at].height) * 10) / 10;
  check(`${w} wide: no line of the transcript over the bubble moves, those under it go down by the height of the line that says why (${grew} px), and no line changes`,
    d.lines.length === sending.lines.length && at >= 0 && grew >= 16 && grew <= 60 && d.lines.every((l, i) => l.words === sending.lines[i].words && Math.abs(l.top - sending.lines[i].top - (i > at ? grew : 0)) <= 0.5 && (i === at || l.height === sending.lines[i].height))
    && d.mine.under === sending.mine.under, { grew, sending: sending.lines.slice(-3), refused: d.lines.slice(-3), under: d.mine.under });
  check(`${w} wide: slk's reason is in the key line's toast once, where his words came back, and in the transcript under his message; the mark holds it in its title and its label`,
    d.box === TEXT && d.toasts.filter((t) => t === WHY).length === 1 && d.mine.mark.title === 'Not sent. ' + WHY && d.mine.mark.label === 'Not sent. ' + WHY
    && (await js(`document.querySelector('#session .sp-scroll').textContent.split(${JSON.stringify(WHY)}).length - 1`)) === 1, { box: d.box, toasts: d.toasts, mark: d.mine.mark });
  if (w !== 1440) continue;
  // The session's next lines come under it.
  const unsentAt = d.mine.box;
  await show('stream-18');
  await show('stream-20');
  d = { mine: await mine(), lines: await lines() };
  measured.push(['the session goes on', d.lines]);
  check('the session goes on: its lines come under the message that was not sent, which keeps its place', d.mine?.unsent && same(d.mine.box, unsentAt) && d.lines.at(-1).words === 'Thinking' && !d.mine.last, { was: unsentAt, mine: d.mine, tail: d.lines.slice(-4) });
  // His next message takes it away.
  const [next] = await say('Then run the linter');
  d = { mine: await mine(), lines: await lines(), box: await boxText() };
  check('his next message on the thread takes the unsent one away: one message of his stands there, the new one, sending',
    d.mine?.text === 'Then run the linter' && d.mine.pending && !d.mine.unsent && d.mine.mark?.dotted && d.lines.filter((l) => l.kind === 'sp-pending' || l.kind === 'sp-unsent').length === 1 && d.box === '', { mine: d.mine, tail: d.lines.slice(-4), box: d.box });
  await settle(next, 'failed', 'The claude host did not answer.');
  d = { mine: await mine(), box: await boxText() };
  check('a failure says so the same way, and gives the words back', d.mine?.unsent && d.mine.mark?.says === 'Not sent. The claude host did not answer.' && d.mine.mark.title === 'Not sent. The claude host did not answer.' && d.box === 'Then run the linter', d);
}
fs.writeFileSync(path.join(shots, 'session-sent-lines.json'), JSON.stringify(measured.map(([moment, ls]) => ({ moment, lines: ls.map((l) => [l.top, l.height, l.kind, l.words]) }))));
await sized(1440);

// ---------- slk does not take the request ----------
await show('stream-32');
state.answer = 503;
await js('(window.__toasts.length = 0, true)');
await say('Tag it v2.4.1');
state.answer = 202;
let d = { mine: await mine(), box: await boxText(), toasts: await toasts() };
check('slk answers the request with a refusal of its own: the message is not sent, its mark holds slk\'s words, and the words are back in the box',
  d.mine?.unsent && d.mine.mark?.title === 'Not sent. slk is busy. Try again in a moment.' && d.box === 'Tag it v2.4.1' && d.toasts.includes('slk is busy. Try again in a moment.'), d);

// ---------- slk never says how it ended ----------
// The page waits 30 s for slk's word; the check's clock makes that wait short.
await js(`(() => { const own = window.setTimeout; window.setTimeout = function (fn, ms, ...rest) { return own.call(this, fn, ms === 30000 ? 700 : ms, ...rest); }; return true; })()`);
await show('stream-32');
await js('(window.__toasts.length = 0, true)');
await say('Tag it v2.4.2');
const waiting = { mine: await mine(), box: await boxText() };
await until(async () => (await mine())?.unsent, 2500);
d = { mine: await mine(), box: await boxText(), toasts: await toasts() };
const LOST = 'slk did not say whether it took your message. Look at the session before you send it again.';
check('slk never says how the request ended (it started again): the message waits with its ring, and when the wait is over it is not sent, says so, and the words are back in the box',
  waiting.mine?.pending && waiting.mine.mark?.dotted && waiting.box === '' && d.mine?.unsent && d.mine.mark?.says === 'Not sent. ' + LOST && d.mine.mark.title === 'Not sent. ' + LOST && d.box === 'Tag it v2.4.2' && d.toasts.includes(LOST), { waiting, d });

// ---------- slk never says how it ended, and drew the message ----------
// slk's draw with his message in it took the bubble's place: slk counted
// the prompt, so it was sent, whatever slk says of the request or does
// not. The wait's end says nothing and gives no words back.
await show('stream-32');
await js('(window.__toasts.length = 0, true)');
await say();
await show('stream-sent');
const drawn = { mine: await mine(), box: await boxText() };
await sleep(1300); // past the wait, 700 ms here
d = { mine: await mine(), box: await boxText(), toasts: await toasts(), bubbles: (await lines()).filter((l) => l.words === TEXT).length };
check('slk drew his message and never said how the request ended: when the wait is over the message is slk\'s one bubble still, nothing says "Not sent", and the box is empty',
  drawn.mine?.text === TEXT && !drawn.mine.pending && drawn.box === '' && d.mine?.text === TEXT && !d.mine.pending && !d.mine.unsent && d.bubbles === 1 && d.box === '' && !d.toasts.includes(LOST), { drawn, d });

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
