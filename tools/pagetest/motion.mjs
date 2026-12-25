// The page's motion (internal/gui/assets/motion.css; docs/fork.md,
// "Motion on the thread page"): what the pointer or the keys bring out on
// a row, a message or a line of work fades in over 120 ms, opacity only,
// in its place and taking a press from the first frame, and goes at once;
// a bar slk draws again where a bar was shows whole, with no second fade
// (a view's row has that row in views.mjs); the end of a fade asks the
// click guard nothing; under reduced motion nothing eases; and no
// stylesheet of the page eases a place or a size. Each fade is read from
// the events of its own transition (what ran, of which property, for how
// long), so a slow machine changes no row. The pictures are of a fade run
// at a twentieth of its speed.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/motion.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, fixture, assets } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'steps', `${n}.html`);
const state = { thread: quiet('thread') };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => state.thread,
  box: () => quiet('box'),
  pinned: () => fx('pinned'),
  'thread-state': () => fx('thread-state'),
  session: () => fx('session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  firstView: true,
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});
const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const REVEAL = 0.12; // s, motion.css's --reveal

// hear starts a log of every transition and animation the page runs:
// { type, of (the element's class), prop, s (its elapsedTime), and, as it
// starts, the element's box and whether it takes a press }.
const hear = () => js(`(() => {
  window.__motion?.stop();
  const log = [];
  const on = (e) => {
    const r = e.target.getBoundingClientRect();
    log.push({ type: e.type, of: e.target.getAttribute('class') || '', prop: e.propertyName || e.animationName, s: +e.elapsedTime.toFixed(3), box: [r.left, r.top, r.width, r.height].map(Math.round), press: getComputedStyle(e.target).pointerEvents });
  };
  const types = ['transitionrun', 'transitionend', 'transitioncancel', 'animationstart', 'animationend'];
  for (const t of types) addEventListener(t, on, true);
  window.__motion = { log, stop: () => { for (const t of types) removeEventListener(t, on, true); } };
  return 0;
})()`);
const heard = () => js('window.__motion.log');
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) if (await fn()) return true;
  return false;
};
const centre = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] : null; })()`);
const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))');
const ROW = '.pn-row[data-key="C12/1765200002.000100"]';
const buttons = (sel) => js(`[...document.querySelectorAll(${JSON.stringify(`${sel} :is(.pn-more, .pn-act)`)})].map((b) => { const r = b.getBoundingClientRect(); return { of: b.className, o: +getComputedStyle(b).opacity, press: getComputedStyle(b).pointerEvents, box: [r.left, r.top, r.width, r.height].map(Math.round) }; })`);
const away = async () => {
  await page.mouse(700, 885, false);
  await frames();
};
const guard = () => js('slk.clickGuardCost().measures');
// arm notes, in window.__redrawn, the first frame after slk draws the
// message at sel again: whether its bar is there, whole, and a new
// element on a new message.
const arm = (sel) => js(`(() => {
  const was = document.querySelector(${JSON.stringify(sel)}), bar = was.querySelector(':scope > .acts');
  window.__redrawn = null;
  new MutationObserver((_, o) => {
    const m = document.querySelector(${JSON.stringify(sel)});
    if (m === was) return;
    o.disconnect();
    requestAnimationFrame(() => {
      const b = m.querySelector(':scope > .acts');
      window.__redrawn = { bar: !!b, whole: !!b && getComputedStyle(b).opacity === '1', again: !!b && b !== bar };
    });
  }).observe(document.getElementById('thread'), { childList: true, subtree: true });
  return 0;
})()`);
// redrawn has slk draw the message at sel again, with to in place of
// from, and gives that first frame and every transition of a bar since.
const redrawn = async (sel, from, to) => {
  await hear();
  await arm(sel);
  if (!state.thread.includes(from)) throw new Error('the thread has no ' + from);
  state.thread = state.thread.replace(from, to);
  s.push('thread');
  await until(() => js('!!window.__redrawn'));
  await sleep(200);
  return { first: await js('window.__redrawn'), fades: (await heard()).filter((e) => e.of === 'acts') };
};
const whole = (r) => !!r.first?.bar && r.first.whole && r.first.again && !r.fades.length;
// lineAt is a point on the work line the chevron's rows found (__line).
const lineAt = () => js(`(() => { const r = window.__line.getBoundingClientRect(); return [Math.round(r.left + 12), Math.round(r.top + r.height / 2)]; })()`);

// ---------- a sidebar row's buttons ----------
{
  await away();
  await sleep(400);
  const before = await buttons(ROW);
  const at = await centre(ROW);
  await hear();
  const m0 = await guard();
  await page.mouse(at[0], at[1], false);
  await until(async () => (await heard()).filter((e) => e.type === 'transitionend').length >= before.length);
  const log = await heard();
  const runs = log.filter((e) => e.type === 'transitionrun');
  const ends = log.filter((e) => e.type === 'transitionend');
  check('under the pointer, each of a sidebar row\'s buttons fades in: one transition, of its opacity, 120 ms long', before.length === 3 && before.every((b) => b.o === 0) && runs.length === 3 && ends.length === 3 && log.every((e) => e.prop === 'opacity' && /pn-(more|act)/.test(e.of)) && ends.every((e) => e.s === REVEAL), { before, log });
  check('each is where it stood unseen, and takes a press, as its fade starts', runs.length === 3 && runs.every((e) => e.press === 'auto' && before.some((b) => b.of === e.of && JSON.stringify(b.box) === JSON.stringify(e.box))), { before, runs });
  await sleep(300);
  const m1 = await guard();
  check('the end of the fade asks the click guard no measure', m1 === m0, { before: m0, after: m1 });
  await hear();
  await page.mouse(700, 885, false);
  await frames();
  const gone = await buttons(ROW);
  const leaving = await heard();
  check('the pointer gone, they are unseen in the next frame, with no fade out', gone.length === 3 && gone.every((b) => b.o === 0 && b.press === 'none') && !leaving.some((e) => e.type === 'transitionrun'), { gone, leaving });
}

// ---------- a message's action bar ----------
const MSG = '#thread article.msg:nth-of-type(3)';
{
  await away();
  await sleep(400);
  const at = await centre(`${MSG} .body`);
  await hear();
  await page.mouse(at[0], at[1], false);
  await until(async () => (await heard()).some((e) => e.type === 'transitionend'));
  const log = await heard();
  const run = log.filter((e) => e.type === 'transitionrun');
  const end = log.filter((e) => e.type === 'transitionend');
  const bar = await js(`(() => { const b = document.querySelector(${JSON.stringify(`${MSG} > .acts`)}); if (!b) return null; const r = b.getBoundingClientRect(); return { box: [r.left, r.top, r.width, r.height].map(Math.round), o: +getComputedStyle(b).opacity, buttons: b.querySelectorAll('button').length }; })()`);
  check('under the pointer, a message\'s action bar fades in: one transition, of its opacity, 120 ms long', !!bar && bar.buttons > 0 && run.length === 1 && end.length === 1 && log.every((e) => e.prop === 'opacity' && e.of === 'acts') && end[0].s === REVEAL && bar.o === 1, { bar, log });
  check('the bar is in its place as its fade starts', run.length === 1 && !!bar && JSON.stringify(run[0].box) === JSON.stringify(bar.box), { run, bar });
  // A reply arrives while the pointer rests on the message: its bar is
  // the same element, and does not fade again.
  await js(`(window.__bar = document.querySelector(${JSON.stringify(`${MSG} > .acts`)}), 0)`);
  await hear();
  state.thread = quiet('thread').replace(/<\/div>$/, '<article class="msg" id="m-1796840000.000100" data-timeline-row-kind="message"><time class="time" title="Today">10:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Kiosk 7 shows the same jam light after a restart.</p></div></div></article></div>');
  s.push('thread');
  await until(() => js(`!!document.getElementById('m-1796840000.000100')`));
  await frames();
  const same = await js(`document.querySelector(${JSON.stringify(`${MSG} > .acts`)}) === window.__bar`);
  const replied = await heard();
  check('a reply arriving while the pointer rests on the message leaves its bar as it is: no second fade', same && !replied.some((e) => e.of === 'acts'), { same, replied });
  // slk draws the message under the resting pointer again (its author
  // edited it): the bar is a new element on a new message, and no new
  // thing to him. It is there and whole in the first frame.
  const edited = await redrawn(MSG, 'Reading the printer driver first.', 'Reading the printer driver first, then the spooler.');
  check('slk draws the message under the resting pointer again (an edit of it): its bar is there and whole in the first frame, with no second fade', whole(edited), edited);
  // His own press on the bar: React opens the emoji picker on the message
  // (the pick is react.mjs's), and slk's answer draws the message again
  // with his reaction on it. The bar he pressed is whole in that frame:
  // the picture is of it, at a twentieth of a fade's speed.
  const btn = await centre(`${MSG} > .acts [data-action="react"]`);
  await sleep(450);
  await page.mouse(btn[0], btn[1], true);
  const opened = await until(() => js("document.getElementById('emoji-picker')?.hidden === false"));
  await page.key('Escape');
  await until(() => js("document.getElementById('emoji-picker').hidden"));
  await page.cdp('Animation.enable');
  await page.cdp('Animation.setPlaybackRate', { playbackRate: 0.05 });
  const reacted = await redrawn(MSG, 'then the spooler.</p></div>', 'then the spooler.</p></div><div class="reacts"><button type="button" class="react mine" data-emoji="eyes" title=":eyes:" aria-pressed="true"><span class="emoji">&#128064;</span>1<span class="you">you</span></button></div>');
  await page.shot('motion-bar-redrawn.png', { fading: true });
  await page.cdp('Animation.setPlaybackRate', { playbackRate: 1 });
  check('his own press on the bar (React), and slk draws the message again with his reaction: the bar he pressed is whole in the next frame, and no transition of it runs', opened && whole(reacted), { opened, ...reacted });
  // The keys: j moves the selection, and the bar of the message it lands
  // on fades in as the pointer's does.
  await away();
  await hear();
  await page.key('j');
  await until(async () => (await heard()).some((e) => e.type === 'transitionend' && e.of === 'acts'), 1500);
  const keyed = (await heard()).filter((e) => e.of === 'acts');
  check('under the keys (j), the bar of the message they land on fades in the same way', keyed.filter((e) => e.type === 'transitionrun').length === 1 && keyed.some((e) => e.type === 'transitionend' && e.s === REVEAL && e.prop === 'opacity'), { keyed });
  // ... and slk drawing that message again leaves its bar whole too.
  const KEYED = '#thread article.msg:nth-of-type(4)';
  const again = await redrawn(KEYED, 'It happened again on kiosk 2.', 'It happened again on kiosk 2, and on kiosk 5.');
  check('slk draws the message the keys are on again: its bar is whole in the first frame, with no second fade', (await js(`document.querySelector(${JSON.stringify(KEYED)}).classList.contains('sel')`)) && whole(again), again);
}

// ---------- the Claude Code panel: a work line's chevron ----------
{
  await away();
  // The turn's work is folded under its one line: open, it shows the
  // lines of the work, each shut, its chevron unseen.
  if (await js("!!document.querySelector('#session details.sp-turnfold:not([open])')")) await page.click('#session details.sp-turnfold > summary');
  await until(() => js("!!document.querySelector('#session details.sp-turnfold[open]')"));
  await away();
  await sleep(400);
  // The first line in view whose chevron is unseen.
  const at = await js(`(() => {
    const line = [...document.querySelectorAll('#session summary')].find((s) => {
      const c = s.querySelector(':scope > .sp-chev'), r = s.getBoundingClientRect();
      return c && s.checkVisibility() && c.getClientRects().length && getComputedStyle(c).opacity === '0' && r.top > 0 && r.bottom < innerHeight;
    });
    return !!(window.__line = line);
  })()`) && await lineAt();
  const chev = () => js(`(() => { const c = window.__line.querySelector(':scope > .sp-chev'), r = c.getBoundingClientRect(); return { o: +getComputedStyle(c).opacity, box: [r.left, r.top, r.width, r.height].map(Math.round) }; })()`);
  const before = at && await chev();
  await hear();
  if (at) await page.mouse(at[0], at[1], false);
  await until(async () => (await heard()).some((e) => e.type === 'transitionend'), 1500);
  const log = await heard();
  const shown = at && await chev();
  check('under the pointer, a work line\'s chevron fades in where it stands: one transition, of its opacity, 120 ms long', !!at && before.o === 0 && shown.o === 1 && JSON.stringify(before.box) === JSON.stringify(shown.box) && log.length === 2 && log.every((e) => e.prop === 'opacity' && /sp-chev/.test(e.of)) && log[1].type === 'transitionend' && log[1].s === REVEAL, { at, before, shown, log });
  await hear();
  await away();
  const gone = at && await chev();
  const leaving = await heard();
  check('the pointer gone, the chevron is unseen in the next frame, with no fade out', !!at && gone.o === 0 && !leaving.length, { gone, leaving });
}

// ---------- pictures: a fade at a twentieth of its speed ----------
{
  await away();
  await sleep(300);
  await page.cdp('Animation.enable');
  await page.cdp('Animation.setPlaybackRate', { playbackRate: 0.05 });
  const at = await centre(ROW);
  await page.mouse(at[0], at[1], false);
  for (const [i, wait] of [[0, 0], [1, 800], [2, 800], [3, 1200]]) {
    await sleep(wait);
    await page.shot(`motion-row-${i}.png`, { fading: i < 3 });
  }
  await away();
  const m = await centre(`${MSG} .body`);
  await page.mouse(m[0], m[1], false);
  for (const [i, wait] of [[0, 0], [1, 800], [2, 800], [3, 1200]]) {
    await sleep(wait);
    await page.shot(`motion-bar-${i}.png`, { fading: i < 3 });
  }
  await away();
  const l = await lineAt();
  await page.mouse(l[0], l[1], false);
  for (const [i, wait] of [[0, 0], [1, 800], [2, 800], [3, 1200]]) {
    await sleep(wait);
    await page.shot(`motion-chev-${i}.png`, { fading: i < 3 });
  }
  await page.cdp('Animation.setPlaybackRate', { playbackRate: 1 });
  await away();
}

// ---------- reduced motion ----------
{
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await away();
  await sleep(300);
  const at = await centre(ROW);
  await hear();
  await page.mouse(at[0], at[1], false);
  await frames();
  const row = await buttons(ROW);
  await away();
  const m = await centre(`${MSG} .body`);
  await page.mouse(m[0], m[1], false);
  await frames();
  const bar = await js(`(() => { const b = document.querySelector(${JSON.stringify(`${MSG} > .acts`)}); return b ? +getComputedStyle(b).opacity : -1; })()`);
  await away();
  const line = await lineAt();
  await page.mouse(line[0], line[1], false);
  await frames();
  const chev = await js(`window.__line ? +getComputedStyle(window.__line.querySelector(':scope > .sp-chev')).opacity : -1`);
  const log = await heard();
  // What eases outside motion.css has its own rule for reduced motion:
  // no element of the page, and no divider's line, keeps a transition
  // with a time, and nothing animates.
  const easing = await js(`(() => {
    const timed = (c) => c.transitionDuration.split(',').some((t) => parseFloat(t) > 0);
    const name = (e) => e.tagName.toLowerCase() + '.' + (e.getAttribute('class') || '');
    return {
      transitions: [...new Set([...document.querySelectorAll('*')].filter((e) => timed(getComputedStyle(e)) || (e.matches('.rz') && timed(getComputedStyle(e, '::after')))).map(name))],
      animations: document.getAnimations().filter((a) => a.playState === 'running').map((a) => name(a.effect.target) + ' ' + (a.animationName || a.transitionProperty)),
      chevrons: document.querySelectorAll('.pn-ghead .chev, .pn-shead .chev, .lhead > svg.i, .ws-pick svg.i, #session .sp-chev').length,
    };
  })()`);
  check('under reduced motion no element keeps a transition with a time (a fold\'s chevron turns in one step), and nothing animates', easing.chevrons > 0 && !easing.transitions.length && !easing.animations.length, easing);
  check('under reduced motion nothing fades: the row\'s buttons, the message\'s bar and the work line\'s chevron are whole in the first frame, and no transition runs', row.length === 3 && row.every((b) => b.o === 1 && b.press === 'auto') && bar === 1 && chev === 1 && log.length === 0, { row, bar, chev, log });
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
}

// ---------- the rules, read from every stylesheet ----------
{
  const sheets = fs.readdirSync(assets).filter((f) => f.endsWith('.css')).map((f) => [f, fs.readFileSync(path.join(assets, f), 'utf8').replace(/\/\*.*?\*\//gs, '')]);
  // Each rule of each sheet: [file, selector, declarations].
  const rules = sheets.flatMap(([f, css]) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => [f, sel.trim().replace(/\s+/g, ' '), body]));
  const eased = rules.flatMap(([f, sel, body]) => [...body.matchAll(/(?:^|;)\s*transition:\s*([^;]+)/g)].map((m) => [f, sel, m[1].trim()]));
  const glyph = (sel) => sel.replace(/\([^()]*\)/g, '').split(',').every((x) => /(\.chev|\.sp-chev|svg\.i)$/.test(x.trim()));
  // What a transition may name: opacity, in motion.css; a turn, on a
  // fold's chevron; the divider's line, in resize.css.
  const named = ([f, sel, v]) => v === 'none' || v.split(',').map((x) => x.trim().split(/\s+/)[0]).every((p) => (p === 'opacity' && f === 'motion.css') || (p === 'transform' && glyph(sel)) || (p === 'background-color' && f === 'resize.css' && sel === '.rz::after'));
  const longhand = sheets.filter(([, css]) => /transition-(property|duration|delay|timing-function)\s*:/.test(css)).map(([f]) => f);
  // What keyframes may change: opacity, visibility, a ring, a rotation.
  const frames = sheets.flatMap(([f, css]) => [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map((m) => [f, m[1], [...m[2].matchAll(/([\w-]+)\s*:\s*([^;}]+)/g)].map((d) => [d[1], d[2].trim()])]));
  const still = ([, , decls]) => decls.every(([p, v]) => ['opacity', 'visibility', 'box-shadow'].includes(p) || (p === 'transform' && /^rotate\([^)]*\)$/.test(v)));
  const unnamed = { transitions: eased.filter((e) => !named(e)), longhand, keyframes: frames.filter((k) => !still(k)) };
  check('no stylesheet eases a place or a size: a transition is of opacity (motion.css), of a chevron\'s turn or of the divider\'s line, and keyframes change only opacity, visibility, a ring or a rotation', eased.length > 5 && frames.length > 3 && !unnamed.transitions.length && !longhand.length && !unnamed.keyframes.length, unnamed);
  const css = sheets.find(([f]) => f === 'motion.css')[1];
  const fades = [...css.matchAll(/transition:\s*opacity/g)].length;
  const inQuery = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'), css.indexOf('@media (prefers-reduced-motion: reduce)'));
  check('motion.css fades by a transition, never an animation, every fade inside the query that reduced motion turns off', fades > 0 && fades === [...inQuery.matchAll(/transition:\s*opacity/g)].length && !/animation|@keyframes/.test(css), { fades });
  // What a script may animate: two motions of the Claude Code panel,
  // each by its own section of docs/fork.md, and nothing else. Each
  // call of animate is read with what its keyframes change.
  const scripts = fs.readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(path.join(assets, f), 'utf8')]);
  const animated = scripts.flatMap(([f, js]) => [...js.matchAll(/\.animate\(\s*(\[[\s\S]*?\])?/g)].map((m) => `${f}: ${[...new Set([...(m[1] || '').matchAll(/(\w+):/g)].map((k) => k[1]))].join(' ') || 'unread'}`));
  const byScript = [
    'session.js: opacity', // a block that starts while a reply comes fades in
    'session.js: height marginBottom', // a turn's work folds under its line: the fold's height,
    'session.js: opacity', // the line of a fold that goes,
    'session.js: opacity height marginTop overflowY', // and the work in it
  ];
  const other = scripts.filter(([, js]) => /style\.(transition|animation)\s*=|startViewTransition|behavior:\s*['"]smooth/.test(js)).map(([f]) => f);
  check('no script of the page animates but session.js, for two motions: a block of a growing reply fades in (opacity), and a turn\'s work folds (the fold\'s height, and the opacity of what goes)', JSON.stringify(animated) === JSON.stringify(byScript) && !other.length, { animated, other });
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
