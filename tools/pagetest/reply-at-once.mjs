// A reply shows at once (box.js): on Enter the box empties and takes text
// again, and his words stand at the foot of the thread as his own
// message, drawn as slk draws it and marked Sending, until slk's own
// message takes their place, with nothing moving. His words stand in one
// place: a send slk did not make gives them back into the box, with why
// as one line over the box, or keeps them on its message with two
// buttons when the box holds what he typed since. A send nothing says
// the end of says so and keeps its words out of the box. The page posts
// each send once. The stub plays slk's side as threadpage_reply_fork.go,
// threadpage_draft_fork.go and threadpage_draftpreview_fork.go do: slk
// sends only what its box holds, empties the box as it takes a send,
// leaves it as it was when it refuses one, takes an id once, and draws a
// text when asked. Run on lib.mjs's stub and headless Chrome; every
// person and message is invented.
//
//   node tools/pagetest/reply-at-once.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

// ---------- the stub slk ----------
const RING = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>';
const YOU = 'Owen Pike';
// slk's own words (threadpage_reply_fork.go, actions.go).
const UPLOADING = 'slk is uploading a file. Send again when it finishes.';
const EDITING = 'slk is editing a message in this thread. Finish or cancel the edit there first.';
const CHANGED = 'slk\'s message box for this thread changed as you sent. Look at the text and send it again.';
const ARCHIVED = 'This conversation is archived.';
const BUSY = 'slk is busy. Try again in a moment.';
const UNKNOWN = "slk can't tell whether this was sent. Look for it in the thread before you send it again.";
// How slk draws a text: the fixture's render of it (TestSentLooksFixture)
// or, for any other, a paragraph.
const looks = JSON.parse(fs.readFileSync(fixture('sentlooks', 'looks.json'), 'utf8'));
const drawnAs = (text) => looks.find((l) => l.text === text)?.html ?? `<p>${esc(text).replace(/\n/g, '<br>')}</p>`;

const state = { team: 'T1', ts: '1.0', hold: '', runUntil: 0, outcomes: [], preview: '<div></div>' };
// MINE is a message of his that a part makes the thread's newest, with
// state.runUntil, as slk says that his next one continues it.
const MINE = { ts: '2.5', uid: 'U2', who: 'Owen Pike', t: '10:01', ap: 'AM', body: '<p>On it now.</p>' };
// A thread's messages: { ts, uid, who, t, ap, body, cont, id }. T2 is
// another workspace with a channel of the same id.
const first = () => ({
  'T1 C1/1.0': [
    { ts: '1.0', uid: 'U1', who: 'Nadia Brook', t: '9:41', ap: 'AM', body: '<p>The receipts screen still shows last week\'s totals. Can someone look?</p>' },
    { ts: '2.0', uid: 'U3', who: 'Mei Tanaka', t: '9:58', ap: 'AM', body: '<p>I can take it after the standup.</p>' },
  ],
  'T1 C1/7.0': [{ ts: '7.0', uid: 'U1', who: 'Nadia Brook', t: '8:12', ap: 'AM', body: '<p>Who has the kiosk keys?</p>' }],
  'T2 C1/1.0': [{ ts: '1.0', uid: 'U9', who: 'Tomas Reed', t: '7:30', ap: 'AM', body: '<p>Is the van back from the depot?</p>' }],
});
let threads = first();
const slots = { 'T1 C1/1.0': '', 'T1 C1/7.0': '', 'T2 C1/1.0': '' };
const acks = {};
// How slk answers a reply's post:
//   'ok'    it queues it and answers 202
//   'hold'  the same, when the check lets it go
//   'late'  it queues it at once, and its answer comes when the check
//           lets it go
//   'drop'  it queues it, and its answer is lost: a 502 with no words
//           comes instead, as from what stands before slk
//   'lost'  the same 502, and slk never had the post
//   [status, words]  that answer, nothing queued
// The stub, as slk, takes an id once.
let answer = 'ok';
let held = [];
// What slk does with a reply it queued: 'take' it when its box holds the
// text (and empty the box), or 'refuse' it and leave the box as it was.
let taking = 'take';
// previews: 'ok' slk draws each text asked; 'never' it answers no ask.
let previews = 'ok';
const slotAtSend = [];
const took = new Set();
const sentTo = {};
let local = 8;

// merge is compose.MergeText.
function changed(old, text) {
  const n = Math.min(old.length, text.length);
  let start = 0;
  while (start < n && old[start] === text[start]) start++;
  let end = 0;
  while (end < n - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  return [start, old.length - end, text.length - end];
}
function merge(base, theirs, mine) {
  if (theirs === base || theirs === mine) return mine;
  if (mine === base) return theirs;
  if (theirs === '') return base !== '' && mine.startsWith(base) ? mine.slice(base.length) : '';
  const [ts, te, tn] = changed(base, theirs);
  const [ms, me, mn] = changed(base, mine);
  const tIns = theirs.slice(ts, tn);
  const mIns = mine.slice(ms, mn);
  if (ts === ms && te === me && mIns.startsWith(tIns)) return mine;
  if (ts === ms && te === me && tIns.startsWith(mIns)) return theirs;
  if (ts === te && ms === me && ts === ms) {
    const between = (ts === 0 || base[ts - 1] === '\n') && !tIns.endsWith('\n') && !mIns.startsWith('\n') ? '\n' : '';
    return base.slice(0, ts) + tIns + between + mIns + base.slice(ts);
  }
  if (te <= ms && !(ts === te && te === ms)) return base.slice(0, ts) + tIns + base.slice(te, ms) + mIns + base.slice(me);
  if (me <= ts && !(ms === me && me === ts)) return base.slice(0, ms) + mIns + base.slice(me, ts) + tIns + base.slice(te);
  return `${theirs}\n${mine}`;
}
const boxOf = (b) => `${b.team} ${b.channel}/${b.thread}`;
function takeDraft(b) {
  const key = boxOf(b);
  const a = ((acks[key] ||= {})[b.page] ||= { taken: 0, applied: 0 });
  if (b.seq <= a.taken) return;
  a.taken = b.seq;
  if ((b.after && b.after !== a.applied) || state.hold) return;
  const now = slots[key] ?? '';
  slots[key] = now === b.base ? b.text : merge(b.base, now, b.text);
  a.applied = b.seq;
}
// queued is slk taking a reply off its queue: its box is emptied when it
// holds the reply's text, as pageCompose does. An id it took before is
// not handled again.
function queued(b) {
  if (took.has(b.id)) return;
  took.add(b.id);
  const key = boxOf(b);
  sentTo[b.id] = key;
  slotAtSend.push(slots[key]);
  if (taking === 'take' && slots[key] === b.text) slots[key] = '';
}

function msgHTML({ ts, uid, who, t, ap, body, cont }) {
  const pending = ts.startsWith('local:');
  const cls = ['msg', cont && 'cont', uid === 'U2' && 'own', pending && 'pending'].filter(Boolean).join(' ');
  const when = pending ? `<span class="time sending">${RING}Sending</span>` : `<time class="time" title="Today at ${t} ${ap}">${t}${cont ? '' : `<span class="ampm">${ap}</span>`}</time>`;
  return `<article class="${cls}" id="m-${esc(ts)}">${when}<div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(who)}</span></div>`}<div class="body">${body}</div></div></article>`;
}
const place = () => `${state.team} C1/${state.ts}`;
const key = () => `C1/${state.ts}`;
const parts = {
  head() {
    const n = threads[place()].length - 1;
    return `<div class="head-in" data-title="Thread in #design-review"><span class="where">#design-review</span><span class="chan">Thread from Nadia Brook</span><span class="count">${n} ${n === 1 ? 'reply' : 'replies'}</span></div>`;
  },
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(key())}" data-you="${YOU}"${state.runUntil ? ` data-run-until="${state.runUntil}"` : ''}><div class="day" id="d-1.0">Today</div>` + threads[place()].map(msgHTML).join('') + '</div>',
  box() {
    const ack = Object.entries(acks[place()] || {}).map(([p, a]) => `${p}:${a.taken}:${a.applied}`).join(' ');
    return `<div data-team="${state.team}" data-thread="${esc(key())}" data-draft="${esc(slots[place()] ?? '')}" data-hold="${esc(state.hold)}" data-acks="${esc(ack)}" data-blocked="" data-also="Also send to #design-review" data-placeholder="Reply…"></div>`;
  },
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  'draft-preview': () => state.preview,
};

const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'outcomes', 'draft-preview'],
  action: (b, res) => {
    if (b.type === 'draft') {
      takeDraft(b);
      res.statusCode = 202;
      res.end();
      slk.push('box');
      return;
    }
    if (b.type === 'draft-preview') {
      res.statusCode = 202;
      res.end();
      if (previews === 'never') return;
      const body = b.text.trim() === '' ? '<p class="dp-note">Nothing to preview.</p>' : b.text.startsWith('/') ? '<p class="dp-note">A slash command is run, not sent.</p>' : `<div class="body">${drawnAs(b.text)}</div>`;
      state.preview = `<div data-team="${b.team}" data-channel="${b.channel}" data-thread="${b.thread}" data-seq="${b.seq}">${body}</div>`;
      slk.push('draft-preview');
      return;
    }
    if (b.type !== 'reply') {
      res.statusCode = 202;
      res.end();
      return;
    }
    const mode = answer;
    const end = (status, words) => {
      res.statusCode = status;
      res.end(words);
    };
    if (Array.isArray(mode)) return end(mode[0], mode[1]);
    if (mode === 'lost') return end(502); // what stands before slk answers for it, with no words
    if (mode === 'drop') {
      queued(b);
      return end(502);
    }
    if (mode === 'late') {
      queued(b);
      held.push(() => end(202));
      return;
    }
    const go = () => {
      queued(b);
      end(202);
    };
    if (mode === 'hold') held.push(go);
    else go();
  },
});
const { push, posts } = slk;
const replies = (from = 0) => posts.slice(from).filter((p) => p.type === 'reply');
const writes = (from = 0) => posts.slice(from).filter((p) => p.type === 'draft');
const release = () => {
  for (const go of held.splice(0)) go();
};
// names: slk says where reply id stands, in one commit with what it
// shows for it. pending: its placeholder at the end of its thread, drawn
// as slk draws the text; done: the message itself in the placeholder's
// place; refused and failed: no message (a placeholder there goes). It
// returns the placeholder's or the message's ts.
function names(id, st, { why = '', text = '', cont = false, sent = '' } = {}) {
  state.outcomes = state.outcomes.filter(([i]) => i !== id).concat([[id, st, why]]);
  const msgs = threads[sentTo[id] || place()];
  const at = msgs.findIndex((m) => m.id === id);
  ts = '';
  if (st === 'pending') msgs.push({ ts: (ts = `local:${++local}`), uid: 'U2', who: YOU, t: '', ap: '', body: drawnAs(text), cont, id });
  else if (st === 'done' && at >= 0) msgs[at] = { ...msgs[at], ts: (ts = sent), t: '10:02', ap: 'AM' };
  else if (at >= 0) msgs.splice(at, 1);
  push('head', 'box', 'outcomes', 'thread');
  return ts;
}
const sel = (ts) => `#m-${ts.replace(/[:.]/g, '\\$&')}`;

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 760, height: 900 });
const { js, type, size } = tab;
await size(760, 900);
await tab.open(slk.url);
await tab.seen();
// landed waits for a commit the stub just pushed to reach the page and
// be painted: seen alone waits only for what the page has heard of.
const landed = async () => {
  await sleep(150);
  await tab.seen();
};

// boxNow is the box and the line over it; unsent each message the page
// draws for a send slk does not show: its words, its mark and the mark's
// shape, its name, what it says under them, its buttons.
const boxNow = () => js(`(() => {
  const s = document.querySelector('#compose .send');
  const said = document.querySelector('#compose .box-said');
  return {
    value: box.value, focused: document.activeElement === box, readOnly: box.readOnly, send: s.firstChild.textContent.trim(),
    also: document.querySelector('#compose .also input').checked, note: document.getElementById('box-note').textContent,
    said: said && !said.hidden ? said.querySelector('.note').textContent : null,
  };
})()`);
const unsent = () => js(`[...document.querySelectorAll('#thread .unsent-msgs > .msg')].map((m) => ({
  words: m.querySelector('.body').innerText, html: m.querySelector('.body').innerHTML,
  mark: m.querySelector('.time').textContent, ring: !!m.querySelector('.time svg circle[stroke-dasharray]'), warns: !!m.querySelector('.time svg path'),
  name: m.querySelector('.who .name')?.textContent ?? null, cont: m.classList.contains('cont'),
  why: m.querySelector('.note')?.textContent ?? null, buttons: [...m.querySelectorAll('button')].map((b) => b.firstChild.textContent.trim()),
  last: !m.nextElementSibling && !m.parentElement.nextElementSibling && m.parentElement.previousElementSibling === document.querySelector('#thread .msgs'),
}))`);
// placeOf is where a message stands: its own top, where its words start,
// the size of its words' block, and whether the thread is at its end.
const placeOf = (s) => js(`(() => {
  const m = document.querySelector(${JSON.stringify(s)});
  if (!m) return null;
  const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left * 2) / 2, Math.round(b.top * 2) / 2, Math.round(b.width * 2) / 2, Math.round(b.height * 2) / 2]; };
  const range = document.createRange();
  range.selectNodeContents(m.querySelector('.body'));
  const st = document.getElementById('stream');
  return { msg: r(m).slice(0, 3), words: r(range), mark: r(m.querySelector('.time')), name: m.querySelector('.who') ? r(m.querySelector('.who')) : null, atEnd: st.scrollHeight - st.scrollTop - st.clientHeight < 1 };
})()`);
const PAGE = '#thread .unsent-msgs > .msg';
const q = JSON.stringify;
// reset empties the box, as he would: the cursor in it (a click), all of
// its text selected, Backspace.
const reset = async () => {
  if (!(await boxNow()).focused) await tab.click('#box');
  await js('(box.select(), 0)');
  if ((await boxNow()).value) await tab.key('Backspace');
  await sleep(450);
};
// go shows another thread, or the same channel id in another workspace,
// as slk moving does: the keys hold until he goes on.
const go = async (team, ts) => {
  state.team = team;
  state.ts = ts;
  push('head', 'thread', 'box');
  await landed();
  await tab.endHold();
};
// fresh starts over: a page loaded anew on the first thread, with
// nothing kept, slk's boxes empty and the threads as they began.
const fresh = async () => {
  release();
  Object.assign(state, { team: 'T1', ts: '1.0', runUntil: 0, outcomes: [] });
  answer = 'ok';
  taking = 'take';
  previews = 'ok';
  await js('(sessionStorage.clear(), 0)');
  await tab.reload();
  await landed();
  threads = first();
  for (const k of Object.keys(slots)) slots[k] = '';
  push('head', 'thread', 'box', 'outcomes');
  await landed();
  await tab.endHold();
  await reset();
};
// sentOnce: the reply with this text reached slk once and made one
// message.
const made = (text) => Object.values(threads).flat().filter((m) => m.id && m.body === drawnAs(text)).length;

// part runs one stretch of the check, from a fresh page to the next: what
// throws in it (a message that is not there to measure) fails as a row,
// and the stretches after it still run.
const part = async (name, run) => {
  try {
    await run();
  } catch (err) {
    check(`${name}: ran to its end`, false, String(err.stack || err).slice(0, 600));
  }
};
// keep has the tab hold list as the failed sends a page before it kept;
// KNOWN is one such send.
const keep = (list) => js(`(sessionStorage.setItem('slk.unsent.reply', ${q(q(list))}), 0)`);
const KNOWN = { id: 'kept-1', key: 'C1/1.0', team: 'T1', text: 'Kept over a reload', also: false, reason: ARCHIVED, known: true, owed: true, cont: false, body: '<p>Kept over a reload</p>' };
let mark = 0;
let b;
let u;
let ts;
let one;
let two;
let w;
let sends0 = 0;

await part("the frame right after Enter: slk's drawing, in the quiet ink", async () => {
  // ---------- the frame right after Enter: slk's drawing, in the quiet ink ----------
  await tab.key('i');
  answer = 'hold';
  mark = posts.length;
  const BOLD = 'The fix is *live* now.';
  await type(BOLD);
  await landed();
  check('the box asks slk how its text will read as he types (draft-preview), and posts nothing else for it', posts.slice(mark).some((p) => p.type === 'draft-preview' && p.text === BOLD) && replies(mark).length === 0, posts.slice(mark));
  await tab.key('Enter');
  b = await boxNow();
  u = await unsent();
  check('Enter empties the box at once, and it takes text: the cursor stays in it and Send says Send', b.value === '' && b.focused && !b.readOnly && b.send === 'Send', b);
  check('... and his words stand at the foot of the thread as his own message, marked with the ring and Sending, under his name',
    u.length === 1 && u[0].words === 'The fix is live now.' && u[0].mark === 'Sending' && u[0].ring && u[0].name === YOU && u[0].last && u[0].why === null && u[0].buttons.length === 0, u);
  check('... drawn as slk draws the message: the bold word is bold, and no mark of the typing shows', u[0]?.html === '<p>The fix is <strong>live</strong> now.</p>', u);
  const ink = await js(`(() => {
    const m = document.querySelector(${q(PAGE)});
    const c = (el) => getComputedStyle(el).color;
    return { words: c(m.querySelector('.body p')), bold: c(m.querySelector('.body strong')), mark: c(m.querySelector('.time')), sent: c(document.querySelector('#m-2\\\\.0 .body p')) };
  })()`);
  check('... all of it in the quiet ink, the bold word too', ink.words === ink.mark && ink.bold === ink.mark && ink.sent !== ink.mark, ink);
  const pagePlace = await placeOf(PAGE);
  check('... with the thread at its end', pagePlace?.atEnd, pagePlace);

  // ---------- what he types next is kept, behind the send ----------
  await type('And the export too');
  await sleep(500);
  b = await boxNow();
  check('what he types right after Enter stays in the box', b.value === 'And the export too', b);
  check('... and is not written into slk\'s box while slk has not named the send: slk\'s box may still hold the send\'s text',
    q(writes(mark).map((w) => w.text)) === q([BOLD]), writes(mark));
  release();
  await sleep(200);
  const sent = replies(mark);
  check('the reply is posted once, with the text, after slk\'s box held it', sent.length === 1 && sent[0].text === BOLD && slotAtSend.at(-1) === BOLD, { sent, slotAtSend });
  u = await unsent();
  check('until slk names the send the page\'s message stays', u.length === 1 && u[0].mark === 'Sending', u);

  // ---------- slk's own message takes its place, nothing moves ----------
  ts = names(sent[0].id, 'pending', { text: BOLD });
  await landed();
  u = await unsent();
  const slkPlace = await placeOf(sel(ts));
  check('slk names the send and shows its own message: the page\'s is gone, slk\'s stands marked the same way', u.length === 0 && !!slkPlace, { u, slkPlace });
  check('... in the same place: the message, its name, its mark and its words are where the page drew them', q(slkPlace) === q(pagePlace), { page: pagePlace, slk: slkPlace });
  await sleep(500);
  check('what he typed since is then written into slk\'s box, from the empty box slk left', q(writes(mark).slice(1).map((w) => [w.base, w.text])) === q([['', 'And the export too']]) && slots['T1 C1/1.0'] === 'And the export too', { writes: writes(mark), slots });
  ts = names(sent[0].id, 'done', { sent: '3.0' });
  await landed();
  const donePlace = await placeOf(sel(ts));
  check('the sent message takes the placeholder\'s place: its words did not move', q(donePlace?.words) === q(pagePlace.words) && q(donePlace?.msg) === q(pagePlace.msg), { donePlace, pagePlace });
  check('one press sent one reply', replies(mark).length === 1 && made(BOLD) === 1, replies(mark));
});

await part("slk's drawing does not come: the words show plain", async () => {
  // ---------- slk's drawing does not come: the words show plain ----------
  await fresh();
  answer = 'hold';
  previews = 'never';
  mark = posts.length;
  await type('No drawing came for this one');
  await tab.key('Enter');
  b = await boxNow();
  check('with no drawing of slk\'s the box still empties at once', b.value === '' && b.focused, b);
  await sleep(250);
  u = await unsent();
  const plainPlace = await placeOf(PAGE);
  check('... and his words stand as his message a moment later, plain', u.length === 1 && u[0].words === 'No drawing came for this one' && u[0].html === '<p>No drawing came for this one</p>' && u[0].mark === 'Sending', u);
  previews = 'ok';
  release();
  await sleep(200);
  one = replies(mark)[0];
  ts = names(one.id, 'pending', { text: one.text });
  await landed();
  check('... where slk\'s message then stands', q(await placeOf(sel(ts))) === q(plainPlace), { plainPlace, slk: await placeOf(sel(ts)) });
});

await part('two in a row keep their order', async () => {
  // ---------- two in a row keep their order ----------
  await fresh();
  answer = 'hold';
  mark = posts.length;
  sends0 = slotAtSend.length;
  await type('First of two');
  await tab.key('Enter');
  await type('Second of two');
  await tab.key('Enter');
  await sleep(150);
  u = await unsent();
  b = await boxNow();
  check('a second Enter while the first send is on its way sends too: both stand at the foot in the order sent, the second under no name, and the box is empty',
    q(u.map((m) => [m.words, m.mark, m.name])) === q([['First of two', 'Sending', YOU], ['Second of two', 'Sending', null]]) && b.value === '', { u, b });
  // The second goes behind the first in slk's queue: it is posted once slk
  // answered the first.
  release();
  await sleep(200);
  release();
  await sleep(200);
  two = replies(mark);
  check('both reach slk in the order sent, each when slk\'s box held its text', q(two.map((p) => p.text)) === q(['First of two', 'Second of two']) && q(slotAtSend.slice(sends0)) === q(['First of two', 'Second of two']), { two, slotAtSend });
  const pair = [await placeOf(`${PAGE}:nth-child(1)`), await placeOf(`${PAGE}:nth-child(2)`)];
  const tsA = names(two[0].id, 'pending', { text: 'First of two' });
  const tsB = names(two[1].id, 'pending', { text: 'Second of two', cont: true });
  await landed();
  u = await unsent();
  const pairSlk = [await placeOf(sel(tsA)), await placeOf(sel(tsB))];
  check('slk shows both in that order, each where the page drew it', u.length === 0 && q(pairSlk) === q(pair), { pair, pairSlk });
});

await part("a message of his just before: no name, as slk's will have none", async () => {
  // ---------- a message of his just before: no name, as slk's will have none ----------
  await fresh();
  threads['T1 C1/1.0'].push({ ...MINE });
  state.runUntil = Math.floor(Date.now() / 1000) + 240;
  push('thread');
  await landed();
  answer = 'hold';
  mark = posts.length;
  await type('And one more');
  await tab.key('Enter');
  await sleep(150);
  u = await unsent();
  check('after a message of his slk says a new one continues (data-run-until), his words stand under no name', u.length === 1 && u[0].name === null && u[0].cont && u[0].mark === 'Sending', u);
  const contPlace = await placeOf(PAGE);
  release();
  await sleep(200);
  one = replies(mark)[0];
  ts = names(one.id, 'pending', { text: 'And one more', cont: true });
  await landed();
  check('... and slk\'s message takes their place without moving them', q(await placeOf(sel(ts))) === q(contPlace), { contPlace, slk: await placeOf(sel(ts)) });
  ts = names(one.id, 'done', { sent: '6.0', cont: true });
  await landed();
  const contDone = await placeOf(sel(ts));
  check('... nor does the sent message: its words keep their place and their width, with a time where Sending was', q(contDone?.words) === q(contPlace.words) && q(contDone?.msg) === q(contPlace.msg), { contPlace, contDone });
});

await part("someone else's message comes while his is on its way", async () => {
  // ---------- someone else's message comes while his is on its way ----------
  await fresh();
  answer = 'hold';
  mark = posts.length;
  await type('Mine is on its way');
  await tab.key('Enter');
  await sleep(150);
  threads['T1 C1/1.0'].push({ ts: '2.5', uid: 'U3', who: 'Mei Tanaka', t: '10:01', ap: 'AM', body: '<p>Standup is over.</p>' });
  push('head', 'thread');
  await landed();
  u = await unsent();
  const order = await js(`[...document.querySelectorAll('#thread .msg')].map((m) => m.querySelector('.body').innerText)`);
  check('a message of someone else\'s that comes meanwhile stands over his, which stays last', u.length === 1 && u[0].last && q(order.slice(-2)) === q(['Standup is over.', 'Mine is on its way']), { u, order });
  release();
});

await part('slk refuses the send, the box empty: the words go back, why stands over the box', async () => {
  // ---------- slk refuses the send, the box empty: the words go back, why stands over the box ----------
  await fresh();
  taking = 'refuse';
  mark = posts.length;
  await type('Can you check the totals again?');
  await tab.key('Enter');
  await sleep(200);
  one = replies(mark)[0];
  names(one.id, 'refused', { why: UPLOADING });
  await landed();
  await sleep(100);
  u = await unsent();
  b = await boxNow();
  check('a send slk refuses gives the words back into the empty box, with the cursor', b.value === 'Can you check the totals again?' && b.focused, b);
  check('... which is the one place they stand: no message of them is left in the thread', u.length === 0, u);
  check('... and why stands as one line over the box: Not sent. and slk\'s reason', b.said === `Not sent. ${UPLOADING}`, b);
  const line = await js(`(() => {
    const said = document.querySelector('#compose .box-said');
    const n = said.querySelector('.note');
    const r = (el) => el.getBoundingClientRect();
    const d = said.querySelector('button');
    return {
      kind: n.dataset.kind, color: getComputedStyle(n).color, sent: getComputedStyle(document.querySelector('#m-2\\\\.0 .body p')).color, bang: getComputedStyle(n, '::before').content, gap: Math.round(r(document.querySelector('#compose .box')).top - r(said).bottom), dismiss: d?.textContent,
      note: [Math.round(r(n).left), Math.round(r(n).right), Math.round(r(n).bottom)], said: [Math.round(r(said).left), Math.round(r(said).right)], drop: [Math.round(r(d).left), Math.round(r(d).top)], word: (() => { const g = document.createRange(); g.selectNodeContents(d); return Math.round(g.getBoundingClientRect().left); })(),
    };
  })()`);
  check('... a failed note with its mark, directly over the box', line.kind === 'failed' && line.bang === '"!"' && line.color !== line.sent && line.gap >= 0 && line.gap <= 12 && line.dismiss === 'Dismiss', line);
  check('... the sentence as wide as the line, and Dismiss under it, its word at the line\'s left edge, where the buttons start on a message', q(line.note.slice(0, 2)) === q(line.said) && line.drop[1] >= line.note[2] && line.drop[0] === line.note[0] && line.word - line.note[0] <= 1, line);
  check('... posted once: the page does not send it again', replies(mark).length === 1, replies(mark));
  await tab.click('#compose .box-said button');
  b = await boxNow();
  check('Dismiss takes the line away and leaves the words in the box', b.said === null && b.value === 'Can you check the totals again?', b);

  // ---------- his next send from the box takes the line away ----------
  mark = posts.length;
  await tab.key('Enter');
  await sleep(200);
  names(replies(mark)[0].id, 'refused', { why: UPLOADING });
  await landed();
  b = await boxNow();
  check('refused again, the line stands again', b.said === `Not sent. ${UPLOADING}` && b.value === 'Can you check the totals again?', b);
  taking = 'take';
  mark = posts.length;
  await tab.key('Enter');
  await sleep(200);
  one = replies(mark)[0];
  u = await unsent();
  b = await boxNow();
  check('he sends the words again himself: the line leaves, and the new send stands as his message', b.said === null && b.value === '' && u.length === 1 && u[0].mark === 'Sending' && one?.text === 'Can you check the totals again?', { b, u, one });
});

await part('slk refuses the send, he typed since: the message keeps its shape', async () => {
  // ---------- slk refuses the send, he typed since: the message keeps its shape ----------
  await fresh();
  answer = 'hold';
  taking = 'refuse';
  mark = posts.length;
  await type('Ship it on Thursday');
  await tab.key('Enter');
  await type('or Friday');
  await sleep(150);
  const before = await placeOf(PAGE);
  release();
  await sleep(200);
  one = replies(mark)[0];
  names(one.id, 'refused', { why: EDITING });
  await landed();
  await sleep(500);
  u = await unsent();
  b = await boxNow();
  check('refused while the box holds what he typed since: the box keeps that, and his words stay on their message',
    b.value === 'or Friday' && b.said === null && u.length === 1 && u[0].words === 'Ship it on Thursday', { b, u });
  check('... which says Not sent beside the warning\'s shape where Sending was, and under the words the cause alone: the state is said once', u[0]?.mark === 'Not sent' && u[0].warns && !u[0].ring && u[0].why === EDITING, u);
  const after = await placeOf(PAGE);
  check('... in the shape it had: its name, its mark\'s place and its words did not move', q(after?.words) === q(before.words) && q(after?.name) === q(before.name) && q(after?.mark.slice(0, 2)) === q(before.mark.slice(0, 2)) && q(after?.msg) === q(before.msg), { before, after });
  const foot = await js(`(() => {
    const m = document.querySelector(${q(PAGE)});
    const r = (el) => { const b = el.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
    const [put, drop] = m.querySelectorAll('button');
    return { words: r(m.querySelector('.body')), note: r(m.querySelector('.note')), put: r(put), drop: r(drop) };
  })()`);
  check('... with Put back in the box and a quiet Dismiss under the reason, at the left, the first under the words\' left edge',
    q(u[0]?.buttons) === q(['Put back in the box', 'Dismiss']) && foot.put.left === foot.words.left && foot.put.top >= foot.note.bottom && foot.drop.left > foot.put.left && foot.drop.top === foot.put.top, { u, foot });
  check('... and slk\'s box, which the refused send left holding his words, holds what the page\'s box holds', slots['T1 C1/1.0'] === 'or Friday', slots);
  await tab.click(`${PAGE} button.putback`);
  await sleep(500);
  u = await unsent();
  b = await boxNow();
  check('Put back in the box puts the words over what he typed since, with the cursor in the box', b.value === 'Ship it on Thursday\nor Friday' && b.focused, b);
  check('... and the message leaves the thread: the reason is the line over the box', u.length === 0 && b.said === `Not sent. ${EDITING}`, { u, b });
  check('... written into slk\'s box, and nothing was sent', slots['T1 C1/1.0'] === 'Ship it on Thursday\nor Friday' && replies(mark).length === 1, { slots, sent: replies(mark) });
});

await part('Dismiss on the message lets the words go', async () => {
  // ---------- Dismiss on the message lets the words go ----------
  await fresh();
  answer = 'hold';
  taking = 'refuse';
  mark = posts.length;
  await type('Never mind this one');
  await tab.key('Enter');
  await type('kept');
  release();
  await sleep(200);
  names(replies(mark)[0].id, 'refused', { why: EDITING });
  await landed();
  await sleep(400);
  await tab.click(`${PAGE} button.dismiss`);
  u = await unsent();
  b = await boxNow();
  check('Dismiss on a message that was not sent takes it away, and leaves the box as it is', u.length === 0 && b.value === 'kept' && b.said === null && (await js(`sessionStorage.getItem('slk.unsent.reply')`)) === null, { u, b });
});

await part('Slack fails a send slk took, in a run of his', async () => {
  // ---------- Slack fails a send slk took, in a run of his ----------
  await fresh();
  threads['T1 C1/1.0'].push({ ...MINE });
  state.runUntil = Math.floor(Date.now() / 1000) + 240;
  push('thread');
  await landed();
  mark = posts.length;
  await type('Deploy is out');
  await tab.key('Enter');
  await sleep(200);
  one = replies(mark)[0];
  ts = names(one.id, 'pending', { text: one.text, cont: true });
  await landed();
  check('slk took it and shows it as sending', (await unsent()).length === 0 && !!(await placeOf(sel(ts))), await unsent());
  const took1 = await placeOf(sel(ts));
  await type('next thing');
  await sleep(450);
  names(one.id, 'failed', { why: ARCHIVED });
  await landed();
  await sleep(100);
  u = await unsent();
  b = await boxNow();
  check('Slack fails it: slk\'s message goes, and his words stand at the foot, Not sent, with the reason in the words slk has for it, the box keeping what he typed since',
    u.length === 1 && u[0].words === 'Deploy is out' && u[0].mark === 'Not sent' && u[0].why === ARCHIVED && q(u[0].buttons) === q(['Put back in the box', 'Dismiss']) && b.value === 'next thing', { u, b });
  const failedPlace = await placeOf(PAGE);
  check('... grouped as it was: under no second name, its words where slk\'s message had them', u[0]?.cont && u[0].name === null && q(failedPlace?.words) === q(took1.words), { u, failedPlace, took1 });
  const shows = await js(`getComputedStyle(document.querySelector(${q(`${PAGE} .time`)})).visibility`);
  check('... and Not sent shows, though a grouped message hides its time', shows === 'visible', shows);
  // Why it was not sent, and its buttons, have the row's whole width:
  // the label at the right holds none of it, at any width.
  const spans = () => js(`(() => {
    const m = document.querySelector(${q(PAGE)});
    const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
    const n = m.querySelector('.note');
    const range = document.createRange();
    range.selectNodeContents(n);
    return { row: [r(m.querySelector('.body'))[0], r(m.querySelector('.time'))[1]], note: r(n), acts: r(m.querySelector('.unsent-acts')), lines: new Set([...range.getClientRects()].map((b) => Math.round(b.top))).size };
  })()`);
  let span = await spans();
  check('... its notice and its buttons span the whole row, under the words and the label', q(span.note) === q(span.row) && q(span.acts) === q(span.row), span);
  await size(400, 800);
  await sleep(200);
  span = await spans();
  // Beside the pinned sidebar the row is 176 px wide there: the sentence
  // takes two lines of it, where it stood a word a line beside the label.
  check('... at 400 px too, where the notice wraps as a sentence and not a word a line', q(span.note) === q(span.row) && q(span.acts) === q(span.row) && span.lines <= 2, span);
  await size(760, 900);
  await sleep(200);

  // ---------- he leaves the thread with words still on a failed message ----------
  mark = posts.length;
  await go('T1', '7.0');
  await sleep(400);
  w = writes(mark).filter((p) => p.thread === '1.0');
  check('leaving the thread writes the failed send\'s words into slk\'s draft for it, over what he typed since', w.at(-1)?.text === 'Deploy is out\nnext thing' && slots['T1 C1/1.0'] === 'Deploy is out\nnext thing', { w, slots });
  b = await boxNow();
  check('... and the thread shown now has nothing of the other\'s: no message, no line', (await unsent()).length === 0 && b.said === null && b.value === '', { u: await unsent(), b });
  await go('T1', '1.0');
  u = await unsent();
  b = await boxNow();
  check('back in the thread the box has both, the message is gone, and the reason is the line over the box', b.value === 'Deploy is out\nnext thing' && u.length === 0 && b.said === `Not sent. ${ARCHIVED}`, { b, u });
});

await part('a failed message that continued his run, when what stands over it is no longer his', async () => {
  await fresh();
  threads['T1 C1/1.0'].push({ ...MINE });
  state.runUntil = Math.floor(Date.now() / 1000) + 240;
  push('thread');
  await landed();
  mark = posts.length;
  await type('Deploy is out');
  await tab.key('Enter');
  await type('next thing');
  await sleep(450);
  one = replies(mark)[0];
  names(one.id, 'pending', { text: one.text, cont: true });
  await landed();
  names(one.id, 'failed', { why: ARCHIVED });
  await landed();
  u = await unsent();
  check('(control) under his own message it stands under no name', u.length === 1 && u[0].cont && u[0].name === null, u);
  // Someone else's message comes: slk draws it over the page's message.
  threads['T1 C1/1.0'].push({ ts: '2.8', uid: 'U3', who: 'Mei Tanaka', t: '10:03', ap: 'AM', body: '<p>Standup is over.</p>' });
  state.runUntil = 0;
  push('head', 'thread');
  await landed();
  u = await unsent();
  check('someone else\'s message comes over it: it stands under his name, never under theirs', u.length === 1 && !u[0].cont && u[0].name === 'Owen Pike' && u[0].mark === 'Not sent', u);
});

await part('two sends fail in a row: their words come back in the order he sent them', async () => {
  const failBoth = async (since) => {
    await fresh();
    mark = posts.length;
    await type('First of two');
    await tab.key('Enter');
    await type('Second of two');
    await tab.key('Enter');
    if (since) await type(since);
    await sleep(450);
    const two = replies(mark);
    names(two[0].id, 'pending', { text: 'First of two' });
    names(two[1].id, 'pending', { text: 'Second of two', cont: true });
    await landed();
    names(two[0].id, 'failed', { why: ARCHIVED });
    await landed();
    names(two[1].id, 'failed', { why: ARCHIVED });
    await landed();
    await sleep(300);
  };
  await failBoth('');
  u = await unsent();
  b = await boxNow();
  check('the box empty: the first goes back into it, and the second under it, which he has not touched: both in the box in order, no message left, one line over the box',
    b.value === 'First of two\nSecond of two' && u.length === 0 && b.said === `Not sent. ${ARCHIVED}` && replies(mark).length === 2, { b, u, sent: replies(mark).length });
  await failBoth('typed since');
  u = await unsent();
  b = await boxNow();
  check('he typed since: both stand on their messages in order, the second under no second name, the box as he left it',
    b.value === 'typed since' && q(u.map((x) => [x.words, x.mark, x.cont])) === q([['First of two', 'Not sent', false], ['Second of two', 'Not sent', true]]), { b, u });
  await sleep(500); // the box's write lands, and nothing moves under the pointer
  await tab.click(`${PAGE} button.putback`);
  await sleep(500);
  u = await unsent();
  b = await boxNow();
  check('Put back on the first: its words over what he typed since, and the second, the message over it gone, stands under his name', b.value === 'First of two\ntyped since' && u.length === 1 && u[0].words === 'Second of two' && !u[0].cont && u[0].name === 'Owen Pike', { b, u });
  await tab.click(`${PAGE} button.putback`);
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('Put back on the second: its words go under the first\'s and over what he typed since, in the order he sent them', b.value === 'First of two\nSecond of two\ntyped since' && u.length === 0 && replies(mark).length === 2, { b, u });
});

await part('nothing says how a send ended: slk took it, its answer was lost', async () => {
  // ---------- nothing says how a send ended: slk took it, its answer was lost ----------
  await fresh();
  answer = 'drop';
  mark = posts.length;
  await type('Lunch at one');
  await tab.key('Enter');
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('a send whose answer was lost keeps its words on its message, and the box stays empty: they are not one Enter from a second message',
    b.value === '' && b.said === null && u.length === 1 && u[0].words === 'Lunch at one', { b, u });
  check('... which says No answer, never Not sent, and that it may have been sent', u[0]?.mark === 'No answer' && u[0].warns && u[0].why === UNKNOWN && !u[0].why.includes('Not sent'), u);
  check('... with Put back in the box and Dismiss', q(u[0]?.buttons) === q(['Put back in the box', 'Dismiss']), u);
  check('... posted once', replies(mark).length === 1, replies(mark));
  one = replies(mark)[0];
  const wmark = posts.length;
  await go('T1', '7.0');
  await sleep(400);
  check('he leaves the thread: its words are written into no draft, and nothing of it shows in the other thread', !writes(wmark).some((p) => p.text.includes('Lunch at one')) && (await unsent()).length === 0 && (await boxNow()).said === null, { w: writes(wmark), u: await unsent() });
  await go('T1', '1.0');
  u = await unsent();
  check('... and back in it the message stands as it did, with its warning', u.length === 1 && u[0].mark === 'No answer' && u[0].why === UNKNOWN, u);
  ts = names(one.id, 'pending', { text: 'Lunch at one' });
  await landed();
  u = await unsent();
  b = await boxNow();
  check('slk names it after all: slk\'s message stands, the page\'s is gone with its warning, and the box is as it was', u.length === 0 && !!(await placeOf(sel(ts))) && b.value === '' && b.said === null, { u, b });
  check('... one message, from one post', made('Lunch at one') === 1 && replies(mark).length === 1, replies(mark));
});

await part('put back and sent again unchanged: the same id, which slk takes once', async () => {
  // ---------- put back and sent again unchanged: the same id, which slk takes once ----------
  await fresh();
  answer = 'drop';
  mark = posts.length;
  await type('Bring the keys');
  await tab.key('Enter');
  await sleep(300);
  await tab.click(`${PAGE} button.putback`);
  await sleep(450);
  u = await unsent();
  b = await boxNow();
  check('Put back in the box on a send of unknown end: the words are in the box, the message leaves, and the warning is the line over the box', b.value === 'Bring the keys' && u.length === 0 && b.said === UNKNOWN, { b, u });
  answer = 'ok';
  await tab.key('Enter');
  await sleep(250);
  two = replies(mark);
  check('sent again unchanged it goes under the id of the first post', two.length === 2 && two[0].id === two[1].id, two);
  ts = names(two[0].id, 'pending', { text: 'Bring the keys' });
  await landed();
  names(two[0].id, 'done', { sent: '3.1' });
  await landed();
  u = await unsent();
  b = await boxNow();
  check('... and slk, which had it all along, shows one message; the box is empty', made('Bring the keys') === 1 && u.length === 0 && b.value === '' && b.said === null, { u, b, threads });
});

await part('put back, and slk then says it went: the words leave the box again', async () => {
  // ---------- put back, and slk then says it went: the words leave the box again ----------
  await fresh();
  answer = 'drop';
  mark = posts.length;
  await type('Van is at the depot');
  await tab.key('Enter');
  await sleep(300);
  one = replies(mark)[0];
  await tab.click(`${PAGE} button.putback`);
  await sleep(450);
  check('the words he put back are in slk\'s draft', slots['T1 C1/1.0'] === 'Van is at the depot', slots);
  names(one.id, 'pending', { text: 'Van is at the depot' });
  await landed();
  await sleep(450);
  b = await boxNow();
  check('slk names the send as on its way: the words leave the box, where they were one Enter from a second message, and the line leaves', b.value === '' && b.said === null && slots['T1 C1/1.0'] === '', { b, slots });
});

await part('... while he is in another thread: they leave its draft', async () => {
  // ---------- ... while he is in another thread: they leave its draft ----------
  await fresh();
  answer = 'drop';
  mark = posts.length;
  await type('Depot closes at five');
  await tab.key('Enter');
  await sleep(300);
  one = replies(mark)[0];
  await tab.click(`${PAGE} button.putback`);
  await sleep(450);
  await go('T1', '7.0');
  names(one.id, 'pending', { text: 'Depot closes at five' });
  await landed();
  await go('T1', '1.0');
  await sleep(500);
  b = await boxNow();
  check('slk names it while another thread shows: back in its thread the words he had not changed are out of the box and of slk\'s draft', b.value === '' && b.said === null && slots['T1 C1/1.0'] === '', { b, slots });
});

await part('slk says a send of unknown end was not sent: the next Enter is a new send', async () => {
  // ---------- slk says a send of unknown end was not sent: the next Enter is a new send ----------
  await fresh();
  answer = 'drop';
  taking = 'refuse';
  mark = posts.length;
  await type('Count the tills');
  await tab.key('Enter');
  await sleep(300);
  one = replies(mark)[0];
  names(one.id, 'refused', { why: UPLOADING });
  await landed();
  await sleep(200);
  b = await boxNow();
  u = await unsent();
  check('slk says the send nothing had answered was refused: the words are in the box, Not sent. over it', b.value === 'Count the tills' && b.said === `Not sent. ${UPLOADING}` && u.length === 0, { b, u });
  taking = 'take';
  answer = 'ok';
  await tab.key('Enter');
  await sleep(250);
  two = replies(mark);
  check('... and Enter on them posts a new send, under a new id', two.length === 2 && two[1].id !== two[0].id && two[1].text === 'Count the tills', two);
});

await part("which answers are slk's refusals", async () => {
  // ---------- which answers are slk's refusals ----------
  await fresh();
  answer = [502, 'Bad Gateway'];
  mark = posts.length;
  await type('Through a proxy');
  await tab.key('Enter');
  await sleep(300);
  u = await unsent();
  check('an answer slk\'s handler does not write (502 with words) is no refusal: the end is unknown, and its words are not shown as slk\'s', u.length === 1 && u[0].mark === 'No answer' && u[0].why === UNKNOWN, u);
  await fresh();
  answer = [503, BUSY];
  mark = posts.length;
  await type('While slk is busy');
  await tab.key('Enter');
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('slk\'s own refusal (503 with its words) is one: Not sent. and slk\'s words over the box, the words in it', b.value === 'While slk is busy' && b.said === `Not sent. ${BUSY}` && u.length === 0, { b, u });
  // The page's own refusal: a press that is not his never leaves it.
  await fresh();
  mark = posts.length;
  await type('Pressed by a script');
  await js(`document.querySelector('#compose .send').click()`);
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('the page\'s own refusal posts nothing, keeps the words in the box and says its own sentence, which already says nothing was sent', replies(mark).length === 0 && b.value === 'Pressed by a script' && b.note === 'The page sends this only for your own key or click.' && b.said === null && u.length === 0, { b, u });
});

await part('the post never leaves the page', async () => {
  // ---------- the post never leaves the page ----------
  await fresh();
  await js(`(() => {
    const real = window.fetch;
    window.fetch = (url, o) => {
      if (url !== 'action' || JSON.parse(o.body).type !== 'reply') return real(url, o);
      window.fetch = real;
      window.threw = JSON.parse(o.body).id;
      return Promise.reject(new TypeError('Failed to fetch'));
    };
    return 0;
  })()`);
  mark = posts.length;
  await type('The network is down');
  await tab.key('Enter');
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  const threw = await js('window.threw');
  check('a post that throws reached slk never, and nothing says how it ended: No answer, with the warning',
    replies(mark).length === 0 && !!threw && [...u.map((m) => m.why), b.said].includes(UNKNOWN) && !q(u).includes('Not sent'), { u, b, threw });
  // slk's box still holds the words (the box wrote them there before the
  // send): they show in the box as slk's box does, under the warning.
  slk.push('box');
  await landed();
  u = await unsent();
  b = await boxNow();
  check('... slk\'s box, which the lost send left holding the words, shows in the box, and the warning stands over it: the words in one place', b.value === 'The network is down' && b.said === UNKNOWN && u.length === 0, { b, u });
  await tab.key('Enter');
  await sleep(250);
  two = replies(mark);
  check('... and Enter sends them under the id of the post that threw: one send, whichever reached slk', two.length === 1 && two[0].id === threw, { two, threw });
});

await part('slk queued the send and never names it', async () => {
  // ---------- slk queued the send and never names it ----------
  await fresh();
  await js('(slk.unnamedWait = 600, 0)');
  mark = posts.length;
  await type('slk stops after this');
  await tab.key('Enter');
  await sleep(250);
  u = await unsent();
  check('slk queued the send (202): it says Sending', u.length === 1 && u[0].mark === 'Sending', u);
  await sleep(700);
  u = await unsent();
  b = await boxNow();
  check('slk never names it: once the wait has passed it says No answer and that it may have been sent, and the box stays empty', u.length === 1 && u[0].mark === 'No answer' && u[0].why === UNKNOWN && b.value === '', { u, b });
  check('... with its buttons, and posted once', q(u[0]?.buttons) === q(['Put back in the box', 'Dismiss']) && replies(mark).length === 1, { u, sent: replies(mark) });
});

await part('slk names the send before its post answers', async () => {
  // ---------- slk names the send before its post answers ----------
  await fresh();
  answer = 'late';
  mark = posts.length;
  await type('Named before the answer');
  await tab.key('Enter');
  await sleep(250);
  one = replies(mark)[0];
  ts = names(one.id, 'pending', { text: one.text });
  await landed();
  u = await unsent();
  const copies = () => js(`[...document.querySelectorAll('#thread .msg')].filter((m) => m.querySelector('.body').innerText === 'Named before the answer').length`);
  check('slk shows its message while the post still waits for its answer: the page\'s copy leaves then, one message shows', u.length === 0 && (await copies()) === 1, { u, copies: await copies() });
  release();
  await sleep(250);
  check('... and one when the answer comes', (await unsent()).length === 0 && (await copies()) === 1, await unsent());
});

await part('a second Enter behind a first that slk refused', async () => {
  // ---------- a second Enter behind a first that slk refused ----------
  await fresh();
  answer = 'hold';
  taking = 'refuse';
  mark = posts.length;
  sends0 = slotAtSend.length;
  await type('Alpha goes first');
  await tab.key('Enter');
  await type('Beta goes second');
  await tab.key('Enter');
  release();
  await sleep(250);
  release();
  await sleep(250);
  two = replies(mark);
  check('slk refused the first and its box kept it: the second reached slk when its box held both, in order', q(slotAtSend.slice(sends0)) === q(['Alpha goes first', 'Alpha goes first\nBeta goes second']) && two.length === 2, { two, slotAtSend });
  names(two[0].id, 'refused', { why: UPLOADING });
  names(two[1].id, 'refused', { why: CHANGED });
  await landed();
  await sleep(300);
  b = await boxNow();
  u = await unsent();
  check('both refused: the box has both, in the order sent, nothing was sent, and no message of them is left', b.value === 'Alpha goes first\nBeta goes second' && u.length === 0 && b.said?.startsWith('Not sent. ') && made('Alpha goes first') + made('Beta goes second') === 0, { b, u });
});

await part('a failure that comes while another thread shows', async () => {
  // ---------- a failure that comes while another thread shows ----------
  await fresh();
  answer = 'hold';
  taking = 'refuse';
  mark = posts.length;
  await type('Sent from the first thread');
  await tab.key('Enter');
  await sleep(150);
  await go('T1', '7.0');
  u = await unsent();
  b = await boxNow();
  check('he leaves the thread while its send is on its way: nothing of it is drawn in the other thread', u.length === 0 && b.said === null && b.value === '', { u, b });
  release();
  await sleep(250);
  one = replies(mark)[0];
  names(one.id, 'refused', { why: UPLOADING });
  await landed();
  await sleep(400);
  u = await unsent();
  b = await boxNow();
  check('slk refuses it meanwhile: the words are in slk\'s draft for its own thread, and the thread shown has none of it', slots['T1 C1/1.0'] === 'Sent from the first thread' && slots['T1 C1/7.0'] === '' && u.length === 0 && b.value === '' && b.said === null, { slots, u, b });
  await go('T1', '1.0');
  b = await boxNow();
  check('... back in its thread the box has the words and the line says why', b.value === 'Sent from the first thread' && b.said === `Not sent. ${UPLOADING}`, b);
});

await part('two workspaces with a channel of the same id', async () => {
  // ---------- two workspaces with a channel of the same id ----------
  await fresh();
  answer = 'hold';
  taking = 'refuse';
  mark = posts.length;
  await type('For the first workspace');
  await tab.key('Enter');
  await sleep(150);
  await go('T2', '1.0');
  u = await unsent();
  b = await boxNow();
  check('the same channel and thread id in another workspace is another box: the send on its way is not drawn there', u.length === 0 && b.value === '' && b.said === null, { u, b });
  release();
  await sleep(250);
  one = replies(mark)[0];
  names(one.id, 'refused', { why: UPLOADING });
  await landed();
  await sleep(400);
  b = await boxNow();
  u = await unsent();
  check('... and refused, its words go into the first workspace\'s draft, not into this one\'s box', one.team === 'T1' && slots['T1 C1/1.0'] === 'For the first workspace' && slots['T2 C1/1.0'] === '' && b.value === '' && b.said === null && u.length === 0, { one, slots, b, u });
  await type('For the second');
  await sleep(450);
  check('... what he types here is written into this workspace\'s box', slots['T2 C1/1.0'] === 'For the second' && slots['T1 C1/1.0'] === 'For the first workspace', slots);
});

await part('the page goes away: no reply is posted, and nothing is lost', async () => {
  // ---------- the page goes away: no reply is posted, and nothing is lost ----------
  await fresh();
  answer = 'drop';
  mark = posts.length;
  await type('Was this one sent?');
  await tab.key('Enter');
  await sleep(300);
  one = replies(mark)[0];
  await type('typed after');
  await sleep(450);
  const stored = await js(`sessionStorage.getItem('slk.unsent.reply')`);
  check('the tab keeps a send that did not end for a page that loads again', (JSON.parse(stored || '[]')[0] || {}).text === 'Was this one sent?', stored);
  await tab.reload();
  await landed();
  await sleep(300);
  w = posts.slice(mark).filter((p) => p.type === 'draft' && p.gone);
  check('the page going away writes its words into slk\'s draft, over what he typed since', w.at(-1)?.text === 'Was this one sent?\ntyped after' && slots['T1 C1/1.0'] === 'Was this one sent?\ntyped after', { w, slots });
  check('... and posts no reply: going away and loading again send nothing', replies(mark).length === 1, replies(mark));
  u = await unsent();
  b = await boxNow();
  check('loaded again, the box has both from slk\'s draft, the warning stands over it, and no message offers the words twice', b.value === 'Was this one sent?\ntyped after' && b.said === UNKNOWN && u.length === 0, { b, u });
  ts = names(one.id, 'pending', { text: 'Was this one sent?' });
  await landed();
  await sleep(450);
  b = await boxNow();
  check('slk names it after the reload: its words leave the box, which keeps what he typed after', b.value === 'typed after' && b.said === null && made('Was this one sent?') === 1, b);
});

await part('a send nothing says the end of, in a thread he left, and the page goes away', async () => {
  // slk took the send, which empties its box, and its answer is lost:
  // from then the words are on the page's message and nowhere in slk.
  await fresh();
  answer = 'drop';
  mark = posts.length;
  await type('Left behind in the first thread');
  await tab.key('Enter');
  await sleep(300);
  u = await unsent();
  const sentAt = posts.indexOf(replies(mark)[0]);
  await go('T1', '7.0');
  await sleep(400);
  const kept = writes(sentAt).filter((p) => p.thread === '1.0' && p.text.includes('Left behind'));
  check('(control) leaving the thread writes nothing of a send of unknown end into its draft: its words stay on its message, and slk\'s box for it is empty', u[0]?.mark === 'No answer' && kept.length === 0 && slots['T1 C1/1.0'] === '', { u, kept, slot: slots['T1 C1/1.0'] });
  await tab.reload();
  await landed();
  await sleep(300);
  w = posts.slice(mark).filter((p) => p.type === 'draft' && p.gone && p.thread === '1.0');
  check('the page going away writes those words into slk\'s draft for the thread he left: they are not in the tab alone', w.at(-1)?.text === 'Left behind in the first thread' && slots['T1 C1/1.0'] === 'Left behind in the first thread', { w, slots });
  check('... and posts no reply', replies(mark).length === 1, replies(mark));
});

await part('loaded again where the write never landed', async () => {
  // ---------- loaded again where the write never landed ----------
  await fresh();
  await keep([KNOWN]);
  mark = posts.length;
  await tab.reload();
  await landed();
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('a failed send the tab kept, whose words slk\'s draft does not have, comes back into the empty box with its reason over it',
    b.value === 'Kept over a reload' && b.said === `Not sent. ${ARCHIVED}` && u.length === 0, { b, u });
  check('... and loading posted no reply', replies(mark).length === 0, replies(mark));
  await fresh();
  await keep([{ ...KNOWN, id: 'kept-2', reason: UNKNOWN, known: false, text: 'Unknown over a reload', body: '<p>Unknown over a reload</p>' }]);
  mark = posts.length;
  await tab.reload();
  await landed();
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('one of unknown end the tab kept stands in its thread again with its warning and its buttons, the box empty',
    b.value === '' && u.length === 1 && u[0].words === 'Unknown over a reload' && u[0].mark === 'No answer' && u[0].why === UNKNOWN && q(u[0].buttons) === q(['Put back in the box', 'Dismiss']), { b, u });
  await tab.click(`${PAGE} button.putback`);
  await tab.key('Enter');
  await sleep(250);
  check('... and put back and sent, it goes under the id it had before the reload', replies(mark).length === 1 && replies(mark)[0].id === 'kept-2', replies(mark));
});

await part('what the tab kept of another thread or workspace', async () => {
  // ---------- what the tab kept of another thread or workspace ----------
  await fresh();
  await keep([
    { ...KNOWN, id: 'kept-3', key: 'C1/7.0', reason: UNKNOWN, known: false, text: 'Of the other thread', body: '<p>Of the other thread</p>' },
    { ...KNOWN, id: 'kept-4', team: 'T2', reason: UNKNOWN, known: false, text: 'Of the other workspace', body: '<p>Of the other workspace</p>' },
  ]);
  mark = posts.length;
  await tab.reload();
  await landed();
  await sleep(300);
  u = await unsent();
  b = await boxNow();
  check('a kept send of another thread, or of the same ids in another workspace, shows nothing here', u.length === 0 && b.value === '' && b.said === null, { u, b });
  await go('T1', '7.0');
  u = await unsent();
  check('... the other thread shows its own', u.length === 1 && u[0].words === 'Of the other thread', u);
  await go('T2', '1.0');
  u = await unsent();
  check('... and the other workspace its own', u.length === 1 && u[0].words === 'Of the other workspace', u);
  check('... and none of this posted a reply', replies(mark).length === 0, replies(mark));
});

await part('Also send to: the tick goes with the send and comes back with its words', async () => {
  // ---------- Also send to: the tick goes with the send and comes back with its words ----------
  await fresh();
  taking = 'refuse';
  mark = posts.length;
  await type('To the channel too');
  await tab.click('#compose .also input');
  await tab.key('Enter');
  await sleep(250);
  one = replies(mark)[0];
  b = await boxNow();
  check('a send with Also send to ticked is posted with it, and the tick clears with the box', one?.broadcast === true && b.value === '' && !b.also, { one, b });
  names(one.id, 'refused', { why: UPLOADING });
  await landed();
  await sleep(200);
  b = await boxNow();
  check('... refused, the words come back with their tick', b.value === 'To the channel too' && b.also, b);
});

await part('a send while he has scrolled up goes to the end', async () => {
  // ---------- a send while he has scrolled up goes to the end ----------
  await fresh();
  for (let n = 0; n < 40; n++) threads['T1 C1/1.0'].push({ ts: `2.${10 + n}`, uid: 'U3', who: 'Mei Tanaka', t: '10:00', ap: 'AM', body: `<p>Line ${n} of a long thread.</p>`, cont: n > 0 });
  push('head', 'thread');
  await landed();
  await js(`(document.getElementById('stream').scrollTop = 0, 0)`);
  await sleep(300);
  answer = 'hold';
  await type('Sent from far up');
  await tab.key('Enter');
  await sleep(300);
  const far = await placeOf(PAGE);
  check('a send while he reads far up shows at the thread\'s end, which the thread goes to', far?.atEnd && far.msg[1] > 0 && far.msg[1] < 900, far);
  release();
});

await part('a message that was not sent is the selected one: its buttons have keys', async () => {
  // ---------- a message that was not sent, selected with the keys ----------
  await fresh();
  // keysOf is that message: whether the keys are on it, where its words,
  // its notice and its buttons stand, whether it has a bar of buttons,
  // and the key line.
  const keysOf = () => js(`(() => {
    const m = document.querySelector(${q(PAGE)});
    return m && {
      tag: m.tagName, sel: m.classList.contains('sel') && m.classList.contains('act'),
      kbd: m.querySelectorAll('.unsent-acts kbd').length, at: [...m.querySelectorAll('.unsent-acts button, .note, .body')].map((x) => { const b = x.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width)]; }),
      bar: !!m.querySelector(':scope > .acts'), line: [...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')),
    };
  })()`);
  const refusedSend = async (text) => {
    answer = 'hold';
    taking = 'refuse';
    mark = posts.length;
    await type(text);
    await tab.key('Enter');
    await type('typed since');
    release();
    await sleep(200);
    if (!replies(mark)[0]) throw new Error(`no reply was posted: ${q({ box: await boxNow(), held: await js('slk.holding()'), on: await js('document.activeElement?.id || document.activeElement?.tagName') })}`);
    names(replies(mark)[0].id, 'refused', { why: EDITING });
    await landed();
    await sleep(400);
  };
  const acts = (from) => posts.slice(from).filter((p) => p.type !== 'draft' && p.type !== 'draft-preview');
  await refusedSend('Keys for this one');
  let k = await keysOf();
  check('while he writes in the box, the key line names no key of a message that was not sent', k?.tag === 'ARTICLE' && !k.sel && !k.line.some((h) => h.includes('Put back')), k);
  const unselected = k.at;
  await tab.key('Escape');
  await tab.key('G');
  k = await keysOf();
  check('G selects it, the newest message: the key line names its buttons\' keys, ↵ and D, and it has no bar of buttons of its own',
    k?.sel && k.line.some((h) => /^↵\s*Put back$/.test(h)) && k.line.some((h) => /^D\s*Dismiss$/.test(h)) && !k.bar, k);
  check('... and nothing in it moved when it was selected: its words, its notice and both buttons stand where they stood', k.kbd === 0 && q(k.at) === q(unselected), { unselected, selected: k.at });
  await tab.key('k');
  k = await keysOf();
  const over = await js(`document.querySelector('#thread .msg.sel')?.id`);
  check('k moves to the message over it, and the keys are off it again', over === 'm-2.0' && !k?.sel && q(k.at) === q(unselected), { over, k });
  await tab.key('j');
  let from = posts.length;
  await tab.key('D');
  await sleep(150);
  u = await unsent();
  b = await boxNow();
  check('j is back on it, and D lets it go: no message, the box as it was, nothing posted, no question about a delete',
    u.length === 0 && b.value === 'typed since' && acts(from).length === 0 && !(await js(`!!document.querySelector('.ask-delete')`)), { u, b, sent: acts(from) });
  // The press is his: his keys go on to a message with it, and nothing
  // holds them. keysAt is the message they are on, and any hold.
  const keysAt = () => js(`(() => { const m = document.querySelector('#thread .msg.sel.act'); return { on: m?.id || '', holding: slk.holding(), banner: document.getElementById('held')?.hidden === false, focus: document.activeElement?.id || document.activeElement?.tagName }; })()`);
  let at = await keysAt();
  check('... and his keys are on the message over it, the last one left, with no hold and no notice', at.on === 'm-2.0' && !at.holding && !at.banner, at);
  await tab.key('k');
  at = await keysAt();
  check('... where his next key acts: k moves to the message over that', at.on === 'm-1.0' && !at.holding && !at.banner, at);
  await tab.click('#box');
  await reset();
  // Two that were not sent: D on the first leaves his keys on the second,
  // which takes its place.
  await refusedSend('First of the two');
  await reset();
  await refusedSend('Second of the two');
  await tab.key('Escape');
  await tab.key('G');
  await tab.key('k');
  const firstOne = await js(`document.querySelector('#thread .msg.sel.act')?.id`);
  await tab.key('D');
  await sleep(150);
  u = await unsent();
  k = await keysOf();
  at = await keysAt();
  check('D on the first of two that were not sent leaves his keys on the second, in its place: no hold, and the key line still names ↵ and D',
    /unsent/.test(firstOne) && u.length === 1 && u[0].words === 'Second of the two' && /unsent/.test(at.on) && at.on !== firstOne && !at.holding && !at.banner && k.sel && k.line.some((h) => /D\s*Dismiss/.test(h)), { firstOne, u, at, line: k.line });
  // The pointer on Dismiss while his keys are on the message does the same.
  await tab.click(`${PAGE} button.dismiss`);
  await sleep(150);
  u = await unsent();
  at = await keysAt();
  check('a click on Dismiss of the selected one, his keys on it, leaves them on the message over it, with no hold', u.length === 0 && at.on === 'm-2.0' && !at.holding && !at.banner, { u, at });
  await tab.key('k');
  at = await keysAt();
  check('... and his next key acts there', at.on === 'm-1.0' && !at.holding && !at.banner, at);
  // The pointer on Dismiss while his keys are in the box: they stay in
  // the box, on a message he had selected too.
  await tab.click('#box');
  await reset();
  await refusedSend('Dismissed from the box');
  await tab.click(`${PAGE} .body`);
  await sleep(500);
  const picked = await js(`document.querySelector('#thread .msg.sel')?.id`);
  await tab.click('#box');
  await tab.click(`${PAGE} button.dismiss`);
  await sleep(150);
  u = await unsent();
  at = await keysAt();
  await type('!');
  b = await boxNow();
  check('a click on Dismiss of the one he selected, his keys in the box, leaves them in the box: no hold, and his next key writes there',
    /unsent/.test(picked) && u.length === 0 && at.focus === 'box' && !at.holding && !at.banner && b.focused && b.value === 'typed since!', { picked, u, at, b });
  await reset();
  await refusedSend('Keys for this one too');
  await tab.key('Escape');
  await tab.key('G');
  from = posts.length;
  await tab.key('Enter');
  await sleep(450);
  u = await unsent();
  b = await boxNow();
  check('Enter on one puts its words back in the box over what he typed since, the cursor in the box, and the message leaves',
    b.value === 'Keys for this one too\ntyped since' && b.focused && u.length === 0 && b.said === `Not sent. ${EDITING}` && acts(from).length === 0, { b, u, sent: acts(from) });
  // slk's own message being sent takes neither key.
  await reset();
  answer = 'ok';
  taking = 'take';
  mark = posts.length;
  await type('Still on its way');
  await tab.key('Enter');
  await sleep(200);
  ts = names(replies(mark)[0].id, 'pending', { text: 'Still on its way' });
  await landed();
  await tab.key('Escape');
  await tab.key('G');
  from = posts.length;
  await tab.key('Enter');
  await tab.key('D');
  await sleep(150);
  const on = await js(`(() => { const m = document.querySelector('#thread .msg.sel'); return m && { id: m.id, bar: !!m.querySelector(':scope > .acts'), ask: !!document.querySelector('.ask-delete') }; })()`);
  check('slk\'s message still being sent, selected, has no bar, and Enter and D do nothing on it', on?.id === `m-${ts}` && !on.bar && !on.ask && acts(from).length === 0, { on, sent: acts(from) });
});

await part("narrow, in both looks: the mark, the notice's wrap, the buttons", async () => {
  // ---------- narrow, in both looks: the mark, the notice's wrap, the buttons ----------
  await size(400, 800);
  for (const look of ['slk', 't3']) {
    await fresh();
    // The look is a setting slk keeps, and writes on the page it serves.
    slk.settings['page.look'] = look;
    await js('(sessionStorage.clear(), 1)');
    await tab.reload();
    await landed();
    await reset();
    answer = 'hold';
    taking = 'refuse';
    mark = posts.length;
    await type('Room for the mark');
    await tab.key('Enter');
    await sleep(150);
    // What is drawn of each, not its box: a mark wider than the column of
    // times runs out of its box and over the name.
    const room = await js(`(() => {
      const m = document.querySelector(${q(PAGE)});
      const span = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
      return { look: document.documentElement.dataset.look, mark: span(m.querySelector('.time')), name: span(m.querySelector('.who .name')), words: span(m.querySelector('.body'))[0], says: m.querySelector('.time').innerText.trim() };
    })()`);
    check(`in the ${look} look, 400 px wide, a message being sent says Sending clear of its name`,
      room.look === look && room.says === 'Sending' && (room.mark[1] + 4 <= room.name[0] || room.name[1] + 4 <= room.mark[0]), room);
    await type('typed since');
    release();
    await sleep(250);
    names(replies(mark)[0].id, 'refused', { why: EDITING });
    await landed();
    await sleep(400);
    // The notice wraps here: each line of its words starts at one left
    // edge, right of its mark; the buttons stand under it at the words'
    // left edge.
    const wrap = await js(`(() => {
      const m = document.querySelector(${q(PAGE)});
      const n = m.querySelector('.note');
      const r = document.createRange();
      r.selectNodeContents(n);
      const lines = [...new Set([...r.getClientRects()].map((b) => Math.round(b.left)))];
      const span = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
      const [put, drop] = [...m.querySelectorAll('button')].map((x) => x.getBoundingClientRect());
      const label = document.createRange();
      label.selectNodeContents([...m.querySelector('.time').childNodes].findLast((c) => c.nodeType === 3));
      const dismiss = m.querySelector('button.dismiss');
      return { dropWord: span(dismiss)[0], under: Math.round(drop.top) > Math.round(put.top), labelLines: new Set([...label.getClientRects()].map((b) => Math.round(b.top))).size, lines, rows: r.getClientRects().length, noteLeft: Math.round(n.getBoundingClientRect().left), mark: span(m.querySelector('.time')), name: span(m.querySelector('.who .name')), says: m.querySelector('.time').innerText.trim(), put: [Math.round(put.left), Math.round(put.right)], drop: [Math.round(drop.left), Math.round(drop.right)], width: innerWidth, body: Math.round(m.querySelector('.body').getBoundingClientRect().left) };
    })()`);
    check(`... its notice wraps there and goes on under its words, not under its mark`, wrap.rows > 1 && wrap.lines.length === 1 && wrap.lines[0] > wrap.noteLeft + 15, wrap);
    check(`... Not sent stands clear of the name, on one line, and both buttons are inside the page, the first at the words' left edge`,
      wrap.says === 'Not sent' && wrap.labelLines === 1 && (wrap.mark[1] + 4 <= wrap.name[0] || wrap.name[1] + 4 <= wrap.mark[0]) && wrap.put[0] === wrap.body && wrap.drop[1] <= wrap.width, wrap);
    // Where the row has no room for both, Dismiss stands under the
    // button, and its word starts where the button does (the T3 look's
    // column here); beside the button, it is clear of it.
    check(`... Dismiss, ${wrap.under ? 'under' : 'beside'} the button there, starts ${wrap.under ? 'at the button\'s left edge' : 'clear of it'}`,
      (look !== 't3' || wrap.under) && (wrap.under ? wrap.dropWord === wrap.put[0] : wrap.dropWord >= wrap.put[1] + 12), wrap);
    // Dismiss is the quiet one of the two: words alone, in the quiet ink.
    const quiet = await js(`(() => {
      const [put, drop] = [...document.querySelector(${q(PAGE)}).querySelectorAll('button')].map((x) => getComputedStyle(x));
      const clear = (c) => /^rgba\\(.*, 0\\)$/.test(c) || c === 'transparent';
      return { edge: drop.borderTopColor, back: drop.backgroundColor, ink: drop.color, putEdge: put.borderTopColor, putInk: put.color, clear: clear(drop.borderTopColor) && clear(drop.backgroundColor), putClear: clear(put.borderTopColor) };
    })()`);
    check(`... Dismiss is quiet beside Put back in the box: no edge, no ground, another ink`, quiet.clear && !quiet.putClear && quiet.ink !== quiet.putInk, quiet);
    // Selected with the keys, its two keys are named whole in a line this
    // narrow: its buttons name none, so every other hint gives way.
    await tab.key('Escape');
    await tab.key('G');
    const keys = await js(`(() => {
      const h = document.getElementById('hints').getBoundingClientRect();
      const all = document.querySelector('#keyline-right .all-keys');
      return {
        sel: document.querySelector(${q(PAGE)}).matches('.sel.act'), width: Math.round(h.width),
        line: [...document.querySelectorAll('#hints > *')].map((e) => ({ says: e.textContent.trim().replace(/\\s+/g, ' '), whole: e.getBoundingClientRect().right <= h.right + 0.5 })),
        allKeysShows: all.getBoundingClientRect().width > 0,
      };
    })()`);
    check(`... selected with the keys, the key line names both of its keys whole, ↵ Put back and D Dismiss: the other hints give way, and All keys too where the line has no room for the two beside it`,
      keys.sel && ['↵ Put back', 'D Dismiss'].every((want) => keys.line.some((x) => x.says === want && x.whole)) && (keys.allKeysShows || keys.line.length === 2), keys);
    // The longest label, No answer, fits its column too.
    await tab.click(`${PAGE} button.dismiss`);
    await reset();
    answer = 'lost';
    taking = 'take';
    await type('Room for the longest');
    await tab.key('Enter');
    await sleep(300);
    const long = await js(`(() => {
      const m = document.querySelector(${q(PAGE)});
      const span = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
      return { mark: span(m.querySelector('.time')), name: span(m.querySelector('.who .name')), words: span(m.querySelector('.body'))[0], says: m.querySelector('.time').innerText.trim(), lines: new Set([...(() => { const r = document.createRange(); r.selectNodeContents([...m.querySelector('.time').childNodes].findLast((c) => c.nodeType === 3)); return r.getClientRects(); })()].map((b) => Math.round(b.top))).size };
    })()`);
    check(`... and No answer, the longest label, stands clear of the name by the gap, on two lines at the most`, long.says === 'No answer' && long.lines === (look === 'slk' ? 2 : 1) && (long.mark[1] + 4 <= long.name[0] || long.name[1] + 4 <= long.mark[0]), long);
    // Nothing he reads moves when the answer comes: the name and the
    // words start where they did while it was being sent, whatever the
    // label says.
    check(`... and his name and his words start at one left edge while it is being sent, not sent and of no answer`,
      room.name[0] === wrap.name[0] && wrap.name[0] === long.name[0] && room.words === wrap.body && wrap.body === long.words, { sending: [room.name[0], room.words], notSent: [wrap.name[0], wrap.body], noAnswer: [long.name[0], long.words], noAnswerLines: long.lines });
  }
  await size(760, 900);
});

await part('a notice that wraps: no word alone on its last line, its lines evenly spaced', async () => {
  // ---------- a notice that wraps ----------
  // noteLines is the notice at sel by its lines: how many its words
  // take, how many words stand on the last, and how far each line's
  // words are under the line before.
  const noteLines = (at) => js(`(() => {
    const n = document.querySelector(${q(at)});
    const t = [...n.childNodes].find((c) => c.nodeType === 3);
    const r = document.createRange();
    const tops = [];
    for (const m of t.data.matchAll(/\\S+/g)) {
      r.setStart(t, m.index);
      r.setEnd(t, m.index + m[0].length);
      tops.push(Math.round(r.getBoundingClientRect().top * 10) / 10);
    }
    const lines = [...new Set(tops)];
    return { lines: lines.length, last: tops.filter((y) => y === lines.at(-1)).length, gaps: lines.slice(1).map((y, i) => Math.round((y - lines[i]) * 10) / 10) };
  })()`);
  const whole = (n) => n.lines === 1 || n.last >= 2;
  const even = (n) => n.gaps.every((g) => Math.abs(g - n.gaps[0]) <= 0.5);
  for (const [look, w, h] of [['slk', 400, 800], ['slk', 760, 900], ['t3', 400, 800], ['t3', 760, 900]]) {
    await size(w, h);
    await fresh();
    // The look is a setting slk keeps, and writes on the page it serves.
    slk.settings['page.look'] = look;
    await js('(sessionStorage.clear(), 1)');
    await tab.reload();
    await landed();
    await reset();
    const seen = {};
    // Refused while he typed on: the notice on its message, and after
    // Put back in the box the line over the box.
    answer = 'hold';
    taking = 'refuse';
    mark = posts.length;
    await type('A notice that wraps');
    await tab.key('Enter');
    await type('typed since');
    release();
    await sleep(250);
    names(replies(mark)[0].id, 'refused', { why: EDITING });
    await landed();
    await sleep(500);
    seen['refused, on its message'] = await noteLines(`${PAGE} .note`);
    await tab.click(`${PAGE} button.putback`);
    await sleep(500);
    seen['refused, over the box'] = await noteLines('#compose .box-said .note');
    await tab.click('#compose .box-said button.dismiss');
    await reset();
    // No answer: the same two places.
    answer = 'lost';
    taking = 'take';
    await type('No answer for this one');
    await tab.key('Enter');
    await sleep(500);
    seen['no answer, on its message'] = await noteLines(`${PAGE} .note`);
    await tab.click(`${PAGE} button.putback`);
    await sleep(500);
    seen['no answer, over the box'] = await noteLines('#compose .box-said .note');
    await tab.click('#compose .box-said button.dismiss');
    check(`in the ${look} look, ${w} px wide, no notice of a message that was not sent ends in a word alone on its last line`,
      Object.keys(seen).length === 4 && Object.values(seen).every(whole) && (w > 400 || Object.values(seen).some((n) => n.lines > 1)), seen);
    check(`... and the lines of each are evenly spaced`, Object.values(seen).every(even), seen);
  }
  await size(760, 900);
});

await part('a slash command keeps the box until slk answers', async () => {
  // ---------- a slash command keeps the box until slk answers ----------
  await fresh();
  answer = 'hold';
  mark = posts.length;
  await type('/remind me to check the totals');
  await tab.key('Enter');
  b = await boxNow();
  u = await unsent();
  check('a slash command is run, not posted: the box keeps it and says Sending, and no message is drawn for it', b.value === '/remind me to check the totals' && b.readOnly && b.send === 'Sending' && u.length === 0, { b, u });
  release();
  // A send that keeps the box reads an answer as one shown at once does.
  await fresh();
  answer = [502, 'Bad Gateway'];
  mark = posts.length;
  await type('/remind me to count the tills');
  await tab.key('Enter');
  await sleep(300);
  b = await boxNow();
  check('an answer that is not slk\'s (502 with words): the box keeps the command and says the end is unknown, not the words of what answered', b.value === '/remind me to count the tills' && !b.readOnly && b.note === UNKNOWN, b);
  await tab.key('Enter');
  await sleep(300);
  let ran = replies(mark);
  check('... and Enter on it unchanged posts under the same id, which slk takes once', ran.length === 2 && ran[1].id === ran[0].id, ran.map((p) => p.id));
  await fresh();
  answer = [503, BUSY];
  mark = posts.length;
  await type('/remind me to lock up');
  await tab.key('Enter');
  await sleep(300);
  b = await boxNow();
  check('slk\'s refusal of a command is said in slk\'s words alone: a command is run, not sent', b.value === '/remind me to lock up' && b.note === BUSY, b);
  await tab.key('Enter');
  await sleep(300);
  ran = replies(mark);
  check('... and the next Enter is a new send, under a new id', ran.length === 2 && ran[1].id !== ran[0].id, ran.map((p) => p.id));
});

await part('a browser that refuses its storage', async () => {
  // ---------- a browser that refuses its storage ----------
  await fresh();
  const throws = await tab.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "for (const k of ['getItem', 'setItem', 'removeItem']) Storage.prototype[k] = () => { throw new Error('no storage'); };" });
  try {
    const errs = tab.scriptErrors().length;
    await tab.reload();
    await landed();
    const up = await js('typeof box !== "undefined" && !!document.querySelector("#thread .msg")');
    check('where sessionStorage throws, the page loads with its thread and its box, and no script of it stops', up && tab.scriptErrors().length === errs, tab.scriptErrors().slice(errs, errs + 2));
    if (!up) return;
    await tab.endHold();
    answer = 'hold';
    taking = 'refuse';
    mark = posts.length;
    await tab.click('#box');
    await type('Ship it on Thursday');
    await tab.key('Enter');
    await type('or Friday');
    await sleep(150);
    u = await unsent();
    check('... a reply shows at once there', u.length === 1 && u[0].words === 'Ship it on Thursday' && u[0].mark === 'Sending', u);
    release();
    await sleep(200);
    names(replies(mark)[0].id, 'refused', { why: EDITING });
    await landed();
    await sleep(500);
    u = await unsent();
    b = await boxNow();
    check('... and one slk refuses keeps its words, its reason and its buttons on its message, though the tab can keep none of it',
      b.value === 'or Friday' && u.length === 1 && u[0].words === 'Ship it on Thursday' && u[0].mark === 'Not sent' && u[0].why === EDITING && q(u[0].buttons) === q(['Put back in the box', 'Dismiss']), { b, u });
  } finally {
    await tab.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: throws.identifier });
    await tab.reload();
  }
});

// The page logs the one press this check made that was not a reader's.
const errors = tab.scriptErrors().filter((e) => !/slk\.post refused "reply"/.test(e));
check('no script errors', errors.length === 0, errors);
done();
