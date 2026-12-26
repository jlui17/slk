// The Claude Code panel's transcript follows a new line by a short glide
// (session.js, follow and glideStep; docs/fork.md, "The transcript
// follows a new line by a short glide"). While he has the transcript at
// its end, a line slk draws there is in the transcript at once, and the
// place the transcript is scrolled to goes to the new end over the
// page's one time (--reveal, motion.css), easing out, each step a
// scroll of the page's own. A line that comes while it glides aims it
// again from where it is. Through a glide the transcript counts as at
// its end: the button to the end stays away and the top edge cuts no
// line. It is one step, as before, with reduced motion set, when the
// end is more than the view's height away (in a draw, or at any frame),
// while a turn's work folds, when the panel's size changes, on G during
// a glide, and while a scroll of his may be on its way (his wheel, a
// scroll key, his press held); it ends where the transcript stands in
// the frame his wheel or his key moves it; and nothing moves when he
// has scrolled away from the end. What moves with the transcript takes
// no press until the still time after the glide's last step.
//
// G and the button to the end, from above the end, bring the transcript
// there by the same glide (session.js, goEnd): from where it stands, or
// from the view's height short of the end when it stands further away.
//
// k and j move it a step by the same glide (session.js, stepBy and
// strideStep): a press goes a step from where it stands, or from where
// a step on its way was going; a key he holds goes on at one speed, a
// step in the time each repeat took to come; a step that reaches the
// end is his way to the end. While a step is on its way the transcript
// is not at its end, and a line that comes is not followed.
//
// The frames are a reply after each of its steps (fixture/session/
// stream-coming-NN, the session part alone), under an earlier turn
// (fixture/session/markdown) so the transcript is taller than the
// panel from the first. A glide is read at every frame, after the
// frame's own callbacks, on the page's clock. Most rows set --reveal to
// SLOW on the root, so that a glide has frames to read on a busy
// machine: that the glide then takes SLOW is the row that the time is
// --reveal's and no number of the script's. Run on lib.mjs's stub and
// headless Chrome; every name is invented.
//
//   node tools/pagetest/session-glide.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check as say, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const frame = (n) => `stream-coming-${String(n).padStart(2, '0')}`;
// The session part of a frame with the earlier turn before its own.
const talkAt = (h) => h.indexOf('data-slot="talk">') + 'data-slot="talk">'.length;
const earlier = (() => {
  const old = fx('markdown', 'session');
  const next = old.lastIndexOf('<', old.indexOf('data-slot=', talkAt(old)));
  return old.slice(talkAt(old), old.lastIndexOf('</', next - 1)).replaceAll('data-fold="t', 'data-fold="b');
})();
// The line of the background work (fixture/session/work-working), which
// stands over the line that says what runs now: state.work puts it in
// every frame.
const workLine = (() => {
  const h = fx('work-working', 'session');
  const at = h.indexOf('<details class="sp-group sp-workfold"');
  return h.slice(at, h.indexOf('<p class="sp-working">', at));
})();
// state.verb is another word in the line that says what runs now;
// state.pre a line at the transcript's top, over the earlier turn.
const session = (name) => {
  const html = fx(name, 'session').replace(/(<p class="sp-working">.*?<span class="sp-verb">)[^<]*/, (all, to) => (state.verb ? to + state.verb : all)).replace('<p class="sp-working">', (state.work ? workLine : '') + '<p class="sp-working">');
  return html.slice(0, talkAt(html)) + state.pre + earlier + html.slice(talkAt(html));
};
const state = { name: frame(0), work: false, verb: '', pre: '' };
const beside = () => ({ 'session-working': 'steps-running', 'session-waits': 'steps-asks' })[fx(state.name, 'session').match(/data-state="([^"]*)"/)[1]] || 'steps';
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(beside(), 'pinned'),
  'thread-state': () => fx(beside(), 'thread-state'),
  session: () => session(state.name),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});
const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
// check says one expectation, and counts it: a row judges whether it can
// say anything before it says its first (judged, below).
let said = 0;
const check = (...a) => {
  said++;
  say(...a);
};
const { look } = await lookOf(page);
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const TALK = "document.querySelector('#session .sp-scroll')";
const push = () => s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
const shown = () => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head .st')`);
if (look !== 't3') {
  push();
  await until(shown, 1500);
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}
await page.asReader(`slk.pinned.view('thread')`);

// The recorder: every frame after its own callbacks (a message posted
// from the frame's callback is taken after them), on the page's clock:
// where the transcript is scrolled to, where its end is, whether the
// button to the end shows, whether the top edge runs through a line of
// the transcript's words, and how long a press would wait on each
// element of waits where it stands in that frame (a control of the
// transcript and one outside it, when a row asks: with the page's time
// at the asking, and where each element's top is), and how many times
// the click guard has measured; how far over the transcript's lower
// edge its last lines stand (now: the line that says what runs now, or
// an ask; work: the line of the background work), whether the words of
// the first are what a point on them meets (shows), and whether the
// transcript holds them in place (holds). draws has when the
// transcript changed.
await js(`(() => {
  const talk = ${TALK};
  const rec = (window.__glide = { frames: [], draws: [], scrolls: [], keys: [], waits: null, talk });
  // Each key of his as the page takes it, before the panel's own
  // listener: the page's time, the event's, whether the key repeats (he
  // holds it), and where the transcript stands.
  window.addEventListener('keydown', (e) => rec.keys.push({ key: e.key, now: performance.now(), stamp: e.timeStamp, repeat: e.repeat, top: talk.scrollTop }), true);
  // Each scroll of the page's own on the transcript: when, where it left
  // it, and the functions of session.js it came through.
  const own = slk.ownScroll;
  slk.ownScroll = (el, fn) => {
    const out = own(el, fn);
    if (el === talk) rec.scrolls.push({ t: Math.round(performance.now() * 10) / 10, top: el.scrollTop, by: new Error().stack.split('\\n').slice(2, 6).map((l) => /at (\\S+) /.exec(l)?.[1] || '?').join('<') });
    return out;
  };
  const r1 = (v) => Math.round(v * 10) / 10;
  const cutLine = () => {
    const box = talk.getBoundingClientRect();
    const inset = /inset\\(([\\d.]+)px/.exec(talk.style.clipPath);
    const edge = box.top + (inset ? Number(inset[1]) : 0);
    const at = [...talk.children].find((c) => c.checkVisibility() && c.getBoundingClientRect().bottom > edge);
    if (!at) return false;
    for (let w = document.createTreeWalker(at, NodeFilter.SHOW_TEXT), n; (n = w.nextNode());) {
      if (!n.parentElement.checkVisibility()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const b of r.getClientRects()) if (b.height > 0 && b.top < edge - 0.5 && b.bottom > edge + 0.5) return true;
    }
    return false;
  };
  const port = new MessageChannel();
  let at = 0;
  port.port1.onmessage = () => {
    const pill = document.querySelector('#session .sp-dock > .to-end');
    const row = { t: r1(at), top: r1(talk.scrollTop), end: talk.scrollHeight - talk.clientHeight, tall: talk.scrollHeight, pill: !!pill && !pill.hidden, cut: cutLine(), measures: slk.clickGuardCost().measures };
    const foot = talk.getBoundingClientRect().bottom;
    const over = (q) => { const e = talk.querySelector(':scope > ' + q); return e ? r1(foot - e.getBoundingClientRect().bottom) : null; };
    const verb = talk.querySelector(':scope > :is(.sp-working, .sp-wants) > .sp-verb')?.getBoundingClientRect();
    Object.assign(row, { now: over(':is(.sp-working, .sp-wants)'), work: over(':is(.sp-workfold, p.sp-work)'), holds: talk.classList.contains('sp-holds'), shows: !!verb && !!document.elementFromPoint(verb.left + verb.width / 2, verb.top + verb.height / 2)?.closest('.sp-working, .sp-wants') });
    if (rec.waits) row.at = r1(performance.now());
    if (rec.waits) row.tops = rec.waits.map((el) => el.getBoundingClientRect().top);
    if (rec.waits) row.waits = rec.waits.map((el) => { const b = el.getBoundingClientRect(); return slk.clickWaits(b.left + b.width / 2, b.top + b.height / 2); });
    rec.frames.push(row);
  };
  // A frame's time here is the page's clock as the frame's callbacks
  // begin: the recorder's is asked for before the glide's own step, and
  // so runs before it, and the step reads the same clock.
  const tick = () => { at = performance.now(); port.port2.postMessage(0); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  new MutationObserver(() => rec.draws.push(r1(performance.now()))).observe(talk, { childList: true, subtree: true, characterData: true });
  return true;
})()`);
const now = () => js('Math.round(performance.now() * 10) / 10');
// place is where the transcript stands, and the page's time then.
const place = () => js(`(() => { const t = ${TALK}; return { top: t.scrollTop, end: t.scrollHeight - t.clientHeight, view: t.clientHeight, now: Math.round(performance.now() * 10) / 10 }; })()`);
// from(t) is what the recorder has from the page's time t on.
const from = (t) => js(`(() => { const r = window.__glide; return { frames: r.frames.filter((f) => f.t >= ${t}), draws: r.draws.filter((d) => d >= ${t}), scrolls: r.scrolls.filter((x) => x.t >= ${t}) }; })()`);
// stands says what the page and the recorder have, for a row that did not
// get the draw it waits for.
const stands = async () => ({ frame: state.name, sent: s.version, ...(await js(`(() => { const r = window.__glide, t = ${TALK}; return { now: Math.round(performance.now()), frames: r.frames.length, lastFrame: r.frames.at(-1)?.t, lastDraws: r.draws.slice(-3), sameTalk: t === r.talk, top: t?.scrollTop, end: t ? t.scrollHeight - t.clientHeight : null, his: slk.hisScrollOn(t), seen: document.visibilityState, reduce: matchMedia('(prefers-reduced-motion: reduce)').matches, reveal: getComputedStyle(document.documentElement).getPropertyValue('--reveal').trim() }; })()`)) });
// drawn(t) is from(t) when slk drew in the transcript since t.
const drawn = async (t) => {
  const r = await from(t);
  if (!r.draws.length) throw new Error(`no draw in the transcript since ${t}: ${JSON.stringify(await stands())}`);
  return r;
};
// A step's scroll is made in glideStep, through slk.ownGlide (the step's
// own function has no name).
const STEP = '?<slk.ownGlide<glideStep';
// A step of his k or j is scrolled in strideStep, the same way.
const STRIDE = '?<slk.ownGlide<strideStep';
// rested waits until the transcript has stood in one place for ten
// frames, all of them after the call (a glide that the draw before the
// call began has moved it by the first of them), and no glide is on its
// way: a slow glide's last steps, easing out, each leave the transcript
// in the same whole px. A glide is on its way while the transcript's
// last scroll of the page's own is a step, for as long as a slowed
// glide may take (one his scroll ended has no scroll of the page's
// after it).
let heldAtRest = 0; // the times the transcript still held its last lines once it had come to rest
const rested = async () => {
  const t = await now();
  const is = await until(() => js(`(() => { const r = window.__glide, f = r.frames.filter((x) => x.t >= ${t}).slice(-10), s = r.scrolls.at(-1); return f.length === 10 && f.every((x) => x.top === f[0].top && x.end === f[0].end) && !(s && (s.by === ${JSON.stringify(STEP)} || s.by === ${JSON.stringify(STRIDE)}) && performance.now() - s.t < ${SLOW + 300}); })()`), 8000);
  if (await js(`${TALK}.classList.contains('sp-holds')`)) heldAtRest++;
  return is;
};
// draw has slk draw the frame name and gives the page's time just before.
const draw = async (name) => {
  state.name = name;
  const t = await now();
  push();
  return t;
};
const inPanel = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await until(() => js('slk.session.active()'), 1000);
};
// atEnd puts the transcript at its end as G does, and waits until it rests.
const atEnd = async () => {
  await page.asReader('(slk.session.end.go(), true)');
  await rested();
};
// to(n) is the transcript at frame n, at its end and at rest: the page
// has applied the batch (its version is the stub's), however long that
// took.
const to = async (n) => {
  await draw(frame(n));
  await until(() => js(`version >= ${s.version} && ${TALK}.textContent.length > 0`));
  await atEnd();
};
const SLOW = 1200;
const slow = (on) => js(`(document.documentElement.style[${on ? "'setProperty'" : "'removeProperty'"}]('--reveal'${on ? `, '${SLOW}ms'` : ''}), getComputedStyle(document.documentElement).getPropertyValue('--reveal').trim())`);
const mouse = (type, x, y, o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'none', pointerType: 'mouse', ...o });
const overTalk = () => js(`(() => { const b = ${TALK}.getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()`);
const wheel = async (by) => {
  const [x, y] = await overTalk();
  await mouse('mouseWheel', x, y, { deltaX: 0, deltaY: by });
};
const ease = (p) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3;
const isStep = (x) => x.by === STEP;
// glideOf reads the last glide in r (what the recorder has since a
// draw) among the transcript's own scrolls: follow's scroll that put the
// transcript back where it stood (the glide began there and then), each
// step after it, and its last, which puts the transcript at its end. off
// is how far the worst step left the transcript from where a glide of ms
// to rest has it at the step's own time (px): a step reads the clock
// just before it scrolls, and a scroll's place is read in whole px.
// frames is how many frames the page drew inside the glide's time, and
// late how many it drew once that time was up before the frame of the
// last step: a glide takes its time and no frame more, however few
// frames a busy machine draws in it (the 2 ms are the clock the glide
// began by, read just after the scroll that says when it began).
const glideOf = (r, ms, rest) => {
  const { scrolls, frames } = r;
  const i = scrolls.findLastIndex((x) => x.by.startsWith('follow<'));
  if (i < 0) return null;
  const began = scrolls[i];
  const steps = scrolls.slice(i + 1).filter((x) => isStep(x));
  const last = scrolls.slice(i + 1).find((x) => x.by === 'toEnd<glideStep');
  const off = Math.max(0, ...steps.map((x) => Math.abs(x.top - (began.top + (rest - began.top) * ease((x.t - began.t) / ms)))));
  const lastIn = last && frames.findLast((f) => f.t <= last.t);
  return {
    began: began.t,
    from: began.top,
    steps: steps.length,
    off: Math.round(off * 10) / 10,
    took: last ? Math.round(last.t - began.t) : null,
    last: last?.t ?? null,
    frames: frames.filter((f) => f.t > began.t && f.t < began.t + ms).length,
    late: lastIn ? frames.filter((f) => f.t >= began.t + ms + 2 && f.t < lastIn.t).length : null,
  };
};
const ON = 1; // px a step may leave the transcript from the curve
// onCurve says whether the glide g went as a glide of ms goes: a step in
// each frame the page drew inside its time (but the one its last step
// may come in), each on the curve, and its last step no sooner than ms
// after it began and in the first frame drawn from then.
const onCurve = (g, ms = SLOW) => !!g && g.steps >= g.frames - 1 && g.off <= ON && g.took >= ms && g.late === 0;

// A row that cannot judge says so and is run again. It cannot when the
// page drew too few frames where the row reads them, or when an act of
// the check's came outside the time it was meant for: under a landing's
// load headless Chrome drew two frames in a glide slowed to SLOW, and
// answered the check a second late. judged throws that, with why, before
// the row has said anything (a row gathers, judges whether it can say
// anything, then says); row runs the part again, TRIES times at most
// (more where the row says why), and a row that never could judge
// fails with the reasons. So a row's claims are about what the page did
// by its own clock in the frames it drew, and none is about how soon
// the check's own reads came. What the rows asked again for is the
// check's INFO line.
class Unjudged extends Error {}
const judged = (can, why) => {
  if (can) return;
  if (said !== saidBefore) throw new Error(`a row judged whether it can say anything after it had said something: ${why}`);
  throw new Unjudged(why);
};
const TRIES = 8;
const again = []; // why each row that was run again could not judge
let saidBefore = 0; // what the check had said when the row now running began
const row = async (part, tries = TRIES) => {
  const whys = [];
  for (;;) {
    saidBefore = said;
    try {
      await js('(window.__glide.waits = null, true)');
      await part();
      return;
    } catch (e) {
      if (!(e instanceof Unjudged)) return check('a part of the check ran to its end', false, e.stack.split('\n').slice(0, 3).join(' | '));
      whys.push(e.message);
      if (whys.length === tries) return check(`a part of the check could judge in one of ${tries} tries`, false, whys);
      again.push(e.message);
    }
  }
};
// grows has slk draw frame n, which makes the transcript taller: the
// page's time just before (t), where the transcript stood (was), and the
// page's time at the draw (d0).
const grows = async (n) => {
  const was = await place();
  const t = await draw(frame(n));
  if (!(await until(async () => (await place()).end > was.end, 4000))) throw new Error(`frame ${n} made the transcript no taller than ${was.end}: ${JSON.stringify(await stands())}`);
  const d0 = await js(`window.__glide.draws.find((d) => d >= ${t}) ?? null`);
  if (d0 === null) throw new Error(`no draw in the transcript since ${t}: ${JSON.stringify(await stands())}`);
  return { t, was, d0 };
};
// togo is how far a glide of SLOW that a line began (what grows gave)
// still has to go to the end `end` at the page's time t, by its curve
// (px). The transcript is that far from its end then, or further by the
// slack it may rest short of it.
const togo = (line, end, t) => Math.round((end - line.was.top) * (1 - ease((t - line.d0) / SLOW)));
// during has act come while the glide of a line is on its way, wait ms
// after the check saw the line: where the transcript stood just before
// act (mid), the page's time once act was done (acted), and how far the
// glide had to go then (left). Whether act came in time is by the
// page's clock and the glide's curve, never by how long the check
// slept: when act was done the glide had more than `more` px to go, or
// the row cannot judge. A page that does not glide is judged: act came
// in time, and mid has the transcript at its end. The rows that act
// during a glide draw several steps of the reply at once, 100 px or
// more, which a glide of SLOW has more than 8 px of to go for 700 ms
// (k's row but 60 px, and says why).
const during = async (line, act, { wait = 120, more = 8 } = {}) => {
  await sleep(wait);
  const mid = await place();
  await act?.();
  const acted = await now();
  const left = togo(line, mid.end, acted);
  judged(left > more, `the check's act was done ${Math.round(acted - line.d0)} ms after the line came, when a glide of ${SLOW} ms has ${left} px to go: too late to come during it`);
  return { mid, acted, left };
};
// drew waits until the page has drawn n frames from its time t on and
// its clock is ms past t, and gives what the recorder has from t. A page
// that has not in 8 s cannot be judged.
const drew = async (t, n, ms = 0) => {
  judged(await until(() => js(`performance.now() >= ${t + ms} && window.__glide.frames.filter((f) => f.t >= ${t}).length >= ${n}`), 8000), `the page drew fewer than ${n} frames in 8 s`);
  return from(t);
};
// settled is rested for a row that reads the glide it waited out.
const settled = async () => judged(await rested(), 'the transcript did not come to rest in 8 s');
const told = (frames) => frames.map((f) => `${Math.round(f.t)}:${f.top}/${f.end}${f.pill ? ' pill' : ''}${f.cut ? ' cut' : ''}`).join(' ');
// keysFrom(t) is his k and j the page took from its time t on.
const keysFrom = (t) => js(`window.__glide.keys.filter((k) => k.now >= ${t} && (k.key === 'k' || k.key === 'j'))`);
const KEYSTEP = 64; // px a k or j goes (session.js, keyStep)
// strideOf reads the steps of his keys in r (what the recorder has since
// the first of keys) against where the keys send the transcript: a key
// goes to KEYSTEP from where the transcript stood when the page took it,
// or from where the step before was going while that one had not made
// its last scroll, and then, once that step has made a scroll, it
// starts where that step has the transcript at the key's time; over ms, easing out, or, a repeat that came inside
// ms of the key before it, at one speed over one and a half times what
// the repeats take (the middle of the last three, 16 ms at least; ms at
// most). Any other repeat is a press: a hold's first, which comes after
// the keyboard's delay, and one that comes ms or more after another. off
// is how far the worst step left the transcript from there (offCurve)
// (px), steps how many there were, frames how many frames the page drew
// from the first key to the last step, to where the last key sends it;
// runs is each key's step as numbers (when the page took it, from, to,
// how long, whether at one speed).
const strideOf = (r, keys, ms, end) => {
  const strides = r.scrolls.filter((x) => x.by === STRIDE);
  // whereAt is where the step g has the transcript at the page's time t.
  const whereAt = (g, t) => {
    const p = Math.min(1, (t - g.now) / g.ms);
    return g.from + (g.to - g.from) * (g.run ? p : ease(p));
  };
  const segs = [];
  let repeats = [];
  keys.forEach((k, i) => {
    const prev = segs.at(-1);
    const alive = prev && !strides.some((x) => x.t >= prev.now + prev.ms && x.t <= k.now);
    const to = Math.max(0, Math.min(end, (alive ? prev.to : k.top) + (k.key === 'k' ? -KEYSTEP : KEYSTEP)));
    const since = k.repeat ? k.stamp - keys[i - 1].stamp : 0;
    const run = k.repeat && since < ms;
    repeats = run ? [...repeats.slice(-2), since] : [];
    const took = run ? Math.min(ms, 1.5 * Math.max(16, [...repeats].sort((a, b) => a - b)[repeats.length >> 1])) : ms;
    const drawn = alive && strides.some((x) => x.t >= prev.now && x.t <= k.now);
    segs.push({ now: k.now, from: drawn ? whereAt(prev, k.now) : k.top, to, run, ms: took });
  });
  const at = (t) => whereAt(segs.findLast((q) => q.now <= t) ?? { ...segs[0], to: segs[0].from }, t);
  // A step starts when the panel's handler takes the key, which is after
  // the key's event came (the page's handlers before it, 7 ms on a busy
  // machine): a scroll is on the curve when it stands where the curve is
  // at its time, or was up to LATE ms before.
  const LATE = 12;
  const offCurve = (x) => {
    const [a, b] = [at(x.t), at(x.t - LATE)];
    return Math.max(0, Math.min(a, b) - x.top, x.top - Math.max(a, b));
  };
  const last = strides.at(-1);
  return {
    steps: strides.length,
    off: Math.round(Math.max(0, ...strides.map(offCurve)) * 10) / 10,
    to: segs.at(-1)?.to ?? null,
    last: last?.t ?? null,
    frames: last ? r.frames.filter((f) => f.t >= keys[0].now && f.t <= last.t).length : 0,
    segs: segs.map((q) => `${Math.round(q.now)}: ${q.from} to ${q.to} in ${Math.round(q.ms)}${q.run ? ' at one speed' : ''}`),
    runs: segs,
  };
};
// up says no frame has the transcript further down than the one before.
const up = (frames) => frames.every((f, i) => !i || f.top <= frames[i - 1].top + 0.5);

await to(0);
await inPanel();
await atEnd();
const start = await place();
check('the transcript is taller than the panel and at its end', start.end > 600 && start.end - start.top <= 4, start);
// The still time, and the time the page allows for a change to be on
// screen (page.js).
const STILL = await js('clickStill');
const SHOWN = await js('shownSlack');

// ---------- a line comes: the glide, read slowly ----------
check(`the time is --reveal's: set to ${SLOW} ms on the root for the rows that read a glide`, (await slow(true)) === `${SLOW}ms`);
await row(async () => {
  await to(0);
  const { t, was } = await grows(1);
  await settled();
  // The end's measure comes with the frame after the last step.
  const measuredAfter = await until(() => js(`(() => { const r = window.__glide, last = r.scrolls.findLast((x) => x.by === 'toEnd<glideStep'), at = last && r.frames.findLast((f) => f.t <= last.t); return !!at && r.frames.at(-1).measures > at.measures; })()`), 3000);
  const r = await drawn(t);
  const d0 = r.draws[0];
  const after = r.frames.filter((f) => f.t >= d0);
  const end = after.at(-1).end;
  const first = after[0];
  const rest = after.at(-1).top; // its end, or short of it by what keeps the line at the top edge whole
  const g = glideOf(r, SLOW, rest);
  if (!g) throw new Error(`no glide among the transcript's scrolls: ${JSON.stringify(r.scrolls.map((x) => x.by))}, frames ${told(after.slice(0, 20))}`);
  const onItsWay = after.filter((f) => f.t >= g.began + 50 && f.t <= g.began + SLOW - 50);
  // The click guard measures every control in view when it is asked to
  // (page.js, measure): the draw asks, and a measure's own marker asks
  // twice more in the frames after it; the glide's steps ask for none
  // (slk.ownGlide), and its end asks for one (slk.ownGlideEnd).
  const inGlide = after.filter((f) => f.t >= g.began + 300 && f.t <= g.began + SLOW - 50);
  const stepsThen = r.scrolls.filter((x) => isStep(x) && x.t >= g.began + 300 && x.t <= g.began + SLOW - 50).length;
  judged(inGlide.length >= 4, `the page drew ${inGlide.length} frames from 300 ms into a glide of ${SLOW} ms: too few to read it by`);
  check('a line that comes is in the transcript at once: in the first frame after the draw the transcript is as tall as it will be, and it is not yet scrolled to its end', end - was.end >= 20 && first.end === end && end - first.top > 4, { was, first, end });
  check(`the transcript goes from where it stood to where it rests at its new end over --reveal, easing out: each of the glide's ${g.steps} steps, one in each frame the page drew in that time, leaves it within ${ON} px of where that curve is at the step's time, and the last, ${g.took} ms after it began, in the first frame drawn once the time is up, puts it at its end`, g.from === was.top && onCurve(g) && end - rest <= 4, { g, rest, frames: told(after.slice(0, 40)) });
  check('... it never goes back, and rests at its end, or short of it by no more than the slack that keeps a line whole', after.every((f, i) => !i || f.top >= after[i - 1].top - 0.5) && end - after.at(-1).top <= 4 && after.filter((f) => f.t > g.last).every((f) => end - f.top <= 4), told(after.slice(-6)));
  check('... through it the transcript counts as at its end: the button to the end shows in no frame', after.every((f) => !f.pill) && !(await js(`${TALK}.classList.contains('has-to-end')`)), after.filter((f) => f.pill).length);
  check('... and the top edge runs through no line of words in any frame: a line shows whole or not at all', after.every((f) => !f.cut), after.filter((f) => f.cut).map((f) => f.t));
  // The line that says what runs now is none of the transcript's text:
  // a cut leaves it on the px it stood on, and so does a glide.
  const rests = after.at(-1).now;
  check(`... the line that says what runs now stands in every one of the glide's ${after.length} frames where it rests when the glide has ended (${rests} px over the lower edge), its words in front of the line that came: it never goes under the edge`, rests !== null && rests > 0 && after.every((f) => f.now !== null && Math.abs(f.now - rests) <= 0.5 && f.shows), [...new Set(after.map((f) => `${f.now}${f.shows ? '' : ' behind'}`))]);
  check('... the transcript holds it there through the glide and lets it go at the glide\'s end', onItsWay.every((f) => f.holds) && !after.at(-1).holds, { onItsWay: onItsWay.filter((f) => !f.holds).length, of: onItsWay.length, last: after.at(-1).holds });
  const moves = after.filter((f, i) => i && f.top !== after[i - 1].top).length;
  check(`... the click guard measures once for the glide, at its end, not at each step: through ${stepsThen} of its steps, in the ${inGlide.length} frames from 300 ms after it began, it measured ${inGlide.at(-1).measures - inGlide[0].measures} times, and after the last step it measured again`, stepsThen >= inGlide.length - 1 && inGlide.at(-1).measures === inGlide[0].measures && measuredAfter, { stepsThen, measuredAfter, measures: after.map((f) => f.measures).join(' ') });
  check(`... each step is a scroll of the page's own (slk.ownScroll), one a frame: ${g.steps} steps, and the transcript stood in another place in ${moves} frames`, g.steps >= moves && g.steps <= after.filter((f) => f.t <= g.last).length + 1, { steps: g.steps, moves, by: [...new Set(r.scrolls.map((x) => x.by))] });
});

// ---------- a line that comes while it glides ----------
await row(async () => {
  await to(3);
  const line = await grows(4);
  const { t, was } = line;
  await sleep(200);
  const mid = await place();
  const t2 = await draw(frame(5));
  await settled();
  const r = await drawn(t);
  const [d0] = r.draws;
  const d1 = r.draws.find((d) => d >= t2);
  if (d1 === undefined) throw new Error(`no draw in the transcript for the second line: ${JSON.stringify(await stands())}`);
  const after = r.frames.filter((f) => f.t >= d0);
  const end = after.at(-1).end;
  const second = after.filter((f) => f.t >= d1);
  const stood = after.findLast((f) => f.t < d1); // the last step before the line came left it there
  const g = glideOf(r, SLOW, after.at(-1).top);
  // The second line is to come while the first's glide is on its way:
  // by the page's clock at its draw, not by how long the check slept.
  const left = togo(line, mid.end, d1);
  judged(left > 8 && !!stood, `the second line came ${Math.round(d1 - d0)} ms after the first, when a glide of ${SLOW} ms has ${left} px to go: too late to come during it`);
  judged(!g || g.frames >= 4, `the page drew ${g?.frames} frames in a glide of ${SLOW} ms: too few to read it by`);
  check('a line that comes while the transcript glides aims it again from where it is: it was on its way, it goes on with no step back, and it rests at the newer end', mid.end - mid.top > 4 && stood.end - stood.top > 4 && second[0].end > mid.end && after.every((f, i) => !i || f.top >= after[i - 1].top - 0.5) && end - after.at(-1).top <= 4, { was, mid, frames: told(after.slice(0, 50)) });
  // Where the transcript rests may differ by the slack from one line to
  // the next: the line that says what runs now takes its new place with
  // the draw, as at a cut, and in no frame between.
  const shifts = after.filter((f, i) => i && f.now !== after[i - 1].now && !r.draws.some((d) => d >= after[i - 1].t - 1 && d <= f.t + 1));
  check(`... and through both the line that says what runs now moves in no frame but one a line came in (${[...new Set(after.map((f) => f.now))].join(', ')} px over the lower edge), with its words in front`, after.every((f) => f.now !== null && f.shows) && !shifts.length, shifts.map((f) => `${Math.round(f.t)}:${f.now}`));
  check(`... over --reveal from then, on the curve from where it stood: each of its ${g?.steps} steps leaves it within ${ON} px of that curve, and the last comes ${g?.took} ms after the line, in the first frame drawn once the time is up`, !!g && g.began >= t2 && Math.abs(g.from - stood.top) <= 1 && onCurve(g), { stood, g });
});

// ---------- the line of the background work, over the one that says what runs now ----------
await row(async () => {
  state.work = true;
  try {
    await to(3);
    const sum = await js(`(() => { const s = ${TALK}.querySelector(':scope > .sp-workfold > summary'); if (!s) return null; window.__glide.waits = [s]; const b = s.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
    if (!sum) throw new Error('no line of background work stands in the transcript');
    await page.untilClickActs(sum);
    const { t } = await grows(4);
    await settled();
    const r = await drawn(t);
    await js('(window.__glide.waits = null, true)');
    const after = r.frames.filter((f) => f.t >= r.draws[0]);
    const last = after.at(-1);
    const g = glideOf(r, SLOW, last.top);
    judged(!g || g.frames >= 4, `the page drew ${g?.frames} frames in a glide of ${SLOW} ms: too few to read it by`);
    check(`the line of the background work stands over the line that says what runs now, and both stand in every one of a glide's ${after.length} frames where they rest when it has ended (${last.work} and ${last.now} px over the lower edge)`, !!g && last.work > last.now && last.now > 0 && after.every((f) => f.work !== null && Math.abs(f.work - last.work) <= 0.5 && Math.abs(f.now - last.now) <= 0.5 && f.shows), [...new Set(after.map((f) => `${f.work}/${f.now}${f.shows ? '' : ' behind'}`))]);
    // The guard reads a line held in place as what it is on screen: a
    // control that did not move. A cut on main leaves it where it stood
    // and it takes a press there at once.
    check('... the line of the background work stood still on screen, so it takes a press at every frame of the glide, as it does after a cut', after.every((f) => f.waits[0] === 0), after.filter((f) => f.waits[0] > 0).map((f) => `${Math.round(f.t - r.draws[0])}:${Math.round(f.waits[0])}`));
  } finally {
    state.work = false;
  }
});

// ---------- a draw during a glide that changes the line that says what runs now ----------
// What the hold says is written on the line (--hold, session.js): a draw
// that changes the line puts another element in its place (slk.keyed),
// and that one is to stand where the first did.
await row(async () => {
  await to(3);
  const line = await grows(4);
  await js(`(window.__glide.line = ${TALK}.querySelector(':scope > .sp-working'), true)`);
  state.verb = 'Reading';
  let t2, mid;
  try {
    ({ mid } = await during(line, async () => {
      t2 = await draw(frame(4));
      if (!(await until(() => js(`${TALK}.querySelector(':scope > .sp-working > .sp-verb')?.textContent === 'Reading'`), 3000))) throw new Error(`the line's other word did not come: ${JSON.stringify(await stands())}`);
    }));
  } finally {
    state.verb = '';
  }
  const other = await js(`(() => { const e = ${TALK}.querySelector(':scope > .sp-working'); return !!e && e !== window.__glide.line && !window.__glide.line.isConnected; })()`);
  await settled();
  const r = await drawn(line.t);
  const d1 = r.draws.find((d) => d >= t2);
  if (d1 === undefined) throw new Error(`no draw in the transcript for the line's other word: ${JSON.stringify(await stands())}`);
  const last = r.frames.at(-1);
  const g = glideOf(r, SLOW, last.top);
  // The frame of the glide's last step lets the line go.
  const lastIn = g && r.frames.findLast((f) => f.t <= g.last);
  const second = r.frames.filter((f) => f.t >= d1 && !!lastIn && f.t < lastIn.t);
  judged(!g || second.length >= 3, `the page drew ${second.length} frames of the glide after the line's other word came: too few to read it by`);
  check('a draw during a glide that changes the line that says what runs now and adds no line (another word in it) puts another element in the line\'s place, and the glide goes on to the end it went to', other && !!g && g.began < d1 && g.last > d1 && last.end === mid.end && last.end - last.top <= 4, { other, g, d1, mid, last });
  check(`... and that element stands in every frame of the glide from its first (${second.length}) where the line rests when the glide has ended (${last.now} px over the lower edge), held there, its words in front`, last.now > 0 && second.every((f) => f.now !== null && Math.abs(f.now - last.now) <= 0.5 && f.shows && f.holds), [...new Set(second.map((f) => `${f.now}${f.shows ? '' : ' behind'}${f.holds ? '' : ' not held'}`))]);
});

// ---------- a draw that adds no line, and the box's fit, during a glide ----------
await row(async () => {
  await to(6);
  const { t, was } = await grows(7);
  await sleep(300);
  await draw(frame(8)); // words join the line: the transcript is no taller
  await sleep(150);
  push(); // a batch that changes nothing: the box is fitted again after it
  await settled();
  const r = await drawn(t);
  const [d0] = r.draws;
  const g = glideOf(r, SLOW, r.frames.at(-1).top);
  // The box is fitted after each batch: the two that follow the line are
  // to come inside the glide's time, by the page's clock.
  const fitted = r.scrolls.filter((x) => x.by.startsWith('fitField<') && x.t > g?.began);
  const fits = fitted.filter((x) => x.t < g?.began + SLOW).length;
  judged(!g || fits >= 2 || fitted.length < 2, `the two batches after the line came late: the box was fitted ${fits} times inside the glide's ${SLOW} ms and ${fitted.length} times since it began`);
  judged(!g || g.frames >= 4, `the page drew ${g?.frames} frames in a glide of ${SLOW} ms: too few to read it by`);
  check(`a draw that adds words to a line, and a batch that changes nothing, leave a glide on its way (the box is fitted after each, ${fits} times during it, and no longer puts the transcript at its end while it glides): one glide, begun at the first line, and every step on its curve`, r.draws.length >= 2 && !!g && g.began < d0 + 5 && g.from === was.top && fits >= 2 && onCurve(g), { draws: r.draws.length, g, frames: told(r.frames.slice(0, 50)) });
});

// ---------- the still rule: what moves takes no press until after the last step ----------
await row(async () => {
  await to(19); // the reply's code block stands above its last lines, with its Copy
  const spots = await js(`(() => {
    const talk = ${TALK}, box = talk.getBoundingClientRect();
    const copy = [...talk.querySelectorAll('.md-copy')].findLast((c) => { const b = c.getBoundingClientRect(); return b.top > box.top + 80 && b.bottom < box.bottom - 80; });
    const out = document.querySelector('#session .sp-ctl.sp-end');
    if (!copy || !out) return null;
    window.__glide.waits = [copy, out];
    const b = copy.getBoundingClientRect();
    const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { on: at === copy ? 'the Copy' : at?.className || at?.tagName, tall: b.height, at: [b.left + b.width / 2, b.top + b.height / 2] };
  })()`);
  if (spots) spots.waits = (await page.untilClickActs(spots.at)).left; // the draw that brought them is past
  if (!spots) throw new Error('no Copy of a code block stands in the middle of the transcript');
  const { t, was } = await grows(20);
  await settled();
  const all = async () => {
    const r = await drawn(t);
    return { ...r, after: r.frames.filter((f) => f.t >= r.draws[0]) };
  };
  let r = await all();
  const step = r.scrolls.findLast((x) => x.by === 'toEnd<glideStep');
  if (!step) throw new Error(`no last step of a glide among the transcript's scrolls: ${JSON.stringify(r.scrolls.map((x) => x.by))}`);
  // The glide's end asks the guard for its one measure, which comes
  // with the frame after the last step's and stamps what the glide moved
  // as moved when that frame is on screen (no later than the frame
  // after it begins): the wait is over the still time after the third
  // frame from the last step's began, however far apart a busy machine
  // draws them. The row reads on until past then.
  await drew(step.t, 5);
  r = await all();
  const by = r.after[r.after.findLastIndex((f) => f.t <= step.t) + 3].t + SHOWN + STILL;
  await drew(by + 20, 2);
  r = await all();
  await js('(window.__glide.waits = null, true)');
  const { after } = r;
  const [d0] = r.draws;
  const end = after.at(-1).end;
  const g = glideOf(r, SLOW, after.at(-1).top);
  // The point a frame asks about is the Copy's middle where it stands in
  // that frame. A press acts where the control stood still under the
  // point and stands under it now (page.js, the still rule): the frames
  // that have the Copy's middle out of the box it stood in are the ones
  // it must refuse in. The guard counts a control as moved when its box
  // is half a px or more from where it last had it (sameBox): the last
  // frame that has the Copy moved so is the last it is seen to move in
  // (the steps after move it less than that, together, near the end).
  let had = after[0].tops[0];
  let last = null;
  for (const f of after) if (Math.abs(f.tops[0] - had) >= 0.5) [had, last] = [f.tops[0], f];
  if (!last) throw new Error(`the Copy moved in no frame: ${told(after.slice(0, 20))}`);
  const moved = after.filter((f) => f.t <= last.t && f.top > was.top + spots.tall / 2 + 1);
  // The frames the row can judge a moving Copy by: those the page drew
  // where the curve has the Copy out of the box it stood in and 2 px or
  // more short of where it rests. Each is one of moved.
  const far = (f) => (after.at(-1).top - was.top) * ease((f.t - g.began) / SLOW);
  const fast = after.filter((f) => f.t > g.began && far(f) > spots.tall / 2 + 3 && after.at(-1).top - was.top - far(f) > 2);
  const soon = after.filter((f) => f.t > last.t && f.at < last.t + 300);
  const late = after.filter((f) => f.at > by + 20);
  judged(fast.length >= 3 && soon.length > 0, `the page drew ${fast.length} frames with the Copy on its way and ${soon.length} in the 300 ms after the frame it last moved in: too few to read a press on it by`);
  // Each frame says how long a press would wait: when the wait ends, by them.
  const ends = Math.max(...after.filter((f) => f.t >= last.t && f.waits[0] > 0).map((f) => f.at + f.waits[0]));
  check(`a control that moves with the transcript (a code block's Copy) takes no press in any of the ${moved.length} frames of the glide that have it moved from under the point, nor in the 300 ms after the frame it last moved in, and takes one again once the still time has passed after the glide's end is on screen`, end > was.end && moved.length >= fast.length && moved.every((f) => f.waits[0] > 0) && soon.every((f) => f.waits[0] > 0) && late.length > 0 && late.every((f) => f.waits[0] === 0),
    { spots, moved: moved.map((f) => `${f.top}:${Math.round(f.waits[0])}`).join(' '), fast: fast.length, soon: soon.map((f) => Math.round(f.waits[0])).join(' '), late: late.map((f) => f.waits[0]).join(' ') });
  check(`... the wait is the still time, as after a cut, and counts from no later than the glide's last step: it ends ${Math.round(ends - last.t)} ms after the frame the Copy last moved in, ${Math.round(ends - step.t)} ms after the glide's last step, which is ${Math.round(by - ends)} ms before the still time has passed after the third frame from that step's`, last.t <= step.t + 20 && ends - last.t >= STILL - 5 && ends <= by, { ends, by, last: { t: last.t, at: last.at }, step });
  check('... and a control outside the transcript (End session) does not move and takes a press at every frame', after.every((f) => f.waits[1] === 0), after.filter((f) => f.waits[1] > 0).map((f) => [Math.round(f.t - d0), Math.round(f.waits[1])]));
});

// ---------- what a glide brings into view is not his scroll's ----------
await row(async () => {
  // The guard takes a control that came into view as still, his to press
  // at once, when his scroll is all it has heard of since its last
  // measure and no script scrolled what holds the control in the still
  // time before. A glide's steps ask for no measure and mark nothing, so
  // his wheel on the list beside the panel during one is all the guard
  // has heard of: the transcript counts as scrolled by a script for as
  // long as it glides (page.js, scrolledAt), and what the glide brought
  // into view waits. The pointer is over the list from before, and the
  // list is off its top, so that his wheel changes nothing there but its
  // place.
  //
  // That line of scrolledAt is all that keeps the Copy from him only when
  // the rest of what the guard asks (page.js, measure: hisAlone,
  // scrolledByScript, where the control came from) says his, so the page
  // itself asks, in the frame that measures his wheel's scroll and before
  // that measure, and says what the guard knew there. The row is run again
  // unless all of this held:
  // - his wheel was all the guard had heard of (hisScroll, no change
  //   since its last measure);
  // - no measure had the Copy in what the transcript shows. A glide's
  //   first step runs before the guard's first measure after the draw, in
  //   the same frame: when that frame comes late the Copy is in view at
  //   that measure, a control that moved, which waits whoever scrolled.
  //   The reply grows from its first frame, which leaves the Copy 118 px
  //   under the view's lower edge, further than a first step inside
  //   190 ms goes;
  // - the last script scroll of the transcript on screen (the draw's own)
  //   was more than the still time before;
  // - the glide was not over.
  // The press is asked where the Copy stands in that frame: a frame
  // later the glide has moved it, and a press outside the box it was
  // measured in waits for that.
  await to(0);
  const other = await js(`(() => {
    const el = [...document.querySelectorAll('*')].find((e) => !e.closest('#session') && e.scrollHeight > e.clientHeight + 100 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.getClientRects().length && e.clientHeight > 100);
    if (!el) return null;
    el.scrollTop = 40;
    window.__glide.other = el;
    const b = el.getBoundingClientRect();
    return { what: el.id || el.className, at: [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)], top: el.scrollTop };
  })()`);
  if (!other) throw new Error('no scroller with room stands beside the panel');
  await mouse('mouseMoved', ...other.at);
  await rested();
  await sleep(900);
  const copies = await js(`${TALK}.querySelectorAll('.md-copy').length`);
  const { t, was, d0 } = await grows(15); // fifteen steps of the reply in one draw: its code block comes with its Copy, drawn under the view's lower edge
  // What the guard knows of the Copy and of the transcript's script
  // scrolls (since: ms since the last one's stamp, less than 0 while that
  // is not on screen yet), and where the Copy stands.
  const SPOT = `(() => {
    const talk = ${TALK}, box = talk.getBoundingClientRect(), all = talk.querySelectorAll('.md-copy'), c = all[all.length - 1], b = c.getBoundingClientRect();
    const at = [b.left + b.width / 2, b.top + b.height / 2], now = performance.now();
    const stamp = (s) => scriptScrolled.get(s)?.at ?? -Infinity;
    const since = Math.max(-1e6, Math.min(1e6, now - Math.max(stamp(talk), stamp(document))));
    // under: it stood under the view's lower edge where the transcript was at the draw (was.top), however far the glide has gone since.
    return { now: Math.round(now), copies: all.length, seen: b.top >= box.top && b.bottom <= box.bottom, under: b.top + talk.scrollTop - ${was.top} >= box.bottom, on: document.elementFromPoint(...at) === c, at, top: talk.scrollTop, end: talk.scrollHeight - talk.clientHeight, other: window.__glide.other.scrollTop, hisScroll, changedSince, measureDue, gliding: gliding.has(talk), record: records.has(c), unseen: unseen.has(c), left: left.has(c), since: Math.round(since) };
  })()`;
  const spot = () => js(SPOT);
  const unshown = (g) => !g.record || g.unseen || g.left;
  const first = await spot();
  await until(async () => { const g = await spot(); return g.now >= d0 + STILL + 100 && g.since >= STILL + 50; }, 2000);
  const before = await spot();
  judged(unshown(before), `a measure had the Copy in what the transcript shows before his wheel came (${JSON.stringify({ record: before.record, unseen: before.unseen, left: before.left })}): the guard has it as a control that moved, and does not ask who scrolled`);
  // The page looks at each frame for his wheel's scroll of the list, and
  // asks in the first that has it: the scroll's event came before the
  // frame's callbacks, and the measure it asked for runs after this one.
  const asking = js(`new Promise((done) => {
    const list = window.__glide.other, t0 = performance.now();
    const look = () => {
      if (list.scrollTop === ${other.top}) return performance.now() - t0 > 3000 ? done(null) : requestAnimationFrame(look);
      const mid = ${SPOT};
      done({ ...mid, waits: slk.clickWaits(...mid.at) });
    };
    requestAnimationFrame(look);
  })`);
  await mouse('mouseWheel', ...other.at, { deltaX: 0, deltaY: 30 });
  const mid = await asking;
  judged(mid !== null, 'his wheel did not move the list beside the panel in 3 s');
  await rested();
  const last = (await from(t)).scrolls.findLast((x) => x.by === 'toEnd<glideStep');
  judged(mid.hisScroll && mid.measureDue && !mid.changedSince, `in the frame that had his wheel's scroll the guard had not heard of it alone (${JSON.stringify({ hisScroll: mid.hisScroll, measureDue: mid.measureDue, changedSince: mid.changedSince })})`);
  judged(unshown(mid), `a measure had the Copy in what the transcript shows before his wheel's (${JSON.stringify({ record: mid.record, unseen: mid.unseen, left: mid.left })})`);
  judged(mid.since >= STILL, `the transcript's last script scroll came on screen ${mid.since} ms before the page asked, inside the still time: that scroll keeps the Copy from him, glide or no glide`);
  judged(mid.gliding, `the page asked about the Copy ${Math.round(mid.now - d0)} ms after the draw, ${Math.round(mid.now - last?.t)} ms after the glide's last step: too late to ask during the glide`);
  check(`a control a glide brought into view (the Copy of a code block that came under the view's lower edge) takes no press while he scrolls the list beside the panel, where his wheel is all the guard has heard of, no measure had the Copy in the transcript's view and the transcript's last script scroll was ${mid.since} ms before: asked in the frame that has his wheel's scroll, ${Math.round(mid.now - d0)} ms after the draw and ${Math.round(last?.t - mid.now)} ms before the glide's last step, a press on the Copy would wait ${Math.round(mid.waits)} ms`, mid.copies === copies + 1 && first.under && mid.seen && mid.on && mid.end > was.end && mid.other !== other.top && !!last && last.t > mid.now && mid.waits > 0, { other, copies, was, first, before, mid, last });
  const left = (await page.untilClickActs((await spot()).at)).left;
  check('... and takes one once it has stood still', left === 0, left);
  await mouse('mouseMoved', ...(await overTalk()));
});

// ---------- at the page's own time ----------
await row(async () => {
  // A frame has to come inside the glide's time for there to be a step
  // to read: the row is run again when none did. Every step is on the
  // curve of that time, and one that comes in its first half leaves the
  // transcript well short of its end (half the time is seven eighths of
  // the way). The first frame after a draw comes inside 60 ms about one
  // time in three on a quiet machine, so the row asks for no step that
  // early, and takes more tries than the others.
  const ms = Number.parseFloat(await slow(false));
  try {
    await to(8);
    const { t, was } = await grows(9);
    await settled();
    const r = await drawn(t);
    const end = r.frames.at(-1).end;
    const g = glideOf(r, ms, r.frames.at(-1).top);
    const steps = r.scrolls.filter((x) => isStep(x) && x.t > g?.began);
    const early = steps.filter((x) => x.t - g.began <= ms / 2);
    judged(!g || steps.length > 0 || g.took < ms, `no frame came inside a glide of ${ms} ms`);
    const got = { ...g, early: early.length, grew: end - was.end, onItsWay: early.every((x) => end - x.top > 4) && steps.every((x, i) => x.top > was.top && x.top >= (steps[i - 1]?.top ?? 0)), there: end - r.frames.at(-1).top <= 4, frames: told(r.frames.slice(0, 12)) };
    check(`with --reveal as motion.css has it (${ms} ms): each of the glide's ${steps.length} steps leaves the transcript within ${ON} px of that time's curve (${got.early} in its first half, well short of its end), and the last step, ${got.took} ms after it began, in the first frame drawn once the time is up, puts it at its end`, ms === 120 && !!g && steps.length > 0 && got.off <= ON && got.grew >= 20 && got.onItsWay && got.there && got.took >= ms && got.late === 0, got);
  } finally {
    await slow(true);
  }
}, 24);

// ---------- after the transcript got shorter at its end ----------
await row(async () => {
  await to(19);
  const tall = await place();
  await to(11); // slk draws it shorter, as a turn's work that folds leaves it
  const short = await place();
  const line = await grows(18);
  const { was } = line;
  const { mid, acted } = await during(line);
  check(`after a draw made the transcript shorter while it was at its end, a line that comes glides as any other: ${Math.round(acted - line.d0)} ms after it the transcript is on its way (the browser's scroll anchoring made up the lost height by itself in the draws after, and is off while the transcript is at its end)`, short.end < tall.end - 100 && mid.end > was.end && mid.top > was.top && mid.end - mid.top > 4 && (await js(`getComputedStyle(${TALK}).overflowAnchor`)) === 'none', { tall, short, was, mid });
  await rested();
});

// ---------- reduced motion ----------
await row(async () => {
  await to(9);
  const media = (reduce) => page.cdp('Emulation.setEmulatedMedia', { features: [...(reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []), ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
  await media(true);
  try {
    const { was, d0 } = await grows(11);
    await settled();
    const after = (await drew(d0, 3)).frames;
    check('with reduced motion set a line that comes puts the transcript at its end in one step: the first frame after the draw has it there', after[0].end - was.end >= 20 && after.every((f) => f.end - f.top <= 4), told(after.slice(0, 8)));
  } finally {
    await media(false);
  }
});

// ---------- the end more than a view away at a frame, with no draw ----------
await row(async () => {
  await to(11);
  const line = await grows(18);
  const { was } = line;
  try {
    // What stands at the end grows by itself, as a picture that loads
    // would. The frames that began once it had grown: one that began
    // before made its step with the end where it was, though the
    // recorder reads the frame after it.
    let grew = 0;
    const { mid } = await during(line, async () => {
      grew = await js(`(${TALK}.lastElementChild.style.minHeight = '${Math.round(was.view * 1.5)}px', performance.now())`);
    });
    const r = await drew(grew, 3);
    const tall = r.frames.filter((f) => f.end > mid.end + was.view);
    check('a glide never falls behind: when what the transcript holds grows during it and the end is more than the view\'s height away at a frame, the transcript is at its end in that frame', mid.end - mid.top > 4 && tall.length > 0 && tall.every((f) => f.end - f.top <= 4), { mid, scrolls: (await from(line.t)).scrolls.slice(0, 6), frames: told(r.frames.slice(0, 10)) });
  } finally {
    await js(`(${TALK}.lastElementChild.style.minHeight = '', true)`);
  }
  await atEnd();
});

// ---------- the panel's size changes during a glide ----------
await row(async () => {
  await to(11);
  const line = await grows(18);
  const { was } = line;
  const size = (height) => page.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height, deviceScaleFactor: 2, mobile: false });
  try {
    const { mid } = await during(line, () => size(840));
    judged(await until(() => js(`window.__glide.frames.filter((f) => f.t >= ${mid.now} && f.end > ${mid.end + 30}).length >= 4`), 4000), 'the page drew fewer than 4 frames with the window shorter in 4 s');
    const r = await from(mid.now);
    // The recorder may read the new height a frame before the page is
    // told of it (the frame it draws with it): from that frame on. That
    // frame is to come while the glide is on its way, by the page's clock.
    const [first, ...smaller] = r.frames.filter((f) => f.end > mid.end + 30);
    const left = togo(line, mid.end, first.t);
    judged(left > 8, `the page drew with the shorter window ${Math.round(first.t - line.d0)} ms after the line came, when a glide of ${SLOW} ms has ${left} px to go: too late to come during it`);
    check('the transcript\'s box changes height during a glide (the window, 60 px shorter): the transcript is at its end in the frame the page draws with the new height, and stays there', mid.end - mid.top > 4 && smaller.every((f) => f.end - f.top <= 4), { mid, frames: told(r.frames.slice(0, 12)) });
  } finally {
    await size(900);
    await until(async () => (await place()).view >= was.view, 2000);
  }
  await sleep(300);
  await atEnd();
});

// ---------- G, and k, during a glide ----------
await row(async () => {
  await to(11);
  const line = await grows(19);
  const { mid, acted } = await during(line, () => page.key('G'));
  // The frames that began once the key was done, but the first.
  const rest = (await drew(acted, 4, 300)).frames.slice(1);
  check('G during a glide puts the transcript at its end in one step: no frame after the key\'s has it on its way', mid.end - mid.top > 4 && rest.every((f) => f.end - f.top <= 4) && new Set(rest.map((f) => f.top)).size === 1, { was: line.was, mid, frames: told(rest.slice(0, 10)) });
});
await row(async () => {
  await to(18);
  const line = await grows(20);
  const { mid, acted } = await during(line, () => page.key('k'));
  await settled();
  const rest = await place();
  const r = await from(line.t);
  const [key] = await keysFrom(line.t);
  const st = strideOf(r, [key], SLOW, rest.end);
  judged(st.frames >= 3, `the page drew ${st.frames} frames inside the step of his k`);
  const after = r.frames.filter((f) => f.t >= acted);
  const glideSteps = r.scrolls.filter((x) => isStep(x) && x.t > key.now).length;
  check(`k during a glide ends it where the transcript stood and goes a step up from there: no step of the line's glide after the key, the transcript ${KEYSTEP} px above where the key found it, on the curve of a glide, none of its last lines held, and nothing brings it to the end`,
    mid.end - mid.top > 4 && glideSteps === 0 && st.steps >= 2 && st.off <= ON && Math.abs(rest.top - (key.top - KEYSTEP)) <= 1 && rest.end - rest.top > 4 && up(after) && after.every((f) => !f.holds), { was: line.was, mid, key, rest, st, glideSteps, frames: told(after.slice(0, 12)) });
  await atEnd();
});

// ---------- his wheel during a glide, and after he has scrolled away ----------
await row(async () => {
  await to(11);
  const line = await grows(18);
  const { mid, acted } = await during(line, () => wheel(-80));
  // His scroll lands in the first frame since the line that has the
  // transcript above where the frame before had it: a glide takes it
  // down only, and in the frame his scroll shows the glide ends where
  // it stands and makes no step, so the frame shows his scroll however
  // far apart the frames are. That frame is to come while the glide is
  // on its way, by the page's clock; a page whose glide goes on over
  // his scroll has no such frame, and the row says so.
  const landing = `window.__glide.frames.filter((f) => f.t >= ${line.d0}).findIndex((f, i, all) => i && f.top < all[i - 1].top - 1)`;
  await until(() => js(`${landing} > 0`), 3000);
  const landed = await js(landing);
  const at = landed > 0 ? (await from(line.d0)).frames[landed].t : acted;
  const left = togo(line, mid.end, at);
  judged(left > 8, `his wheel landed ${Math.round(at - line.d0)} ms after the line came, when a glide of ${SLOW} ms has ${left} px to go: too late to come during it`);
  // To the end of the glide's time and past it, from half a second
  // after his scroll landed (the browser's own way with a wheel).
  await drew(at + 500, 4, SLOW - 500);
  const r = await from(line.d0);
  const rest = r.frames.filter((f) => f.t >= at + 500);
  const next = await grows(19);
  await drew(next.d0, 4, 400);
  const later = await from(next.t);
  const away = await js(`getComputedStyle(${TALK}).overflowAnchor`);
  await atEnd();
  await draw(frame(20));
  await rested();
  const anchor = await js(`getComputedStyle(${TALK}).overflowAnchor`);
  check('his wheel during a glide ends it: from the frames his scroll lands in, the transcript is where his wheel put it, away from its end', mid.end - mid.top > 4 && landed > 0 && rest.every((f) => f.top <= r.frames[landed - 1].top - 20 && f.end - f.top > 30) && new Set(rest.map((f) => f.top)).size === 1, { was: line.was, mid, landed, frames: told(r.frames.slice(0, 30)) });
  check('... and the transcript lets its last lines go in the frame his scroll ends the glide: where they stand is his scroll\'s to say, as every line\'s', landed > 0 && r.frames[landed - 1].holds && r.frames.slice(landed + 1).every((f) => !f.holds), r.frames.slice(Math.max(0, landed - 1), landed + 4).map((f) => `${f.top}:${f.holds}`));
  check('... and a line that comes after he has scrolled away moves nothing: the transcript is taller and stands where it stood, and the button to the end shows', new Set(later.frames.map((f) => f.top)).size === 1 && later.frames.at(-1).pill, told(later.frames.slice(0, 10)));
  check('... through that draw the browser anchored the transcript\'s scroll, as on main (what he reads above the end keeps its place as lines above it change), and through the next draw at its end it does not', away === 'auto' && anchor === 'none', away);
  await atEnd();
});

// ---------- a scroll of his that may be on its way: one step ----------
await row(async () => {
  await to(3);
  // His press held, on a place of the panel's head that is no control.
  const [x, y] = await js(`(() => { const b = document.querySelector('#session .sp-head').getBoundingClientRect(); const c = document.querySelector('#session .sp-ctl.sp-end').getBoundingClientRect(); return [Math.round(c.left - 60), Math.round((b.top + b.bottom) / 2)]; })()`);
  await mouse('mouseMoved', x, y);
  await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
  let held, was, after;
  try {
    held = await js(`slk.hisScrollOn(${TALK})`);
    const line = await grows(4);
    was = line.was;
    after = (await drew(line.d0, 3, 300)).frames;
  } finally {
    await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
  }
  check('while his press is held (a drag of a scroll bar is one) a line that comes puts the transcript at its end in one step, as before', held && after[0].end - was.end >= 20 && after.every((f) => f.end - f.top <= 4), { held, frames: told(after.slice(0, 8)) });
  await rested();
});
await row(async () => {
  // His wheel away from the end and back to it: its scrolls are his for
  // the guard's own time after it (page.js, hisScrollMs). The line is to
  // come inside that time: the transcript's scrolls are still his once it
  // has come, or the row is run again (a busy machine).
  await to(4);
  await wheel(-120);
  judged(await until(async () => { const p = await place(); return p.end - p.top > 60; }, 2000), 'his wheel did not move the transcript up in 2 s');
  await wheel(240);
  judged(await until(async () => { const p = await place(); return p.end - p.top <= 4; }, 2000), 'his wheel did not bring the transcript back to its end in 2 s');
  const { was, d0 } = await grows(5);
  const his = await js(`slk.hisScrollOn(${TALK})`);
  judged(his, 'the line came once the time his wheel\'s scrolls are his was over');
  const after = (await drew(d0, 3, 300)).frames;
  const got = { his, grew: after[0].end - was.end, cut: after.every((f) => f.end - f.top <= 4), frames: told(after.slice(0, 8)) };
  check('within the time his wheel\'s scrolls are his, a line that comes puts the transcript at its end in one step: a glide would pull against his hand', got.grew >= 20 && got.cut, got);
  await rested();
});

// ---------- the transcript rests short of its end by the slack ----------
await row(async () => {
  await to(12);
  const rest = await place();
  await page.asReader(`(slk.ownScroll(${TALK}, (t) => { t.scrollTop = t.scrollHeight - t.clientHeight - 3; }), true)`);
  await rested();
  const short = await place();
  const t = await draw(frame(13)); // words join a line
  await until(() => js(`version >= ${s.version}`));
  const d0 = (await drawn(t)).draws[0];
  await drew(d0 + 40, 3, 400);
  const r = await from(t);
  const tops = [...new Set(r.frames.map((f) => f.top))];
  check('from 3 px short of its end (the slack a whole line may take) a draw that adds no line starts no glide: the transcript is where it will rest from the first frame after the draw, with no step there and back', short.end - short.top >= 2 && short.end - short.top <= 4 && tops.length <= 2 && r.frames.filter((f) => f.t >= d0 + 40).every((f) => f.top === r.frames.at(-1).top), { rest, short, tops });
  await atEnd();
});

// ---------- the turn ends during a glide: the fold's is the one motion ----------
await row(async () => {
  await to(25);
  const line = await grows(26);
  await sleep(200);
  const mid = await place();
  const t = await draw(frame(30));
  await until(() => js(`version >= ${s.version}`));
  const d1 = (await drawn(t)).draws[0];
  // The turn is to end while the glide is on its way, by the page's clock.
  judged(d1 - line.d0 < SLOW - 100, `the turn ended ${Math.round(d1 - line.d0)} ms after the line came: too late to come during a glide of ${SLOW} ms`);
  const after = (await drew(d1 + 20, 6, 700)).frames;
  check('a turn that ends during a glide: its work folds from the transcript\'s end, which is at its end in every frame from the fold\'s first', after.every((f) => f.end - f.top <= 4) && after.at(-1).end < mid.end, { was: line.was, mid, frames: told(after.slice(0, 14)) });
});

// ---------- anchoring is set as his hover is only in a scroll of his ----------
// slk.hisHover hands every change waiting to the guard as the page's
// own, never slk's apply (page.js, changed). A draw of slk's reaches
// seeEnd too (a turn that ends folds its work, and with reduced motion
// the fold is one step, inside the draw): there the anchoring is set
// plainly. Each call of slk.hisHover is taken with its whole stack (a
// stack is cut at ten calls unless asked, and slkApplies is deeper).
await row(async () => {
  await to(25);
  const media = (reduce) => page.cdp('Emulation.setEmulatedMedia', { features: [...(reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []), ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
  await media(true);
  await js('(() => { const own = slk.hisHover; window.__hovers = []; Error.stackTraceLimit = 100; slk.hisHover = (change) => { window.__hovers.push(new Error().stack); return own(change); }; window.__unhover = () => { slk.hisHover = own; }; return true; })()');
  try {
    await grows(26);
    const t = await draw(frame(30)); // the turn ends: its work folds in the draw
    await until(() => js(`version >= ${s.version}`));
    const drawn0 = (await drawn(t)).draws.length;
    const inDraw = (await js('window.__hovers')).filter((st) => /slkApplies/.test(st));
    const folded = await js(`!!${TALK}.querySelector(':scope > details.sp-turn, :scope > .sp-turn')`);
    // His wheel then: the scroll's listener does go through slk.hisHover.
    await js('(window.__hovers.length = 0, true)');
    const [x, y] = await js(`(() => { const b = ${TALK}.getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()`);
    await mouse('mouseWheel', x, y, { deltaX: 0, deltaY: -120 });
    await until(() => js('window.__hovers.length > 0'), 3000);
    const byScroll = await js('window.__hovers.length');
    check('a draw of slk\'s that reaches seeEnd (a turn ends with reduced motion) sets the anchoring plainly: slk.hisHover is called from no stack under slkApplies; his wheel on the transcript does call it',
      drawn0 > 0 && inDraw.length === 0 && byScroll > 0, { draws: drawn0, folded, inDraw: inDraw.map((st) => st.split('\n').slice(2, 20).map((l) => l.trim().split(' ')[1]).join('<')), byScroll });
  } finally {
    await js('(window.__unhover(), true)');
    await media(false);
  }
  await atEnd();
});

// ---------- the end more than the view away in one draw ----------
await row(async () => {
  await page.size(1440, 480);
  try {
    await to(1);
    const was = await place();
    const t = await draw(frame(20));
    await until(async () => (await place()).end > was.end + was.view, 4000);
    const after = (await drew((await drawn(t)).draws[0], 3, 300)).frames;
    check(`a draw that puts the end more than the view's height away (${after[0]?.end - was.end} px in a view of ${was.view}) is one step: the first frame after it has the transcript at its end`, after[0].end - was.end > was.view && after.every((f) => f.end - f.top <= 4), told(after.slice(0, 8)));
  } finally {
    await page.size(1440, 900);
  }
});

// ---------- his scroll toward the end during a glide ----------
const pillShows = () => js(`(() => { const p = document.querySelector('#session .sp-dock > .to-end'); return !!p && !p.hidden; })()`);
await row(async () => {
  await to(11);
  const line = await grows(18);
  const { mid } = await during(line, () => wheel(6));
  await rested();
  const end = await place();
  const pill = await pillShows();
  await grows(19);
  await rested();
  const next = await place();
  check('his wheel toward the end during a glide (6 px down) puts the transcript at its end, where he sent it, and it goes on following: at its end after his wheel with no button to the end, and at its end again after the next line', mid.end - mid.top > 4 && end.end - end.top <= 4 && !pill && next.end > end.end && next.end - next.top <= 4 && !(await pillShows()), { mid, end, pill, next });
  await atEnd();
});
await row(async () => {
  await to(3);
  const line = await grows(18); // 317 px in one draw: more than j's step is left when j comes
  const { mid, left } = await during(line, () => page.key('j'), { wait: 40, more: 75 });
  await rested();
  const end = await place();
  check(`his j during a glide, with more left to the end than j's step (${Math.round(mid.end - mid.top)} px before it, ${left} px by the glide's curve once it was done), puts the transcript at its end: j goes toward the end, and it stays there and follows`, mid.end - mid.top > 70 && end.end - end.top <= 4 && !(await pillShows()), { was: line.was, mid, end });
  await atEnd();
});

// ---------- above the end the browser keeps what he reads in place, from his scroll on ----------
await row(async () => {
  await to(19);
  const atItsEnd = await js(`getComputedStyle(${TALK}).overflowAnchor`);
  await wheel(-300);
  await until(async () => { const p = await place(); return p.end - p.top > 200; }, 2000);
  await until(() => js(`getComputedStyle(${TALK}).overflowAnchor === 'auto'`), 3000); // his scroll's event comes with a frame
  await sleep(700);
  const away = await js(`getComputedStyle(${TALK}).overflowAnchor`);
  // A line he reads, 200 px under the top edge: where its top is in the view.
  const read = () => js(`(() => { const talk = ${TALK}, box = talk.getBoundingClientRect(); const el = window.__read || (window.__read = [...talk.querySelectorAll('p, li, pre')].find((e) => e.getBoundingClientRect().top > box.top + 200)); return Math.round(el.getBoundingClientRect().top - box.top); })()`);
  const r0 = await read();
  // Something above the view grows by itself, with no draw of slk's.
  await js(`(${TALK}.firstElementChild.style.minHeight = (${TALK}.firstElementChild.getBoundingClientRect().height + 150) + 'px', true)`);
  await sleep(300);
  const r1 = await read();
  await js(`(${TALK}.firstElementChild.style.minHeight = '', true)`);
  await sleep(300);
  const r2 = await read();
  await page.size(1180, 900); // the window 260 px narrower: the text flows anew
  await sleep(400);
  const r3 = await read();
  await page.size(1440, 900);
  await sleep(400);
  await js('(window.__read = null, true)');
  check(`once he has scrolled up from the end the browser anchors the transcript's scroll again, with no draw of slk's since (overflow-anchor ${atItsEnd} at its end, ${away} above it): a line he reads keeps its place when a box above the view grows by 150 px (it moved ${r1 - r0} px)`, atItsEnd === 'none' && away === 'auto' && Math.abs(r1 - r0) <= 2, { r0, r1 });
  check(`... and when the window gets 260 px narrower and the text flows anew (it moved ${r3 - r2} px)`, Math.abs(r3 - r2) <= 2, { r2, r3 });
  await atEnd();
});

// ---------- the guard's two calls, asked directly ----------
// What slk.ownGlide and slk.ownGlideEnd do for the guard (page.js), on the
// transcript where his wheel left it above its end: there the panel's own
// answer to a scroll changes nothing (no clip, no end).
const measures = () => js('slk.clickGuardCost().measures');
// unasked waits until the guard has measured nothing for 400 ms.
const unasked = async () => {
  for (let was = -1, n = 0; n < 20; n++) {
    const is = await measures();
    if (is === was) return is;
    was = is;
    await sleep(400);
  }
  throw new Error('the guard never stopped measuring');
};
// above has his wheel leave the transcript above its end, and the guard unasked.
const above = async () => {
  await to(19);
  await wheel(-300);
  judged(await until(async () => { const p = await place(); return p.end - p.top > 200; }, 2000), 'his wheel did not move the transcript up in 2 s');
  await sleep(600);
  return unasked();
};
await row(async () => {
  const m0 = await above();
  // A measure that a step asked for would come with the next frame: the
  // page has drawn four, 400 ms on, when the row reads how many came.
  const stepped = await now();
  await js(`(slk.ownGlide(${TALK}, () => { slk.ownScroll(${TALK}, (t) => { t.scrollTop -= 30; }); ${TALK}.dataset.step = '1'; }), true)`);
  await drew(stepped, 4, 400);
  const m1 = await measures();
  await js(`(slk.ownGlide(${TALK}, () => { document.body.dataset.step = '1'; }), true)`);
  await until(async () => (await measures()) > m1, 4000);
  const m2 = await unasked();
  await js(`(slk.ownGlideEnd(${TALK}), true)`);
  await until(async () => (await measures()) > m2, 4000);
  const m3 = await measures();
  await js(`(delete ${TALK}.dataset.step, delete document.body.dataset.step, true)`);
  check(`a step of a glide (slk.ownGlide) asks the guard for no measure and marks nothing: it scrolled the transcript by 30 px and wrote on the transcript itself, and the guard measured ${m1 - m0} times in the four frames and 400 ms after`, m1 === m0, { m0, m1 });
  check('... what a step changes elsewhere than on the transcript is a change of the page, and is measured', m2 > m1, { m1, m2 });
  check('... and the glide\'s end (slk.ownGlideEnd) asks for the one measure, with nothing else changed at it', m3 > m2, { m2, m3 });
  await atEnd();
});
await row(async () => {
  // The end stamps the transcript as scrolled by a script then: what his
  // wheel brings into view in the still time after is not his alone. A
  // control just under the view, brought in by his wheel: his, with no
  // glide before it; not his, when a glide ended inside the still time
  // before the row asks (by the page's clock, or the row is run again).
  await above();
  await sleep(700);
  await unasked();
  const under = await js(`(() => {
    const talk = ${TALK}, box = talk.getBoundingClientRect();
    const c = [...talk.querySelectorAll('.md-copy, summary')].find((e) => { const b = e.getBoundingClientRect(); return e.checkVisibility() && b.height > 0 && b.top > box.bottom + 10 && b.bottom < box.bottom + 250; });
    if (!c) return null;
    window.__under = c;
    return Math.ceil(c.getBoundingClientRect().bottom - box.bottom) + 20;
  })()`);
  if (!under) throw new Error('no control stands just under the view');
  // Asked in the frame after the one that has his wheel's scroll whole
  // (his scroll is measured by then), and by the page itself, frame by
  // frame, which also says when the control came into view (entered).
  // The browser takes a quarter of a second over a wheel's scroll, and
  // the guard judges the control in the frame it comes into view, early
  // in that: so the row is judged by when it entered, not by when the
  // scroll was whole.
  const waitsNow = `(() => { const b = window.__under.getBoundingClientRect(), box = ${TALK}.getBoundingClientRect(); return { now: performance.now(), seen: b.top >= box.top && b.bottom <= box.bottom, waits: Math.round(slk.clickWaits(b.left + b.width / 2, b.top + b.height / 2)) }; })()`;
  const bring = async () => {
    const was = await place();
    await wheel(under);
    const got = await js(`new Promise((done) => {
      const talk = ${TALK}, t0 = performance.now();
      let entered = null;
      const look = () => {
        if (entered === null && window.__under.getBoundingClientRect().top < talk.getBoundingClientRect().bottom) entered = performance.now();
        if (talk.scrollTop >= ${was.top + under - 2}) return requestAnimationFrame(() => done({ entered, ...${waitsNow} }));
        if (performance.now() - t0 > 2000) return done(null);
        requestAnimationFrame(look);
      };
      look();
    })`);
    judged(got !== null, 'his wheel did not bring the control into view in 2 s');
    return got;
  };
  const alone = await bring();
  await sleep(700);
  await wheel(-under);
  await sleep(900);
  // A glide's step, its scroll's event past (it is the glide's, and
  // asks for nothing), and then its end.
  await js(`(slk.ownGlide(${TALK}, () => { slk.ownScroll(${TALK}, (t) => { t.scrollTop += 2; }); }), true)`);
  await sleep(200);
  const ended = await js(`(slk.ownGlideEnd(${TALK}), performance.now())`);
  const after = await bring();
  await js('(window.__under = null, true)');
  // The control is to come into view inside the still time after the
  // glide's end (the guard judges it a frame or two after the page sees
  // it enter: 100 ms are left for that), and the row to ask inside the
  // still time after that: by the page's clock, or the row is run again.
  judged(after.entered - ended < STILL - 100 && after.now - after.entered < STILL - 20, `his wheel brought the control into view ${Math.round(after.entered - ended)} ms after the glide's end and the check asked ${Math.round(after.now - after.entered)} ms after that: past the still time of ${STILL} ms`);
  check(`a glide's end stamps the transcript as scrolled by a script then: a control his wheel brings into view takes a press at once when no glide came before (it would wait ${alone.waits} ms), and waits the still time when a glide ended ${Math.round(after.entered - ended)} ms before it came into view (${after.waits} ms, asked ${Math.round(after.now - after.entered)} ms after it came)`, alone.seen && alone.waits === 0 && after.seen && after.waits > 0, { under, alone, after });
  await atEnd();
});

// ---------- a step that throws ----------
const OWN = "the check's own throw";
await row(async () => {
  await to(3);
  await js(`(() => { const own = slk.ownGlide; let n = 0; window.__threw = 0; slk.ownGlide = (el, step) => { if (++n === 2) { window.__threw++; throw new Error(${JSON.stringify(OWN)}); } return own(el, step); }; window.__unthrow = () => { slk.ownGlide = own; }; return true; })()`);
  try {
    const { was, d0 } = await grows(4);
    // Past the glide's time by the page's clock, and at rest. The
    // second step throws: the page is to draw three frames inside the
    // glide's time for there to be one.
    const inTime = (await drew(d0, 3, SLOW + 300)).frames.filter((f) => f.t < d0 + SLOW - 100).length;
    await rested();
    const end = await place();
    const threw = await js('window.__threw');
    judged(threw > 0 || inTime >= 3, `the page drew ${inTime} frames in a glide of ${SLOW} ms: no second step to throw in`);
    check('a step that throws does not leave the glide stuck: its next frame was asked for before the step, and the transcript comes to its end', threw === 1 && end.end > was.end && end.end - end.top <= 4, { was, end, threw });
  } finally {
    await js('(window.__unthrow(), true)');
  }
  await atEnd();
});

// ---------- a fold he opens during a glide ----------
await row(async () => {
  state.work = true;
  try {
    await to(3);
    const spot = () => js(`(() => { const s = ${TALK}.querySelector(':scope > .sp-workfold > summary'); if (!s) return null; const b = s.getBoundingClientRect(); return [Math.round(b.left + 40), Math.round(b.top + b.height / 2)]; })()`);
    const press = async (p) => {
      await mouse('mouseMoved', ...p);
      await mouse('mousePressed', ...p, { button: 'left', clickCount: 1 });
      await mouse('mouseReleased', ...p, { button: 'left', clickCount: 1 });
    };
    const shut = async () => {
      const p = await spot();
      await page.untilClickActs(p);
      await press(p);
      await sleep(400);
    };
    const at = await spot();
    if (!at) throw new Error('no line of background work stands in the transcript');
    if (await js(`${TALK}.querySelector(':scope > .sp-workfold').open`)) await shut(); // a try before this one opened it
    await page.untilClickActs(at);
    const line = await grows(9);
    const { mid, acted } = await during(line, () => press(at));
    // By the page's clock, not by a count of frames in a time: the frames from 300 ms after the press was done.
    const rest = (await drew(acted + 300, 2, 400)).frames;
    const open = await js(`${TALK}.querySelector(':scope > .sp-workfold').open`);
    check('a press on the line of the background work during a glide opens it (the line stood still, so the press acts at once), and a fold he opens is a cut: the transcript is at its end from then, and holds no line', mid.end - mid.top > 4 && open && rest.every((f) => f.end - f.top <= 4 && !f.holds), { mid, open, frames: told(rest.slice(0, 12)) });
    await shut();
  } finally {
    state.work = false;
  }
  await to(3);
});

// ---------- G and the button to the end, from above the end ----------
// away has his wheel take the transcript up from its end, and waits
// until it rests and no scroll of his may be on its way (the page's
// answer: a glide would not start under one).
const away = async (by) => {
  await wheel(-by);
  await until(async () => { const at = await place(); return at.end - at.top > 4; }, 2000);
  await rested();
  judged(await until(() => js(`!slk.hisScrollOn(${TALK})`), 2000), 'a scroll of his still counted as on its way 2 s after his wheel');
  return place();
};
// went is the glide his press began (what the recorder has since the
// page's time t, the transcript at rest again): the glide, the scroll it
// began by, and the frames from the page's time `acted`, once the press
// was done. A page that cuts has no such scroll, and is judged.
const went = async (t, acted) => {
  await settled();
  const rest = await place();
  const r = await from(t);
  const g = glideOf(r, SLOW, rest.top);
  judged(!g || g.frames >= 3, `the page drew ${g?.frames} frames inside the glide`);
  return { rest, g, began: r.scrolls.findLast((x) => x.by.startsWith('follow<')), frames: r.frames.filter((f) => f.t >= acted) };
};
const down = (frames) => frames.every((f, i) => !i || f.top >= frames[i - 1].top - 0.5);
await row(async () => {
  await to(15);
  await inPanel();
  const was = await away(200);
  const t = await now();
  await page.key('G');
  const { rest, g, began, frames } = await went(t, await now());
  check(`G from ${Math.round(was.end - was.top)} px above the end, which is less than the view's height (${was.view}), brings the transcript there by the glide: from where it stood, each step on the curve of the page's time, no frame further from the end than the one before, and at its end at rest`, was.end - was.top > 100 && was.end - was.top < was.view && !!g && began.by.startsWith('follow<goEnd') && Math.abs(g.from - was.top) <= 1 && onCurve(g) && down(frames) && rest.end - rest.top <= 4, { was, rest, g, by: began?.by, frames: told(frames.slice(0, 12)) });
  check('... through it the transcript counts as at its end, and holds its last lines: no frame has the button to the end, and the next line that comes is followed', frames.every((f) => !f.pill) && frames.some((f) => f.holds) && !frames.at(-1).holds && (await (async () => { await grows(18); await rested(); const at = await place(); return at.end > rest.end && at.end - at.top <= 4 && !(await pillShows()); })()), told(frames.slice(0, 12)));
});
await row(async () => {
  await to(15);
  await inPanel();
  const was = await away(5000);
  const t = await now();
  await page.key('G');
  const { rest, g, began, frames } = await went(t, await now());
  check(`G from ${Math.round(was.end - was.top)} px above the end, further than the view's height (${was.view}), cuts to the view's height short of the end and glides from there: no frame after the key has the transcript further from its end than the view's height, the glide begins ${Math.round(rest.top - (g?.from ?? NaN))} px short of where it rests, each step on the curve, and it is at its end at rest`, was.end - was.top > was.view + 100 && !!g && began.by.startsWith('follow<goEnd') && rest.top - g.from <= was.view && rest.top - g.from > was.view - 10 && frames.every((f) => f.end - f.top <= was.view) && onCurve(g) && down(frames) && rest.end - rest.top <= 4, { was, rest, g, by: began?.by, frames: told(frames.slice(0, 12)) });
});
await row(async () => {
  await to(11);
  const was = await away(120);
  await grows(18); // lines come under where he reads: the button to the end shows
  await rested();
  judged(await until(pillShows, 2000), 'the button to the end did not show for the lines that came while he was above the end');
  const at = await js(`(() => { const b = document.querySelector('#session .sp-dock > .to-end button').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()`);
  const from0 = await place();
  await mouse('mouseMoved', ...at);
  await page.untilClickActs(at);
  const t = await now();
  await mouse('mousePressed', ...at, { button: 'left', clickCount: 1 });
  await mouse('mouseReleased', ...at, { button: 'left', clickCount: 1 });
  const { rest, g, began, frames } = await went(t, await now());
  await mouse('mouseMoved', ...(await overTalk()));
  check(`a press on the button to the end, ${Math.round(from0.end - from0.top)} px above the end, brings the transcript there by the same glide, and the button is gone from the first frame after the press: it counts as at its end from the press`, from0.end - from0.top > was.end - was.top + 100 && from0.end - from0.top < from0.view && !!g && began.by.startsWith('follow<goEnd') && Math.abs(g.from - from0.top) <= 1 && onCurve(g) && down(frames) && frames.every((f) => !f.pill) && rest.end - rest.top <= 4, { was, from0, rest, g, by: began?.by, frames: told(frames.slice(0, 12)) });
});
await row(async () => {
  await to(15);
  await inPanel();
  const media = (reduce) => page.cdp('Emulation.setEmulatedMedia', { features: [...(reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []), ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
  const was = await away(200);
  await media(true);
  try {
    await page.key('G');
    const after = (await drew(await now(), 4, 300)).frames.slice(1);
    check('with reduced motion set G from above the end is one step: no frame after the key\'s has the transcript on its way', was.end - was.top > 100 && after.every((f) => f.end - f.top <= 4) && new Set(after.map((f) => f.top)).size === 1, { was, frames: told(after.slice(0, 10)) });
  } finally {
    await media(false);
  }
});
await row(async () => {
  await to(15);
  await inPanel();
  await wheel(-200);
  await until(async () => { const at = await place(); return at.end - at.top > 150; }, 2000);
  const was = await place();
  const his = await js(`slk.hisScrollOn(${TALK})`);
  await page.key('G');
  const after = (await drew(await now(), 4, 300)).frames.slice(1);
  judged(his, 'his wheel no longer counted as on its way when G came');
  check('G within the time his wheel\'s scrolls are his is one step: a glide would pull against his hand', was.end - was.top > 150 && after.every((f) => f.end - f.top <= 4) && new Set(after.map((f) => f.top)).size === 1, { was, frames: told(after.slice(0, 10)) });
  await sleep(600);
  await atEnd();
});
await row(async () => {
  // A key of his that scrolls the transcript (k, j) is the page's own
  // scroll: unlike his wheel it keeps nothing of his on its way, and G
  // while its step is on its way glides to the end from where the step
  // had the transcript.
  await to(15);
  await inPanel();
  const t0 = await now();
  for (let i = 0; i < 3; i++) await page.key('k');
  await until(async () => { const at = await place(); return at.end - at.top > 20; }, 2000);
  const his = await js(`slk.hisScrollOn(${TALK})`);
  const t = await now();
  await page.key('G');
  const acted = await now();
  const ks = await keysFrom(t0);
  const G = (await js(`window.__glide.keys.filter((k) => k.now >= ${t} && k.key === 'G')`))[0];
  judged(!!G && G.now < ks[0].now + SLOW - 200, `G came ${Math.round(G?.now - ks[0]?.now)} ms after his first k: not while its step of ${SLOW} ms was on its way`);
  const { rest, g, began, frames } = await went(t, acted);
  const late = (await from(G.now)).scrolls.filter((x) => x.by === STRIDE).length;
  check(`G ${Math.round(G.now - ks[0].now)} ms after his k, the step of three k on its way (${Math.round(rest.end - G.top)} px above the end): the step ends, and the transcript glides to its end from where it stood; no scroll of his counts as on its way`, ks.length === 3 && rest.end - G.top > 4 && !his && late === 0 && !!g && began.by.startsWith('follow<goEnd') && Math.abs(g.from - G.top) <= 1 && onCurve(g) && down(frames) && rest.end - rest.top <= 4, { G, his, rest, g, late, by: began?.by, frames: told(frames.slice(0, 12)) });
});
// A draw of slk's between his press and the event of the scroll the
// press made. The tab is hidden, so no frame is drawn and no scroll
// event comes; G is sent as a key event; slk draws the reply's next
// steps with a line taken off the transcript's top (a long transcript
// loses an old line with every new one); the tab shows again. A draw
// that finds the transcript not at its end runs with the browser's
// scroll anchoring and follows nothing: the anchoring made up for the
// line taken off by moving the transcript, and the glide's first step
// read that as a scroll of his and ended where the transcript stood.
await js(`(window.__glide.events = 0, ${TALK}.addEventListener('scroll', () => window.__glide.events++), true)`);
const tabs = { me: null, away: null };
for (const by of [180, 1500]) {
  await row(async () => {
    const href = await js('location.href');
    tabs.me ||= (await page.tabs()).find((x) => x.url === href)?.id;
    if (!tabs.me) throw new Error('the page\'s own tab is not listed');
    tabs.away ||= (await page.cdp('Target.createTarget', { url: 'about:blank', background: true })).targetId;
    state.pre = '<p class="sp-earlier">3 earlier lines not shown.</p>';
    let was, lineOff, keyed, drawn1, events, hidden;
    try {
      await to(15);
      await inPanel();
      was = await away(by);
      lineOff = await js(`Math.round(${TALK}.querySelector(':scope > .sp-earlier')?.getBoundingClientRect().height ?? 0)`);
      await page.cdp('Target.activateTarget', { targetId: tabs.away });
      const unseen = await until(() => js(`document.visibilityState === 'hidden'`), 3000);
      const t = await now();
      const e0 = await js('window.__glide.events');
      await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'G', code: 'KeyG', windowsVirtualKeyCode: 71, text: 'G', unmodifiedText: 'G', modifiers: 8 });
      await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'G', code: 'KeyG', windowsVirtualKeyCode: 71, modifiers: 8 });
      keyed = await until(() => js(`window.__glide.scrolls.some((x) => x.t >= ${t})`), 2000);
      state.pre = '';
      state.name = frame(18);
      push();
      drawn1 = await until(() => js(`version >= ${s.version} && window.__glide.draws.some((d) => d >= ${t}) && !${TALK}.querySelector(':scope > .sp-earlier')`), 4000);
      events = (await js('window.__glide.events')) - e0;
      hidden = unseen && (await js(`document.visibilityState === 'hidden'`));
    } finally {
      state.pre = '';
      await page.cdp('Target.activateTarget', { targetId: tabs.me });
      await until(() => js(`document.visibilityState === 'visible'`), 3000);
    }
    judged(hidden && keyed && drawn1 && events === 0, `the draw did not come between G and its scroll's event with the tab hidden: ${JSON.stringify({ hidden, keyed, drawn1, events })}`);
    await settled();
    const shownAt = await place();
    const pill = await pillShows();
    await grows(20);
    await rested();
    const next = await place();
    check(`G from ${Math.round(was.end - was.top)} px above the end, then, before the event of its scroll (the tab hidden: no frame), a draw of slk's that takes a line off the transcript's top (${lineOff} px) and adds lines at its end, then the tab shows: the transcript is at its end with no button to the end, and the next line that comes is followed`, lineOff > 0 && shownAt.end - shownAt.top <= 4 && !pill && next.end > shownAt.end && next.end - next.top <= 4 && !(await pillShows()), { was, lineOff, short: shownAt.end - shownAt.top, pill, nextShort: next.end - next.top });
  });
}
await row(async () => {
  await to(15);
  await inPanel();
  const was = await away(150);
  // spot(true) asks the guard about the Copy where it stands, in the
  // same script: asked in a second one, the glide had moved the Copy off
  // the place read in the first on a busy machine, and the guard was
  // asked about whatever stood there then (it waits 0 for no control).
  const spot = (asks = false) => js(`(() => { const talk = ${TALK}, box = talk.getBoundingClientRect(), c = [...talk.querySelectorAll('.md-copy')].findLast((e) => { const b = e.getBoundingClientRect(); return b.top >= box.top && b.bottom <= box.bottom; }); if (!c) return null; const b = c.getBoundingClientRect(), at = [b.left + b.width / 2, b.top + b.height / 2]; return { now: performance.now(), at, top: talk.scrollTop, waits: ${asks} ? slk.clickWaits(at[0], at[1]) : null }; })()`);
  const before = await spot();
  if (!before) throw new Error('no Copy of a code block stands in the view');
  const still = (await page.untilClickActs(before.at)).left;
  const t = await now();
  await page.key('G');
  await sleep(150);
  const mid = await spot(true);
  const waits = mid?.waits;
  const { g } = await went(t, t);
  judged(!g || (!!mid && g.last > mid.now + 20 && mid.top > before.top + 8), `the check asked about the Copy ${Math.round(mid?.now - g?.began)} ms after the glide began, ${Math.round((mid?.top ?? NaN) - before.top)} px on its way: not during it`);
  const left = (await page.untilClickActs((await spot()).at)).left;
  check(`a control G's glide moves (a code block's Copy) takes no press on its way, as in any glide: it took one before G, asked ${Math.round(mid?.now - g?.began)} ms after the glide began a press would wait ${Math.round(waits)} ms, and it takes one again once it has stood still`, still === 0 && !!g && waits > 0 && left === 0, { was, before, mid, waits, g, left });
});

// ---------- k and j: a step by the same glide ----------
const key = (k, repeat = false) => page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), text: k, unmodifiedText: k, autoRepeat: repeat });
const keyUp = (k) => page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) });
// stepped waits out the steps of his keys since the page's time t and
// reads them: what the recorder has, the keys, the steps against the
// keys (strideOf), where the transcript rests, and the frames from the
// first key on.
const stepped = async (t, ms = SLOW) => {
  await settled();
  const rest = await place();
  const r = await from(t);
  const keys = await keysFrom(t);
  const st = strideOf(r, keys, ms, rest.end);
  return { rest, r, keys, st, frames: r.frames.filter((f) => f.t >= keys[0]?.now) };
};
await row(async () => {
  await to(11);
  await inPanel();
  const was = await place();
  // What changes in the page from the key on, for the row's own words
  // when the guard measured inside the step: each kind of change, how
  // often, and when the first and the last came.
  await js(`(() => { const seen = (window.__changes = []); const at = (n) => (n.nodeType === 1 ? n : n.parentElement); window.__changesOff = new MutationObserver((list) => { for (const m of list) seen.push([Math.round(performance.now()), m.type + ' ' + (m.attributeName || '') + ' ' + (at(m.target)?.tagName || '') + '.' + String(at(m.target)?.className || '').slice(0, 40) + '#' + (at(m.target)?.id || '') + ([...m.addedNodes, ...m.removedNodes].some((n) => n.className === 'shown-mark') ? ' (a shown-mark)' : '')]); }); window.__changesOff.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); return true; })()`);
  const t = await now();
  await page.key('k');
  const { rest, r, keys, st, frames } = await stepped(t);
  const changes = await js(`(() => { window.__changesOff.disconnect(); const by = {}; for (const [t, k] of window.__changes) (by[k] ||= []).push(t); return Object.entries(by).map(([k, ts]) => ts.length + ' x ' + k + ', ' + ts[0] + ' to ' + ts.at(-1)); })()`);
  judged(st.frames >= 3, `the page drew ${st.frames} frames inside the step of his k`);
  // The guard measures once for a step, at its end: none between its
  // first scroll and its last.
  const first = r.scrolls.find((x) => x.by === STRIDE);
  const inside = frames.filter((f) => f.t > first.t && f.t < st.last);
  const measuredInside = inside.length ? inside.at(-1).measures - inside[0].measures : 0;
  check(`k with the transcript at its end goes a step up by the glide: ${KEYSTEP} px over the glide's time on its curve, a step in each frame, no frame back down, and it rests ${KEYSTEP} px above the end; the guard measured nothing between the step's first scroll and its last`,
    was.end - was.top <= 4 && keys.length === 1 && st.steps >= st.frames - 2 && st.off <= ON && st.last - keys[0].now >= SLOW && Math.abs(rest.top - (was.top - KEYSTEP)) <= 1 && up(frames) && measuredInside === 0, { was, rest, key: keys[0], st, measuredInside, measures: inside.map((f) => `${Math.round(f.t)}:${f.measures}`).join(' '), changes, frames: told(frames.slice(0, 12)) });
  // j from there: a step that reaches the end is his way to the end.
  const t2 = await now();
  await page.key('j');
  const acted = await now();
  const { rest: back, g, began, frames: f2 } = await went(t2, acted);
  const pill = await pillShows();
  await grows(18);
  await rested();
  const next = await place();
  check(`j from ${KEYSTEP} px above the end is his way to the end: the same glide as G's, from where the transcript stood, the button to the end gone, and the next line that comes is followed`, !!g && began.by.startsWith('follow<goEnd<stepBy') && Math.abs(g.from - rest.top) <= 1 && onCurve(g) && down(f2) && back.end - back.top <= 4 && !pill && next.end > back.end && next.end - next.top <= 4, { rest, back, g, by: began?.by, pill, next, frames: told(f2.slice(0, 12)) });
});
for (const [name, press, steps] of [['a second k while the first is on its way goes a step from where the first was going', ['k', 'k'], -2], ['k, k and j while each is on its way leave it one step up: a j takes back a k', ['k', 'k', 'j'], -1]]) {
  await row(async () => {
    await to(15);
    await inPanel();
    const was = await place();
    const t = await now();
    for (const k of press) {
      await page.key(k);
      await sleep(80);
    }
    const { rest, keys, st, frames } = await stepped(t);
    judged(keys.length === press.length && keys.at(-1).now < keys[0].now + SLOW - 200, `the last key came ${Math.round(keys.at(-1)?.now - keys[0]?.now)} ms after the first: not while its step of ${SLOW} ms was on its way`);
    judged(st.frames >= 4, `the page drew ${st.frames} frames inside the steps`);
    check(`${name}: every step on the curve of its key, and the transcript rests ${-steps * KEYSTEP} px above the end`, st.off <= ON && st.to === was.top + steps * KEYSTEP && Math.abs(rest.top - st.to) <= 1, { was, rest, keys, st, frames: told(frames.slice(0, 14)) });
    await atEnd();
  });
}
// k and j in one frame, away from the end: the j takes the k back before
// the transcript has moved, so where the j sends it is where it stands.
await row(async () => {
  await to(15);
  await inPanel();
  await page.key('k');
  await settled();
  const was = await place();
  const t = await now();
  await js(`(() => { for (const key of ['k', 'j']) document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); })()`);
  const { rest, keys, frames } = await stepped(t);
  judged(keys.length === 2 && keys[1].top === keys[0].top, `the page took ${keys.length} keys, the second with the transcript at ${keys[1]?.top} where the first found it at ${keys[0]?.top}: not in one frame`);
  check(`k and j in one frame, ${KEYSTEP} px above the end, leave the transcript where it stood: the j takes the k back though the transcript has not moved yet, and no frame has it elsewhere`, was.end - was.top > 4 && Math.abs(rest.top - was.top) <= 1 && frames.every((f) => Math.abs(f.top - was.top) <= 1), { was, rest, keys, frames: told(frames.slice(0, 12)) });
  await atEnd();
});
// Another scroll than the step's own ends a step, which the step learns
// at its next frame: a k that comes before that frame goes a step from
// where that scroll left the transcript, not from where the old step was
// going. The three are in one task of the page, so no frame comes
// between: k, a scroll of the page's own that takes the transcript
// FAR px up (as a draw that takes a line off the top does), and k.
await row(async () => {
  const FAR = 300;
  await to(15);
  await inPanel();
  const was = await place();
  const t = await now();
  await js(`(() => {
    const k = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }));
    k();
    slk.ownScroll(${TALK}, (el) => { el.scrollTop -= ${FAR}; });
    k();
    return true;
  })()`);
  const { rest, keys, frames } = await stepped(t);
  judged(keys.length === 2 && Math.abs(keys[1].top - (keys[0].top - FAR)) <= 1, `the page took ${keys.length} keys, the second with the transcript at ${keys[1]?.top} where the first found it at ${keys[0]?.top}: not with the scroll between them`);
  check(`k, a scroll of the page's own ${FAR} px up, and k, with no frame between: the second k goes a step up from where that scroll left the transcript (it rests ${FAR + KEYSTEP} px above where the first found it), and no frame has it further down than the scroll left it`,
    Math.abs(rest.top - (was.top - FAR - KEYSTEP)) <= 1 && frames.every((f) => f.top <= was.top - FAR + 1), { was, rest, keys, frames: told(frames.slice(0, 12)) });
  await atEnd();
});
// A key he holds. The page's own timers send the keys (a key the check
// sends comes when a busy machine lets it): the press, the first repeat
// after a keyboard's delay, longer than a step takes, and seven more,
// each EVERY after the one before, but one that comes late: LATE times
// what the repeats before it took, by the page's own count (the middle
// of the last three), so it is late by a share of a repeat whatever the
// timers did. The step's time is the slowed one and a repeat's half of
// it, so that a timer a busy machine fires late is late by a small share
// of a repeat; the row reads each repeat against what the page counted
// as usual before it.
await row(async () => {
  const EVERY = 600;
  const LATE = 1.2;
  const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  await to(15);
  await inPanel();
  const was = await place();
  const t = await now();
  await js(`(() => {
    const stamps = [];
    const mid = ${mid};
    const send = () => {
      const e = new KeyboardEvent('keydown', { key: 'k', repeat: stamps.length > 0, bubbles: true, cancelable: true });
      stamps.push(e.timeStamp);
      document.dispatchEvent(e);
      if (stamps.length === 9) return (window.__held = true);
      const gaps = stamps.slice(2).map((x, i) => x - stamps[i + 1]);
      setTimeout(send, stamps.length === 1 ? ${SLOW + 150} : stamps.length === 5 ? ${LATE} * mid(gaps.slice(-3)) : ${EVERY});
    };
    window.__held = false;
    send();
    return true;
  })()`);
  judged(await until(() => js('window.__held'), SLOW + 150 + 9 * EVERY + 3000), 'the page\'s timers did not send the nine keys');
  const { rest, keys, st, frames } = await stepped(t, SLOW);
  const gaps = keys.slice(2).map((k, i) => Math.round(k.stamp - keys[i + 1].stamp));
  const delay = Math.round(keys[1]?.stamp - keys[0]?.stamp);
  // shares: how long each repeat took to come beside what the page
  // counted as usual before it (the middle of the three before). The
  // fourth is the late one. A timer that fired later than that on a busy
  // machine made another repeat late by more than the row is about.
  const shares = gaps.map((g, i) => (i ? Math.round(g / mid(gaps.slice(Math.max(0, i - 3), i)) * 100) / 100 : 1));
  const usual = mid(gaps);
  const late = shares[3];
  judged(keys.length === 9 && keys.slice(1).every((k) => k.repeat) && delay >= SLOW, `the page took ${keys.length} keys, the first repeat ${delay} ms after the press`);
  judged(shares.every((x) => x >= 0.75 && x <= 1.4) && late >= 1.1, `the page's timers sent the repeats ${gaps.join(', ')} ms apart (${shares.join(', ')} of what was usual before each), where the check asks for ${EVERY} and once ${LATE} times the usual`);
  // From the third repeat on (the first is a press; the second starts
  // from where that press's step stands): what each repeat found, and how
  // fast its step goes beside the speed the keyboard repeats at.
  const even = KEYSTEP / usual;
  const runs = st.runs.slice(3);
  const speeds = runs.map((q) => Math.round(Math.abs(q.to - q.from) / q.ms / even * 100) / 100);
  // Where the page took a repeat, the step before it had not arrived,
  // by where the transcript stood then and by that step's time.
  const moving = runs.every((q, i) => Math.abs(keys[i + 3].top - st.runs[i + 2].to) > 1 && q.now < st.runs[i + 2].now + st.runs[i + 2].ms);
  check(`a k he holds keeps the transcript going: 9 keys (8 repeats, ${usual} ms apart, one of them ${late} times the usual after the one before, the first ${delay} ms after the press) take it ${9 * KEYSTEP} px up; the first repeat eases out as a press, each one after it is a step at one speed from where the transcript stands; from the third repeat on every repeat, the late one too, finds the transcript still on its way, and its step's px per ms are ${Math.min(...speeds)} to ${Math.max(...speeds)} of the speed the key repeats at; no frame back down`,
    st.off <= 2 && Math.abs(rest.top - (was.top - 9 * KEYSTEP)) <= 1 && up(frames) && !st.runs[1].run && st.runs.slice(2).every((q) => q.run) && moving && Math.min(...speeds) >= 0.65 && Math.max(...speeds) <= 1.45, { was, rest, off: st.off, segs: st.segs, gaps, shares, delay, speeds, moving, frames: told(frames.slice(0, 20)) });
  await atEnd();
});
await row(async () => {
  // A line that comes while his step is on its way is not followed: he
  // left the end with the key.
  await to(11);
  await inPanel();
  const was = await place();
  const t = await now();
  await page.key('k');
  await sleep(100);
  const line = await grows(18);
  const { rest, keys, st, frames } = await stepped(t);
  judged(line.d0 < keys[0].now + SLOW - 200, `the line came ${Math.round(line.d0 - keys[0].now)} ms after his k: not while its step of ${SLOW} ms was on its way`);
  const followed = (await from(t)).scrolls.filter((x) => x.by.startsWith('follow<') || isStep(x)).length;
  check(`a line that comes (${rest.end - was.end} px) while his k's step is on its way is not followed: the step goes on to ${KEYSTEP} px above where the end was, on its curve, no glide to the end begins, and the button to the end says what came`, rest.end > was.end && followed === 0 && st.off <= ON && Math.abs(rest.top - (was.top - KEYSTEP)) <= 1 && up(frames) && (await pillShows()), { was, rest, st, followed, frames: told(frames.slice(0, 12)) });
  await atEnd();
});
// A line that comes after his k and before the frame of its first
// step, the transcript still standing at its end: not followed either.
// The tab is hidden, so no frame comes between the key and slk's draw
// (as in the rows of G above). Read by how far the transcript is from
// its end, the draw found it there and followed the line.
await row(async () => {
  const href = await js('location.href');
  tabs.me ||= (await page.tabs()).find((x) => x.url === href)?.id;
  if (!tabs.me) throw new Error('the page\'s own tab is not listed');
  tabs.away ||= (await page.cdp('Target.createTarget', { url: 'about:blank', background: true })).targetId;
  let was, keyed, drawn, steps, hidden;
  try {
    await to(11);
    await inPanel();
    was = await place();
    await page.cdp('Target.activateTarget', { targetId: tabs.away });
    const unseen = await until(() => js(`document.visibilityState === 'hidden'`), 3000);
    const t = await now();
    await key('k');
    await keyUp('k');
    keyed = await until(async () => (await keysFrom(t)).length === 1, 2000);
    state.name = frame(18);
    push();
    drawn = await until(() => js(`version >= ${s.version} && window.__glide.draws.some((d) => d >= ${t})`), 4000);
    steps = (await from(t)).scrolls.filter((x) => x.by === STRIDE).length;
    hidden = unseen && (await js(`document.visibilityState === 'hidden'`));
  } finally {
    await page.cdp('Target.activateTarget', { targetId: tabs.me });
    await until(() => js(`document.visibilityState === 'visible'`), 3000);
  }
  judged(hidden && keyed && drawn && steps === 0, `the draw did not come between his k and its first step with the tab hidden: ${JSON.stringify({ hidden, keyed, drawn, steps })}`);
  await settled();
  const rest = await place();
  check(`a line that comes (${rest.end - was.end} px) after his k and before the frame of its first step (the tab hidden: no frame), the transcript still standing at its end, is not followed: the tab shows, and the transcript rests ${KEYSTEP} px above where the end was, with the button to the end`, was.end - was.top <= 4 && rest.end > was.end && Math.abs(rest.top - (was.top - KEYSTEP)) <= 1 && (await pillShows()), { was, rest });
  await atEnd();
});
await row(async () => {
  // His wheel while a step is on its way: the step ends where the
  // transcript stands, as a line's glide does.
  await to(15);
  await inPanel();
  const t = await now();
  await page.key('k');
  await sleep(150);
  const mid = await place();
  await wheel(-80);
  judged(await until(async () => (await place()).top < mid.top - 40, 2000), 'his wheel did not move the transcript');
  const wheeled = await now();
  const { rest, keys, st } = await stepped(t);
  judged(wheeled < keys[0].now + SLOW - 200, `his wheel showed ${Math.round(wheeled - keys[0].now)} ms after his k: not while its step of ${SLOW} ms was on its way`);
  const after = (await from(wheeled + 50)).scrolls.filter((x) => x.by === STRIDE).length;
  check(`his wheel while his k's step is on its way ends the step: no step of it after his wheel's scroll shows, and the transcript rests where his wheel left it, further up than the step was going`, after === 0 && rest.top < keys[0].top - KEYSTEP - 8, { mid, rest, key: keys[0], st, after });
  await sleep(600);
  await atEnd();
});
// k within the half second after his wheel on the transcript: a scroll
// of his may still be on its way (a trackpad's tail), and it would end a
// glide short of its step. So the step is one frame's, as G's way to the
// end is a cut there.
await row(async () => {
  await to(15);
  await inPanel();
  const was = await place();
  await wheel(-80);
  let stood = was;
  judged(await until(async () => {
    const at = await place();
    const still = at.top === stood.top && at.top < was.top - 40;
    stood = at;
    return still;
  }, 2000), 'his wheel did not move the transcript and leave it standing');
  const t = await now();
  await key('k');
  await keyUp('k');
  const within = await js(`slk.hisScrollOn(${TALK})`);
  const { rest, r, keys } = await stepped(t);
  judged(within && keys.length === 1 && keys[0].top === stood.top, `his k came ${Math.round(keys[0]?.now - stood.now)} ms after the transcript stood where his wheel left it, and found it at ${keys[0]?.top} where it stood at ${stood.top}: not while a scroll of his may be on its way`);
  const steps = r.scrolls.filter((x) => x.by === STRIDE).length;
  const first = r.frames.find((f) => f.t > keys[0].now);
  check(`k within the half second after his wheel on the transcript is one step, as before: no step of a glide, the frame after the key has the transcript ${KEYSTEP} px above where the key found it, and it rests there`, steps === 0 && Math.abs(first?.top - (keys[0].top - KEYSTEP)) <= 1 && Math.abs(rest.top - (keys[0].top - KEYSTEP)) <= 1, { was, stood, key: keys[0], rest, steps, first });
  await sleep(600);
  await atEnd();
});
// A step's end tells the click guard (strideStep, slk.ownGlideEnd): from
// then the transcript is no longer scrolled by a script frame by frame,
// and what his own scroll brings into view is his to press at once. The
// still time after the step's last scroll is waited out, then his wheel
// takes the transcript up, and the page asks in the first frame that
// has a Copy whole in view that was not there before.
await row(async () => {
  await to(20);
  await inPanel();
  const t = await now();
  await page.key('k');
  const { r } = await stepped(t);
  const lastStep = r.scrolls.findLast((x) => x.by === STRIDE);
  judged(!!lastStep, 'his k made no step of a glide');
  await until(async () => (await now()) >= lastStep.t + STILL + 300 && !(await js(`slk.hisScrollOn(${TALK})`)), 4000);
  const before = await place();
  const asking = js(`new Promise((done) => {
    const talk = ${TALK}, t0 = performance.now(), box = talk.getBoundingClientRect();
    const whole = (c) => { const b = c.getBoundingClientRect(); return b.top > box.top + 20 && b.bottom < box.bottom - 20; };
    const seen = new Set([...talk.querySelectorAll('.md-copy')].filter(whole));
    const look = () => {
      const c = talk.scrollTop < ${before.top} - 100 && [...talk.querySelectorAll('.md-copy')].find((x) => !seen.has(x) && whole(x));
      if (!c) return performance.now() - t0 > 3000 ? done(null) : requestAnimationFrame(look);
      const b = c.getBoundingClientRect(), at = [b.left + b.width / 2, b.top + b.height / 2];
      done({ now: Math.round(performance.now()), top: talk.scrollTop, on: document.elementFromPoint(...at) === c, gliding: gliding.has(talk), waits: Math.round(slk.clickWaits(...at)) });
    };
    requestAnimationFrame(look);
  })`);
  await wheel(-800);
  const mid = await asking;
  judged(mid !== null, 'his wheel brought no Copy into view in 3 s');
  check(`after a step of his k has ended, a Copy his wheel brings into view is his to press at once: asked in the first frame that has it whole in view, ${Math.round(mid.now - lastStep.t)} ms after the step's last scroll, a press on it would wait ${mid.waits} ms, and the transcript no longer counts as scrolled frame by frame`, mid.on && mid.waits === 0 && !mid.gliding, { before, mid, lastStep });
  await sleep(600);
  await atEnd();
});
// The panel drawn anew after his k and before the frame of the step's
// first scroll stands at its end (toEnd ends the step): a panel that
// opens, another thread's or this one's hidden and shown again, opens
// at its end, and the step he asked for was the one before's. The tab
// is hidden, so no frame comes between the key and the draw; the panel
// is this thread's, hidden and shown again in one task, so its end is
// where the transcript stood, and a step left on its way would go on
// from there.
await row(async () => {
  const href = await js('location.href');
  tabs.me ||= (await page.tabs()).find((x) => x.url === href)?.id;
  if (!tabs.me) throw new Error('the page\'s own tab is not listed');
  tabs.away ||= (await page.cdp('Target.createTarget', { url: 'about:blank', background: true })).targetId;
  let was, keyed, anew, steps, hidden, t;
  try {
    await to(11);
    await inPanel();
    was = await place();
    await page.cdp('Target.activateTarget', { targetId: tabs.away });
    const unseen = await until(() => js(`document.visibilityState === 'hidden'`), 3000);
    t = await now();
    await key('k');
    await keyUp('k');
    keyed = await until(async () => (await keysFrom(t)).length === 1, 2000);
    // Hidden, the panel shows nothing; shown again, its draw is a first one.
    anew = await js(`(() => { const k = ${JSON.stringify(OPEN)}; slk.session.toggle(k); const hid = !slk.session.shows(); slk.session.toggle(k); return hid && slk.session.shows(); })()`);
    steps = (await from(t)).scrolls.filter((x) => x.by === STRIDE).length;
    hidden = unseen && (await js(`document.visibilityState === 'hidden'`));
  } finally {
    await page.cdp('Target.activateTarget', { targetId: tabs.me });
    await until(() => js(`document.visibilityState === 'visible'`), 3000);
  }
  judged(hidden && keyed && anew && steps === 0, `the panel was not drawn anew between his k and its first step with the tab hidden: ${JSON.stringify({ hidden, keyed, anew, steps })}`);
  await settled();
  const rest = await place();
  const after = (await from(t)).scrolls.filter((x) => x.by === STRIDE).length;
  check(`the panel hidden and shown again after his k and before the frame of its first step (the tab hidden: no frame) stands at its end when the tab shows, as a panel that opens does: the step was the one before's, and no step of it is made`, was.end - was.top <= 4 && rest.end - rest.top <= 4 && after === 0, { was, rest, after });
  await atEnd();
});
await row(async () => {
  await to(15);
  await inPanel();
  const media = (reduce) => page.cdp('Emulation.setEmulatedMedia', { features: [...(reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []), ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
  const was = await place();
  await media(true);
  try {
    const t = await now();
    await page.key('k');
    const got = await drew(t, 4, 300);
    const after = got.frames.slice(1);
    check(`with reduced motion set k is one step, as before: every frame after the key's has the transcript ${KEYSTEP} px up, and no step of a glide is made`, after.every((f) => Math.abs(f.top - (was.top - KEYSTEP)) <= 1) && !got.scrolls.some((x) => x.by === STRIDE), { was, frames: told(after.slice(0, 10)) });
  } finally {
    await media(false);
  }
  await atEnd();
});

check('no hold outlasts its glide: the transcript held its last lines at none of the rests the rows above waited for', heldAtRest === 0, heldAtRest);
const errors = page.scriptErrors().filter((l) => !l.includes(OWN));
check('no script errors (but the throw the check put in a step itself)', !errors.length, errors);
if (again.length) console.log(`INFO rows run again: ${again.length} times a row could not judge by the frames the page drew or by when its own act came: ${JSON.stringify(again)}`);
done();
// page-test: areas=session
