// A hold's banner names what moved, whatever else it says (page.js,
// render): every way into a hold, crossed with every kind of move slk
// makes by no one's request. The banner names the part his keys are in,
// and lists every other part slk changed without him; its cause says
// why the page holds (slk's reason for refusing his request, an answer
// that was no 202, no answer, his terminal key, the page loading again)
// and never takes the place of the part. And a refusal in place holds
// nothing: its sender says the reason, and his next key acts (design
// version 3, W5). What choice hands out is frozen.
//
// The reader is in the thread with a message selected (j), or in an app
// form's box; then he presses a (next unread), which waits for slk, or
// slk moves under him another way. Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, until, openFormAsked, showView } from './layers/setup.mjs';
import { done, sleep, fixture } from './lib.mjs';
import fs from 'node:fs';

state.refuse = () => false;
const appForm = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const held = () => js('slk.holding()');
const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const views = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];

// Each move slk makes by no one's request (by: '', or the terminal's), and
// the part it changes.
const moves = {
  'another thread': { part: 'thread', make: (o) => { state.th = 'other'; s.push('head', 'thread', 'box', o); } },
  'the thread closed': { part: 'thread', closes: true, make: (o) => { state.thread = false; s.push('head', 'thread', 'box', o); } },
  'another conversation': { part: 'channel', make: (o) => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', o); } },
  'another workspace': { part: 'channel', make: (o) => { state.team = 'T2'; state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', o); } },
  'another view': { part: 'channel', make: (o) => { state.view = 'drafts'; s.push(...views, o); } },
  'a form opened': { part: 'layer form', make: (o) => { state.form = appForm; s.push('form', o); } },
  'the form closed': { part: 'layer form', closes: true, make: (o) => { state.form = ''; s.push('form', o); } },
};
// named says whether banner b names the move m: the part it changed is
// the one his keys are in (another, new, or gone), or is listed among
// the others he has not approved; a part that closed under keys
// elsewhere is no longer there to list. A move of his own in slk's
// terminal approved what it changed (W3): elsewhere it is not listed.
const named = (b, m, e) => !!b && (b.part === m.part ? ['different', 'new', 'gone'].includes(b.head) : m.closes || (e.terminal ? !b.others.includes(m.part) : b.others.includes(m.part)));

const focusThread = async () => {
  await page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('thread')), 0)");
  await page.key('j');
  await sleep(150);
};
// waitFor presses a with walk-unread held by the stub as answer says:
// pending in the outcomes part, or its POST answered later (respond).
let id = '';
let res = null;
const pressA = async ({ respond = false } = {}) => {
  id = '';
  res = null;
  state.respond = null;
  if (respond) state.respond = (b, r) => b.type === 'walk-unread' && ((id = b.id), (res = r), true);
  else state.answer = (b) => b.type === 'walk-unread' && ((id = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes', { by: b.id }), true);
  await page.key('a');
  await until(() => js('!!slk.chosen()?.waiting'), 1500);
  state.answer = null;
  await caughtUp();
};
const settle = (st, why) => {
  state.outcomes = state.outcomes.filter(([x]) => x !== id);
  if (st) state.outcomes.push([id, st, why]);
  s.push('outcomes', { by: id });
};
// answer answers the POST it held, with status and text. slk not
// answering is a 502 with no words: the page says "slk did not answer.",
// as for a request whose fetch failed (a connection the stub closes, the
// browser sends again, and slk takes an id once).
const answer = (status, text = '') => {
  state.respond = null;
  res.statusCode = status;
  res.end(text);
};

// Each way into a hold: start puts the reader somewhere; then (after the
// move) ends the wait or presses a key so that a hold comes. why is the
// second sentence the note must also carry, after the first.
const unread = 'No unread conversations.';
// What the walk's sender hears, and says, for a request slk let go of
// before it said how it ended (page.js, settleLost).
const lostWords = 'slk did not say how this ended. It may have gone through: check before you do it again.';
const entries = {
  'slk refuses his request': { why: unread, start: () => pressA(), then: () => settle('refused', unread) },
  'his request fails': { why: 'slk could not reach Slack.', start: () => pressA(), then: () => settle('failed', 'slk could not reach Slack.') },
  'slk answers it with no 202': { why: unread, start: () => pressA({ respond: true }), then: () => answer(409, unread) },
  'slk does not answer it': { why: 'slk did not answer.', start: () => pressA({ respond: true }), then: () => answer(502) },
  'slk does not say how it ended': { why: lostWords, start: () => pressA(), then: () => settle('', '') },
  // D1: the hold shows at his Esc, not at his next key.
  'he stops waiting (Esc)': { start: () => pressA(), then: () => page.key('Escape'), atOnce: true },
  "he types in an app form's box": { form: true, start: () => page.click('.form-shade textarea'), then: () => page.key('x') },
  'he moved slk in the terminal': { why: 'You moved slk in the terminal.', terminal: true, then: () => page.key('k', { inQuiet: true }) },
  'the page gets a snapshot': { snapshot: true, then: () => page.key('k') },
  'the page loaded again': { why: 'The page loaded again.', reload: true, then: async () => {} },
};
const formOnly = new Set(['the form closed']);
const notForForm = new Set(['a form opened']);

// reload loads the page again in its tab, as the reader's reload does,
// and waits for its first paint.
const reload = async () => {
  await page.cdp('Page.reload', {});
  await sleep(300);
  await until(() => js('typeof slk !== "undefined" && !!slk.chosen()').catch(() => false), 5000);
  await sleep(150);
};

for (const [ename, e] of Object.entries(entries)) {
  for (const [mname, m] of Object.entries(moves)) {
    if (e.form ? notForForm.has(mname) : formOnly.has(mname)) continue;
    await reset();
    await focusThread();
    if (e.form) await openFormAsked();
    if (e.start) await e.start();
    if (e.terminal) {
      // A key in slk's terminal more than a second after his last act in
      // the page is his choice (W3); a page key in the quiet after its
      // paint holds.
      await sleep(1100);
      m.make({ by: 'terminal', keyAt: performance.now() });
    } else if (e.snapshot) {
      // The page falls more than the log behind: slk sends a snapshot.
      s.slowCommits = 300;
      m.make({ by: '' });
      for (let i = 0; i < 18; i++) s.push('list', { by: '' });
    } else if (e.reload) {
      m.make({ by: '' });
      await reload();
    } else m.make({ by: '' });
    await caughtUp();
    s.slowCommits = 0;
    await frames();
    if (!e.terminal) await sleep(100);
    await e.then();
    await caughtUp();
    await frames();
    const atOnce = await held();
    if (!atOnce) await sleep(300);
    if (!(await held()) && !e.atOnce) await page.key('k', { inQuiet: true });
    await sleep(100);
    const h = await held();
    const b = await page.banner();
    const why = !e.why || !!b?.text.split('\n')[0].includes(e.why);
    console.log('INFO', JSON.stringify({ ename, mname, held: h, atOnce, banner: b }));
    check(`${ename}, and ${mname}: the keys hold${e.atOnce ? ' at once' : ''}, and the banner names the part the move changed${e.terminal ? ' (or, elsewhere, does not list it: it is his)' : ''}${e.why ? `, its cause "${e.why}"` : ''}`, h && named(b, m, e) && why && (!e.atOnce || atOnce), { banner: b, held: h, atOnce });
    await page.endHold();
  }
}

// His keys in a view slk shows over the conversation (Drafts), and slk
// closes it by no one's request: the note names the view it closed.
{
  await reset();
  await showView('drafts');
  await page.asReader("slk.focusColumn(document.getElementById('channel'))");
  state.view = '';
  s.push(...views, { by: '' });
  await caughtUp();
  await frames();
  await sleep(100);
  if (!(await held())) await page.key('j');
  await sleep(100);
  const b = await page.banner();
  check('his keys in Drafts, and slk closes it: the keys hold, and the banner says his keys are now in another part of the channel column', (await held()) && b?.part === 'channel' && b.head === 'different', b);
  await page.endHold();
}

// A2: a refusal in place holds nothing. The reason shows where he looks
// (the line under the thread's header, or the key line), and his next key
// acts: k selects the message above.
const inPlace = {
  'slk refuses his request': { why: unread, start: () => pressA(), then: () => settle('refused', unread) },
  'slk answers it with no 202': { why: unread, start: () => pressA({ respond: true }), then: () => answer(409, unread) },
  'slk does not answer it': { why: 'slk did not answer.', start: () => pressA({ respond: true }), then: () => answer(502) },
  'slk does not say how it ended': { why: lostWords, start: () => pressA(), then: () => settle('', '') },
};
const shown = (text) => js(`[...document.querySelectorAll('.move-note, #keyline .toast:not([hidden])')].some((n) => n.getClientRects().length && (n.matches('.toast') ? n.title : n.textContent).includes(${JSON.stringify(text)}))`);
const selected = () => js("document.querySelector('#thread article.msg.sel, #thread article.msg[aria-current]')?.id || ''");
for (const [ename, e] of Object.entries(inPlace)) {
  await reset();
  await focusThread();
  await e.start();
  await e.then();
  await caughtUp();
  await until(() => js('!slk.chosen()?.waiting'), 1500);
  await frames();
  await sleep(150);
  const h1 = await held();
  const says = await shown(e.why);
  const was = await selected();
  await page.key('k');
  await sleep(150);
  const h2 = await held();
  const now = await selected();
  console.log('INFO', JSON.stringify({ inPlace: ename, h1, says, was, now, h2 }));
  check(`${ename}, with nothing moved: nothing holds, "${e.why}" shows, and his next key (k) acts`, !h1 && !h2 && says && !!now && now !== was, { h1, says, was, now, h2 });
  await page.endHold();
}

// D2: "while this page was opening" only in the quiet after the first
// paint; later the note names slk alone.
await reset();
await focusThread();
await reload();
await sleep(1200);
moves['another thread'].make({ by: '' });
await caughtUp();
await frames();
await sleep(100);
await page.key('k');
await sleep(150);
{
  const b = await page.banner();
  check('slk moves 1.2 s after the page loaded again: the banner says slk moved on its own, not that the page loaded again or was opening', (await held()) && b?.cause === 'moved' && b.part === 'thread' && b.head === 'different', b);
  await page.endHold();
}

// B7: text from an IME comes as a composition, with no keydown: each of
// its events is gated as a key is. In place it types. When slk moves the
// box to another thread (his keys no longer where he chose) before the
// composition, or in the middle of it (it began in place, more than the
// act's 100 ms before it ends), the keys hold (at the move: the box is
// where his keys are), the composition's events do not get past the hold,
// and nothing of it goes to slk.
const moveBox = async () => {
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: '', place: s.place });
  await caughtUp();
  await frames();
  await sleep(500);
};
for (const when of ['nothing moves', 'before it', 'in the middle of it']) {
  await reset();
  await page.click('#box');
  await sleep(150);
  if (when === 'before it') await moveBox();
  const n0 = s.posts.length;
  await page.cdp('Input.imeSetComposition', { text: 'hé', selectionStart: 2, selectionEnd: 2 });
  await sleep(150);
  if (when === 'in the middle of it') await moveBox();
  await page.cdp('Input.imeSetComposition', { text: 'héllo', selectionStart: 5, selectionEnd: 5 });
  await sleep(150);
  await page.cdp('Input.insertText', { text: 'héllo' });
  await sleep(400);
  const h = await held();
  const value = await js("document.getElementById('box').value");
  const drafts = s.posts.slice(n0).filter((p) => p.type === 'draft' && (p.text || '').includes('llo')).length;
  console.log('INFO', JSON.stringify({ when, held: h, value, drafts }));
  if (when === 'nothing moves') check('an IME\'s composition in place types into the box', !h && value === 'héllo', { held: h, value });
  else check(`an IME's composition (no keydown), slk moving the box ${when}: the keys hold, and no draft of it goes to slk`, h && !drafts, { held: h, value, drafts });
  await page.endHold();
}

// A composition slk's move cuts off (another thread by no one's request;
// the hold takes the cursor) leaves the box saving: he ends the hold,
// clicks the box and types "abc", and its draft goes to slk.
{
  await reset();
  await page.click('#box');
  await sleep(600);
  await page.cdp('Input.imeSetComposition', { text: 'hé', selectionStart: 2, selectionEnd: 2 });
  await sleep(80);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: '' });
  await caughtUp();
  await sleep(500);
  const h = await held();
  await page.endHold();
  await sleep(100);
  await page.click('#box');
  await sleep(100);
  const n0 = s.posts.length;
  await page.type('abc');
  await until(() => s.posts.slice(n0).some((p) => p.type === 'draft' && (p.text || '').includes('abc')), 3000);
  const drafts = s.posts.slice(n0).filter((p) => p.type === 'draft').map((p) => `${p.thread} ${JSON.stringify(p.text)}`);
  check('a composition slk\'s move cut off: what he types in the box after the hold is saved as its draft', h && drafts.some((d) => d.includes('abc')), { held: h, drafts });
  await page.endHold();
}

// B3: what choice hands out is frozen through, and a write through it
// changes nothing.
await reset();
await focusThread();
{
  const out = await js(`(() => {
    const c = choice.chosen();
    const frozen = [c, c.place, c.gen, c.sent, c.place.letters, slk.chosen(), slk.placeChosen()].every((o) => Object.isFrozen(o));
    const n = c.gen.n;
    try { slk.placeChosen().n = -1; } catch {}
    try { Object.assign(choice.chosen(), { gen: null }); } catch {}
    return { frozen, same: choice.chosen().gen?.n === n };
  })()`);
  check('choice.chosen(), its place, counter and requests, slk.chosen() and slk.placeChosen() are frozen, and a write through them changes nothing', out.frozen && out.same, out);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
