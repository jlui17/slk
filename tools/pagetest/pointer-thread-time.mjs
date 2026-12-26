// What one of the click guard's measures costs against the others, on
// the page thread's own clock (page.js, "A click on what the reader aimed
// at"; pointer-cost.mjs holds the rest of its cost, in wall time, and runs
// alone). On a stream of 1,000 messages with 150 arriving, the slowest
// measure takes under 3 times the median of them in the thread's CPU
// time: a measure much slower than its run's others is what a cost hidden
// in a few measures looks like (one that does work the others skip).
//
// The time is the page thread's CPU time (thread ticks, tts, of a
// devtools.timeline trace), between two console.timeStamp marks around
// each measure, so a busy machine that stalls the thread adds nothing
// to it, where wall time grew the slowest to 6 and 7 times the median at
// a load of 13 to 20. Real arrivals on the stub; invented content.
//
// Each try's first measure is left out of the ratio, and printed: the
// try's first arrival schedules a restyle of the whole frame (a :has()
// invalidation on #frame, from the page's .frame:has(...) rules, with the
// arrival's append on the stack), 7 to 30 ms of UpdateLayoutTree in the
// measure that follows, and it was the slowest measure in 15 of 30 tries
// that counted it. So this row holds the arrivals that follow one
// another, not what a reader's first arrival after a quiet moment costs,
// which nothing here bounds. Left out: a warm-up arrival before each
// try's trace, after which the first counted measure was still the
// slowest in 6 of 16 tries, at up to 3.26 times.
//
// A measure can still take in a restyle the page asked for, which lands
// on one try and not the next, where a measure that does more work every
// so often does it in every try: the arrivals are tried up to 2 times,
// and the row fails only when both tries fail it.
//
// The ratio does not catch a guard slower on every measure alike, and
// neither does pointer-cost's mean below about 3.2 times: the mean's
// bound is 12 references and the real page's is 3.7, and with every
// measure made 3 times slower it read 9.8 and 10.0 and passed. A uniform
// slowdown under about 3 times passes both rows.
//
//   node tools/pagetest/pointer-thread-time.mjs   (tools/page-test.sh runs every check)
import os from 'node:os';
import { setup, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const ARRIVALS = 150;
const TRIES = 2;
const BOUND = 3;
const h = await setup('pointer-thread-time');
const { js, page } = h;
await h.reset({ width: 1440, thread: true });
// The guard measures while the pointer is on the page, as pointer-cost's
// arrivals do.
await page.mouse(700, 400, false);
await h.frame();
await h.frame();
await sleep(1300);
await js(`(async () => {
  const ch = document.getElementById('channel').firstElementChild;
  const one = ch.querySelector('article.msg');
  for (let i = 0; i < 1000; i++) { const m = one.cloneNode(true); m.id = 'c-k.' + i; ch.append(m); }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
// page.js is a classic script and calls measure by name, so a wrapper on
// the window's measure marks every measure the page makes.
const wrapped = await js(`(() => {
  if (typeof measure !== 'function') return false;
  const take = measure;
  let n = 0;
  measure = function () {
    const k = n++;
    console.timeStamp('guard-begin ' + k);
    try {
      return take.apply(this, arguments);
    } finally {
      console.timeStamp('guard-end ' + k);
    }
  };
  return true;
})()`);
const stat = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  const median = s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0;
  return { median: +median.toFixed(3), slowest: +(s.at(-1) || 0).toFixed(3), ratio: median ? +(s.at(-1) / median).toFixed(2) : null };
};
// under is the row's bound: a run with no median (no measures, or all of
// them 0) has no ratio, and is no pass.
const under = (thread) => thread.ratio != null && thread.ratio < BOUND;

// arrive appends ARRIVALS messages under a trace and gives the guard's
// measures in it, each one's time on the thread and on the wall.
const arrive = async (n) => {
  const events = [];
  let complete;
  const completed = new Promise((r) => (complete = r));
  const stop = page.listen((m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
    if (m.method === 'Tracing.tracingComplete') complete();
  });
  await page.cdp('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
  const guard = await js(`(async () => {
    const c0 = slk.clickGuardCost().measures;
    const ch = document.getElementById('channel').firstElementChild;
    const one = ch.querySelector('article.msg');
    for (let i = 0; i < ${ARRIVALS}; i++) {
      const m = one.cloneNode(true); m.id = 'c-n${n}.' + i; ch.append(m);
      await new Promise((r) => setTimeout(r, 40));
    }
    return slk.clickGuardCost().measures - c0;
  })()`);
  await page.cdp('Tracing.end');
  await completed;
  stop();
  const marks = new Map();
  for (const e of events) if (e.name === 'TimeStamp' && /^guard-(begin|end) /.test(e.args?.data?.message || '')) marks.set(e.args.data.message, e);
  // A measure made before the trace began has no marks in it, so the
  // measures are those whose begin is there.
  const measures = [];
  for (const [name, b] of marks) {
    if (!name.startsWith('guard-begin ')) continue;
    const e = marks.get(name.replace('begin', 'end'));
    measures.push({ thread: e?.tts != null && b.tts != null ? (e.tts - b.tts) / 1000 : null, wall: e ? (e.ts - b.ts) / 1000 : null });
  }
  // The ratio is of the measures after the try's first (above).
  const counted = measures.slice(1);
  const thread = stat(counted.map((m) => m.thread));
  const first = measures[0] && { thread: measures[0].thread != null ? +measures[0].thread.toFixed(3) : null, wall: measures[0].wall != null ? +measures[0].wall.toFixed(3) : null };
  // Which of the counted measures was the slowest, from 1.
  const slowestAt = counted.length ? counted.reduce((a, m, i) => ((m.thread || 0) > (counted[a].thread || 0) ? i : a), 0) + 1 : null;
  // Every measure the guard counted in the arrivals is in the trace, with
  // its thread time.
  const timed = guard >= ARRIVALS / 2 && measures.length >= guard && measures.every((m) => m.thread != null);
  const seen = { try: n + 1, guard, measures: measures.length, first, thread, slowestAt, wall: stat(counted.map((m) => m.wall)), load: os.loadavg().map((x) => +x.toFixed(1)) };
  // The numbers go on a line of their own, as the row's name stays the
  // same from run to run.
  console.log('INFO the guard\'s measures, in ms of the page thread (and of the wall)', JSON.stringify(seen));
  return { ok: timed && under(thread), seen };
};
const tries = [];
for (let n = 0; n < TRIES; n++) {
  tries.push(await arrive(n));
  if (tries.at(-1).ok) break;
}
check(`on a stream of 1,000 messages with ${ARRIVALS} arriving, the click guard's slowest measure but each try's first takes under ${BOUND} times the median of them in the page thread's CPU time (in one of up to ${TRIES} tries)`, wrapped && tries.some((t) => t.ok), { wrapped, tries: tries.map((t) => t.seen) });
check('a try whose measures have no median (none, or every one 0) does not pass the bound', !under(stat([])) && !under(stat([0, 0, 0])) && under(stat([1, 1, 2])), { none: stat([]), zeros: stat([0, 0, 0]) });
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
