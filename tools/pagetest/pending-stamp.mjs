// pending-stamp: what the page does with the stamp of a change it made
// while that stamp is still pending (page.js, shownStamp, whenShown).
// Each cell holds the stamp pending with paint-held.mjs and sends its
// input inside that time.
//
//   scroll  the page scrolls the channel's stream by script (no wheel of
//           his: scriptScrolled) and measures it, its stamp pending; then
//           his wheel scrolls the stream up and brings in a message that
//           was out of view. His scroll is all the page knows of since
//           that measure (hisAlone), but a script scroll whose stamp has
//           not come scrolled the stream just now (scrolledAt): his press
//           on the message does nothing and says "The page moved. Click
//           again."
//   first   a new tab loads, slk's commits answered late. The first is
//           applied and the first paint asked for (paintFirst); then
//           slk's next commit, by no one, moves its place counter before
//           that paint's stamp comes. Where he chose is taken when the
//           stamp comes (choice.firstPaint): at the second commit's
//           counter, and nothing holds.
//
// Each cell reads the stamp just before its input and again just after it
// (scroll: the script scroll's stamp; first: firstPaintAt, and apart from
// it slk.seenPaint), each time with whether the hold is in force. Held,
// the stamp is pending; one that has come came from no frame, and fails
// the row as the page's fault, as do a script scroll with no stamp and
// no paint owed while the first paint's stamp is pending, each in its own
// words. A read with the hold not in force, or a step that did not come
// as staged, fails it as the test missed its moment.
// Both run under element timing and again with no 'element' entries (the
// frames clock): paint-held holds either. Invented content.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { page, js, state, s, until } from './layers/setup.mjs';
import { paintHeld } from './paint-held.mjs';

deadlineIn(300_000);
state.refuse = () => false;
const { hold: holdPaint, release: releasePaint } = paintHeld(js);
const missedIf = (pairs) => pairs.filter(([ok]) => !ok).map(([, what]) => `the test missed its moment: ${what}`)[0] || '';
// The hold in force: paint-held's sheet adopted and the frames' callbacks
// its own. A read gives it with each fact apart: { held, pending } and
// the scroll's stamp taken at all (stamped), or a paint owed (owed).
const HELD = '(!!window.__paintHeld && document.adoptedStyleSheets.includes(window.__paintHeld.sheet) && window.requestAnimationFrame !== window.__paintHeld.own)';
// The page's fault in a read made while the paint is held, in its words.
const heldFault = (x, stamp, when) => (!x.held ? '' : x.stamped === false ? `${stamp} was never taken, ${when}` : !x.pending ? `${stamp} came while no frame could show it, ${when}` : x.owed === false ? `no paint was owed while ${stamp} was pending, ${when}` : '');
const faultIn = (reads, stamp) => reads.map(([x, when]) => heldFault(x, stamp, when)).find(Boolean) || '';
const stream = "document.getElementById('chan-stream')";
const scrollPending = () => js(`({ held: ${HELD}, stamped: !!scriptScrolled.get(${stream}), pending: scriptScrolled.get(${stream})?.at === Infinity })`);
const firstPending = () => js(`({ held: ${HELD}, pending: firstPaintAt === Infinity, owed: !!slk.seenPaint() })`);
const fillers = Array.from({ length: 40 }, (_, i) => `<article class="msg" id="c-${100 + i}.0"><time class="time" title="Today">9:${String(i).padStart(2, '0')}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>Filler line ${i} about the dock.</p></div></div></article>`).join('');
// A point on the text of the first message wholly in the stream's view
// whose top is at least `below` px under the stream's, and for which
// slk.movedAt answers as asked (null: no record), or null.
const msgPoint = (below, unrecorded) => js(`(() => {
  const s = ${stream}.getBoundingClientRect();
  for (const m of ${stream}.querySelectorAll('article.msg')) {
    const b = m.getBoundingClientRect();
    if (b.top < s.top + ${below} || b.bottom > s.bottom || (${unrecorded} && slk.movedAt(m) !== null)) continue;
    const p = m.querySelector('.body p').getBoundingClientRect();
    return { id: m.id, xy: [Math.round(p.left + 20), Math.round((p.top + p.bottom) / 2)] };
  }
  return null;
})()`);
const TOASTS = `(() => {
  if (!window.__pressToasts) {
    window.__pressToasts = [];
    const own = slk.toast;
    slk.toast = function (text, kind) { window.__pressToasts.push(String(text)); return own.call(this, text, kind); };
  }
  return window.__pressToasts.length;
})()`;

async function scrollCell() {
  await page.cdp('Page.reload', {});
  await sleep(1200);
  await reset({ thread: true, w: 1440 });
  await page.endHold();
  state.extra = { channel: fillers };
  s.push('channel');
  if (!(await until(() => js("!!document.getElementById('c-139.0')"), 3000))) throw new Error('the fillers did not come in');
  await caughtUp();
  const rest = await msgPoint(0, false);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rest.xy[0], y: rest.xy[1] });
  await page.untilClickActs(rest.xy);
  await holdPaint();
  const r = {};
  await js(`(() => { window.__scrolled = false; ${stream}.addEventListener('scroll', () => { window.__scrolled = true; }, { once: true }); ${stream}.scrollTop -= 300; return 0; })()`);
  if (!(await until(() => js('window.__scrolled'), 2000))) throw new Error("the script scroll's event did not come");
  // The measure the scroll asked for waits on a held frame: a reader's
  // look measures now. Under element timing that measure's marker is a
  // change too, which a second look takes in.
  const on = await msgPoint(200, false);
  r.waits = [await js(`slk.clickWaits(${on.xy[0]}, ${on.xy[1]})`), await js(`slk.clickWaits(${on.xy[0]}, ${on.xy[1]})`)];
  r.st = [await js(`${stream}.scrollTop`)];
  r.beforeWheel = await scrollPending();
  const n0 = await js(TOASTS);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: rest.xy[0], y: rest.xy[1], deltaX: 0, deltaY: -240 });
  r.wheelTaken = await until(() => js('hisScroll'), 2000);
  r.st.push(await js(`${stream}.scrollTop`));
  r.afterWheel = await scrollPending();
  r.target = await msgPoint(0, true);
  if (!r.target) throw new Error('no message came into view by his wheel');
  r.hisAlone = await js('hisScroll && !changedSince');
  r.beforePress = await scrollPending();
  page.refusedPress('a press on a message his wheel brought into view just after a script scroll not yet on screen');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.target.xy[0], y: r.target.xy[1], button: 'left', clickCount: 1 });
  r.afterPress = await scrollPending();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.target.xy[0], y: r.target.xy[1], button: 'left', clickCount: 1 });
  r.toasts = await js(`window.__pressToasts.slice(${n0})`);
  r.selected = await js('slk.selected()?.el?.id || ""');
  await releasePaint();
  const reads = [r.beforeWheel, r.afterWheel, r.beforePress, r.afterPress];
  r.missed = missedIf([
    [reads.every((x) => x.held), 'the paint was not held at every read of the stamp'],
    [r.wheelTaken, 'his wheel was not taken as his scroll'],
    [r.hisAlone, 'something but his scroll asked for a measure before his press'],
  ]);
  r.fault = faultIn([
    [r.beforeWheel, 'before his wheel'],
    [r.afterWheel, 'during his wheel'],
    [r.beforePress, 'before his press'],
    [r.afterPress, 'at his press'],
  ], "the script scroll's stamp");
  return r;
}

async function firstCell() {
  // A new tab: a reload keeps the counter the tab chose last (kept), the
  // same whenever it is taken. What the tab kept goes as the new page
  // starts: the old one can still write it until it unloads.
  const { identifier } = await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "sessionStorage.removeItem('slk.place'); sessionStorage.removeItem('slk.hold');" });
  // slk's first answer comes late, so the paint is held before it.
  s.slowCommits = 1500;
  // The old page runs its beforeunload listener (stream.js) before the
  // reload goes: until the new one is there, slk is the old page's.
  await js('(window.__oldPage = true, 0)');
  await page.cdp('Page.reload', {});
  if (!(await until(() => js("!window.__oldPage && typeof slk !== 'undefined' && !!slk.seenPaint"), 3000))) throw new Error('the page did not load');
  await page.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  await holdPaint();
  const r = {};
  r.unapplied = await js('version === 0');
  s.slowCommits = 0;
  if (!(await until(() => js('version > 0 && firstPaintDue'), 4000))) throw new Error('the first commit was not applied');
  r.before = await firstPending();
  s.moved('channel');
  if (!(await until(() => js(`choice.counter()?.n === ${s.place}`), 3000))) throw new Error("slk's second commit was not applied");
  r.after = await firstPending();
  await releasePaint();
  if (!(await until(() => js('firstPaintAt !== Infinity'), 3000))) throw new Error("the first paint's stamp did not come after the release");
  r.end = await js('({ counter: choice.counter(), gen: choice.chosen()?.gen ?? null, holding: slk.holding(), cause: slk.holding() ? document.getElementById("held")?.dataset.cause || "" : "" })');
  r.missed = missedIf([
    [r.unapplied, 'the first commit came before the paint was held'],
    [r.before.held && r.after.held, 'the paint was not held at every read of the stamp'],
  ]);
  r.fault = faultIn([
    [r.before, "before slk's second commit"],
    [r.after, "with slk's second commit"],
  ], "the first paint's stamp");
  return r;
}

for (const clock of ['element timing', 'frames']) {
  if (clock === 'frames') {
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { value: Object.freeze(PerformanceObserver.supportedEntryTypes.filter((t) => t !== 'element')) });`,
    });
  }
  const f = await firstCell();
  const e = f.end;
  check(`first, by ${clock}: slk's commit that came between the first paint's ask and its stamp is in where he chose (chosen at its counter), and nothing holds${f.missed ? ': ' + f.missed : f.fault ? ': ' + f.fault : ''}`, !f.missed && !f.fault && JSON.stringify(e.gen) === JSON.stringify(e.counter) && !e.holding, f);
  const r = await scrollCell();
  check(`scroll, by ${clock}: a press on a message his wheel brought into view just after a script scroll not yet on screen does nothing and says "The page moved. Click again."${r.missed ? ': ' + r.missed : r.fault ? ': ' + r.fault : ''}`, !r.missed && !r.fault && r.toasts.includes('The page moved. Click again.') && r.selected !== r.target.id, r);
}
done();
