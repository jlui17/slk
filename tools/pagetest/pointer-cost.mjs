// What the click guard costs, the part a busy machine breaks (page.js,
// "A click on what the reader aimed at"; pointer.mjs holds the rule, and
// of the cost what no clock decides: nothing measured while nothing
// changes, every measure in the test's log, each measure of a scroll
// asked by a cause the test heard). On a stream of 1,000 messages with
// ten arriving the guard measures at most once per arrival, each in well
// under a frame; and the reader's fast wheel scroll moves the boxes with
// the content, measuring at most once a frame, for his scroll and what
// the page redraws as it goes (the action bar follows the message under
// the pointer). Real mouse events on the stub; invented content.
//
// A landing's gate does not run this check. Its line below does not say
// gate (tools/page-test-tiers.mjs). Four conditions are out of the gate
// with it, each for a run in which a busy machine broke it and not the
// guard:
//   - the slowest of a gesture's measures against their median, and
//   - the mean of a gesture's measures. Both are wall time, a few ms a
//     measure, and wall time cannot tell a measure the machine stalled
//     from a guard that is slow. Beside a landing's gate one measure in
//     about sixty took 70 to 110 ms on a median of 12 to 17 ms, in each
//     of four tries; alone on a quiet slot, with the machine busy
//     outside the page checks, one in eleven was over 3 times its median
//     (66 to 324 ms at the slowest, on 17 to 21 ms), near the rate of
//     the fault the bound was chosen to catch (12 ms in every 8th
//     measure). The mean held in both runs; it is the same clock.
//   - once per arrival at most: 11 measures for 10 arrivals in two tries
//     of four, in that run on a quiet slot.
//   - once a frame at most: two measures in one frame in two tries of
//     four, in that run beside a landing's gate.
// The two rows here still ask what pointer.mjs asks of the same
// gestures. The first condition, for the arrivals, is in the full pass
// on a clock a stalled thread does not add to, the page thread's CPU
// time: pointer-thread-time.mjs. The wheel's slowest against its median,
// the mean and the counts are here only: run it by name, alone, on a
// machine that is doing little else. The mean, 12 references, passes a
// guard made 3 times slower on every measure (9.8 and 10.0 references,
// where the real page reads 3.7): it fails from about 3.2 times.
// page-test: alone areas=hold-press
//
//   tools/page-test.sh --lanes 1 pointer-cost
import { setup, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';
import { watchMeasures, unproved } from './pointer/measures.mjs';

const h = await setup('pointer-cost');
const { js, page } = h;
const centre = (expr) => js(`(() => { const r = (${expr})?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null; })()`);
// rest puts the pointer at p and lets the page see it there.
const rest = async (p) => {
  await page.mouse(p.x, p.y, false);
  await h.frame();
  await h.frame();
};

{
  await h.reset({ width: 1440, thread: true });
  await rest({ x: 700, y: 400 });
  await sleep(1300);
  await js(`(async () => {
    const ch = document.getElementById('channel').firstElementChild;
    const one = ch.querySelector('article.msg');
    for (let i = 0; i < 1000; i++) { const m = one.cloneNode(true); m.id = 'c-k.' + i; ch.append(m); }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
  const watching = await watchMeasures(js);
  // spread is a gesture's measures against their median: the slowest,
  // its place among them, its causes and the controls it measured.
  const spread = (log) => {
    const ms = log.map((m) => m.ms).sort((a, b) => a - b);
    const median = ms.length ? (ms[(ms.length - 1) >> 1] + ms[ms.length >> 1]) / 2 : 0;
    const i = log.reduce((a, m, j) => (m.ms > log[a].ms ? j : a), 0);
    const s = log[i];
    return { median: +median.toFixed(2), slowest: +(s?.ms || 0).toFixed(2), ratio: median ? +(s.ms / median).toFixed(2) : null, excess: s ? +(s.ms - median).toFixed(2) : null, place: s ? i + 1 : null, causes: s?.causes, boxes: s?.boxes };
  };
  // The slowest of a gesture's measures is bound against the gesture's
  // own median, not a fixed time: how fast one measure is depends on the
  // machine and on what runs beside the check, and a measure much slower
  // than its gesture's others is what a cost hidden in a few measures
  // looks like (a measure that does work the others skip). Two bounds:
  // under 3 times the median, and under the median + a time (below). 3
  // times sits above every gesture seen on the development Mac but one
  // (11.8 times: 58 ms on a median of 4.9, a single arrival) and below a
  // measure slowed by 12 ms in every 8 at a median of 3.4; but beside
  // other checks the median rises to about 6 ms, where that slowed
  // measure is under 3 times it (16.2 on 5.7). The added time holds it
  // there (8 ms then): of 167 arrivals seen, the slowest stood at most
  // 3.8 ms over the median, but for that one
  // stall. A stall that is no fault of the page (the machine busy
  // elsewhere) lands on one gesture and passes on the next, so the
  // gesture is tried up to 4 times and the bounds fail only when every
  // try fails them; the mean and the counts hold on every try.
  // The time bounds are in units of a reference measured once in the same
  // page before the arrivals: one pass reading the box of every message on
  // the page and of each of its links and buttons (the kind of layout
  // read the guard makes, over all 1,000 messages where the guard reads
  // the ones in view), the median of 9 passes. A fixed time in ms failed
  // whenever the machine ran slower (the screen off: the guard's mean
  // went from under 8 ms to 9 to 10 ms with no change to the page).
  // The guard's mean stays under 12 references and its slowest under its
  // median + 10 references; at the bounds' choice a reference was 1.3 ms
  // and the guard's mean 7 to 8 of them. (Measured again before the wheel,
  // with the pointer resting on the stream, a reference came out about
  // twice as long, so the one reference serves both.)
  const PER = 12;
  const OVER = 10;
  const ref = await js(`(() => {
    const t = [];
    for (let k = 0; k < 9; k++) {
      const t0 = performance.now();
      for (const m of document.querySelectorAll('article.msg')) { m.getBoundingClientRect(); for (const c of m.querySelectorAll('a[href], button')) c.getBoundingClientRect(); }
      t.push(performance.now() - t0);
    }
    t.sort((a, b) => a - b);
    return +t[4].toFixed(3);
  })()`);
  const spreadOk = (s) => !s.median || (s.slowest < 3 * s.median && s.slowest < s.median + OVER * s.reference);
  const arrivals = [];
  for (let n = 0; n < 4; n++) {
    const a = await js(`(async () => {
      const ch = document.getElementById('channel').firstElementChild;
      const one = ch.querySelector('article.msg');
      window.__measureTake?.();
      const c0 = slk.clickGuardCost();
      for (let i = 0; i < 10; i++) {
        const m = one.cloneNode(true); m.id = 'c-n${n}.' + i; ch.append(m);
        await new Promise((r) => setTimeout(r, 50));
      }
      const c1 = slk.clickGuardCost();
      return { measures: c1.measures - c0.measures, ms: c1.ms - c0.ms, log: window.__measureTake?.() || [] };
    })()`);
    const s = { ...spread(a.log), reference: ref };
    arrivals.push({ measures: a.measures, logged: a.log.length, ms: +a.ms.toFixed(2), mean: a.measures ? +(a.ms / a.measures).toFixed(2) : 0, ...s, each: a.log.map((m) => +m.ms.toFixed(2)) });
    console.log('INFO the guard on 1,000 messages, 10 arriving, try', n + 1, JSON.stringify(arrivals.at(-1)));
    if (spreadOk(s)) break;
  }
  check(`on a stream of 1,000 messages with 10 arriving, the guard measures once per arrival at most, in under ${PER} references each on average, and its slowest measure under 3 times the median of the arrivals' measures and under that median + ${OVER} references (in one of up to 4 tries)`, watching && arrivals.every((a) => a.logged === a.measures && a.measures <= 10 && a.mean < PER * a.reference) && arrivals.some((a) => spreadOk(a)), arrivals.map(({ each, ...a }) => a));
  const at = await centre("document.querySelector('#chan-stream')");
  await rest(at);
  await sleep(300);
  // The count against the turns is printed, not bound: each turn makes
  // about one measure, and the bar can follow the pointer a frame after
  // the scroll's, which makes one more. The bound in references is a
  // limit on the mean of the gesture's measures over 1,000 messages.
  // Every measure is printed: its time, the time since the frame of the
  // measure before, its causes and what the test heard for them.
  const wheels = [];
  for (let n = 0; n < 4; n++) {
    await sleep(300);
    await js('window.__measureTake?.()');
    const w0 = await js('slk.clickGuardCost()');
    const t0 = Date.now();
    for (let i = 0; i < 30; i++) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: i < 15 ? 400 : -400 });
    await sleep(300);
    const w1 = await js('slk.clickGuardCost()');
    const log = watching ? await js('window.__measureTake()') : [];
    const frames = new Map();
    for (const m of log) frames.set(m.frame, (frames.get(m.frame) || 0) + 1);
    const causes = {};
    for (const m of log) for (const c of m.causes) causes[c] = (causes[c] || 0) + 1;
    const measures = w1.measures - w0.measures;
    const s = { ...spread(log), reference: ref };
    const wheel = { measures, logged: log.length, ms: +(w1.ms - w0.ms).toFixed(2), mean: measures ? +((w1.ms - w0.ms) / measures).toFixed(2) : 0, ...s, turns: 30, took: Date.now() - t0, frames: frames.size, mostInAFrame: Math.max(0, ...frames.values()), causes, unnamed: log.filter(unproved).length };
    console.log('INFO the guard on a fast wheel scroll, try', n + 1, JSON.stringify(wheel));
    console.log('INFO its measures, try', n + 1, JSON.stringify(log.map((m, i) => ({ n: i + 1, ms: +m.ms.toFixed(2), after: i ? Math.round(m.frame - log[i - 1].frame) : null, causes: m.causes, heard: m.heard, unnamed: unproved(m) }))));
    wheels.push(wheel);
    if (spreadOk(s)) break;
  }
  await js('window.__measureUnwatch?.()');
  check(`a fast wheel scroll of 30 turns over the 1,000 messages: the guard measures at most once a frame, in under ${PER} references each on average, its slowest measure under 3 times the gesture's median and under that median + ${OVER} references (in one of up to 4 tries), and each measure was asked by a cause the test heard since the measure before (his scroll, the action bar following his pointer, a change)`, watching && wheels.every((w) => w.logged === w.measures && w.mostInAFrame <= 1 && w.mean < PER * w.reference && !w.unnamed) && wheels.some(spreadOk), wheels);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
