// The reply box's writes where they meet slk's own changes to its box: a
// slash command that fails, whose text slk puts back itself, and a reload
// while a write is on its way, or while slk holds its box back; which
// of the box's writes say the user typed; an input method, a selection
// and a box slk drew just before a send, in the commit before the send's. The stub plays slk as
// threadpage_draft_fork.go and threadpage_slash_fork.go do. Every person
// and message is invented.
//
//   node tools/pagetest/writes.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

const state = { team: 'T1', channel: 'C1', ts: '1.0', outcomes: [], hold: '' };
const slots = { 'C1/1.0': '' };
const acks = {};
// held: while an array, slk answers no draft write (slk slow to answer):
// each waits there in the order it came, until answerHeld answers them,
// in that order or the one it is given. draftAnswer is how slk answers a
// draft write: '' takes it, 'busy' refuses it with 503 as a full queue
// does (internal/gui/actions.go), 'none' ends the request with no answer,
// 'lost' answers 202 and takes nothing (slk stopped with the write in
// its queue).
let held = null;
let draftAnswer = '';
function answerHeld(order = (h) => h) {
  const h = held;
  held = null;
  for (const answer of order(h)) answer();
}
const taken = []; // every draft write in the order slk took it

// takeDraft is pageDraft, with MergeText's case for equal texts.
function takeDraft(b) {
  const key = `${b.channel}/${b.thread}`;
  const a = ((acks[key] ||= {})[b.page] ||= { taken: 0, applied: 0, early: null });
  taken.push({ seq: b.seq, after: b.after, base: b.base, text: b.text, gone: !!b.gone, ackBefore: { taken: a.taken, applied: a.applied } });
  if (b.seq <= a.taken) return;
  if (b.gone && b.after > a.taken) {
    if (!a.early || b.seq > a.early.seq) a.early = b;
    return;
  }
  takeNext(key, a, b);
  const early = a.early;
  if (early && early.after <= a.taken) {
    a.early = null;
    if (early.seq > a.taken) takeNext(key, a, early);
  }
}
function takeNext(key, a, b) {
  a.taken = b.seq;
  if (b.after && b.after !== a.applied) return;
  const now = slots[key] ?? '';
  slots[key] = now === b.base || now === b.text ? b.text : b.base === b.text ? now : `${now}\n${b.text}`;
  a.applied = b.seq;
}

const key = () => `${state.channel}/${state.ts}`;
const parts = {
  head: () => `<div class="head-in" data-title="Thread"><span class="where">#design</span></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(key())}"><article class="msg" id="m-1.0"><div class="main"><div class="who"><span class="name">Nadia Brook</span></div><div class="body"><p>The totals are off.</p></div></div></article></div>`,
  box() {
    const ack = Object.entries(acks[key()] || {}).map(([p, a]) => `${p}:${a.taken}:${a.applied}`).join(' ');
    return `<div data-team="${state.team}" data-thread="${esc(key())}" data-draft="${esc(slots[key()] ?? '')}" data-hold="${esc(state.hold)}" data-acks="${esc(ack)}" data-blocked="" data-also="Also send to #design"></div>`;
  },
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};

const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'outcomes'],
  action: (b, res) => {
    if (b.type === 'draft') {
      const answer = () => {
        if (draftAnswer === 'none') return res.destroy();
        if (draftAnswer === 'lost') {
          res.statusCode = 202;
          return res.end();
        }
        if (draftAnswer === 'busy') {
          res.statusCode = 503;
          return res.end('slk is busy. Try again in a moment.');
        }
        takeDraft(b);
        res.statusCode = 202;
        res.end();
        slk.push('box');
      };
      if (held) held.push(answer);
      else setTimeout(answer);
      return;
    }
    res.statusCode = 202;
    res.end();
  },
});
const { push, posts } = slk;
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, type } = tab;
const boxValue = () => js('box.value');
// drafts is the draft writes the page posted from index from on.
const drafts = (from) => posts.slice(from).filter((p) => p.type === 'draft');

await tab.open(slk.url);
await tab.seen();

// ---------- 1. a slash command that fails on Slack ----------
// slk: pageSlash empties its box and the outcome is pending; then
// commandRanMsg fails: reduceSlashCommand's offerTypedBack puts the typed
// text back in slk's box, and the outcome fails, in one Update. The box
// part's feeder runs before the outcomes part's (threadPageParts), and
// each Set wakes the event stream on its own, so the page can read the
// box before the outcome. Both orders are played.
async function slashFails(order) {
  await js('box.value = ""; box.dispatchEvent(new Event("input"))');
  slots['C1/1.0'] = '';
  push('box');
  await sleep(500);
  await tab.endHold(); // slk's change above, if it moved the keys
  await tab.asReader('box.focus()');
  const cmd = '/remind me in 5 minutes';
  await type(cmd);
  await sleep(400);
  const mark = posts.length;
  await tab.key('Enter');
  await sleep(400);
  const r = posts.slice(mark).find((p) => p.type === 'reply');
  // slk took it as a command: its box is empty, the outcome pending.
  slots['C1/1.0'] = '';
  state.outcomes.push([r.id, 'pending']);
  push('box', 'outcomes');
  await sleep(400);
  const afterPending = await boxValue();
  // Slack refused the command: slk offers the text back and fails it.
  slots['C1/1.0'] = cmd;
  state.outcomes[state.outcomes.length - 1] = [r.id, 'failed', '/remind failed: not_allowed.'];
  const failedAt = posts.length;
  if (order === 'box first') {
    push('box');
    await sleep(150);
    push('outcomes');
  } else {
    push('box', 'outcomes');
  }
  await sleep(1200);
  const v = await boxValue();
  check(`slash failure (${order}): the box holds the command once (after pending ${JSON.stringify(afterPending)})`, v === cmd && slots['C1/1.0'] === cmd, { box: v, slot: slots['C1/1.0'] });
  const back = drafts(failedAt);
  check(`slash failure (${order}): text a failed send gave back is not typing`, back.every((p) => !p.typed), back);
}
await slashFails('box first');
await slashFails('one batch');

// ---------- 2. a page that leaves while a write is on its way ----------
// slk is slow to answer a write, more is typed, and the page reloads
// before the answer: the first write is on its way, the next waits behind
// it in the page (box.js, draftChain) and is not posted, and the write
// the page makes as it leaves carries the rest. slk answers only once
// the page is drawn again, so that order holds however busy the machine
// is; the leaving write travels on a request of its own, so slk gets the
// two in either order.
const whole = 'first part second part';
const posted = (from) => drafts(from).map((p) => ({ seq: p.seq, after: p.after, base: p.base, text: p.text, gone: !!p.gone }));
// empty puts the box and slk's slot back to nothing, the cursor in the box.
async function empty() {
  await js('box.value = ""; box.dispatchEvent(new Event("input"))');
  slots[key()] = '';
  push('box');
  await sleep(600);
  await tab.endHold(); // slk's change above, if it moved the keys
  await tab.asReader('box.focus()');
}
// watch has the page list its draft posts and count the answers it has
// handled (slk.posted, a task after the answer's own handlers), so a row
// goes on only once the page saw an answer.
const watch = () => js(`(window.__drafts = { posts: [], answered: 0 }, window.__watched ||= (slk.posted((a, res) => { if (a.type !== 'draft') return; window.__drafts.posts.push({ seq: a.seq, after: a.after, gone: !!a.gone }); res.then(() => setTimeout(() => window.__drafts.answered++)); }), 1), 0)`);
const answered = async (n) => { for (let i = 0; i < 250 && (await js('window.__drafts.answered')) < n; i++) await sleep(20); };
const heldAre = async (n) => { for (let i = 0; i < 150 && held.length < n; i++) await sleep(20); };
const slotIs = async (text, tries = 150) => { for (let i = 0; i < tries && slots[key()] !== text; i++) await sleep(20); };
const leave = (name) => js(`(dispatchEvent(new Event(${JSON.stringify(name)})), 0)`);

async function leaveMidWrite(order) {
  await empty();
  held = [];
  taken.length = 0;
  const from = posts.length;
  await type('first part');
  await sleep(350); // past writeEvery: the next write is made at once, behind the first
  await type(' second part');
  await sleep(20);
  await tab.reload();
  await heldAre(2);
  answerHeld(order);
  await slotIs(whole);
  return posted(from);
}
let left = await leaveMidWrite();
check('a reload while a write is on its way keeps everything typed in slk\'s box', slots[key()] === whole, { slot: slots[key()], taken });
check('... in two writes: the one on its way, and one as the page goes that follows it from its text', left.length === 2 && left[0].text === 'first part' && !left[0].gone && left[1].gone && left[1].after === left[0].seq && left[1].base === 'first part' && left[1].text === whole, left);
left = await leaveMidWrite((h) => h.toReversed());
check('... and slk keeps everything when the write the page made as it left reaches it first', slots[key()] === whole && taken.length === 2 && taken[0].gone && !taken[1].gone, { slot: slots[key()], taken });

// A write slk refuses as the page leaves (503: its queue is full) never
// reached its box: the leaving write carries its text, from what slk's
// box holds.
await empty();
await watch();
held = [];
let from = posts.length;
await type('refused, kept');
await heldAre(1);
await leave('beforeunload');
draftAnswer = 'busy';
answerHeld();
draftAnswer = '';
await answered(1);
await tab.reload();
await slotIs('refused, kept');
check('a write slk refused as the page was leaving reaches slk\'s box as the page goes', slots[key()] === 'refused, kept', { slot: slots[key()], writes: posted(from) });

// A beforeunload does not always end in the page going (a link the
// browser hands to another program, a download). A page that stayed ends
// where it would have with no beforeunload, with nothing typed since: a
// write that waited goes, and one that got no answer is written again.
await empty();
from = posts.length;
await js(`(box.value = 'waited, went', box.dispatchEvent(new Event('input')), dispatchEvent(new Event('beforeunload')), 0)`);
await slotIs('waited, went', 300);
check('a page that was about to leave and stayed posts the write that waited, with nothing typed since', slots[key()] === 'waited, went', { slot: slots[key()], writes: posted(from) });

// The browser sends a request whose connection broke once more by itself:
// slk answers none of them until the page saw there was no answer, so the
// text can only come from a write the page made again.
await empty();
await watch();
held = [];
from = posts.length;
await type('no answer, kept');
await heldAre(1);
await leave('beforeunload');
draftAnswer = 'none';
answerHeld();
await answered(1);
draftAnswer = '';
await slotIs('no answer, kept', 400);
left = posted(from);
check('... and writes again the write that got no answer, with nothing typed since', slots[key()] === 'no answer, kept' && left.at(-1).seq > left[0].seq, { slot: slots[key()], writes: left });

// A pagehide with no beforeunload before it marks the page as leaving
// too: the write that waits is not posted, the leaving write carries it.
// The page is still here (the event is the check's), so it can say what
// it posted once it saw slk's answers.
await empty();
await watch();
held = [];
await type('first part');
await sleep(350);
await type(' second part');
await heldAre(1);
await leave('pagehide');
await heldAre(2);
answerHeld();
await answered(2);
const gone = await js('window.__drafts.posts');
await slotIs(whole);
check('a pagehide with no beforeunload: the write that waited is not posted, and the leaving write carries it', gone.length === 2 && !gone[0].gone && gone[1].gone && gone[1].after === gone[0].seq && slots[key()] === whole, { slot: slots[key()], gone });
await tab.reload();
await tab.seen();

// The page outlives slk (slk gui restarts under it): a write slk queued
// and never took stays pending in the page, and what is typed next
// follows a write slk does not know. slk takes that one without applying
// it, and its ack has the page write its text again.
await empty();
draftAnswer = 'lost';
await type('first part');
await sleep(350);
draftAnswer = '';
await type(' second part');
await slotIs(whole, 300);
check('a write that follows one slk never took is taken, and the page writes its text again', slots[key()] === whole, { slot: slots[key()], acks: acks[key()] });

// ---------- 3. which writes say the user typed ----------
// Only a write of what the user typed tells slk to say "typing". A key
// is written at once and the next waits writeEvery (300 ms): leaving
// the box or reloading inside that wait writes the rest, and that write
// is not typing.
async function typeThenWait(text) {
  await js('box.value = ""; box.dispatchEvent(new Event("input"))');
  slots[key()] = '';
  push('box');
  await sleep(600);
  await tab.endHold(); // slk's change above, if it moved the keys
  await tab.asReader('box.focus()');
  const mark = posts.length;
  await type(text[0]);
  await sleep(100);
  await type(text.slice(1));
  return mark;
}
let mark = await typeThenWait('ab');
await tab.reload();
await tab.seen();
let ws = drafts(mark);
check('typing writes say so: the first key\'s write is typed', ws[0]?.text === 'a' && ws[0].typed === true, ws);
check('the write a reload makes is not typing', ws.length === 2 && ws[1].text === 'ab' && !ws[1].typed, ws);

mark = await typeThenWait('cd');
state.ts = '7.0';
push('thread', 'box');
await sleep(800);
ws = drafts(mark);
check('the write a box makes as it leaves its thread is not typing', ws.length === 2 && ws[1].text === 'cd' && ws[1].thread === '1.0' && !ws[1].typed && ws[0].typed, ws);

// ---------- 4. a reload while slk holds the box back ----------
// slk is sending a file from its box: the page writes nothing, and on a
// reload hands slk what it typed, for slk to write when the hold ends.
state.ts = '1.0';
slots[key()] = 'in slk';
state.hold = 'slk is sending a file from this box. What you type here goes in when it is done.';
push('thread', 'box');
await sleep(800);
await tab.endHold(); // slk's change above, if it moved the keys
await tab.asReader('(box.focus(), box.setSelectionRange(box.value.length, box.value.length))');
mark = posts.length;
await type(', and the page');
await sleep(600);
const during = drafts(mark).length;
await tab.reload();
await tab.seen();
ws = drafts(mark);
check('a box slk holds back writes nothing while the page is open', during === 0, ws);
check('a reload hands slk what was typed in a box slk holds back, marked gone', ws.length === 1 && ws[0].text === 'in slk, and the page' && ws[0].base === 'in slk' && ws[0].gone === true, ws);
state.hold = '';

let b; // what a check reads of the box
// reset empties the page's box and slk's, and puts the cursor in it.
async function reset() {
  slots[key()] = '';
  push('box');
  await sleep(300);
  await tab.endHold(); // slk's change above, if it moved the keys
  await tab.asReader('(box.value = "", box.dispatchEvent(new Event("input")), box.focus())');
  await sleep(500);
}

// ---------- 5. an input method ----------
// What an input method is still building is not written, slk's text
// waits until it ends (changing the text would end it), and the word it
// builds then reaches slk's box. An Enter that ends a composition sends
// nothing.
await reset();
await type('hello ');
await sleep(500);
await js('window.ends = 0; box.addEventListener("compositionend", () => window.ends++)');
mark = posts.length;
await cdp('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
await sleep(700);
ws = drafts(mark);
check('IME: no write carries a composition still in progress', !ws.some((x) => x.text.includes('にほ')), ws.map((x) => x.text));
slots[key()] = 'Yes ' + slots[key()];
push('box');
await sleep(400);
check('IME: text from slk arriving mid-composition does not end it', (await js('window.ends')) === 0, await js('({ ends: window.ends, value: box.value })'));
await cdp('Input.insertText', { text: 'にほん' });
await sleep(800);
b = await js('({ value: box.value })');
// (The stub keeps both texts where slk merges them: compose.MergeText.)
check('IME: the word reaches the box and slk\'s box, with slk\'s text', b.value === slots[key()] && b.value.startsWith('Yes hello') && b.value.endsWith('hello にほん'), { b, slot: slots[key()] });
mark = posts.length;
await js('box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }))');
await sleep(300);
check('IME: an Enter that ends a composition sends nothing', !posts.slice(mark).some((x) => x.type === 'reply'), posts.slice(mark));

// ---------- 6. a selection while slk's text arrives ----------
await reset();
await type('one two three');
await sleep(600);
await js('box.setSelectionRange(4, 7)'); // "two"
slots[key()] = '> one two three';
push('box');
await sleep(400);
b = await js('({ value: box.value, sel: box.value.slice(box.selectionStart, box.selectionEnd) })');
check('a selection keeps its text when slk\'s text arrives elsewhere in the box', b.value === '> one two three' && b.sel === 'two', b);

// ---------- 7. a box slk drew just before a send ----------
// slk drew the box with the text, then took the send and emptied it: two
// commits, which the page fetches together and applies in their order,
// so the box drawn before the send never puts the sent text back.
await reset();
await type('ship it');
await sleep(600);
mark = posts.length;
await tab.key('Enter');
await sleep(300);
const sentReply = posts.slice(mark).find((x) => x.type === 'reply');
slots[key()] = 'ship it';
push('box');
slots[key()] = '';
state.outcomes.push([sentReply.id, 'pending']);
push('box', 'outcomes');
await sleep(500);
b = await js('({ value: box.value })');
check('a box slk drew before it took the send, in the commit before the send\'s: the sent text is not put back', b.value === '', b);

// ---------- 8. a page that was about to leave and stayed ----------
// A beforeunload does not always end in the page going (a link the
// browser hands to another program, a download). No write is posted
// while the page is leaving (box.js): one typed after it stayed is.
await reset();
await js('(dispatchEvent(new Event("beforeunload")), 0)');
mark = posts.length;
await type('still here');
for (let i = 0; i < 150 && slots[key()] !== 'still here'; i++) await sleep(20);
check('a page that was about to leave and stayed writes what is typed next', slots[key()] === 'still here', { slot: slots[key()], writes: drafts(mark) });

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
