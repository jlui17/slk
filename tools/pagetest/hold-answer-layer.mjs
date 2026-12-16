// A layer slk's answer to his request opens (more.js: x's question, and
// the More menu's list when c, L, O or Alt+O find several) is what he
// asked for (page.js, declared: 'about the message'), and not where his
// keys land. Before the page painted it, his key and his press hold with
// "The page had not shown slk's answer to your request yet.", nothing is
// sent (a y typed ahead never answers a question he has not seen), and
// after the hold ends the layer has the cursor. After the paint, his key
// acts in the layer. The same answer that also opens a layer about no
// message he named (an app's form) holds naming it, as any part his
// request did not declare.
import fs from 'node:fs';
import { check, done, deadlineIn, sleep, fixture } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { page, js, state, s, sel, isOpen, until } from './layers/setup.mjs';
import { paintHeld } from './paint-held.mjs';

deadlineIn(900_000);
state.refuse = () => false;
const formHTML = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const notShown = "Keys held · The page had not shown slk's answer to your request yet.";
const MSG = 'c-6.0'; // his own message, with one link preview (layers/setup.mjs)
// lists: what slk's answer lists beside the preview, for the opener.
const openers = [
  { name: 'x (its question)', key: ['x'], layer: 'remove-preview', lists: {}, act: 'y', acted: 'remove-preview' },
  { name: 'c (several pieces)', key: ['c'], layer: 'more', lists: { pieces: 2 }, act: 'j' },
  // Who reacted lists people, with nothing to choose (its arrows scroll):
  // his Esc acts there (it closes the list, or goes back to the menu).
  { name: 'L (who reacted)', key: ['L'], layer: 'more', lists: { reacted: 2 }, act: 'Escape', closes: true },
  { name: 'O (several links)', key: ['O'], layer: 'more', lists: { links: 2 }, act: 'j' },
  { name: 'Alt+O (several links)', key: ['o', { alt: true }], layer: 'more', lists: { links: 2 }, act: 'j' },
];
const li = {
  pieces: (i) => `<li data-kind="code" data-text="make build-${i}" data-detail="">make build-${i}</li>`,
  links: (i) => `<li data-url="https://docs.example/page-${i}">docs.example/page-${i}</li>`,
  reacted: (i) => `<li data-emoji="${['eyes', 'tada'][i]}" data-count="1"><i>${['Ana Ruiz', 'Lee Park'][i]}</i></li>`,
};
const moreWith = (lists) => () => {
  const a = state.more;
  if (!a) return '';
  const ul = (k) => `<ul class="${k}">${Array.from({ length: lists[k] || 0 }, (_, i) => li[k](i)).join('')}</ul>`;
  const previews = a.ts === '6.0' ? '<li data-preview="1" data-url="https://notes.example/r12">Release 12</li>' : '';
  return `<div data-id="${a.id}" data-message="${a.ts}" data-pieces="d1" data-tab="true" data-pane="true" data-own="true">${ul('pieces')}${ul('links')}${ul('reacted')}<ul class="previews">${previews}</ul></div>`;
};
const { hold: holdPaint, release: releasePaint, owed: paintOwed } = paintHeld(js);
const missedOwed = 'the test missed its moment: no paint was owed when the input was sent';
const banner = () => js("slk.holding() ? document.getElementById('held')?.dataset.text || '' : ''");
const quiet = new Set(['look', 'draft', 'draft-preview', 'seen', 'read', 'typing', 'older', 'message-more']);
const sentSince = (n) => s.posts.slice(n).map((p) => p.type).filter((t) => !quiet.has(t));
const cursorInLayer = (name) => js(`slk.layers.some((l) => l.name === ${JSON.stringify(name)} && l.open()) && slk.top()?.name === ${JSON.stringify(name)} && !!slk.top().el?.()?.contains(document.activeElement)`);
// Where his keys are in the layer: the row the cursor is on (keyboardAt's focus).
const focusId = () => js('JSON.stringify(JSON.parse(slk.keyboardAt())[1])');

// open sends his opener, then, with the page's paint held when unpainted
// (paint-held.mjs), has slk answer it (with an app's form too when
// alsoForm): the layer is open in the page, and its paint is owed until
// releasePaint. A cell before the paint reads that a paint is owed just
// before its input and again just after it, both while held.
async function open(o, { unpainted, alsoForm = false }) {
  await page.cdp('Page.reload', {});
  await sleep(1200);
  await reset({ thread: true, w: 1440 });
  await page.endHold();
  state.parts = { ...state.parts, more: moreWith(o.lists) };
  let req = null;
  state.answer = (b) => {
    if (b.type !== 'message-more') return false;
    req = b;
    return true;
  };
  await sel(MSG);
  await page.endHold();
  const n0 = s.posts.length;
  await page.key(o.key[0], o.key[1] || {});
  await until(() => !!req, 3000);
  state.answer = null;
  if (!req) return { opened: false, n0 };
  if (unpainted) await holdPaint();
  state.more = { id: req.id, ts: req.message };
  state.outcomes.push([req.id, 'done']);
  if (alsoForm) state.form = formHTML;
  s.push('more', ...(alsoForm ? ['form'] : []), 'outcomes', { by: req.id });
  const opened = await until(() => isOpen(o.layer), 3000);
  await caughtUp();
  await sleep(100);
  return { opened, n0 };
}

const bad = [];
let cells = 0;
for (const o of openers) {
  // A key before the paint: held, the true cause, nothing sent; after the
  // hold, the layer has the cursor.
  for (const by of ['key', 'press']) {
    const { opened, n0 } = await open(o, { unpainted: true });
    const cell = `${o.name} | his ${by} before the paint`;
    cells++;
    if (!opened) {
      bad.push([cell, `the ${o.layer} did not open`]);
      await releasePaint();
      continue;
    }
    const due = await paintOwed();
    if (by === 'key') await page.key(o.act, { unseen: true });
    else {
      // A message's text in view: the press is held at its start, before
      // the page painted the layer.
      const xy = await js("(() => { const top = document.querySelector('#col-chan .stream').getBoundingClientRect().top; const p = [...document.querySelectorAll('#col-chan .stream-in article.msg .body p')].find((p) => p.getBoundingClientRect().top >= top + 4); const r = p.getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + 6)]; })()");
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
      page.refusedPress('a press before the page painted the layer holds at its start');
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
    }
    const dueAfter = await paintOwed();
    await sleep(150);
    const held = await js('slk.holding()');
    const b = await banner();
    await releasePaint();
    await sleep(200);
    const sent = sentSince(n0);
    const why = [];
    if (!due || !dueAfter) why.push(missedOwed);
    if (!held) why.push('not held');
    else if (!b.startsWith(notShown)) why.push(`the banner says ${JSON.stringify(b.slice(0, 120))}`);
    if (sent.length) why.push(`sent ${JSON.stringify(sent)}`);
    if (held) {
      await page.endHold();
      if (!(await cursorInLayer(o.layer))) why.push(`after the hold the ${o.layer} is ${(await isOpen(o.layer)) ? 'open without the cursor' : 'closed'}`);
      if (sentSince(n0).length) why.push(`after the hold, sent ${JSON.stringify(sentSince(n0))}`);
    }
    console.log('CELL', cell, why.length ? why.join('; ') : 'ok');
    if (why.length) bad.push([cell, ...why]);
  }
  // After the paint: his key acts in the layer.
  {
    const { opened, n0 } = await open(o, { unpainted: false });
    const cell = `${o.name} | his key after the paint`;
    cells++;
    await page.seen();
    const before = await focusId();
    const inBefore = opened && (await cursorInLayer(o.layer));
    await page.key(o.act);
    await sleep(300);
    await caughtUp();
    const why = [];
    if (!opened || !inBefore) why.push(`the ${o.layer} ${opened ? 'did not have the cursor' : 'did not open'}`);
    if (await js('slk.holding()')) why.push(`held: ${(await banner()).slice(0, 120)}`);
    if (o.closes) {
      if ((await isOpen(o.layer)) && (await focusId()) === before) why.push(`${o.act} did nothing in the ${o.layer}`);
    } else if (o.acted) {
      if (!sentSince(n0).includes(o.acted)) why.push(`${o.act} did not send ${o.acted}: sent ${JSON.stringify(sentSince(n0))}`);
    } else if (!(await cursorInLayer(o.layer)) || (await focusId()) === before) why.push(`${o.act} did not move in the ${o.layer}`);
    console.log('CELL', cell, why.length ? why.join('; ') : 'ok');
    if (why.length) bad.push([cell, ...why]);
    await page.endHold();
  }
}
// The answer that also opens a layer about no message he named: beyond.
{
  const o = openers[0];
  const { opened } = await open(o, { unpainted: true, alsoForm: true });
  cells++;
  const due = await paintOwed();
  await page.key('j', { unseen: true });
  const dueAfter = await paintOwed();
  await sleep(150);
  const b = await banner();
  await releasePaint();
  const cell = `${o.name} | the same answer also opens an app's form | his key before the paint`;
  // The form is on top when the answer's question would open, so it does
  // not (more.js, withInfo): read, not judged.
  console.log('INFO the question opened under the form:', opened);
  const why = [];
  if (!due || !dueAfter) why.push(missedOwed);
  if (!b.includes('Your request also changed the form.')) why.push(`the banner says ${JSON.stringify(b.slice(0, 160))}`);
  console.log('CELL', cell, why.length ? why.join('; ') : 'ok');
  if (why.length) bad.push([cell, ...why]);
  await page.endHold();
  state.answer = null;
  state.form = '';
}
check(`a layer slk's answer to his request opens (x's question; c, L, O, Alt+O listing several): before its paint his key and his press hold saying the page had not shown slk's answer to his request, nothing is sent, and the layer has the cursor after; after the paint his key acts in it; the answer that also opens an app's form holds naming the form (${cells} cells)`, !bad.length && cells === openers.length * 3 + 1, bad);

// paint-held itself (paint-held.mjs), as the cells above use it: with the
// paint held and the browser's frames going on, the paint slk's answer
// owes stays owed (slk.seenPaint unsettled, paintDue) for HELD_MS; after
// the release its stamp comes, not before the release. Then the same with
// the page loaded without element timing, where the stamp comes by frames
// (page.js, whenShown's fallback); that load stays for the rest of the
// file, so these cells come last.
const HELD_MS = 600;
async function heldTry(clock) {
  const { opened } = await open(openers[0], { unpainted: true });
  const r = { clock, opened, owedAtStart: await paintOwed() };
  await sleep(HELD_MS);
  const [owed, due] = await js('[!!slk.seenPaint(), paintDue]');
  r.owedAfterHold = owed && due;
  const releasedAt = await releasePaint();
  const came = await js('(async () => { const p = slk.seenPaint(); if (p) await Promise.race([p, new Promise((t) => setTimeout(t, 3000))]); return { owed: !!slk.seenPaint(), paintAt }; })()');
  r.cameAfterRelease = !came.owed;
  r.stampLessRelease = Math.round((came.paintAt - releasedAt) * 10) / 10;
  r.ok = r.opened && r.owedAtStart && r.owedAfterHold && r.cameAfterRelease && r.stampLessRelease >= 0;
  await page.endHold();
  return r;
}
for (const clock of ['element timing', 'frames']) {
  if (clock === 'frames') {
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { value: Object.freeze(PerformanceObserver.supportedEntryTypes.filter((t) => t !== 'element')) });`,
    });
  }
  const tries = [await heldTry(clock), await heldTry(clock)];
  console.log(`INFO paint held, ${clock}:`, JSON.stringify(tries));
  check(`paint-held, by ${clock}: while the paint is held a paint slk's answer owes stays owed for ${HELD_MS} ms, and after the release its stamp comes, not before the release (${tries.length} tries)`, tries.every((r) => r.ok), tries);
}
done();
