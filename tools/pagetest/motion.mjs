// The page's motion (internal/gui/assets/motion.css; docs/fork.md,
// "Motion on the thread page"): what the pointer or the keys bring out on
// a row, a message or a line of work fades in over 120 ms, opacity only,
// in its place and taking a press from the first frame, and goes at once;
// a bar slk draws again where a bar was shows whole, with no second fade
// (a view's row has that row in views.mjs); what a key raises over the
// page behind a shade comes whole in the press's own frame, its panel in
// place and its field with the cursor, and only the dimming of the page
// behind it (the shade's ::before) fades in; the end of a fade asks the
// click guard nothing; under reduced motion nothing eases; and no
// stylesheet of the page eases a place or a size. Each fade is read from
// the events of its own transition (what ran, of which property, for how
// long), so a slow machine changes no row. The pictures are of a fade run
// at a twentieth of its speed.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/motion.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture, assets, assetNames, assetText } from './lib.mjs';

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
// The page's shades, as look.js lists them to hear one open.
const SHADES = assetText('look.js').match(/const SHADES = '([^']+)';/)[1];

// hear starts a log of every transition and animation the page runs:
// { type, of (the element's class), pseudo (the part of it that eased,
// '::before' or ''), prop, s (its elapsedTime), and, as it starts, the
// element's box, whether it takes a press, the box of what it holds
// first (inner), the lesser strength of the two (whole), the strength
// of its ::before (ground) and what has the cursor }.
const hear = () => js(`(() => {
  window.__motion?.stop();
  const log = [];
  const on = (e) => {
    const r = e.target.getBoundingClientRect();
    const first = e.target.firstElementChild, i = first?.getBoundingClientRect(), a = document.activeElement;
    log.push({ type: e.type, of: e.target.getAttribute('class') || '', pseudo: e.pseudoElement || '', prop: e.propertyName || e.animationName, s: +e.elapsedTime.toFixed(3), whole: Math.min(+getComputedStyle(e.target).opacity, first ? +getComputedStyle(first).opacity : 1), ground: +(+getComputedStyle(e.target, '::before').opacity).toFixed(3), box: [r.left, r.top, r.width, r.height].map(Math.round), press: getComputedStyle(e.target).pointerEvents, inner: i ? [i.left, i.top, i.width, i.height].map(Math.round) : null, cursor: a && a !== document.body ? a.tagName : '' });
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

// ---------- what a key raises over the page, behind a shade ----------
const RAISED = [
  ['the command palette (Ctrl+K)', '.palette-shade', () => page.key('k', { ctrl: true }), 'INPUT'],
  ['Jump (Ctrl+P)', '.jump-shade', () => page.key('p', { ctrl: true }), 'INPUT'],
  ['All keys (?)', '.allkeys', () => page.key('?'), null],
];
// shadeOf reads a shade: o is the lesser strength of the shade and its
// panel, own the colour the shade itself draws, dim and ground the
// colour and the strength of its ::before.
const NONE = 'rgba(0, 0, 0, 0)';
const shadeOf = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), i = e.firstElementChild.getBoundingClientRect(), g = getComputedStyle(e, '::before'); return { shown: !e.hidden && e.getClientRects().length > 0, o: Math.min(+getComputedStyle(e).opacity, +getComputedStyle(e.firstElementChild).opacity), own: getComputedStyle(e).backgroundColor, dim: g.backgroundColor, ground: +g.opacity, inner: [i.left, i.top, i.width, i.height].map(Math.round) }; })()`);
for (const [name, sel, open, cursor] of RAISED) {
  const cls = sel.slice(1);
  await away();
  await sleep(300);
  await hear();
  await open();
  await until(async () => (await heard()).some((e) => e.type === 'transitionend' && e.of.includes(cls)), 1500);
  const log = (await heard()).filter((e) => e.of.includes(cls));
  const up = await shadeOf(sel);
  check(`${name} comes whole in the press's own frame and only the dimming of the page behind it fades in: one transition, of the opacity of the shade's ::before, 120 ms long, and as it starts the shade and its panel are at full strength, the panel in its place${cursor ? ' and the cursor in its field' : ''}`,
    up.shown && up.o === 1 && up.ground === 1 && log.length === 2 && log.every((e) => e.prop === 'opacity' && e.pseudo === '::before' && e.whole === 1) && log[0].type === 'transitionrun' && log[0].ground < 0.5 && log[1].type === 'transitionend' && log[1].s === REVEAL
    && JSON.stringify(log[0].inner) === JSON.stringify(up.inner) && (!cursor || log[0].cursor === cursor), { up, log });
  check(`${name}'s shade draws no colour of its own: the dimming is its ::before's`, up.own === NONE && up.dim !== NONE, { own: up.own, dim: up.dim });
  await hear();
  await page.key('Escape');
  await frames();
  const down = await js(`document.querySelector(${JSON.stringify(sel)}).hidden`);
  const closing = (await heard()).filter((e) => e.of.includes(cls));
  check(`${name} is gone in the frame after Esc, with no fade out`, down && !closing.length, { down, closing });
}

// ---------- a layer raised where a shade already stood ----------
// A row of the command palette that opens a dialog: the palette goes
// and the dialog comes in one task. The page behind is never lighter
// than under a whole shade: in every frame from the press on a shade
// stands, at full strength.
{
  // watch logs, each animation frame, the weakest shade standing: its
  // own opacity, and that of the dimming it draws under its panel.
  const watch = () => js(`(() => { const log = (window.__shade = []); const tick = () => { if (window.__shade !== log) return; const up = [...document.querySelectorAll(${JSON.stringify(SHADES)})].filter((e) => !e.hidden && e.getClientRects().length); log.push(up.length ? Math.min(...up.map((e) => Math.min(+getComputedStyle(e).opacity, getComputedStyle(e, '::before').content === 'none' ? 1 : +getComputedStyle(e, '::before').opacity))) : -1); requestAnimationFrame(tick); }; requestAnimationFrame(tick); return 0; })()`);
  for (const [name, word, sel] of [['Settings', 'open settings', '.st-shade'], ['All keys', 'show all keys', '.allkeys']]) {
    await away();
    await page.key('k', { ctrl: true });
    await page.eased();
    for (const ch of word) await page.key(ch);
    await until(() => js(`document.querySelectorAll('.palette-shade .jump-row:not([hidden])').length === 1`));
    await watch();
    await page.key('Enter');
    const came = await until(() => js(`!document.querySelector(${JSON.stringify(sel)}).hidden`));
    for (let i = 0; i < 4; i++) await frames();
    const seen = await js('(() => { const v = window.__shade; window.__shade = null; return v; })()');
    check(`${name}, opened from a row of the command palette, comes whole where the palette's shade stood: a shade stands at full strength in every frame from the press on, and the page behind is never lighter`, came && seen.length > 3 && seen.every((o) => o === 1), { came, seen: seen.slice(0, 12) });
    for (let i = 0; i < 2 && !(await js(`document.querySelector(${JSON.stringify(sel)}).hidden`)); i++) await page.key('Escape');
  }
  // All rules and a rule's dialog join the page as they first open,
  // after look.js listed the shades: each takes the place of a shade
  // (Settings, All rules, the dialog) and is heard all the same.
  await away();
  await page.key(',');
  await page.eased();
  const steps = [];
  for (const [name, act, sel] of [['All rules from Settings', () => page.asReader('slk.foldall.open()'), '.fa-shade'], ['a new rule\'s dialog from All rules (n)', () => page.key('n'), '.fd-shade'], ['All rules again from the dialog (Esc)', () => page.key('Escape'), '.fa-shade']]) {
    await watch();
    await act();
    const came = await until(() => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden; })()`));
    for (let i = 0; i < 4; i++) await frames();
    const seen = await js('(() => { const v = window.__shade; window.__shade = null; return v; })()');
    steps.push({ name, came, seen: seen.slice(0, 12) });
  }
  check('a shade that joins the page as it first opens comes whole where a shade stood: All rules from Settings, a rule\'s dialog from All rules and All rules again from the dialog each keep a shade at full strength in every frame from the press on', steps.every((x) => x.came && x.seen.length > 3 && x.seen.every((o) => o === 1)), steps);
  for (let i = 0; i < 3 && (await js(`[...document.querySelectorAll(${JSON.stringify(SHADES)})].some((e) => !e.hidden)`)); i++) await page.key('Escape');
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
  await away();
  for (const [name, sel, open] of RAISED) {
    await open();
    for (const [i, wait] of [[0, 0], [1, 800], [2, 800], [3, 1200]]) {
      await sleep(wait);
      await page.shot(`motion-raised-${sel.replace(/\W/g, '')}-${i}.png`, { fading: i < 3 });
    }
    await page.key('Escape');
    if (!(await js(`document.querySelector(${JSON.stringify(sel)}).hidden`))) throw new Error(name + ' did not close');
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
  await away();
  await RAISED[0][2]();
  await frames();
  const raised = await shadeOf(RAISED[0][1]);
  await page.key('Escape');
  const log = await heard();
  // What eases outside motion.css has its own rule for reduced motion:
  // no element of the page, no divider's line and no shade's dimming
  // keeps a transition with a time, and nothing animates.
  const easing = await js(`(() => {
    const timed = (c) => c.transitionDuration.split(',').some((t) => parseFloat(t) > 0);
    const name = (e) => e.tagName.toLowerCase() + '.' + (e.getAttribute('class') || '');
    return {
      transitions: [...new Set([...document.querySelectorAll('*')].filter((e) => timed(getComputedStyle(e)) || (e.matches('.rz') && timed(getComputedStyle(e, '::after'))) || (e.matches(${JSON.stringify(SHADES)}) && timed(getComputedStyle(e, '::before')))).map(name))],
      animations: document.getAnimations().filter((a) => a.playState === 'running').map((a) => name(a.effect.target) + ' ' + (a.animationName || a.transitionProperty)),
      chevrons: document.querySelectorAll('.pn-ghead .chev, .pn-shead .chev, .lhead > svg.i, .ws-pick svg.i, #session .sp-chev').length,
    };
  })()`);
  check('under reduced motion no element keeps a transition with a time (a fold\'s chevron turns in one step), and nothing animates', easing.chevrons > 0 && !easing.transitions.length && !easing.animations.length, easing);
  check('under reduced motion nothing fades: the row\'s buttons, the message\'s bar, the work line\'s chevron, the command palette and the dimming under it are whole in the first frame, and no transition runs', row.length === 3 && row.every((b) => b.o === 1 && b.press === 'auto') && bar === 1 && chev === 1 && raised.shown && raised.o === 1 && raised.ground === 1 && log.length === 0, { row, bar, chev, raised, log });
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
}

// ---------- the rules, read from every stylesheet ----------
{
  const sheets = assetNames().filter((f) => f.endsWith('.css')).map((f) => [f, assetText(f).replace(/\/\*.*?\*\//gs, '')]);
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
  // Every shade the page has (look.js lists them) but the picture
  // viewer, which is its own ground and comes as a cut, dims the page by
  // its ::before: motion.css names them all in the rule that draws it,
  // the rule that fades it and its starting style. And no stylesheet,
  // in either look, has a shade draw a colour itself.
  const list = (text) => text.split(',').map((x) => x.trim()).sort();
  const shades = list(SHADES).filter((x) => x !== '.viewer');
  const raised = [...css.matchAll(/:is\(([^)]*shade[^)]*)\)::before\s*\{\s*(content: ""|transition: opacity|opacity: 0)/g)].map((m) => list(m[1]));
  check('every shade of the page but the picture viewer dims the page by the one rule: motion.css names the shades look.js lists, in the rule that draws the dimming, the rule that fades it and its starting style', shades.length > 5 && raised.length === 3 && raised.every((r) => JSON.stringify(r) === JSON.stringify(shades)), { shades, raised });
  const own = rules.filter(([, sel, body]) => /(?:^|;)\s*background(?:-color)?\s*:/.test(body) && sel.replace(/:is\([^()]*\)::before/g, '').split(',').some((x) => shades.includes(x.trim().split(/\s+/).pop()))).map(([f, sel]) => `${f}: ${sel}`);
  check('no stylesheet, in either look, has a shade draw its colour itself: the colour is on its ::before', !own.length, own);
  // What a script may animate: two motions of the Claude Code panel,
  // each by its own section of docs/fork.md, and nothing else. Each
  // call of animate is read with what its keyframes change.
  const scripts = assetNames().filter((f) => f.endsWith('.js')).map((f) => [f, assetText(f)]);
  const animated = scripts.flatMap(([f, js]) => [...js.matchAll(/\.animate\(\s*(\[[\s\S]*?\])?/g)].map((m) => `${f}: ${[...new Set([...(m[1] || '').matchAll(/(\w+):/g)].map((k) => k[1]))].join(' ') || 'unread'}`));
  const byScript = [
    'session.js: opacity', // a block that starts while a reply comes fades in
    'session.js: height marginBottom', // a turn's work folds under its line: the fold's height,
    'session.js: opacity', // the line of a fold that goes,
    'session.js: opacity height marginTop overflowY', // and the work in it
  ];
  const other = scripts.filter(([, js]) => /style\.(transition|animation)\s*=|startViewTransition|behavior:\s*['"]smooth/.test(js)).map(([f]) => f);
  check('no script of the page animates but session.js, for two motions: a block of a growing reply fades in (opacity), and a turn\'s work folds (the fold\'s height, and the opacity of what goes)', JSON.stringify(animated) === JSON.stringify(byScript) && !other.length, { animated, other });
  // A third motion of the panel is no animation of an element: the
  // transcript's glide to a new line steps a scroll each frame, and a
  // step of his k or j is the same glide (docs/fork.md, "The transcript
  // follows a new line by a short glide"). A function that a frame
  // calls and that asks for the next frame itself is a loop; the loops
  // that scroll are named here. The other is no motion of the page's: a
  // row he drags near a list's edge scrolls the list a set step a frame
  // while he holds it there.
  const body = (js, at) => {
    const open = js.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < js.length; i++) {
      if (js[i] === '{') depth++;
      else if (js[i] === '}' && !--depth) return js.slice(open, i + 1);
    }
    return '';
  };
  const loops = scripts.flatMap(([f, js]) => [...new Set([...js.matchAll(/requestAnimationFrame\((?:\(\)\s*=>\s*)?(\w+)\b/g)].map((m) => m[1]))].map((name) => {
    const def = new RegExp(`(?:function ${name}\\(|(?:const|let) ${name} = \\()`).exec(js);
    const text = def ? body(js, def.index) : '';
    return { f, name, again: new RegExp(`requestAnimationFrame\\((?:\\(\\)\\s*=>\\s*)?${name}\\b`).test(text), scrolls: /\.scroll(Top|Left)\s*[-+]?=(?!=)|\.scroll(By|To|IntoView)\(/.test(text) };
  }).filter((l) => l.again)).map((l) => `${l.f}: ${l.name}${l.scrolls ? ' scrolls' : ''}`);
  const stepped = ['dragrows.js: edgeScroll scrolls', 'session.js: glideStep scrolls', 'session.js: strideStep scrolls'];
  check('a scroll is stepped frame by frame in three functions of the page and no other: the glide of the Claude Code panel\'s transcript to a new line (session.js, glideStep), a step of his k or j there by the same glide (session.js, strideStep), and the list a row is dragged near the edge of (dragrows.js, edgeScroll: a set step a frame while he holds it there)', JSON.stringify(loops.filter((l) => l.endsWith(' scrolls'))) === JSON.stringify(stepped) && loops.length >= 3, loops);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar,thread
