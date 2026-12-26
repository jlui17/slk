// The still-clock checks: the still rule's clock (page.js, whenShown) is never
// earlier than the moment the reader could first see a move. Each cell
// times its presses by its own clocks, never by the page's stamp: when
// the test made the change (performance.now() in the task that made it),
// and when Chrome showed it (the presentationTime element timing gives
// for a line of text the change adds). The change adds that line above
// the mention's text, so the mention moves down under a pointer that
// comes to rest on it:
//
//   natural    the change in a task of its own;
//   task-150   the change at the end of a 150 ms task (the frame that
//              paints it can begin before the change was made);
//   task-50    the same with a 50 ms task;
//   load-150   the change in an image's load handler that then runs on
//              for 150 ms.
//
// In each try one press comes 300, 350, 380 or 395 ms after the change,
// fewer than 400 ms after its paint: it must be refused, with the toast
// and nothing sent. A second press, a new act 6 px aside, comes at the
// paint + 400 + OVER ms: it must act (the mention's channel asked for).
// OVER is the over-hold this file accepts: a correct click acts by then.
// A try whose press the test could not place in its window is "the test
// missed its moment"; a cell whose every try missed fails.
//
// Four checks run these parts side by side, each on a page of its own
// (PARTS), as they took 8 minutes one after another:
//
//   still-clock            natural, task-50 and hidden
//   still-clock-busy       task-150 and load-150
//   still-clock-stamp      compare
//   still-clock-over-hold  over-hold
//
// hidden: the page behind another tab, the change made there, the page
// shown again: a press at once is refused, and one at the paint + 400 +
// OVER acts. (It passes too with a pending stamp read as long ago: what
// refuses that press is not found. The early presses above are what fail
// then.)
//
// compare: the page's stamp for a move (slk.movedAt) against the
// presentationTime of the same change, 200 changes on a machine as quiet
// as it gets, under a layer that makes some frames slow to paint: less
// shownSlack, never earlier and never more than the 4 ms grain later;
// and the stamp comes within PENDING of that presentationTime. No loaded
// phase: busy processes on this machine (16 and 36 of them, 18 cores)
// never brought a stamp read with no slack before its paint under the
// frames rule before this one; a slow paint did (docs/fork.md, When a
// change showed), and the heavy stagings here are that.
//
// over-hold: for the natural change, a press at the paint + 400 ms and
// then one after another as fast as the test sends them, each a new act;
// the first that acts, less the paint and 400 ms, is how much later than
// the still time a correct click acts (the last refused one bounds it
// from below). Printed, and held to OVER.
//
// They run on the lanes beside other checks, and one again alone on a quiet
// slot only when it fails there (tools/page-test-run.mjs): every timed
// press checks its own moment, so a busy machine makes a try miss
// ("the test missed its moment") or a row fail, never pass, and the
// compare holds each stamp both ways against Chrome's presentationTime.
// Run alone it held a quiet slot, and the machine to 4 checks, for its
// 8 minutes in every landing, and it passed in each of its 19 runs from
// 21 to 23 December, those at load 18 to 25 with no cap on others too.
// SC_REPS tries of each kind and early time (2), SC_COMPARE changes in
// the compare (200), SC_SWEEP over-hold tries (20), SC_OVER and
// SC_PENDING and SC_PENDING_LANES (the bounds).
import { setup, sleep, check } from '../questions/stub.mjs';
import { done, windowAway, deadlineIn } from '../lib.mjs';
import os from 'node:os';
import path from 'node:path';

deadlineIn(+(process.env.SC_DEADLINE || 1_500_000));
const PARTS = {
  'still-clock': ['natural', 'task-50', 'hidden'],
  'still-clock-busy': ['task-150', 'load-150'],
  'still-clock-stamp': ['compare'],
  'still-clock-over-hold': ['over-hold'],
};
const me = path.basename(process.argv[1], '.mjs');
const parts = PARTS[me];
const h = await setup(me, { quietThroughout: parts.includes('compare') });
const { js, page } = h;
const REPS = +(process.env.SC_REPS || 2);
const SWEEP = +(process.env.SC_SWEEP || 20);
// OVER: the largest over-hold seen (151 ms, 20 tries, 06:23 Dec 15), and
// one slow frame of the checks' Chrome (87 ms) more. PENDING: the largest
// pending seen (166.1 ms, in 572 changes of this compare and its probe),
// and the same frame more; its row comes over 3 minutes in (quietThroughout).
const OVER = +(process.env.SC_OVER || 240);
const PENDING = +(process.env.SC_PENDING || 255);
// PENDING_LANES: the bound on the lanes, beside other checks, where a
// busy machine brings the stamp later (256 ms at load 59, 23 Dec): the
// over-hold the press rows accept, as a new press at the paint + 640 ms
// acts.
const PENDING_LANES = +(process.env.SC_PENDING_LANES || 640);
const GRAIN = 4; // ms: Chrome gives presentationTime in whole 4 ms
const TRIES = REPS * 3;
const COMPARE = +(process.env.SC_COMPARE || 200);
const OFFSETS = [300, 350, 380, 395];
const KINDS = ['natural', 'task-150', 'task-50', 'load-150'];
const SAID = 'The page moved. Click again.';
const MENTION = "document.querySelector('#c-5\\\\.0 button.mention')";

await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: `(() => {
    // came is when an entry reached the page: the page's own entries for
    // the same frame come in the same task.
    const sc = window.__sc = { downs: [], shown: {}, came: {}, toasts: [] };
    addEventListener('pointerdown', (e) => { if (!e.isTrusted) return; sc.downs.push(e.timeStamp); }, true);
    // armed makes a change in a press's own task, before page.js (loaded
    // after this) takes the press.
    addEventListener('pointerdown', (e) => { if (e.isTrusted && sc.armed) { const a = sc.armed; sc.armed = null; a(); } }, true);
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('sc-')) { sc.shown[e.identifier] = e.presentationTime || e.renderTime; sc.came[e.identifier] = performance.now(); } }).observe({ type: 'element', buffered: true });
  })()`,
});
// stage adds a line (elementtiming n) above the mention's text, in the way
// kind names; it gives when the change was made, the mention's box before
// and after, and where to press.
const STAGE = `(() => {
  const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
  const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  // The heavy layer (the compare's only): 160 blurred, shadowed boxes over
  // the window, under no pointer; heavyTurn turns their colour, in the
  // task of the move, so the frame that paints the move is slow.
  let heavy = null;
  let flip = false;
  window.__heavyOn = () => {
    heavy = document.createElement('div');
    Object.assign(heavy.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '5' });
    for (let i = 0; i < 160; i++) {
      const b = document.createElement('div');
      Object.assign(b.style, { position: 'absolute', left: (i % 10) * 10 + '%', top: (Math.floor(i / 10) % 8) * 12 + '%', width: '30%', height: '32%', filter: 'blur(30px)', boxShadow: '0 0 150px 75px rgba(40,80,160,0.25)', background: 'rgba(200,160,60,0.08)', borderRadius: '12px' });
      heavy.append(b);
    }
    document.body.append(heavy);
    return 0;
  };
  const heavyTurn = () => {
    if (!heavy) return;
    flip = !flip;
    for (const b of heavy.children) b.style.background = flip ? 'rgba(60,160,200,0.08)' : 'rgba(200,160,60,0.08)';
  };
  window.__stage = (kind, n) => new Promise((done) => {
    const el = ${MENTION};
    let was = box(el);
    const at = () => {
      const now = box(el);
      return { was, now, x: Math.round(now[0] + 12), y: Math.round((now[1] + now[3]) / 2) };
    };
    const line = (name = n) => {
      const p = document.createElement('p');
      p.setAttribute('elementtiming', name);
      p.textContent = 'A line slk added above, ' + name;
      p.style.margin = '0 0 24px';
      el.closest('.body').prepend(p);
      return { at: performance.now(), hidden: document.hidden, ...at() };
    };
    setTimeout(() => done({ error: 'the change never came' }), 4000);
    if (kind === 'natural' || kind === 'hidden') setTimeout(() => done(line()), 0);
    else if (kind === 'task-150' || kind === 'task-50') setTimeout(() => { busy(kind === 'task-150' ? 150 : 50); done(line()); }, 0);
    else if (kind === 'heavy') setTimeout(() => { heavyTurn(); done(line()); }, 0);
    else if (kind === 'pressed') window.__sc.armed = () => done(line());
    else if (kind === 'two-moves') {
      // A first move in a slow frame, the second in a task after that
      // frame's callbacks, while it may still be painting.
      setTimeout(() => {
        heavyTurn();
        line(n + '-first');
        requestAnimationFrame(() => setTimeout(() => done(line()), 0));
      }, 0);
    }
    else if (kind === 'load-150') {
      // An image of no size yet above the text, still for 500 ms; then its
      // bytes: its load lays it out and moves the mention, and this load
      // handler then runs on 150 ms.
      const img = document.createElement('img');
      img.setAttribute('elementtiming', n);
      img.style.cssText = 'display: block; width: 60px';
      el.closest('.body').prepend(img);
      setTimeout(() => {
        was = box(el);
        let before = null;
        requestAnimationFrame(() => { if (!img.complete) before = box(el); });
        img.onload = () => {
          const c = { at: performance.now(), ...at() };
          busy(150);
          if (before && before[1] !== was[1]) done({ error: 'the mention moved before the image loaded' });
          else if (!before) done({ error: 'the image was in place by the first frame' });
          else done(c);
        };
        img.onerror = () => done({ error: 'the image did not load' });
        img.src = ${JSON.stringify(h.s.url.replace(/\/?$/, '/'))} + 'img/' + n + '.svg';
      }, 500);
    }
  });
  const t = slk.toast;
  slk.toast = (x, k) => (window.__sc.toasts.push(String(x)), t.call(slk, x, k));
  return 0;
})()`;
const inBox = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const missed = (why) => new Error(`the test missed its moment: ${why}`);

// fresh reloads the page, once it is drawn and seen (a busy machine
// takes more than the 1.2 s it slept), and brings the mention to the
// middle of the stream, still for a second.
async function fresh() {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(STAGE);
  await page.asReader(`(() => { const s = document.querySelector('#chan-stream'); const b = s.getBoundingClientRect(); s.scrollTop += ${MENTION}.getBoundingClientRect().top - (b.top + b.height / 2); })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1430, y: 890, button: 'none' });
  await sleep(1000);
}
const now = () => js('performance.now()');
// pressAt clicks at x, y once the page's clock reads at, sent at once (the
// cell judges it), and gives the pointerdown's own time. The pointer
// comes to rest there first, so only the press is sent at that time.
const rest = (x, y) => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
async function pressAt(at, x, y, why) {
  await rest(x, y);
  const n = await js('window.__sc.downs.length');
  for (;;) {
    const left = at - (await now());
    if (left <= 0) break;
    if (left > 25) await sleep(left - 20);
  }
  page.refusedPress(why);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await h.until(() => js(`window.__sc.downs.length > ${n}`), 1000);
  return js(`window.__sc.downs[${n}] ?? null`);
}
// outcome is what a click did since toasts and posts stood at mark.
const mark = async () => ({ toasts: await js('window.__sc.toasts.length'), posts: h.s.posts.length });
async function outcome(m) {
  await sleep(150);
  const toasts = (await js(`window.__sc.toasts.slice(${m.toasts})`)).filter((t) => t === SAID).length;
  const asked = h.s.posts.slice(m.posts).filter((p) => p.type === 'open-mentioned-channel').length;
  return toasts && !asked ? 'refused' : asked && !toasts ? 'acted' : toasts ? 'both' : 'neither';
}
const shownAt = async (n) => ((await h.until(() => js(`window.__sc.shown[${JSON.stringify(n)}] != null`), 3000)) ? js(`window.__sc.shown[${JSON.stringify(n)}]`) : null);
const stampNow = () => js(`String(slk.movedAt?.(${MENTION}) ?? 'none')`);

let seq = 0;
async function stage(kind) {
  const n = `sc-${++seq}`;
  let c;
  if (kind === 'hidden') c = (await windowAway(page, js, () => js(`window.__stage('hidden', ${JSON.stringify(n)})`))).seen;
  else c = await js(`window.__stage(${JSON.stringify(kind)}, ${JSON.stringify(n)})`);
  if (c.error) throw missed(c.error);
  if (kind === 'hidden' && !c.hidden) throw missed('the page was not hidden when the change was made');
  if (!(c.now[1] - c.was[1] >= 20)) throw missed(`the mention did not move down: ${JSON.stringify(c)}`);
  if (inBox(c.was, c.x, c.y) || inBox(c.was, c.x + 6, c.y)) throw missed('the press would land where the mention was still');
  return { n, ...c };
}

const f = (x) => (typeof x === 'number' ? Math.round(x * 10) / 10 : x);
async function tryOne(kind, off) {
  const r = { kind, off };
  try {
    await fresh();
    const c = await stage(kind);
    // The early press: off ms after the change (hidden: at once, as the
    // page shows again).
    let m = await mark();
    const early = await pressAt(kind === 'hidden' ? 0 : c.at + off, c.x, c.y, 'still-clock: a press sooner than the still time after the paint');
    r.early = await outcome(m);
    const shown = await shownAt(c.n);
    if (early == null || shown == null) throw missed(`no pointerdown or no element timing: ${JSON.stringify({ early, shown })}`);
    r.paintAfterChange = shown - c.at;
    r.earlyAfterChange = early - c.at;
    r.earlyAfterPaint = early - shown;
    if (!(r.earlyAfterPaint < 400 && (kind === 'hidden' || r.earlyAfterChange >= off))) throw missed(`the early press came ${Math.round(r.earlyAfterChange)} ms after the change, ${Math.round(r.earlyAfterPaint)} after the paint`);
    r.placedEarly = true;
    // The page's stamp, once it came.
    await h.until(async () => (await stampNow()) !== 'Infinity', 2000);
    const st = await stampNow();
    r.stampAfterPaint = Number.isFinite(+st) ? +st - shown : st;
    // The late press: a new act 6 px aside, at the paint + 400 + OVER.
    m = await mark();
    const late = await pressAt(shown + 400 + OVER, c.x + 6, c.y, 'still-clock: a press past the still time and the over-hold');
    r.late = await outcome(m);
    r.lateAfterPaint = late - shown;
    if (!(r.lateAfterPaint >= 400 + OVER && r.lateAfterPaint < 400 + OVER + 60)) throw missed(`the late press came ${Math.round(r.lateAfterPaint)} ms after the paint`);
    r.placedLate = true;
  } catch (e) {
    r.error = String(e).slice(0, 300);
  }
  console.log('INFO', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v)]))));
  return r;
}

// Each kind and early time gets REPS placed tries, in TRIES tries at most.
const rows = [];
const run = async (kind, off, want) => {
  for (let i = 0, placed = 0; i < TRIES && placed < want; i++) {
    const r = await tryOne(kind, off);
    rows.push(r);
    if (r.placedEarly) placed++;
  }
};
for (const kind of KINDS.filter((k) => parts.includes(k))) for (const off of OFFSETS) await run(kind, off, REPS);
if (parts.includes('hidden')) await run('hidden', 0, REPS * 2);

const bad = (xs, k, want) => xs.filter((r) => r[k] !== want).map((r) => ({ off: r.off, [k]: r[k], early: f(r.earlyAfterChange), paint: f(r.paintAfterChange), stamp: f(r.stampAfterPaint) }));
for (const kind of [...KINDS, 'hidden'].filter((k) => parts.includes(k))) {
  const of = rows.filter((r) => r.kind === kind);
  const early = of.filter((r) => r.placedEarly);
  const late = of.filter((r) => r.placedLate);
  const offsMissed = kind === 'hidden' ? [] : OFFSETS.filter((o) => !early.some((r) => r.off === o));
  const missedAll = (xs) => (xs.length && !offsMissed.length ? '' : ` (the test missed its moment in every try${offsMissed.length ? ' at ' + offsMissed.join(', ') + ' ms' : ''})`);
  const what = kind === 'hidden' ? 'a press at once as the page shows again after a change made behind another tab' : `a press ${OFFSETS.join(', ')} ms after a change (${kind})`;
  check(`${what} is refused, the toast said and nothing sent${missedAll(early)}`, early.length > 0 && !offsMissed.length && bad(early, 'early', 'refused').length === 0, { bad: bad(early, 'early', 'refused'), missed: of.filter((r) => r.error).map((r) => r.error) });
  check(`${kind}: a new press at the paint + ${400 + OVER} ms acts (the over-hold this file accepts: ${OVER} ms)${missedAll(late)}`, late.length > 0 && bad(late, 'late', 'acted').length === 0, { bad: bad(late, 'late', 'acted') });
}
// The stamp against the paint: SC_COMPARE changes on one page under the
// heavy layer, the stagings in turn: the four above; heavy, the change
// in the task that turns the heavy layer's colour, so its frame is slow
// to paint; two-moves, a first move in such a task and a second in a
// task after that frame's callbacks; and pressed: the change made in a
// press's own task, before the page takes the press, so the stamp is
// taken in the press's task (the press measures, stillLeft) where the
// others take it in a frame's callback (measureSoon). Each gap is the stamp less the
// presentationTime of the same change (for two-moves, the second): less
// shownSlack it is never below 0 nor above GRAIN, Chrome's 4 ms grain.
// Each pending is how long after that presentationTime its entry reached
// the page, which is when the stamp comes: held to PENDING. A change
// whose stamp or paint never came, or a pressed one a frame measured
// first, is not counted. On a quiet slot it runs after a minute's pause for the
// load average to fall: quiet is that figure, printed at the start and
// the end, not zero.
const STAGINGS = [...KINDS, 'heavy', 'two-moves', 'pressed'];
const loadNow = () => os.loadavg().map(f).join(' ');
const spread = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, min: f(s[0]), median: f(s[Math.floor(s.length / 2)]), max: f(s[s.length - 1]) };
};
async function compare(phase) {
  const gaps = [];
  const unplaced = [];
  const loadAtStart = loadNow();
  console.log(`INFO ${phase}: the load average at the start, 1, 5 and 15 minutes: ${loadAtStart}`);
  await fresh();
  await js('window.__heavyOn()');
  for (let i = 0; i < COMPARE; i++) await compareOne(STAGINGS[i % STAGINGS.length], gaps, unplaced);
  const byKind = Object.fromEntries(STAGINGS.map((k) => {
    const of = gaps.filter((x) => x.kind === k);
    return [k, { gap: spread(of.map((x) => x.gap)), pending: spread(of.map((x) => x.pending)), paintAfterChange: spread(of.map((x) => x.paint)) }];
  }));
  console.log(`INFO ${phase}: the stamp less the presentationTime of the same change, ms: ${JSON.stringify(spread(gaps.map((x) => x.gap)))}; pending, ms: ${JSON.stringify(spread(gaps.map((x) => x.pending)))}; by staging ${JSON.stringify(byKind)}; ${unplaced.length} not counted: ${JSON.stringify(unplaced.slice(0, 5))}`);
  console.log(`INFO ${phase}: every gap and pending, ms: ${gaps.map((x) => `${x.kind} ${f(x.gap)}/${f(x.pending)}`).join(', ')}`);
  const load = `${loadAtStart} at the start, ${loadNow()} at the end`;
  console.log(`INFO ${phase}: the load average at the end: ${loadNow()}`);
  return { phase, gaps, unplaced, byKind, load };
}
// owed: a stamp of an earlier change may still come (that change's own,
// or its removal's, never came): the first new stamp the next change sees
// may be that one, of a change painted before it, so the next change is
// not counted, and the page is loaded again under it.
let owed = false;
async function compareOne(kind, gaps, unplaced) {
  if (owed) {
    owed = false;
    unplaced.push({ kind, error: "not counted: an earlier change's stamp was still to come" });
    await fresh();
    await js('window.__heavyOn()');
    return;
  }
  const p0 = h.s.posts.length;
  const before = await stampNow();
  // A new stamp for the mention, once it came.
  const newStamp = async (was, ms) => ((await h.until(async () => { const v = await stampNow(); return v !== was && v !== 'Infinity'; }, ms)) ? +(await stampNow()) : null);
  try {
    const c = kind === 'pressed' ? await pressedChange() : await stage(kind);
    if (kind === 'natural') lastNatural = c;
    const shown = await shownAt(c.n);
    const st = await newStamp(before, 3000);
    if (st == null) owed = true;
    if (shown == null || st == null) throw missed(`no paint or no new stamp: ${JSON.stringify({ shown, st })}`);
    gaps.push({ kind, gap: st - shown, pending: (await js(`window.__sc.came[${JSON.stringify(c.n)}]`)) - shown, paint: shown - c.at });
  } catch (e) {
    unplaced.push({ kind, error: String(e).slice(0, 200) });
  }
  // The change taken out again, and its stamp come before the next.
  const was = await stampNow();
  await js(`(document.querySelectorAll('[elementtiming^="sc-"]').forEach((e) => e.remove()), 0)`);
  if ((await newStamp(was, 5000)) == null) {
    console.log(`INFO ${kind}: the stamp of the change taken out never came`);
    owed = true;
  }
  await sleep(250);
  if (h.s.posts.slice(p0).some((p) => p.type === 'open-mentioned-channel')) {
    await fresh();
    await js('window.__heavyOn()');
  }
}
// pressedChange makes the change in the press's own task, before the
// page's listeners take the press (a frame came within 2 ms of a change
// made in a task before it, 0 of 28 counted that way, 06:23 Dec 15). The
// press goes where the last natural change put the mention, and counts
// only if it lands on the mention moved and off where it was.
let lastNatural = null;
async function pressedChange() {
  if (!lastNatural) throw missed('no natural change yet to say where the mention goes');
  const n = `sc-${++seq}`;
  const { x, y } = lastNatural;
  await rest(x, y);
  const made = js(`window.__stage('pressed', ${JSON.stringify(n)})`);
  if (!(await h.until(() => js('!!window.__sc.armed'), 1000))) throw missed('the press was not armed');
  page.refusedPress('still-clock: a press whose own task makes the change, before a frame measured it');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  const c = await made;
  if (c.error) throw missed(c.error);
  if (!inBox(c.now, x, y) || inBox(c.was, x, y)) throw missed(`the press at ${x},${y} was not on the moved mention alone: ${JSON.stringify(c)}`);
  return { n, ...c };
}
if (parts.includes('compare')) {
  if (page.quietSlot) await sleep(60_000);
  const p = await compare('quiet');
  const slack = await js('shownSlack');
  const off = p.gaps.filter((x) => x.gap - slack < 0 || x.gap - slack > GRAIN);
  check(`quiet: the page's stamp for a move, less shownSlack, is never earlier than the move's presentationTime and never more than the ${GRAIN} ms grain after it (${p.gaps.length} of ${COMPARE} changes counted, every staging, heavy, two-moves and pressed)`, p.gaps.length >= COMPARE * 0.8 && STAGINGS.every((k) => p.byKind[k].gap.n > 0) && !off.length, { off: off.map((x) => [x.kind, f(x.gap)]), byKind: p.byKind, unplaced: p.unplaced.length });
  // On a quiet slot the stamp comes within PENDING; on the lanes within
  // PENDING_LANES, and the row says the load it saw.
  const bound = page.quietSlot ? PENDING : PENDING_LANES;
  const late = p.gaps.filter((x) => !(x.pending < bound));
  check(`quiet: every stamp comes within ${bound} ms of its presentationTime, ${page.quietSlot ? 'on a quiet slot' : `on the lanes (${PENDING} on a quiet slot; load ${p.load})`} (the largest ${f(Math.max(...p.gaps.map((x) => x.pending)))} ms)`, p.gaps.length >= COMPARE * 0.8 && !late.length, { late: late.map((x) => [x.kind, f(x.pending)]) });
}

// over-hold: each press a new act (6 px from the last, and at the same
// point only 8 presses later, past the act's backstop).
const over = [];
for (let i = 0; parts.includes('over-hold') && i < SWEEP; i++) {
  const r = { try: i + 1 };
  try {
    await fresh();
    const c = await stage('natural');
    const w = await js(`${MENTION}.getBoundingClientRect().width`);
    if (!(w >= 12 + 7 * 6 + 4)) throw missed(`the mention is ${w} px wide`);
    const shown = await shownAt(c.n);
    if (shown == null) throw missed('no element timing');
    // A refused press says so in its pointerdown (page.js, refuse): one
    // with no toast right after it acted, which its post then confirms.
    // The first at the paint + 400, the next as soon as the last is read.
    for (let k = 0; k < 60 && r.acted == null; k++) {
      const m = await mark();
      const at = k ? 0 : shown + 400;
      const down = await pressAt(at, c.x + (k % 8) * 6, c.y, 'still-clock: the over-hold sweep');
      if (!k && down - at > 10) throw missed(`the first sweep press came ${Math.round(down - at)} ms late`);
      if ((await js(`window.__sc.toasts.slice(${m.toasts})`)).includes(SAID)) {
        r.lastRefused = f(down - shown - 400);
        continue;
      }
      const o = await outcome(m);
      if (o !== 'acted') throw new Error(`a sweep press with no toast at once: ${o}`);
      r.acted = f(down - shown - 400);
    }
  } catch (e) {
    r.error = String(e).slice(0, 300);
  }
  console.log('INFO over-hold', JSON.stringify(r));
  over.push(r);
}
const got = over.filter((r) => r.acted != null).map((r) => r.acted).sort((a, b) => a - b);
if (parts.includes('over-hold')) {
  console.log(`INFO over-hold: the first press that acted came ${got.map((x) => Math.round(x)).join(' ')} ms past the paint + 400 (${got.length} of ${SWEEP} tries)`);
  check(`over-hold: a correct click acts by the paint + ${400 + OVER} ms (${got.length} of ${SWEEP} tries measured)`, got.length >= SWEEP / 2 && got.every((x) => x <= OVER), over);
}
done();
