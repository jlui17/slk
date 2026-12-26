// The page's side of a check's clock (clock.mjs), run in each document
// before the page's scripts, as its text: it uses nothing of this file.
// rate is how fast the clock runs between jumps, before what its date is
// ahead of the real one's times rate, and probe the path clock.mjs answers
// itself.
export function inPage(rate, before, probe) {
  if (window.__clock) return;
  const realNow = Performance.prototype.now;
  const realTimeout = window.setTimeout;
  const realClear = window.clearTimeout;
  const realFrame = window.requestAnimationFrame;
  const realFetch = window.fetch;
  const RealDate = Date;
  const dateNow = Date.now;
  const real = () => realNow.call(performance);
  let skipped = 0;
  const now = () => real() * rate + skipped;

  // A time Chrome gave (an event's, a frame's) is a real one: at reads it
  // on this clock, by how far the clock had gone at that moment.
  const went = []; // [the real time of a jump, skipped from then on]
  const names = []; // [the real time of an input, the time it stands for]
  const at = (t) => {
    for (let i = names.length - 1; i >= 0; i--) if (Math.abs(t - names[i][0]) < 1.5) return names[i][1];
    for (let i = went.length - 1; i >= 0; i--) if (t >= went[i][0]) return t * rate + went[i][1];
    return t * rate;
  };
  const reads = (proto, prop, when = () => true) => {
    const own = Object.getOwnPropertyDescriptor(proto, prop);
    if (!own?.get) return;
    Object.defineProperty(proto, prop, { ...own, get() {
      const t = own.get.call(this);
      return t && when(this) ? at(t) : t;
    } });
  };
  reads(Event.prototype, 'timeStamp');
  for (const prop of ['renderTime', 'loadTime', 'presentationTime', 'paintTime']) reads(PerformanceElementTiming.prototype, prop);
  reads(PerformanceEntry.prototype, 'startTime', (e) => e.entryType === 'element');

  // Chrome lets a press of the reader's count for 5 s of its own clock
  // (a write to the clipboard needs one): here for 5 s of this one.
  const ACTS_FOR = 5000;
  let acted = -Infinity;
  for (const type of ['keydown', 'mousedown', 'pointerup', 'touchend']) {
    window.addEventListener(type, (e) => {
      if (e.isTrusted && e.key !== 'Escape') acted = now();
    }, true);
  }
  const active = Object.getOwnPropertyDescriptor(UserActivation.prototype, 'isActive');
  Object.defineProperty(UserActivation.prototype, 'isActive', { ...active, get() {
    return active.get.call(this) && now() - acted < ACTS_FOR;
  } });

  Performance.prototype.now = now;
  const date = () => Math.round(dateNow() * rate + before + skipped);
  window.Date = new Proxy(RealDate, {
    construct: (D, args, as) => Reflect.construct(D, args.length ? args : [date()], as === window.Date ? D : as),
    apply: () => new RealDate(date()).toString(),
    get: (D, prop) => (prop === 'now' ? date : Reflect.get(D, prop)),
  });
  const framing = new Set(); // the page's frame callbacks to come
  window.requestAnimationFrame = (fn) => {
    const id = realFrame((t) => {
      framing.delete(id);
      fn(at(t));
    });
    framing.add(id);
    return id;
  };
  const realUnframe = window.cancelAnimationFrame;
  window.cancelAnimationFrame = (id) => {
    framing.delete(id);
    realUnframe(id);
  };

  // ---------- timers ----------
  const timers = new Map(); // the id the page has -> { fn, args, due, every, real }
  const arm = (id, t) => {
    realClear(t.real);
    t.real = realTimeout(() => fire(id), Math.max(0, t.due - now()) / rate);
    return t.real;
  };
  const fire = (id) => {
    const t = timers.get(id);
    if (!t) return;
    realClear(t.real);
    if (t.every === undefined) timers.delete(id);
    else {
      t.due = Math.max(t.due + t.every, now());
      arm(id, t);
    }
    t.fn.apply(window, t.args);
  };
  const add = (t) => {
    // Its id is its first real timer's, so it is no other timer's.
    const id = realTimeout(() => fire(id), Math.max(0, t.due - now()) / rate);
    t.real = id;
    timers.set(id, t);
    return id;
  };
  window.setTimeout = (fn, ms, ...args) => (ms > 0 ? add({ fn, args, due: now() + Number(ms) }) : realTimeout(fn, ms, ...args));
  window.setInterval = (fn, ms, ...args) => add({ fn, args, due: now() + (Number(ms) || 0), every: Math.max(4, Number(ms) || 0) });
  window.clearTimeout = window.clearInterval = (id) => {
    const t = timers.get(id);
    if (!t) return realClear(id);
    timers.delete(id);
    realClear(t.real);
  };

  // ---------- what the page has under way ----------
  let asking = 0; // fetches with no answer yet
  let reading = 0; // answers whose body is still being read
  const counted = (of, step) => {
    step(1);
    const end = () => step(-1);
    of.then(end, end);
    return of;
  };
  window.fetch = (...args) => counted(realFetch.apply(window, args), (n) => (asking += n));
  for (const how of ['json', 'text', 'blob', 'arrayBuffer', 'formData']) {
    const own = Response.prototype[how];
    Response.prototype[how] = function () {
      return counted(own.call(this), (n) => (reading += n));
    };
  }

  // Chrome says when it presented an element that asks (elementtiming) some
  // ms after the frame. untold is one it has not told of; PAINTS is how
  // long it is waited for (one it never paints is never told of).
  const PAINTS = 2000;
  const told = new WeakSet();
  const asked = new WeakMap(); // the element -> the real time it was first untold
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (e.element) told.add(e.element);
  }).observe({ type: 'element' });
  const untold = () => document.visibilityState === 'visible' && [...document.querySelectorAll('[elementtiming]')].some((el) => {
    if (told.has(el)) return false;
    if (!asked.has(el)) asked.set(el, real());
    return real() - asked.get(el) < PAINTS;
  });

  // A page behind another tab draws no frame: 40 ms stand in for one.
  const frame = () => new Promise((r) => {
    const t = realTimeout(r, 40);
    realFrame(() => {
      realClear(t);
      r();
    });
  });
  const task = () => new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => r();
    c.port2.postMessage(0);
  });

  // ending is each animation that runs and ends, with its end on its own
  // time (one that repeats for good is left on the real clock). Chrome
  // runs it by the real clock, so its rate is this one's from when it is
  // first seen: as it starts, or here.
  const slowed = new WeakSet();
  const ending = () => {
    const all = document.getAnimations().map((a) => [a, a.effect?.getComputedTiming().endTime]).filter(([a, end]) => a.playState === 'running' && a.playbackRate > 0 && a.currentTime !== null && Number.isFinite(end));
    for (const [a] of all) {
      if (!slowed.has(a)) a.playbackRate *= rate;
      slowed.add(a);
    }
    return all;
  };
  for (const type of ['transitionrun', 'animationstart']) document.addEventListener(type, ending, true);
  // nextDue is when the page's next timer fires or animation ends.
  const nextDue = () => Math.min(...[...timers.values()].map((t) => t.due), ...ending().map(([a, end]) => now() + ((end - a.currentTime) / a.playbackRate) * rate));

  window.__clock = {
    // quiet waits for what is real and under way before a jump of ms: with
    // probe asked for, one request to the server and back; an answer being
    // read; then two frames, what Chrome has yet to tell of them, and the
    // tasks they left. It answers the fetches still with no answer, and
    // how far ahead the page's next timer or animation's end is (null for
    // none).
    async quiet(probed, ms) {
      if (probed) await realFetch(probe).catch(() => {});
      while (reading) await task();
      await frame();
      await frame();
      // A page that asks for frame after frame gets those a screen would
      // have drawn in the time to be skipped, 60 at most.
      for (let left = Math.min(60, Math.ceil(Math.min(ms, nextDue() - now()) / 16)); untold() || (left > 0 && framing.size && document.visibilityState === 'visible'); left--) await frame();
      await task();
      const next = nextDue();
      return { asking, next: next === Infinity ? null : Math.max(0, next - now()) };
    },
    // jump goes ahead by ms, or to the first timer due or animation to end
    // before that, fires what is due then, and answers how far it went.
    // last keeps that by the jump's number n, for an answer that got lost.
    last: null,
    async jump(ms, n) {
      const by = Math.max(0, Math.min(ms, nextDue() - now()));
      if (by) {
        skipped += by;
        went.push([real(), skipped]);
        for (const [a, end] of ending()) a.currentTime = Math.min(a.currentTime + (by * a.playbackRate) / rate, end);
      }
      this.last = { n, by };
      const then = now();
      for (const [id, t] of [...timers].sort((x, y) => x[1].due - y[1].due)) {
        if (t.due <= then + 0.5) fire(id);
        else arm(id, t);
      }
      await task();
      return by;
    },
    // named says which time the input Chrome is given realEpoch for stands
    // for, both in ms of the epoch.
    named(realEpoch, epoch) {
      names.push([realEpoch - performance.timeOrigin, epoch - performance.timeOrigin]);
      if (names.length > 50) names.shift();
      return true;
    },
  };
}
