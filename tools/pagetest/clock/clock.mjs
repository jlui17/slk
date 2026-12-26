// The clock of a check that skips the time it sleeps
// (docs/fork/thread-page/a-check-skips-the-time-it-sleeps.md). Time runs in the check and in its page at
// a tenth of the real clock's speed, so what a loaded machine takes over a
// step is no wait to either; when both only wait for a timer, and nothing
// real is under way, both clocks go ahead to that timer at once and it
// fires. Nothing is skipped but the waiting: every timer due on the way
// fires, in its order, at its own time.
//
// A check that runs on it says so in its file (checks.mjs, saysSkips). Any other runs as it did:
// nothing below is put in place. PAGE_TEST_CLOCK=real runs such a
// check on the real clock, PAGE_TEST_CLOCK=jump runs another on this one,
// to try it.
//
// What the page reads as the time is moved with it, by a script put in
// each document before the page's own (inPage): performance.now, Date,
// the timers, an event's timeStamp, a frame's time, an 'element' entry's
// times and each animation that ends. The page itself has no seam for it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { always, realOnly, saysSkips } from './checks.mjs';
import { inPage } from './inpage.mjs';

const name = path.basename(process.argv[1] || '', '.mjs');
const asked = process.env.PAGE_TEST_CLOCK || '';
if (!['', 'real', 'jump'].includes(asked)) throw new Error(`PAGE_TEST_CLOCK is real or jump, not ${asked}`);
if (asked === 'jump' && realOnly.has(name)) throw new Error(`${name} runs on the real clock only: ${realOnly.get(name)}`);
// on says whether this check skips the time it sleeps.
export const on = always.has(name) || (asked ? asked === 'jump' : name && saysSkips(fs.readFileSync(process.argv[1], 'utf8')));

// Headless Chrome draws a frame every 20 to 150 ms. With these it draws
// one as soon as the page asks, 0.5 to 7 ms later, each frame whole and in
// its order:
//   disable-frame-rate-limit   no wait for the next 60th of a second
//   disable-gpu-vsync          no wait for the screen's refresh
//   run-all-compositor-stages-before-draw
//                              a frame is drawn once the page's part of it
//                              is in, never before with the part from the
//                              frame before (without it the first two leave
//                              148 ms after a frame that drew nothing)
//   disable-threaded-animation an animation runs with the page's part of
//                              the frame (with the one above and an
//                              animation of its own Chrome stops drawing
//                              for good)
export const chromeFlags = on ? ['--disable-frame-rate-limit', '--disable-gpu-vsync', '--run-all-compositor-stages-before-draw', '--disable-threaded-animation'] : [];

const realTimeout = globalThis.setTimeout;
const realClear = globalThis.clearTimeout;
const realNow = performance.now.bind(performance);
const RealDate = Date;
const realDate = Date.now;
const realSleep = (ms) => new Promise((r) => realTimeout(r, ms));

// How fast time runs between two jumps, against the real clock.
const RATE = 0.1;
// A wait this short is not skipped: a jump costs about as much.
const SHORT = 18 * RATE;
// How long nothing may have come or gone at the check's servers before a
// jump, and how long a call of the check's that waits on the page's own
// promise is given before it counts as waiting for a timer.
const QUIET = 8;
const ANSWERS_IN = 12;
// A timer longer than this is a deadline, not a wait: it stays real.
const DEADLINE = 60_000;
// A call of this file's that Chrome does not answer (its document went) is
// given up after this.
const LOST = 1000;

let skipped = 0;
let jumps = 0;
let asks = 0; // jumps asked of the page
const now = () => realNow() * RATE + skipped;
// What the date is ahead of the real one's times RATE: it starts as the
// real one.
const ahead = realDate() * (1 - RATE);

// ---------- the check's own timers ----------
const timers = new Set();
class Timer {
  constructor(fn, ms, args) {
    Object.assign(this, { fn, args, due: now() + ms, kept: true });
    timers.add(this);
    this.arm();
  }

  arm() {
    realClear(this.real);
    this.real = realTimeout(() => this.fire(), Math.max(0, this.due - now()) / RATE);
    if (!this.kept) this.real.unref();
  }

  fire() {
    if (!timers.delete(this)) return;
    realClear(this.real);
    this.fn(...this.args);
  }

  unref() {
    this.kept = false;
    this.real.unref();
    return this;
  }

  ref() {
    this.kept = true;
    this.real.ref();
    return this;
  }

  hasRef() {
    return this.kept;
  }
}

// ---------- what comes in while the clocks go ahead ----------
// The page goes ahead before the check does, so what a timer of the page's
// sets off can come in here (a request, a promise's answer) while the
// check's own clock is not there yet: a wait it starts then would be short
// by the jump. So between a jump and its count all that comes in is held,
// and taken in its order after it. held is null when no jump is on its way.
let held = null;
const afterTheJump = (take) => (held ? held.push(take) : take());
// arrives is each message of Chrome's, id the call it answers: the
// answers to this file's own calls are never held.
export const arrives = (id, take) => (id && !calls.has(id) ? take() : afterTheJump(take));

// ---------- what is under way at the check's servers ----------
// PROBE is the page's own request before a jump (inPage, quiet): once it
// is back, what the page asked for before it has reached a server here,
// and what a server wrote before it is with the page.
export const PROBE = '/__clock-probe';
let lastTraffic = 0;
let traffic = false; // since the last probe
let unanswered = 0; // requests a server here has and has not answered
const moved = () => {
  lastTraffic = realNow();
  traffic = true;
};
function watchServers() {
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, req, res) {
    if (event !== 'request') return emit.apply(this, arguments);
    if (req.url === PROBE) {
      res.statusCode = 204;
      res.end();
      return true;
    }
    moved();
    unanswered++;
    let open = true;
    const answered = () => {
      if (open) unanswered--;
      open = false;
    };
    const { write, writeHead } = res;
    // A stream (the page's event stream) is answered once it begins.
    res.write = function (...args) {
      moved();
      answered();
      return write.apply(this, args);
    };
    res.writeHead = function (...args) {
      moved();
      return writeHead.apply(this, args);
    };
    for (const end of ['finish', 'close']) {
      res.on(end, () => {
        moved();
        answered();
      });
    }
    afterTheJump(() => emit.call(this, event, req, res));
    return true;
  };
}

// ---------- the page ----------
// calls are the check's calls to Chrome not yet answered.
const calls = new Map(); // id -> { at, waits: on a promise of the page's }
let send = null; // sends one call of this file's own
let script = null; // the planted script's identifier, once Chrome gives it
let driving = false;

const ask = (method, params) => new Promise((ok, no) => {
  const lost = realTimeout(() => no(Object.assign(new Error(`${method}: no answer`), { late: true })), LOST);
  send(method, params).then((r) => {
    realClear(lost);
    ok(r);
  }, (e) => {
    realClear(lost);
    no(e);
  });
});
// inThePage runs expr of inPage's __clock, null where the document has
// none or went.
const inThePage = async (expr) => {
  try {
    const r = await ask('Runtime.evaluate', { expression: `window.__clock ? __clock.${expr} : null`, returnByValue: true, awaitPromise: true });
    return r.exceptionDetails ? null : r.result.value;
  } catch {
    return null;
  }
};
// wentBy is how far jump n took the page, asked until the page says it:
// the check that went on without knowing would ask for the same wait again.
const wentBy = async (n) => {
  for (;;) {
    try {
      const { result } = await ask('Runtime.evaluate', { expression: 'window.__clock ? __clock.last : null', returnByValue: true });
      return result.value?.n === n ? result.value.by : 0;
    } catch (e) {
      if (!e.late) return 0; // the page went
    }
  }
};
// The next document starts with the date this one has come to. Of two
// scripts planted the first to run is the clock (inPage), so the old one
// goes first; Chrome takes the calls in the order they are sent.
async function plant() {
  const old = await script;
  if (old) send('Page.removeScriptToEvaluateOnNewDocument', { identifier: old }).catch(() => {});
  script = ask('Page.addScriptToEvaluateOnNewDocument', { source: `(${inPage})(${RATE}, ${ahead + skipped}, ${JSON.stringify(PROBE)})` }).then((r) => r.identifier, () => null);
}

// attach gives the clock its page: rawSend sends a call and answers its
// result, with no part of the check's own (lib.mjs, browser). The check
// calls it before it opens anything.
export async function attach(rawSend) {
  if (!on) return;
  send = rawSend;
  await plant();
  await script;
  kick();
}
// called and answered are told of each call of the check's to Chrome.
export function called(id, method, params) {
  if (!on) return;
  calls.set(id, { at: realNow(), waits: method === 'Runtime.evaluate' && !!params.awaitPromise });
  kick();
}
export function answered(id) {
  if (on) calls.delete(id);
}
// named gives an input that names its time (lib.mjs, stamp) a real time
// for Chrome and tells the page which time it stands for: the time named
// can be one the clock skipped, which no real time gives back. The page
// knows the input by its real time to a millisecond or so (Chrome turns
// it into its own clock's), so an input that names none keeps clear of it.
const CLEAR = 4;
let lastNamed = -Infinity;
export async function named(params) {
  if (!on) return params;
  if (params.timestamp == null) {
    const left = lastNamed + CLEAR - realNow();
    if (left > 0) await realSleep(left);
    return params;
  }
  lastNamed = realNow();
  const real = performance.timeOrigin + lastNamed;
  if ((await inThePage(`named(${real}, ${params.timestamp * 1000})`)) === null) throw new Error('an input names its time, and the page has no clock to give it to');
  return { ...params, timestamp: real / 1000 };
}

// ---------- the jumps ----------
const waitsFor = () => [...timers].some((t) => t.kept) || [...calls.values()].some((c) => c.waits);
const busy = () => [...calls.values()].some((c) => !c.waits || realNow() - c.at < ANSWERS_IN);

function kick() {
  if (!on || !send || driving) return;
  driving = true;
  setImmediate(async () => {
    try {
      await drive();
    } catch (e) {
      // The page or Chrome went in the middle: the real clock runs on.
      if (process.env.PAGE_TEST_CLOCK_LOG) console.log(`INFO clock: ${e.message}`);
      await realSleep(5);
    }
    driving = false;
    if (waitsFor()) realTimeout(kick, 1);
  });
}

async function drive() {
  while (waitsFor()) {
    if (busy()) {
      await realSleep(1);
      continue;
    }
    const soonest = () => Math.min(...[...timers].map((t) => t.due));
    if (soonest() - now() < SHORT) {
      await realSleep(Math.max(1, (soonest() - now()) / RATE));
      continue;
    }
    // Everything real first: the frames the page owes, and what it and
    // the servers here have under way.
    const probed = traffic;
    traffic = false;
    const page = await inThePage(`quiet(${probed}, ${Math.min(soonest() - now(), 1e9)})`);
    if (!page || traffic || page.asking > unanswered || realNow() - lastTraffic < QUIET) {
      traffic ||= probed;
      await realSleep(3);
      continue;
    }
    if (!waitsFor() || busy()) continue;
    // To the check's next timer, or with none to the page's: the check
    // waits for a promise of the page's.
    const by = Math.min(soonest() - now(), 1e9);
    const next = by === 1e9 ? page.next : by;
    if (next === null || next <= 0.05) {
      await realSleep(3);
      continue;
    }
    const n = ++asks;
    held = [];
    // On a busy machine the answer can come after LOST, and the page has
    // gone ahead: the check goes with it. A document that never got the
    // jump has another number, and went nowhere.
    const went = await inThePage(`jump(${next}, ${n})`) ?? await wentBy(n);
    skipped += went;
    jumps++;
    const came = held;
    held = null;
    for (const take of came) take();
    for (const t of [...timers].sort((a, b) => a.due - b.due)) {
      if (t.due <= now() + 0.5) t.fire();
      else t.arm();
    }
    if (went) await plant();
    await new Promise((r) => setImmediate(r));
  }
}

// says is the clock's line of a check's tally.
export const says = () => `INFO clock: skipped ${(skipped / 1000).toFixed(1)} s in ${jumps} jumps; PAGE_TEST_CLOCK=real runs it on the real clock`;

if (on) {
  watchServers();
  performance.now = now;
  const date = () => Math.round(realDate() * RATE + ahead + skipped);
  globalThis.Date = new Proxy(RealDate, {
    construct: (D, args, as) => Reflect.construct(D, args.length ? args : [date()], as === globalThis.Date ? D : as),
    apply: () => new RealDate(date()).toString(),
    get: (D, prop) => (prop === 'now' ? date : Reflect.get(D, prop)),
  });
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (!(ms > 0) || ms > DEADLINE) return realTimeout(fn, ms, ...args);
    const t = new Timer(fn, ms, args);
    kick();
    return t;
  };
  globalThis.clearTimeout = (t) => {
    if (!(t instanceof Timer)) return realClear(t);
    timers.delete(t);
    realClear(t.real);
  };
}
