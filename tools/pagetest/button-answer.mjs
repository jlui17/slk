// An app's answer to a press of its button (fixture/button): he presses a
// button of a message, Slack takes the press, and the app draws the
// message again without that button. The press shows on the button at
// once and until that answer, and the answer holds nothing: his keys go
// to the message he pressed in. What still holds is walked beside it. Run on lib.mjs's stub and headless
// Chrome; every app, person and message is invented.
//
//   node tools/pagetest/button-answer.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';
import { paintHeld } from './paint/held.mjs';

const parts = {};
for (const n of ['head', 'thread', 'box', 'links']) parts[n] = fs.readFileSync(fixture('button', `${n}.html`), 'utf8');
const asDrawn = parts.thread;
const state = { outcomes: [] };
const part = (n) => (n === 'outcomes' ? '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>' : parts[n]);
const versions = {};
const posts = [];
const served = ['head', 'thread', 'box', 'outcomes', 'links'];
function outcome(id, st, why = '') {
  const i = state.outcomes.findIndex((o) => o[0] === id);
  if (i >= 0) state.outcomes[i] = [id, st, why];
  else state.outcomes.push([id, st, why]);
  slk.push('outcomes');
}

const slk = await stub({
  part: (n) => (served.includes(n) ? part(n) : undefined),
  versions, parts: served,
  answersMovers: true, // a press settles as the check says, as Slack answers it
  action: (b, res) => {
    posts.push(b);
    res.statusCode = 202;
    res.end();
  },
});

const tab = await browser({ width: 1280, height: 900 });
const { js, key, click, consoleLines } = tab;
const last = () => posts[posts.length - 1] || {};
const P = '1764927660.000100'; // the app's card: Hold, Ship it (asks first), Release notes (a link)
const L = '1764928680.000100'; // a person's message under it
const E = '1764930600.000100'; // an ephemeral with two plain buttons
const sel = (ts) => `#m-${ts.replace('.', '\\.')}`;
const btn = (ts, i) => `${sel(ts)} button.press[data-index="${i}"]`;
const buttonsOf = (html) => /<div class="buttons">.*?<\/div>/.exec(html)[0];
const articleOf = (html, ts) => new RegExp(`<article class="msg[^"]*" id="m-${ts}".*?</article>`).exec(html)[0];
// The app's two answers, both an update of P by Slack's event, a commit
// of no request: the buttons gone for a line, and Hold drawn as another
// button.
const answers = {
  gone: () => asDrawn.replace(buttonsOf(asDrawn), '<div class="bk"><p>Marta Quill put release 4.2 on hold.</p></div>'),
  changed: () => asDrawn.replace(buttonsOf(asDrawn), '<div class="buttons"><button type="button" class="btn press" data-index="0" data-block="b1" data-action="release" data-drawn="77aa51c09d1e6b02">Take the hold off</button></div>'),
  // The ephemeral goes, as one does once its button is pressed.
  dismissed: () => asDrawn.replace(articleOf(asDrawn, E), ''),
  // The card's buttons and the ephemeral's go in one commit.
  both: () => answers.gone().replace(buttonsOf(articleOf(asDrawn, E)), ''),
  // The card draws itself again with the same buttons (a line added).
  ticked: () => asDrawn.replace(buttonsOf(asDrawn), '<div class="bk"><p>Checks ran again: all passed.</p></div>' + buttonsOf(asDrawn)),
  // The buttons gone, and the column showing another thread.
  elsewhere: () => answers.gone().replace('data-thread="C1/1764927660.000100"', 'data-thread="C1/1764920000.000100"'),
};
const where = () => js(`(() => { const k = JSON.parse(slk.keyboardAt())[1]; const f = document.activeElement; return { part: k.part, at: k.at, focus: f === document.body ? 'body' : f.matches('button.press') ? f.closest('article').id + '#' + f.dataset.index : f.tagName, selected: document.querySelector('.msg.sel')?.id || '' }; })()`);
const held = () => js('slk.holding()');
const sign = (ts, i) => js(`(() => { const b = document.querySelector(${JSON.stringify(btn(ts, i))}); return b && { text: b.textContent, waiting: b.classList.contains('waiting'), aria: b.getAttribute('aria-disabled') }; })()`);
const selected = () => js("document.querySelector('article.msg.sel')?.id || ''");
const { hold: holdPaint, release: releasePaint, owed: paintOwed } = paintHeld(js);
const caught = async () => { for (let i = 0; i < 150 && !(await js(`[...slk.parts].every(([n, p]) => !(n in ${JSON.stringify(versions)}) || p.seen >= ${JSON.stringify(versions)}[n])`)); i++) await sleep(20); };
const noteOf = (ts) => js(`(() => { const n = document.querySelector('${sel(ts).replace(/\\/g, '\\\\')} .note'); return n && n.dataset.kind + ': ' + n.textContent; })()`);

// fresh puts the thread back as the fixture draws it, on a page opened as
// a new tab opens it (nothing kept of the last one, so no hold for a
// reload): no press, hold or note of the last row is left.
async function fresh() {
  parts.thread = asDrawn;
  state.outcomes = [];
  slk.push('thread', 'outcomes');
  await js('sessionStorage.clear()');
  await tab.open(slk.url);
  await tab.seen();
}

// pressed presses Hold as `by` says, then plays slk and the app: the press
// pending at 50 ms, done at 400 ms, and the app's answer `after` ms after
// the press. Its result is what the page shows 400 ms after the answer.
async function pressed(by, answer, { after = 800, doneAt = 400, of = P, index = 0, moved = false } = {}) {
  await fresh();
  const n = posts.length;
  if (by === 'click') await click(btn(of, index));
  else {
    await click(`${sel(of)} .body p`);
    await key('b');
    await key('Enter');
  }
  const t0 = Date.now();
  for (let i = 0; i < 100 && posts.length === n; i++) await sleep(10);
  const id = last().id;
  const at = async (ms) => { const w = t0 + ms - Date.now(); if (w > 0) await sleep(w); };
  await at(50);
  outcome(id, 'pending');
  const before = await where();
  if (doneAt < after) {
    await at(doneAt);
    outcome(id, 'done');
  }
  await at(after - 50);
  const signBefore = await sign(of, index);
  await at(after);
  parts.thread = answers[answer]();
  if (moved) slk.moved('thread');
  else slk.push('thread');
  if (doneAt >= after) {
    await at(doneAt);
    outcome(id, 'done');
  }
  await sleep(400);
  return { sent: posts.length - n, before, signBefore, held: await held(), banner: await tab.banner(), where: await where() };
}

await tab.open(slk.url);
await tab.seen();

// ---------- the press shows at once ----------
for (const by of ['click', 'key']) {
  await fresh();
  // The sign as the press's own event leaves the button, and at the first
  // frame after it, with the time from the event to that frame.
  const ev = by === 'click' ? 'click' : 'keydown';
  await js(`(window.__sign = null, addEventListener(${JSON.stringify(ev)}, function f(e) { const b = e.target.closest?.('button.press'); if (!b || (e.type === 'keydown' && e.key !== 'Enter')) return; removeEventListener(e.type, f); const s = window.__sign = { task: b.classList.contains('waiting') && (b.querySelector('.busy')?.textContent || ''), frame: null, ms: null }; requestAnimationFrame(() => { s.frame = b.classList.contains('waiting'); s.ms = Math.round(performance.now() - e.timeStamp); }); }), 0)`);
  const n = posts.length;
  if (by === 'click') await click(btn(P, 0));
  else {
    await click(`${sel(P)} .body p`);
    await key('b');
    await key('Enter');
  }
  await sleep(100);
  const s = await js('window.__sign');
  // The time is listed, not judged: the first frame comes late on a busy
  // machine, and the word is on the button before the event ends.
  console.log(`INFO ${by}: the first frame came ${s?.ms} ms after the press's event`);
  check(`a press of Hold by ${by} says Sending on it before the press's own event ends, and in the first frame after it, with no word from slk yet`, s?.task === 'Sending' && s.frame === true && posts.length === n + 1, s);
  if (by === 'key') continue;
  await click(btn(P, 0));
  await sleep(250);
  check('a second click on Hold before slk said where the press stands sends nothing', posts.length === n + 1, posts.length - n);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(300);
  check('once Slack took the press, Hold still says Sending: the app has not answered', JSON.stringify(await sign(P, 0)) === JSON.stringify({ text: 'HoldSending', waiting: true, aria: null }), await sign(P, 0));
  // Slack's app takes a second press once it took the first; so does the
  // page, as before.
  await click(btn(P, 0));
  await sleep(250);
  check('... and takes a press again, as it did: a second press goes to slk', posts.length === n + 2 && JSON.stringify(await sign(P, 0)) === JSON.stringify({ text: 'HoldSending', waiting: true, aria: 'true' }), [posts.length - n, await sign(P, 0)]);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(150);
  parts.thread = answers.changed();
  slk.push('thread');
  await sleep(300);
  check('the app draws the message again: the word is gone, its button takes a press, and nothing holds', JSON.stringify(await sign(P, 0)) === JSON.stringify({ text: 'Take the hold off', waiting: false, aria: null }) && (await noteOf(P)) === null && !(await held()), [await sign(P, 0), await noteOf(P), await held()]);
}

// ---------- his own press, then the app's answer ----------
for (const by of ['click', 'key']) {
  for (const answer of ['gone', 'changed']) {
    const r = await pressed(by, answer);
    console.log(`${by}, ${answer}: ` + JSON.stringify({ before: r.before, held: r.held, banner: r.banner && { cause: r.banner.cause, head: r.banner.head, part: r.banner.part, target: r.banner.target }, where: r.where }));
    check(`a press of Hold by ${by}, then the app's answer 800 ms later (${answer === 'gone' ? 'the buttons gone' : 'Hold drawn as another button'}): no hold, and his keys are on the message he pressed in`,
      r.sent === 1 && r.before.focus === `m-${P}#0` && r.signBefore?.text === 'HoldSending' && !r.held && r.banner === null && r.where.part === 'thread' && r.where.selected === `m-${P}` && r.where.focus === 'body', r);
  }
}
{
  // The app's answer before slk's word that Slack took the press.
  const r = await pressed('key', 'gone', { after: 300, doneAt: 500 });
  check('the app\'s answer comes before slk says Slack took the press: no hold either, and his keys are on the message', !r.held && r.banner === null && r.where.selected === `m-${P}` && r.where.focus === 'body', r);
  // His next key acts there.
  await key('j');
  check('... and his next key acts from it: j selects the message under it', (await where()).selected === `m-${L}` && !(await held()), await where());
}
{
  // An ephemeral goes once its button is pressed: the message he pressed
  // in is gone, and his keys are on the page's selection in its thread.
  const r = await pressed('click', 'dismissed', { of: E, index: 1 });
  console.log('the ephemeral dismissed: ' + JSON.stringify({ before: r.before, held: r.held, where: r.where }));
  check('a press of Do nothing, then the app takes its message away: no hold, and his keys are in the same thread', r.sent === 1 && !r.held && r.banner === null && r.where.part === 'thread' && r.where.focus === 'body' && r.where.selected !== `m-${E}`, r);
}

// ---------- a press slk refuses ----------
{
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(100);
  outcome(last().id, 'refused', 'The buttons on this message changed since the page drew them, so nothing was pressed. Look at them again.');
  await sleep(400);
  const w = await where();
  check('a press slk refuses says why under the message, holds nothing, and leaves his keys on the button, which takes a press again', (await noteOf(P))?.startsWith('refused: The buttons on this message changed') && !(await held()) && w.focus === `m-${P}#0` && JSON.stringify(await sign(P, 0)) === JSON.stringify({ text: 'Hold', waiting: false, aria: null }) && !(await sign(P, 1)).waiting, [await noteOf(P), await held(), w, await sign(P, 0)]);
}

// ---------- slk's word after the message was drawn again ----------
{
  // The app's change reaches the page before slk's word on the press, and
  // slk then refuses the press (the buttons it names are old): the
  // refusal is said under the message.
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(30);
  parts.thread = answers.gone();
  slk.push('thread');
  await sleep(100);
  outcome(last().id, 'refused', 'The buttons on this message changed since the page drew them, so nothing was pressed. Look at them again.');
  await sleep(500);
  check('the message is drawn again before slk has said anything of the press, and slk then refuses it: the refusal shows under the message', (await noteOf(P)) === 'refused: The buttons on this message changed since the page drew them, so nothing was pressed. Look at them again.', [await noteOf(P), await held()]);
  if (await held()) await tab.endHold();
}
{
  // The card draws itself again with the same buttons while slk waits for
  // Slack: the press is still on its way, and Slack's failure is said.
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(50);
  outcome(last().id, 'pending');
  await sleep(100);
  parts.thread = answers.ticked();
  slk.push('thread');
  await sleep(300);
  const during = [await sign(P, 0), await held()];
  check('the card is drawn again with the same buttons while slk waits for Slack: Hold still says Sending and takes no second press, and nothing holds', JSON.stringify(during) === JSON.stringify([{ text: 'HoldSending', waiting: true, aria: 'true' }, false]), during);
  outcome(last().id, 'failed', 'Slack did not take the press of Hold (timeout).');
  await sleep(500);
  check('... and Slack\'s failure then shows under the message, with the word gone', (await noteOf(P)) === 'failed: Slack did not take the press of Hold (timeout).' && !(await sign(P, 0)).waiting, [await noteOf(P), await sign(P, 0)]);
  if (await held()) await tab.endHold();
}
{
  // The same, and Slack takes the press: the word goes at slk's done, the
  // card having been drawn again since the press.
  await fresh();
  await click(btn(P, 0));
  await sleep(50);
  outcome(last().id, 'pending');
  await sleep(100);
  parts.thread = answers.ticked();
  slk.push('thread');
  await sleep(200);
  outcome(last().id, 'done');
  await sleep(300);
  check('... and when Slack takes the press, the word goes at slk\'s done with no line: the card was drawn again since the press', JSON.stringify(await sign(P, 0)) === JSON.stringify({ text: 'Hold', waiting: false, aria: null }) && (await noteOf(P)) === null && !(await held()), [await sign(P, 0), await noteOf(P), await held()]);
}

// ---------- a second press once Slack took the first ----------
{
  // As Slack's app: once Slack took the press, the message's buttons take
  // a press again, the pressed one (above) and its siblings, while the
  // first still says Sending; the word goes to the newer press, the one
  // the app answers next. Stated so that a change is a decision.
  await fresh();
  const n = posts.length;
  await click(btn(E, 0));
  for (let i = 0; i < 100 && posts.length === n; i++) await sleep(10);
  const first = last().id;
  await sleep(50);
  outcome(first, 'pending');
  await sleep(200);
  outcome(first, 'done');
  await sleep(400);
  const before = await sign(E, 0);
  await click(btn(E, 1));
  await sleep(300);
  const signs = [await sign(E, 0), await sign(E, 1)];
  check('once Slack took a press of Add them, its sibling Do nothing takes a press while Add them still says Sending: two presses went to slk, and the word is on Do nothing alone', before.text === 'Add themSending' && posts.length === n + 2 && last().index === 1 && signs[0].text === 'Add them' && signs[1].text === 'Do nothingSending', [before, posts.length - n, last().index, signs]);
}

// ---------- what still holds ----------
{
  // A key pressed before the page painted the app's answer: the answer
  // itself holds nothing, and the key holds, as after any commit by no
  // request that moved his keys.
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(300);
  await holdPaint();
  parts.thread = answers.gone();
  slk.push('thread');
  await caught();
  const before = [await held(), await paintOwed()];
  await key('j', { unseen: true });
  const owed = await paintOwed();
  await releasePaint();
  await sleep(400);
  const b = await tab.banner();
  console.log('a key before the answer\'s paint: ' + JSON.stringify({ before, owed, held: await held(), cause: b?.cause, selected: await selected() }));
  check('a key pressed before the page painted the app\'s answer holds, and acts on nothing: j selects no other message', before[0] === false && before[1] === true && owed === true && (await held()) && (await selected()) === `m-${P}`, [before, owed, await held(), b?.cause, await selected()]);
  await tab.endHold();
}
{
  // A hold already stands when the answer comes (slk moved its place
  // after his press): the gate would not have let an input act just
  // before the answer, so it is not taken as his (condition 7).
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(300);
  slk.moved('head');
  await sleep(400);
  const first = [await held(), (await tab.banner())?.cause];
  parts.thread = answers.gone();
  slk.push('thread');
  await sleep(400);
  check('slk moved its place after his press and the page holds; the app\'s answer then comes under that hold: the page still holds', first[0] === true && (await held()), [first, await held(), (await tab.banner())?.cause]);
  await tab.endHold();
}
{
  // The commit that takes the buttons shows another thread in the column
  // while naming slk's counter as unmoved. slk sends no such commit (its
  // counter moves when its place does); the page's own clause holds it
  // (condition 8).
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(300);
  parts.thread = answers.elsewhere();
  slk.push('thread', { place: slk.place });
  await sleep(400);
  const b = await tab.banner();
  check('the buttons go in a commit that shows another thread in the column with slk\'s counter unmoved: the page holds', (await held()) && !!b, [await held(), b?.cause, b?.head]);
  await tab.endHold();
}
{
  // Where W9 declines, the page has already selected the message he
  // pressed in: with another message selected when he clicked Hold, the
  // hold stands with the app's message selected.
  await fresh();
  await click(`${sel(L)} .body p`);
  const was = await selected();
  const n = posts.length;
  await click(btn(P, 0));
  for (let i = 0; i < 100 && posts.length === n; i++) await sleep(10);
  await sleep(50);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(300);
  parts.thread = answers.gone();
  slk.moved('thread');
  await sleep(400);
  const b = await tab.banner();
  check('he clicked Hold with another message selected, and slk\'s place moves in the answer\'s commit: the page holds, with the app\'s message selected', was === `m-${L}` && (await held()) && b?.cause === 'moved' && (await selected()) === `m-${P}`, [was, await held(), b?.cause, await selected()]);
  await tab.endHold();
}
{
  // An update of the message with no press of his: his keys are on Hold
  // (b), and the app takes the buttons away.
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await sleep(600);
  parts.thread = answers.gone();
  slk.push('thread');
  await sleep(400);
  const b = await tab.banner();
  check('the app takes the buttons away under his keys with no press of his: the page holds, as before', (await held()) && b?.cause === 'moved', [await held(), b]);
  await tab.endHold();
}
{
  // A press of his that is not the last thing he did: he pressed, then
  // put his keys on another button, and that one goes.
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(250);
  // (A key before slk's done does nothing: his keys wait for it.)
  await key('ArrowRight');
  const on = await where();
  await sleep(300);
  parts.thread = answers.gone();
  slk.push('thread');
  await sleep(400);
  const b = await tab.banner();
  check('he pressed Hold and then moved his keys to Ship it, and the buttons go: the page holds', on.focus === `m-${P}#1` && (await held()) && b?.cause === 'moved', [on, await held(), b]);
  await tab.endHold();
}
{
  // Another message's buttons, under his keys, go in the commit that
  // answers his press: he pressed Hold, then put his keys on the
  // ephemeral's first button.
  await fresh();
  await click(btn(P, 0));
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(150);
  outcome(last().id, 'done');
  await sleep(250);
  await click(`${sel(E)} .body p`);
  await key('b');
  const on = await where();
  await sleep(300);
  parts.thread = answers.both();
  slk.push('thread');
  await sleep(400);
  const b = await tab.banner();
  check('the answer to his press of Hold comes with another message\'s buttons gone from under his keys: the page holds', on.focus === `m-${E}#0` && (await held()) && b?.cause === 'moved', [on, await held(), b]);
  await tab.endHold();
}
{
  // slk's place moves in the commit that takes the buttons away.
  const r = await pressed('key', 'gone', { moved: true });
  check('slk\'s place moves in the commit that takes the buttons away: the page holds', r.held && r.banner?.cause === 'moved', r);
  await tab.endHold();
}

// ---------- the app changes nothing ----------
{
  // Slack took the press and the app left the message as it was: after
  // 10 s the word comes off, and nothing is said. An answer later than
  // that is no answer to his press: it holds.
  await fresh();
  await click(`${sel(P)} .body p`);
  await key('b');
  await key('Enter');
  const t0 = Date.now();
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(200);
  outcome(last().id, 'done');
  await sleep(9000 - (Date.now() - t0));
  check('9 s after the press, with no change of the message, Hold still says Sending', (await sign(P, 0)).text === 'HoldSending' && (await noteOf(P)) === null, [await sign(P, 0), await noteOf(P)]);
  await sleep(10300 - (Date.now() - t0));
  const w = await where();
  check('10 s after it the word is gone, with no line under the message, nothing held and his keys still on Hold', JSON.stringify([await sign(P, 0), await sign(P, 1)]) === JSON.stringify([{ text: 'Hold', waiting: false, aria: null }, { text: 'Ship it', waiting: false, aria: null }]) && (await noteOf(P)) === null && !(await held()) && w.focus === `m-${P}#0`, [await sign(P, 0), await sign(P, 1), await noteOf(P), await held(), w]);
  parts.thread = answers.gone();
  slk.push('thread');
  await sleep(400);
  const b = await tab.banner();
  check('the buttons go later than 10 s after his press: the page holds', (await held()) && b?.cause === 'moved', [await held(), b]);
  await tab.endHold();
}
{
  // slk never says where the press stands.
  await fresh();
  await click(btn(P, 0));
  await sleep(10400);
  check('slk says nothing of the press for 10 s: Hold takes a press again, and a line under the message says slk has not said', !(await sign(P, 0)).waiting && (await noteOf(P)) === 'failed: slk has not said whether Slack took the press of Hold. Check the message before you press it again.', [await sign(P, 0), await noteOf(P)]);
}
{
  // slk still waits for Slack at 10 s: the press stays on its way until
  // slk settles it.
  await fresh();
  await click(btn(P, 0));
  await sleep(100);
  outcome(last().id, 'pending');
  await sleep(10300);
  check('slk still waits for Slack 10 s after the press: Hold still says Sending, and nothing is said', (await sign(P, 0)).text === 'HoldSending' && (await noteOf(P)) === null, [await sign(P, 0), await noteOf(P)]);
  outcome(last().id, 'failed', 'Slack did not take the press of Hold (timeout).');
  await sleep(300);
  check('... and slk\'s failure then shows under the message, with the buttons back', !(await sign(P, 0)).waiting && (await noteOf(P)) === 'failed: Slack did not take the press of Hold (timeout).', [await sign(P, 0), await noteOf(P)]);
}

const errors = consoleLines.filter((l) => !/404 \(Not Found\)/.test(l) && !/ERR_NAME_NOT_RESOLVED/.test(l));
check('no script errors', errors.length === 0, consoleLines);
done();
